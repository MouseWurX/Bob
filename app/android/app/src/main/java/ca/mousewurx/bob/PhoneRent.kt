package ca.mousewurx.bob

import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

// 🏗 A rented brain on the phone itself (Nov 30 2026, the owner: phone-side rented brains that work without the PC,
// with their own locked key, spending limits and direct calls; off until switched on). Pay per answer only: the
// phone talks straight to the service's OpenAI-style address and the page runs its tools here, the same rounds as
// the phone brain (it gets the same events). Nothing to start or stop, so nothing can keep billing.
//
// Keys: one per service, locked with SecretBox, never handed back to the page (it only learns whether one is saved).
// Addresses are fixed here, so the page can't send a key anywhere else.
// Money: a month limit (starts at 0, and nothing goes out until it's set) and what this phone spent this month, both
// kept here. The price comes from the list below, or the per-million prices you typed for another model.
class PhoneRent(context: Context) {
    data class Service(val id: String, val name: String, val baseUrl: String, val prices: Map<String, Pair<Double, Double>> = emptyMap())
    companion object {
        val SERVICES = listOf(
            Service("gemini", "Google Gemini", "https://generativelanguage.googleapis.com/v1beta/openai", mapOf("gemini-4-neon" to (3.0 to 15.0))),
            Service("openrouter", "OpenRouter", "https://openrouter.ai/api/v1"),
            Service("together", "Together AI", "https://api.together.xyz/v1")
        )
        fun service(id: String) = SERVICES.firstOrNull { it.id == id }
        const val MAX_REPLY = 8192
        val MODEL_RE = Regex("""^[\w./:@-]{1,120}$""")

        /** $ for one answer: the service's own figure when it gives one, else words times the price. */
        fun cost(s: Service, model: String, inTok: Long, outTok: Long, inPerM: Double, outPerM: Double): Double {
            val p = s.prices[model] ?: (inPerM to outPerM)
            return (p.first * inTok + p.second * outTok) / 1e6
        }

        /** Gemini's tool-call signatures go back on the same calls, in order (ChatShape drops them). */
        fun putSignatures(model: JSONArray, after: JSONArray): JSONArray {
            val extras = ArrayList<JSONArray?>()
            for (j in 0 until after.length()) after.optJSONObject(j)?.let { m ->
                val calls = m.optJSONArray("tool_calls")
                if (m.optString("role") == "assistant" && calls != null && calls.length() > 0) extras.add(calls)
            }
            if (extras.none { a -> a != null && (0 until a.length()).any { a.optJSONObject(it)?.has("extra_content") == true } }) return model
            val withCalls = (0 until model.length()).filter { model.optJSONObject(it)?.optString("role") == "assistant" && (model.optJSONObject(it)?.optJSONArray("tool_calls")?.length() ?: 0) > 0 }
            val tail = withCalls.takeLast(extras.size)
            for ((k, idx) in tail.withIndex()) {
                val src = extras[extras.size - tail.size + k] ?: continue
                val out = model.getJSONObject(idx).getJSONArray("tool_calls")
                for (c in 0 until minOf(out.length(), src.length())) src.optJSONObject(c)?.optJSONObject("extra_content")?.let { out.getJSONObject(c).put("extra_content", it) }
            }
            return model
        }
    }

    private val prefs = context.getSharedPreferences("rent", Context.MODE_PRIVATE)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    @Volatile private var job: Job? = null
    @Volatile private var stopAsked = false
    @Volatile private var conn: HttpURLConnection? = null // closed by Stop, so a reply that's still streaming ends at once
    var listener: ((Map<String, Any?>) -> Unit)? = null
    private fun emit(m: Map<String, Any?>) { listener?.invoke(m) }

    private fun month() = SimpleDateFormat("yyyy-MM", Locale.ROOT).format(Date())
    private fun key(id: String): String? = SecretBox.open(prefs.getString("key:$id", null))?.takeIf { it.isNotBlank() }
    fun saveKey(id: String, value: String): Boolean {
        if (service(id) == null || value.isBlank() || value.length > 512) return false
        prefs.edit().putString("key:$id", SecretBox.seal(value.trim())).apply(); return true
    }
    fun forgetKey(id: String) { prefs.edit().remove("key:$id").apply() }
    fun spent(): Double = if (prefs.getString("month", "") == month()) prefs.getFloat("spent", 0f).toDouble() else 0.0
    fun cap(): Double = prefs.getFloat("cap", 0f).toDouble()
    fun setCap(usd: Double) { prefs.edit().putFloat("cap", usd.coerceIn(0.0, 10_000.0).toFloat()).apply() }
    private fun addSpent(usd: Double) { val m = month(); prefs.edit().putString("month", m).putFloat("spent", (spent() + usd).toFloat()).apply() }

    fun status(): JSONObject {
        val keys = JSONObject(); for (s in SERVICES) keys.put(s.id, key(s.id) != null)
        val prices = JSONObject(); for (s in SERVICES) for ((m, p) in s.prices) prices.put(m, JSONArray().put(p.first).put(p.second))
        return JSONObject().put("keys", keys).put("cap", cap()).put("spent", spent()).put("prices", prices)
            .put("services", JSONArray(SERVICES.map { JSONObject().put("id", it.id).put("name", it.name) }))
    }

    fun stop() { stopAsked = true; job?.cancel(); runCatching { conn?.disconnect() } }

    fun chat(o: JSONObject) {
        val s = service(o.optString("service"))
        val model = o.optString("model")
        val k = s?.let { key(it.id) }
        val why = when {
            s == null -> "pick a service for the rented brain"
            !MODEL_RE.matches(model) -> "type the model's name for the rented brain"
            k == null -> "no ${s.name} key saved on this phone yet (Phone brain, Rented brain)"
            cap() <= 0.0 -> "set the month limit for the rented brain first (Phone brain, Rented brain)"
            spent() >= cap() -> "the rented brain reached this month's limit (${"%.2f".format(spent())} of ${"%.2f".format(cap())} dollars)"
            job?.isActive == true -> "busy"
            else -> null
        }
        if (why != null) { emit(mapOf("type" to "error", "text" to why)); return }
        stopAsked = false
        job = scope.launch {
            var done: Map<String, Any?>? = null
            try {
                val history = o.optJSONArray("history") ?: JSONArray()
                val after = o.optJSONArray("after") ?: JSONArray()
                val msgs = JSONArray().put(JSONObject().put("role", "system").put("content", o.optString("system")))
                for (j in 0 until history.length()) history.optJSONObject(j)?.let { m ->
                    val role = m.optString("role")
                    if ((role == "user" || role == "assistant") && m.optString("content").isNotBlank()) msgs.put(JSONObject().put("role", role).put("content", m.optString("content")))
                }
                if (o.optString("note").isNotBlank()) msgs.put(JSONObject().put("role", "system").put("content", o.optString("note")))
                msgs.put(JSONObject().put("role", "user").put("content", o.optString("text")))
                for (j in 0 until minOf(after.length(), 200)) after.optJSONObject(j)?.let { m -> if (m.optString("role") == "assistant" || m.optString("role") == "tool") msgs.put(m) }
                val body = JSONObject().put("model", model).put("messages", putSignatures(ChatShape.toModel(msgs), after))
                    .put("stream", true).put("stream_options", JSONObject().put("include_usage", true)).put("max_tokens", o.optInt("maxTokens", 4096).coerceIn(256, MAX_REPLY))
                val tools = ChatShape.tools(o.optJSONArray("tools"))
                if (tools.length() > 0) body.put("tools", tools)
                emit(mapOf("type" to "brain", "state" to "thinking"))
                val c = PhoneNet.open(s!!.baseUrl + "/chat/completions", "Rented brain") { it.instanceFollowRedirects = false } // a POST never follows a redirect
                conn = c
                c.requestMethod = "POST"; c.doOutput = true; c.connectTimeout = 20_000; c.readTimeout = 180_000
                c.setRequestProperty("content-type", "application/json"); c.setRequestProperty("authorization", "Bearer $k")
                try {
                    c.outputStream.use { it.write(body.toString().toByteArray()) }
                    val status = c.responseCode
                    if (status >= 400) {
                        val text = (c.errorStream?.bufferedReader()?.use { it.readText() } ?: "").take(300).replace(k!!, "•••")
                        throw IllegalStateException("${s.name} answered $status: $text")
                    }
                    val content = StringBuilder()
                    val calls = ArrayList<JSONObject>() // {name, args, id?, extra?}
                    var inTok = -1L; var outTok = -1L; var usd: Double? = null
                    c.inputStream.bufferedReader().useLines { lines ->
                        for (raw in lines) {
                            ensureActive()
                            val line = raw.trim()
                            if (!line.startsWith("data:")) continue
                            val data = line.substring(5).trim()
                            if (data == "[DONE]") continue
                            val ev = runCatching { JSONObject(data) }.getOrNull() ?: continue
                            ev.optJSONObject("error")?.let { throw IllegalStateException("${s.name} said: ${it.optString("message").take(300)}") }
                            ev.optJSONObject("usage")?.let { u -> inTok = u.optLong("prompt_tokens", -1); outTok = u.optLong("completion_tokens", -1); if (u.has("cost")) usd = u.optDouble("cost") }
                            val d = ev.optJSONArray("choices")?.optJSONObject(0)?.optJSONObject("delta") ?: continue
                            val w = d.optString("content", "")
                            if (w.isNotEmpty() && d.opt("content") is String) { content.append(w); emit(mapOf("type" to "token", "text" to w)) }
                            val tcs = d.optJSONArray("tool_calls") ?: continue
                            for (t in 0 until tcs.length()) {
                                val tc = tcs.optJSONObject(t) ?: continue
                                val i = tc.optInt("index", calls.size).coerceIn(0, 31)
                                while (calls.size <= i) calls.add(JSONObject().put("name", "").put("args", ""))
                                val call = calls[i]
                                tc.optString("id").takeIf { it.isNotEmpty() }?.let { call.put("id", it) }
                                tc.optJSONObject("extra_content")?.let { call.put("extra", it) }
                                tc.optJSONObject("function")?.let { f ->
                                    if (f.has("name")) call.put("name", call.getString("name") + f.optString("name"))
                                    if (f.has("arguments")) call.put("args", call.getString("args") + f.optString("arguments"))
                                }
                            }
                        }
                    }
                    if (inTok < 0) inTok = (body.toString().length / 4).toLong()
                    if (outTok < 0) outTok = ((content.length + calls.sumOf { it.toString().length }) / 4).toLong()
                    val spentNow = usd ?: cost(s, model, inTok, outTok, o.optDouble("inPerM", 0.0).takeIf { !it.isNaN() } ?: 0.0, o.optDouble("outPerM", 0.0).takeIf { !it.isNaN() } ?: 0.0)
                    addSpent(spentNow)
                    val out = JSONArray()
                    for (call in calls) {
                        if (call.optString("name").isEmpty()) continue
                        val args = runCatching { JSONObject(call.optString("args").ifEmpty { "{}" }) }.getOrElse { JSONObject() }
                        val x = JSONObject().put("function", JSONObject().put("name", call.getString("name")).put("arguments", args))
                        call.optString("id").takeIf { it.isNotEmpty() }?.let { x.put("id", it) }
                        call.optJSONObject("extra")?.let { x.put("extra_content", it) }
                        out.put(x)
                    }
                    done = mapOf("type" to "done", "content" to content.toString(), "calls" to out, "usd" to spentNow, "monthUsd" to spent(), "rented" to true)
                } finally { c.disconnect(); conn = null }
            } catch (e: kotlinx.coroutines.CancellationException) {
                done = mapOf("type" to "done", "stopped" to true)
            } catch (e: Throwable) {
                val text = (e.message ?: e.javaClass.simpleName).let { t -> k?.let { t.replace(it, "•••") } ?: t }
                done = if (stopAsked) mapOf("type" to "done", "stopped" to true) else mapOf("type" to "error", "text" to text)
            } finally {
                done?.let { emit(it) }
            }
        }
    }
}

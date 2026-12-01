package ca.mousewurx.bob

import android.app.ActivityManager
import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.RandomAccessFile
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference

// The phone brain (opt-in): a small model run on the phone with llama.cpp (Llama.kt). It loads only when a message
// needs it and, with "Free memory when Bob is idle" on (the starting position), unloads after a quiet spell.
// It thinks for one thing at a time: your chat on the phone, or (with "Lend my brain" on) one reply for another Bob.
// One per app (BobApp), so lending carries on when Bob's screen is closed.
private const val PIECE_MIN_BYTES = 256L * 1024 * 1024 // smaller files gain little from pieces

class PhoneBrain(private val context: Context) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val lock = Mutex()
    @Volatile private var loadedFile: String? = null
    private var reply: Job? = null
    @Volatile private var lastUse = 0L
    @Volatile var freeWhenIdle = true
    @Volatile var idleMinutes = 5
    private var download: Job? = null
    /** What the brain is doing right now: null, "chat" (you, on the phone) or "lend" (another Bob). */
    val working = AtomicReference<String?>(null)
    @Volatile private var stopAsked = false
    /** Words (tokens) a second in the last reply or speed test, for other Bobs choosing who to ask. 0 = not known yet. */
    @Volatile var lastSpeed = 0.0

    // The phone page listens here (Bridge sets it while Bob's screen exists).
    @Volatile var listener: ((Map<String, Any?>) -> Unit)? = null
    private fun emit(m: Map<String, Any?>) { listener?.invoke(m) }

    val modelsDir: File get() = File(context.filesDir, "models").apply { mkdirs() }

    class Busy(val why: String) : Exception(why)

    init {
        scope.launch {
            while (true) {
                delay(30_000)
                if (freeWhenIdle && loadedFile != null && working.get() == null &&
                    System.currentTimeMillis() - lastUse > idleMinutes * 60_000L) {
                    unload("idle")
                }
            }
        }
    }

    private fun memInfo(): ActivityManager.MemoryInfo {
        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        return ActivityManager.MemoryInfo().also { am.getMemoryInfo(it) }
    }

    fun status(): Map<String, Any?> {
        val mi = memInfo()
        val files = modelsDir.listFiles()?.filter { it.name.endsWith(".gguf") }?.associate { it.name to it.length() } ?: emptyMap()
        return mapOf(
            "files" to files,
            "loaded" to loadedFile,
            "busy" to (working.get() != null),
            "working" to working.get(),
            "downloading" to (download?.isActive == true),
            "ramTotalMB" to mi.totalMem / 1_048_576,
            "ramFreeMB" to mi.availMem / 1_048_576,
            "lowMemory" to mi.lowMemory,
            "freeSpaceMB" to modelsDir.usableSpace / 1_048_576
        )
    }

    fun lowMemory(): Boolean = memInfo().lowMemory

    fun hasFile(file: String): Boolean = runCatching { File(modelsDir, safeName(file)).isFile }.getOrDefault(false)

    private fun safeName(name: String): String {
        require(Regex("""^[A-Za-z0-9._-]{1,120}\.gguf$""").matches(name)) { "Bad model file name" }
        return name
    }

    /** Pinned download: exact URL (HF commit), exact size, sha256 checked before the file is used. Resumes a .part file. */
    fun download(file: String, url: String, bytes: Long, sha256: String) {
        if (download?.isActive == true) return
        val name = safeName(file)
        require(url.startsWith("https://huggingface.co/") && url.contains("/resolve/") && Regex("/resolve/[0-9a-f]{40}/").containsMatchIn(url)) { "Only pinned Hugging Face links" }
        // Nov 27 2026: No internet on and Hugging Face not allowed: say so at once, without trying (PhoneNet.kt).
        if (PhoneNet.stops("huggingface.co")) {
            PhoneNet.note("huggingface.co", 443, "Brain download", true)
            emit(mapOf("type" to "download", "state" to "error", "file" to name, "text" to (PhoneNet.Stopped("huggingface.co").message ?: "No internet is on"))); return
        }
        download = scope.launch(Dispatchers.IO) {
            val me = this
            val part = File(modelsDir, "$name.part")
            val done = File(modelsDir, name)
            try {
                if (modelsDir.usableSpace + part.length() < bytes + 200_000_000L) {
                    emit(mapOf("type" to "download", "state" to "error", "text" to "not enough space")); return@launch
                }
                // Nov 27 2026: a big file comes down in pieces at once (like the PC's "Pieces at once"); a website that
                // can't send parts gets one stream below, as before. A half file from one stream carries on as one stream.
                val note = File(modelsDir, "$name.pieces.part")
                if (piecesAtOnce > 1 && bytes >= PIECE_MIN_BYTES && (note.exists() || part.length() == 0L)) {
                    if (!fetchPieces(url, part, note, bytes, piecesAtOnce, name)) { part.delete(); note.delete() }
                }
                var have = part.length().coerceAtMost(bytes)
                if (note.exists()) have = 0 // pieces didn't finish cleanly: never trust a gappy file as a run from 0
                var tries = 0
                while (have < bytes) {
                    try {
                        val from0 = have
                        val c = PhoneNet.open(url, "Brain download") { k ->
                            k.connectTimeout = 15000; k.readTimeout = 30000
                            if (from0 > 0) k.setRequestProperty("Range", "bytes=$from0-")
                        }
                        val code = c.responseCode
                        if (code != 200 && code != 206) throw Exception("the website said $code")
                        if (code == 200) have = 0
                        RandomAccessFile(part, "rw").use { out ->
                            out.setLength(have); out.seek(have)
                            c.inputStream.use { inp ->
                                val buf = ByteArray(1 shl 20)
                                var lastEmit = 0L
                                while (true) {
                                    if (!me.isActive) throw InterruptedException()
                                    val n = inp.read(buf)
                                    if (n < 0) break
                                    out.write(buf, 0, n); have += n
                                    if (have > bytes) throw Exception("the file is bigger than it should be")
                                    val now = System.currentTimeMillis()
                                    if (now - lastEmit > 500) { lastEmit = now; emit(mapOf("type" to "download", "state" to "going", "file" to name, "have" to have, "bytes" to bytes)) }
                                }
                            }
                        }
                        c.disconnect()
                    } catch (e: InterruptedException) { throw e } catch (e: Exception) {
                        if (++tries > 2) throw e // a network hiccup is retried twice, like on the PC
                        delay(3000)
                    }
                }
                emit(mapOf("type" to "download", "state" to "checking", "file" to name))
                val md = MessageDigest.getInstance("SHA-256")
                FileInputStream(part).use { s -> val buf = ByteArray(1 shl 20); while (true) { val n = s.read(buf); if (n < 0) break; md.update(buf, 0, n) } }
                val got = md.digest().joinToString("") { "%02x".format(it) }
                if (part.length() != bytes || !got.equals(sha256, true)) {
                    part.delete()
                    emit(mapOf("type" to "download", "state" to "error", "text" to "the file didn't match its checksum, so it was deleted")); return@launch
                }
                part.renameTo(done)
                emit(mapOf("type" to "download", "state" to "done", "file" to name))
            } catch (e: Exception) {
                if (e is InterruptedException || e is kotlinx.coroutines.CancellationException) {
                    emit(mapOf("type" to "download", "state" to "paused", "file" to name, "have" to part.length(), "bytes" to bytes))
                } else {
                    emit(mapOf("type" to "download", "state" to "error", "file" to name, "text" to (e.message ?: "download failed")))
                }
            }
        }
    }

    fun pauseDownload() { download?.cancel() }

    /** Pieces at once for a big file (4, as the PC starts); 1 = one stream. */
    @Volatile var piecesAtOnce = 4

    private class Piece(val start: Long, val end: Long, @Volatile var got: Long)
    private class NoRanges : Exception("the website can't send parts")

    private fun readNote(note: File, bytes: Long): List<Piece>? = try {
        val lines = note.readText().replace("\r\n", "\n").trim().lines()
        if (lines.firstOrNull() != "size $bytes") null
        else lines.drop(1).map { l -> val (a, b, c) = l.trim().split(" ").map { it.toLong() }; Piece(a, b, c) }
            .takeIf { ps -> ps.isNotEmpty() && ps.all { it.got >= 0 && it.start + it.got <= it.end } }
    } catch (e: Exception) { null }

    private fun saveNote(note: File, bytes: Long, ps: List<Piece>) {
        try { note.writeText("size $bytes\n" + ps.joinToString("\n") { "${it.start} ${it.end} ${it.got}" }) } catch (e: Exception) {}
    }

    /** Fetches part in n Range requests at the same time, each writing its own stretch. A note (name.pieces.part) keeps
     *  how far each piece got, so Pause and Resume carry on per piece. False: the website ignored ranges (caller falls back). */
    private suspend fun fetchPieces(url: String, part: File, note: File, bytes: Long, n: Int, name: String): Boolean {
        val ps = readNote(note, bytes)?.takeIf { part.exists() } ?: run {
            part.delete()
            val each = (bytes + n - 1) / n
            (0 until n).map { i -> Piece(i * each, minOf(bytes, (i + 1) * each), 0) }.filter { it.start < it.end }
        }
        saveNote(note, bytes, ps)
        RandomAccessFile(part, "rw").use { it.setLength(maxOf(it.length(), 0L)) }
        val lastEmit = AtomicLong(0); val lastSave = AtomicLong(System.currentTimeMillis())
        fun progress() {
            val now = System.currentTimeMillis()
            if (now - lastSave.get() > 2000) { lastSave.set(now); saveNote(note, bytes, ps) }
            if (now - lastEmit.get() > 500) { lastEmit.set(now); emit(mapOf("type" to "download", "state" to "going", "file" to name, "have" to ps.sumOf { it.got }, "bytes" to bytes)) }
        }
        try {
            coroutineScope {
                ps.map { p -> async(Dispatchers.IO) {
                    var tries = 0
                    while (p.got < p.end - p.start) {
                        ensureActive()
                        val from = p.start + p.got
                        try {
                            val c = PhoneNet.open(url, "Brain download") { k ->
                                k.connectTimeout = 15000; k.readTimeout = 30000
                                k.setRequestProperty("Range", "bytes=$from-${p.end - 1}")
                            }
                            val code = c.responseCode
                            if (code == 200 && from != 0L) { c.disconnect(); throw NoRanges() }
                            if (code != 200 && code != 206) throw Exception("the website said $code")
                            RandomAccessFile(part, "rw").use { out ->
                                c.inputStream.use { inp ->
                                    val buf = ByteArray(1 shl 20)
                                    while (p.got < p.end - p.start) {
                                        ensureActive()
                                        val want = minOf(buf.size.toLong(), p.end - p.start - p.got).toInt()
                                        val k = inp.read(buf, 0, want)
                                        if (k < 0) break
                                        out.seek(p.start + p.got); out.write(buf, 0, k); p.got += k
                                        progress()
                                    }
                                }
                            }
                            c.disconnect()
                        } catch (e: NoRanges) { throw e } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) {
                            if (++tries > 2) throw e // a network hiccup is retried twice, like one stream
                            delay(3000)
                        }
                    }
                } }.awaitAll()
            }
        } catch (e: NoRanges) {
            return false
        } finally {
            saveNote(note, bytes, ps)
        }
        note.delete()
        return true
    }

    fun cancelDownload(file: String) {
        val name = safeName(file)
        scope.launch { download?.cancelAndJoin(); File(modelsDir, "$name.part").delete(); File(modelsDir, "$name.pieces.part").delete() }
    }

    fun delete(file: String): Boolean {
        val name = safeName(file)
        scope.launch { if (loadedFile == name) unload("deleted") }
        return File(modelsDir, name).delete()
    }

    suspend fun unload(why: String) {
        stopAsked = true; Llama.abort(true)
        reply?.cancelAndJoin()
        lock.withLock {
            if (loadedFile != null) {
                Llama.unload()
                loadedFile = null
                emit(mapOf("type" to "brain", "state" to "unloaded", "why" to why))
            }
        }
    }

    // A phone with 8 GB or more gets room for Bob's longer instructions (lending); smaller phones the usual 8K.
    fun contextSize(): Int = if (memInfo().totalMem >= 7L * 1024 * 1024 * 1024) 12288 else 8192

    // Call with the lock held.
    private suspend fun ensureLoaded(name: String, onLoading: () -> Unit) {
        if (loadedFile == name) return
        if (loadedFile != null) { Llama.unload(); loadedFile = null }
        val f = File(modelsDir, name)
        if (!f.isFile) throw Exception("the phone brain isn't downloaded")
        onLoading()
        emit(mapOf("type" to "brain", "state" to "loading"))
        val t0 = System.currentTimeMillis()
        Llama.load(f.absolutePath, contextSize(), context.applicationInfo.nativeLibraryDir)
        loadedFile = name
        emit(mapOf("type" to "brain", "state" to "loaded", "ms" to System.currentTimeMillis() - t0))
    }

    /** Runs one reply, dropping the oldest turns when the chat is too long for the phone's memory. */
    private suspend fun think(
        messages: JSONArray, tools: JSONArray, maxNew: Int,
        reading: (Int, Int) -> Unit, words: (String) -> Unit
    ): Llama.Reply {
        var msgs = ChatShape.toModel(messages)
        while (true) {
            try {
                return Llama.reply(msgs, tools, maxNew, keepGoing = { !stopAsked }, reading = reading, words = words)
            } catch (e: Llama.TooLong) {
                msgs = ChatShape.trimOldest(msgs) ?: throw Busy("too long")
            }
        }
    }

    /**
     * One reply on the phone, for the phone page. `system` is Bob's phone persona (it stays the same, so the phone
     * doesn't re-read it), `history` the chat so far ({role, content}), `note` the time and such, folded into your turn.
     * With "Let the phone brain use tools" on, `tools` are the phone's tools and `after` this turn's tool steps so far
     * (the brain's calls and their results, which the page ran); the done event then carries any new tool calls.
     */
    fun chat(file: String, system: String, history: JSONArray, text: String, note: String, maxTokens: Int, tools: JSONArray = JSONArray(), after: JSONArray = JSONArray()) {
        val name = safeName(file)
        if (!working.compareAndSet(null, "chat")) {
            emit(mapOf("type" to "error", "text" to if (working.get() == "lend") "the phone brain is thinking for another Bob right now; try again in a moment" else "busy"))
            return
        }
        stopAsked = false
        reply = scope.launch {
            // The done event goes out after the brain is free again, so the page can start its next tool round at once.
            var done: Map<String, Any?>? = null
            try {
                val msgs = JSONArray().put(JSONObject().put("role", "system").put("content", system))
                for (j in 0 until history.length()) history.optJSONObject(j)?.let { m ->
                    val role = m.optString("role")
                    if ((role == "user" || role == "assistant") && m.optString("content").isNotBlank()) msgs.put(JSONObject().put("role", role).put("content", m.optString("content")))
                }
                if (note.isNotBlank()) msgs.put(JSONObject().put("role", "system").put("content", note))
                msgs.put(JSONObject().put("role", "user").put("content", text))
                for (j in 0 until minOf(after.length(), 200)) after.optJSONObject(j)?.let { m ->
                    if (m.optString("role") == "assistant" || m.optString("role") == "tool") msgs.put(m)
                }
                val toolList = ChatShape.tools(tools)
                lock.withLock {
                    ensureLoaded(name) {}
                    lastUse = System.currentTimeMillis()
                    emit(mapOf("type" to "brain", "state" to "thinking"))
                    val t0 = System.currentTimeMillis()
                    var first = 0L; var n = 0
                    val r = think(msgs, toolList, maxTokens.coerceIn(64, 2048), reading = { _, _ -> }) { w ->
                        if (n == 0) first = System.currentTimeMillis() - t0
                        n++
                        emit(mapOf("type" to "token", "text" to w))
                    }
                    if (n == 0 && r.content.isNotEmpty()) emit(mapOf("type" to "token", "text" to r.content))
                    val secs = (System.currentTimeMillis() - t0 - first).coerceAtLeast(1) / 1000.0
                    if (r.tokens > 8) lastSpeed = (r.tokens - 1) / secs
                    lastUse = System.currentTimeMillis()
                    done = if (stopAsked || r.stop == "stopped") mapOf("type" to "done", "stopped" to true)
                    else (mapOf("type" to "done", "tokens" to r.tokens, "firstMs" to first, "tokPerSec" to if (r.tokens > 1) (r.tokens - 1) / secs else 0.0,
                        "content" to r.content, "calls" to ChatShape.callsOut(r.toolCalls)))
                }
            } catch (e: kotlinx.coroutines.CancellationException) {
                emit(mapOf("type" to "done", "stopped" to true))
            } catch (e: Busy) {
                emit(mapOf("type" to "error", "text" to "this chat is too long for the phone brain; start a new chat"))
            } catch (e: Throwable) {
                emit(mapOf("type" to "error", "text" to (e.message ?: e.javaClass.simpleName)))
            } finally {
                working.compareAndSet("chat", null)
                done?.let { emit(it) }
            }
        }
    }

    /**
     * One reply for another Bob (Lend protocol v1). Words in, words and tool calls out; nothing runs here and
     * nothing is kept. `event` gets loading/reading/token events as they happen. Throws Busy when it won't.
     */
    suspend fun lend(file: String, messages: JSONArray, tools: JSONArray, gone: () -> Boolean, event: (JSONObject) -> Unit): JSONObject {
        val name = safeName(file)
        if (!working.compareAndSet(null, "lend")) throw Busy("busy")
        stopAsked = false
        try {
            return lock.withLock {
                ensureLoaded(name) { event(JSONObject().put("type", "loading")) }
                lastUse = System.currentTimeMillis()
                var lastBeat = 0L
                var firstAt = 0L
                val r = Llama.reply(
                    ChatShape.toModel(messages), tools, 1024,
                    keepGoing = { !stopAsked && !gone() },
                    reading = { done, of ->
                        val now = System.currentTimeMillis()
                        if (now - lastBeat > 2000) { lastBeat = now; event(JSONObject().put("type", "reading").put("done", done).put("of", of)) }
                    },
                    words = { w -> if (firstAt == 0L) firstAt = System.currentTimeMillis(); event(JSONObject().put("type", "token").put("text", w)) }
                )
                lastUse = System.currentTimeMillis()
                if (firstAt > 0 && r.tokens > 8) lastSpeed = (r.tokens - 1) / ((lastUse - firstAt).coerceAtLeast(1) / 1000.0)
                if (r.stop == "stopped" || r.stop == "error") throw Exception(if (stopAsked || gone()) "stopped" else "the phone brain stopped")
                JSONObject().put("content", r.content).put("tool_calls", ChatShape.callsOut(r.toolCalls))
            }
        } catch (e: Llama.TooLong) {
            throw Busy("too long")
        } finally {
            working.compareAndSet("lend", null)
        }
    }

    fun stop() { stopAsked = true; Llama.abort(true) }

    /** Test speed: how many words a second this phone reads and writes with this brain. */
    fun bench(file: String) {
        val name = safeName(file)
        scope.launch {
            if (!working.compareAndSet(null, "bench")) { emit(mapOf("type" to "bench", "error" to "the phone brain is busy")); return@launch }
            try {
                val r = lock.withLock { ensureLoaded(name) {}; Llama.bench() }
                lastUse = System.currentTimeMillis()
                if (r.has("error")) emit(mapOf("type" to "bench", "error" to r.getString("error")))
                else { lastSpeed = r.optDouble("tg"); emit(mapOf("type" to "bench", "read" to r.optDouble("pp"), "write" to r.optDouble("tg"))) }
            } catch (e: Throwable) {
                emit(mapOf("type" to "bench", "error" to (e.message ?: "speed test failed")))
            } finally { working.compareAndSet("bench", null) }
        }
    }
}

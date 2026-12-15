// Dec 6 2026: Claude's own door for a chat head (Settings, Connectors, Claude). The owner pastes his Anthropic key once and
// the Claude head chats like any brain: streamed words, tool calls, thinking shown in the bubble. Bob speaks to the
// Messages API (POST /v1/messages) directly, not through an OpenAI-style shim, so tools and thinking behave as Anthropic
// documents them. Same answer shape as rental.js chatOpenAI: { reply: { role, content, tool_calls }, usage }.
//
// History notes:
// - Thinking blocks are never sent back. Bob's turn note changes every turn, so his history is not append-only, and a
//   replayed thinking block would be refused as "bound to a different conversation". Without them the request is valid.
// - Every system message goes into the top-level system prompt, in order.
// - Tool results that follow each other go back as one user message, as the API asks.

export const ANTHROPIC_VERSION = '2023-06-01';
export const MAX_OUT = 64000; // streamed, so a long answer never times out
// Opus 5.5 and Sonnet 5.5: when a safety check declines, Anthropic's own fallback model answers instead of nothing.
const FALLBACK_MODELS = /^claude-(opus-5-5|sonnet-5-5|fable-5-2)/;

const parseJson = (s) => { try { return JSON.parse(s); } catch { return null; } };
export const effortFor = (think) => (think === false || think === 'low' ? 'low' : think === 'high' || think === 'xhigh' || think === 'extreme' ? 'high' : 'medium');

function imageBlock(b) {
  const media = b.startsWith('iVBOR') ? 'image/png' : b.startsWith('/9j') ? 'image/jpeg' : 'image/webp';
  return { type: 'image', source: { type: 'base64', media_type: media, data: b } };
}
const argsOf = (a) => (a && typeof a === 'object' ? a : parseJson(String(a || '')) || {});

// Bob's messages (as LlamaCpp.toOpenAI leaves them, or Bob's own) to { system, messages } for the Messages API.
export function toAnthropic(messages) {
  const system = [];
  const out = [];
  let n = 0;
  const pending = []; // tool call ids still waiting for a result, oldest first
  const push = (role, blocks) => {
    const last = out.at(-1);
    if (last && last.role === role) last.content.push(...blocks);
    else out.push({ role, content: blocks });
  };
  for (const m of messages || []) {
    if (!m) continue;
    if (m.role === 'system') { const t = String(m.content || '').trim(); if (t) system.push(t); continue; }
    if (m.role === 'assistant') {
      const blocks = [];
      const text = typeof m.content === 'string' ? m.content : '';
      if (text.trim()) blocks.push({ type: 'text', text });
      for (const c of m.tool_calls || []) {
        const id = typeof c.id === 'string' && /^[\w-]{1,64}$/.test(c.id) ? c.id : `toolu_bob${++n}`;
        pending.push({ id, name: c.function?.name });
        blocks.push({ type: 'tool_use', id, name: String(c.function?.name || 'tool'), input: argsOf(c.function?.arguments) });
      }
      if (blocks.length) push('assistant', blocks);
      continue;
    }
    if (m.role === 'tool') {
      let i = m.tool_call_id ? pending.findIndex((p) => p.id === m.tool_call_id) : -1;
      if (i < 0) i = pending.findIndex((p) => p.name === m.tool_name);
      if (i < 0) { push('user', [{ type: 'text', text: `(Result of ${m.tool_name || 'a tool'}): ${String(m.content ?? '')}` }]); continue; }
      const id = pending.splice(i, 1)[0].id;
      push('user', [{ type: 'tool_result', tool_use_id: id, content: String(m.content ?? '') || '(empty)' }]);
      continue;
    }
    // user (or anything else): words, and pictures as image blocks
    const blocks = [];
    const content = m.content;
    if (Array.isArray(content)) {
      for (const p of content) {
        if (p?.type === 'text' && p.text) blocks.push({ type: 'text', text: p.text });
        const url = p?.type === 'image_url' ? String(p.image_url?.url || '') : '';
        const mm = url.match(/^data:(image\/[\w+.-]+);base64,(.+)$/);
        if (mm) blocks.push({ type: 'image', source: { type: 'base64', media_type: mm[1], data: mm[2] } });
      }
    } else if (String(content || '').trim()) blocks.push({ type: 'text', text: String(content) });
    for (const b of m.images || []) blocks.push(imageBlock(b));
    if (blocks.length) push('user', blocks);
  }
  // Every tool call needs its result: a call left unanswered (a stopped step) gets a short note, so the request is valid.
  for (let i = 0; i < out.length; i++) {
    const uses = out[i].role === 'assistant' ? out[i].content.filter((b) => b.type === 'tool_use') : [];
    if (!uses.length) continue;
    const next = out[i + 1];
    const got = new Set((next?.role === 'user' ? next.content : []).filter((b) => b.type === 'tool_result').map((b) => b.tool_use_id));
    const missing = uses.filter((u) => !got.has(u.id)).map((u) => ({ type: 'tool_result', tool_use_id: u.id, content: '(no result: the step was stopped)' }));
    if (!missing.length) continue;
    if (next?.role === 'user') next.content.unshift(...missing);
    else out.splice(i + 1, 0, { role: 'user', content: missing });
  }
  // Tool results must come first in their user message.
  for (const msg of out) if (msg.role === 'user') msg.content.sort((a, b) => (b.type === 'tool_result') - (a.type === 'tool_result'));
  if (!out.length || out[0].role !== 'user') out.unshift({ role: 'user', content: [{ type: 'text', text: '(start)' }] });
  return { system: system.join('\n\n'), messages: out };
}

export const toolsFor = (tools) => (tools || []).filter((t) => t?.function?.name).map((t) => ({
  name: t.function.name, description: String(t.function.description || ''), input_schema: t.function.parameters && typeof t.function.parameters === 'object' ? t.function.parameters : { type: 'object', properties: {} }
}));

export function requestBody({ model, messages, tools, think }) {
  const { system, messages: msgs } = toAnthropic(messages);
  const body = { model, max_tokens: MAX_OUT, stream: true, messages: msgs, thinking: { type: 'adaptive', display: 'summarized' }, output_config: { effort: effortFor(think) } };
  if (system) body.system = system;
  const t = toolsFor(tools);
  if (t.length) body.tools = t;
  if (FALLBACK_MODELS.test(model)) body.fallbacks = 'default';
  return body;
}

export async function chatAnthropic({ url = 'https://api.anthropic.com/v1', key, model, messages, tools, signal, onToken, onThink, think, fetchImpl = fetch, log = () => {}, scrub = (s) => s }) {
  const body = requestBody({ model, messages, tools, think });
  const headers = { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': ANTHROPIC_VERSION };
  if (body.fallbacks) headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
  let res;
  try { res = await fetchImpl(`${url.replace(/\/$/, '')}/messages`, { method: 'POST', headers, body: JSON.stringify(body), signal }); }
  catch (e) { throw new Error(`couldn't reach Claude (${scrub(e.message)})`); }
  if (!res.ok) {
    const text = scrub((await res.text().catch(() => '')).slice(0, 300));
    const e = new Error(res.status === 401 ? 'Claude didn\'t accept the key. Paste a new one in Settings, Connectors, Claude.' : `Claude answered ${res.status}: ${text}`);
    e.status = res.status;
    throw e;
  }
  let content = '', stop = '', buf = '';
  const usage = { in: 0, out: 0, usd: null };
  const blocks = []; // index -> { type, id, name, json }
  const decoder = new TextDecoder();
  for await (const chunk of res.body) {
    buf += decoder.decode(chunk, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith('data:')) continue;
      const ev = parseJson(line.slice(5).trim());
      if (!ev) continue;
      if (ev.type === 'error') throw new Error('Claude said: ' + scrub(ev.error?.message || 'an error'));
      if (ev.type === 'message_start') { const u = ev.message?.usage || {}; usage.in = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0); usage.out = u.output_tokens || 0; }
      if (ev.type === 'content_block_start') { const b = ev.content_block || {}; blocks[ev.index] = { type: b.type, id: b.id, name: b.name, json: '' }; }
      if (ev.type === 'content_block_delta') {
        const d = ev.delta || {};
        if (d.type === 'text_delta' && d.text) { content += d.text; onToken && onToken(d.text); }
        else if (d.type === 'thinking_delta' && d.thinking) onThink && onThink(d.thinking);
        else if (d.type === 'input_json_delta' && blocks[ev.index]) blocks[ev.index].json += d.partial_json || '';
      }
      if (ev.type === 'message_delta') { if (ev.delta?.stop_reason) stop = ev.delta.stop_reason; if (ev.usage?.output_tokens != null) usage.out = ev.usage.output_tokens; }
    }
  }
  if (stop === 'refusal' && !content.trim()) throw new Error('Claude declined to answer this one.');
  const tool_calls = blocks.filter((b) => b && b.type === 'tool_use').map((b) => ({ id: b.id, function: { name: b.name, arguments: parseJson(b.json || '{}') || {} } }));
  log('rent', `Claude reply: ${usage.in} words in, ${usage.out} out${stop ? ` (${stop})` : ''}`);
  return { reply: { role: 'assistant', content, tool_calls: tool_calls.length ? tool_calls : undefined }, usage };
}

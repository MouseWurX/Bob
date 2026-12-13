// Dec 6 2026 (the owner: "I got the chat head to work but I can't add the API"; card answered: one monthly limit, no
// cards). Chat heads for Claude, OpenAI and Gemini that just work on your own key:
// - Settings, Connectors, <company>: paste the key once (saved locked, cloud.js saveCloudKey), turn the chat head on.
// - Click the head: its own chat opens (session head-<id>). Everything typed there is answered by that company's
//   model with your key; Bob's tools still run here, as with any rented brain.
// - One guard: a monthly limit per key, in dollars, beside the key (starts at $20). No Hire cards, no other limits.
//   Bob stops and says so when the month's limit is reached. Rented machines keep their own limits and cards.
// The model is the one picked beside the key (cfg.cloudHelpers[cloud].model), the same setting the Cloud helper uses,
// except for a head with its own fixed model (below).
//
// Dec 10 2026 (the owner: "add Gemini with three chat heads named Neon, Carbon and Hydrogen"): Google's Gemini 4 models
// are called Carbon (strongest reasoning), Neon (frontier, faster) and Hydrogen (fast and cheap, everyday coding). Each
// is a head of its own (head-neon, head-carbon, head-hydrogen) on the one Gemini key, each always on its own model. The
// three share the Gemini key's one monthly limit (limit: 'gemini'). The old single Gemini head stays only so a chat
// that was already open with it still answers; it isn't shown any more.
import { CLOUD_PROVIDERS } from './cloud.js';

// $ per million words in / out, list prices (Dec 2026). A model not listed here is counted at UNKNOWN, on the high side.
export const PRICES = {
  'claude-opus-5-5': [4, 20], 'claude-sonnet-5-5': [2, 10], 'claude-haiku-5-5': [0.1, 0.5],
  'gemini-4-carbon': [4, 20, 0.2], 'gemini-4-neon': [3, 15, 0.15], 'gemini-4-hydrogen': [1.5, 7.5, 0.075], // ai.google.dev pricing, Dec 9 2026 (paid tier); third: cached words in (Dec 10, implicit caching, 95% off)
  'gpt-6.2-astra': [8, 40], 'gpt-6.2-sol': [2, 10], 'gpt-6-luna': [0.1, 0.5] // OpenAI pricing page, Dec 5 2026
};
export const UNKNOWN = [5, 25];

// Dec 10 2026 (the owner: "yes" to caching for heads): Gemini 4 caches the start of a request by itself (implicit
// caching only, 95% off, from 4,096 words), but only while that start stays word for word the same. Bob's usual
// instructions carry the time, recalled bits and how-tos, which change every message, so nothing after them matched.
// A head gets the steady instructions first, then the chat as it was, and this message's note (time, recall, how-to)
// goes in front of the latest message only, in the copy that is sent. Nothing is cut: the whole chat still goes.
export function headMessages(steadySys, histIn, note) {
  // Dec 10 2026: Google folds every system message, wherever it sits, into Gemini's instructions at the very top. Bob's
  // notes along the way (the on-track note changes every step) then changed the top each step, and Google's cache missed
  // on all of it (Neon: 140,000 words at full price per step). Bob's notes go in the chat as his own bracketed lines.
  const hist = histIn.map((m) => (m?.role === 'system' ? { role: 'user', content: `[Bob's note: ${String(m.content ?? '')}]` } : m));
  const at = hist.findLastIndex((m) => m.role === 'user' && !String(m.content ?? '').startsWith("[Bob's note: "));
  if (!note || at < 0) return [steadySys, ...hist, ...(note ? [{ role: 'user', content: note }] : [])];
  const m = hist[at];
  const tag = `[${note}]\n\n`;
  const content = Array.isArray(m.content) ? [{ type: 'text', text: tag }, ...m.content] : tag + String(m.content ?? '');
  return [steadySys, ...hist.slice(0, at), { ...m, content }, ...hist.slice(at + 1)];
}
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 10000;

const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai';
// head id -> its door. cloud: the Cloud helper whose key it uses. company: its Settings section (public/agent-companies.js).
// fixed: always this model, whatever is picked beside the key. limit: whose monthly limit it counts against (default: its own).
// hidden: not shown as a head (kept for a chat that was already open).
export const HEADS = {
  claude: { name: 'Claude', company: 'claude', cloud: 'anthropic', anthropic: true, baseUrl: 'https://api.anthropic.com/v1', model: 'claude-opus-5-5' },
  openai: { name: 'OpenAI', company: 'openai', cloud: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-6.2-sol' },
  gemini: { name: 'Gemini', company: 'gemini', cloud: 'gemini', google: true, baseUrl: GEMINI_URL, model: 'gemini-4-neon', hidden: true },
  carbon: { name: 'Carbon', company: 'gemini', cloud: 'gemini', google: true, baseUrl: GEMINI_URL, model: 'gemini-4-carbon', fixed: true, limit: 'gemini', what: 'Gemini 4 Carbon: Google\'s strongest, for the hardest coding and reasoning. $4 in / $20 out per million words.', hue: 30, sat: 20 },
  neon: { name: 'Neon', company: 'gemini', cloud: 'gemini', google: true, baseUrl: GEMINI_URL, model: 'gemini-4-neon', fixed: true, limit: 'gemini', what: 'Gemini 4 Neon: nearly as strong, and quicker. $3 in / $15 out per million words.', hue: 315, sat: 85 },
  hydrogen: { name: 'Hydrogen', company: 'gemini', cloud: 'gemini', google: true, baseUrl: GEMINI_URL, model: 'gemini-4-hydrogen', fixed: true, limit: 'gemini', what: 'Gemini 4 Hydrogen: fast and cheap, for everyday coding and quick jobs. $1.50 in / $7.50 out per million words.', hue: 190, sat: 80 }
};
export const HEAD_IDS = Object.keys(HEADS);
// The heads one company shows, in order. Gemini: Carbon, Neon, Hydrogen.
export const headsOf = (company) => HEAD_IDS.filter((id) => HEADS[id].company === company && !HEADS[id].hidden);
export const headSession = (id) => `head-${id}`;
// Dec 10: a Try-from-here copy (head-neon-chat-<time>) is that head's chat too.
export function headOfSession(sessionId) { const m = /^head-([a-z]+)(?:-chat-\d+)?$/.exec(String(sessionId || '')); return m && HEADS[m[1]] ? m[1] : ''; }
// Whose monthly limit a head counts against, and every head counted under that limit.
export const limitOf = (id) => HEADS[id]?.limit || id;
export const headsUnder = (limitId) => HEAD_IDS.filter((id) => limitOf(id) === limitId);

export const keyNameOf = (id) => CLOUD_PROVIDERS.find((p) => p.id === HEADS[id]?.cloud)?.apiKeyEnv || '';
export function headModel(cfg, id) { const h = HEADS[id]; if (h?.fixed) return h.model; return String(cfg?.cloudHelpers?.[h?.cloud]?.model || '').trim() || h?.model || ''; }
export function headLimit(cfg, id) {
  const v = cfg?.headLimits?.[limitOf(id)];
  const n = Number(v);
  return v === undefined || v === null || v === '' || !Number.isFinite(n) || n < 0 ? DEFAULT_LIMIT : Math.min(MAX_LIMIT, Math.round(n * 100) / 100);
}
export function cleanHeadLimits(v) {
  const out = {};
  if (v && typeof v === 'object' && !Array.isArray(v)) for (const id of HEAD_IDS) if (id === limitOf(id) && id in v) { const n = Number(v[id]); if (Number.isFinite(n) && n >= 0) out[id] = Math.min(MAX_LIMIT, Math.round(n * 100) / 100); }
  return out;
}

// What the brain runs on for a head chat: looks like a rental (so the ledger, the chat notes and the fallback all work).
export function headRental(cfg, id) {
  const h = HEADS[id];
  if (!h) return null;
  const model = headModel(cfg, id);
  const [inPerM, outPerM, cachedPerM] = PRICES[model] || UNKNOWN;
  return { id: `head${id}`, head: id, service: h.cloud, name: h.name, model, inPerM, outPerM, ...(cachedPerM != null ? { cachedPerM } : {}), keyEnv: keyNameOf(id) };
}

// Spent this month under one head's limit (from the rentals ledger rows its heads wrote).
export function headSpent(rows, id, now = Date.now()) {
  const d = new Date(now);
  const from = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  const mine = new Set(headsUnder(limitOf(id)).map((x) => `head${x}`));
  return [].concat(rows || []).filter((r) => r && mine.has(r.rental) && r.at >= from).reduce((n, r) => n + (Number(r.usd) || 0), 0);
}

// Can this head answer now? A plain line says why not.
export function headReady(cfg, id, { env = {}, spent = 0 } = {}) {
  const h = HEADS[id];
  if (!h) return { ok: false, why: 'Unknown chat head.' };
  const where = HEADS[h.company]?.name || h.name;
  if (!env[keyNameOf(id)]) return { ok: false, why: `No ${where} key yet. Paste it in Settings, Connectors, ${where}.` };
  const limit = headLimit(cfg, id);
  if (spent >= limit) return { ok: false, why: `${where} reached this month's limit ($${limit.toFixed(2)}). Raise it in Settings, Connectors, ${where}, or wait for the 1st.` };
  return { ok: true };
}

// One turn on the head's model. chatOpenAI / chatAnthropic are passed in (rental.js / anthropic-chat.js).
// Dec 10 2026 (the owner: "almost every message from gemini is reporting to me as html script"): Hydrogen handed the
// coding to ask_specialist, which runs this computer's own brain, and passed back its raw tool-call text. In a head's
// own chat the head does the work itself with Bob's tools: nothing that hands the job to another brain is offered.
export const NOT_FOR_HEADS = new Set(['ask_specialist', 'work_on_repo', 'ask_together', 'hire_brain', 'ask_cloud', 'pack_job']);
export const headTools = (tools) => [].concat(tools || []).filter((t) => !NOT_FOR_HEADS.has(t?.function?.name));
// A call to a hand-off tool the head remembered from earlier in the chat is dropped, so it never runs.
function keepOwnWork(r) {
  const calls = r?.reply?.tool_calls;
  if (!calls?.length) return r;
  const kept = calls.filter((c) => !NOT_FOR_HEADS.has(c?.function?.name));
  if (kept.length === calls.length) return r;
  return { ...r, reply: { ...r.reply, tool_calls: kept.length ? kept : undefined, content: r.reply.content || (kept.length ? '' : 'I do this one myself here, with Bob\'s tools, rather than hand it to another brain.') } };
}
export async function headTurn(rental, { key, messages, tools, signal, onToken, onThink, think, fetchImpl, log, chatOpenAI, chatAnthropic, scrub }) {
  const h = HEADS[rental.head];
  tools = headTools(tools);
  if (h.anthropic) return keepOwnWork(await chatAnthropic({ url: h.baseUrl, key, model: rental.model, messages, tools, signal, onToken, onThink, think, fetchImpl, log, scrub }));
  // Dec 10 2026: Gemini refuses a request whose last message is the model's own ("Requests ending with a model turn are
  // not supported"), which Bob's "one more go" check sends. A short user line after it makes the request valid.
  const last = [].concat(messages || []).filter((m) => m && m.role !== 'system').at(-1);
  if (last?.role === 'assistant') messages = [...messages, { role: 'user', content: '(Carry on: finish what was asked, or say plainly what you could not do.)' }];
  return keepOwnWork(await chatOpenAI({ url: h.baseUrl, key, model: rental.model, messages, tools, signal, onToken, onThink, think, google: Boolean(h.google), fetchImpl, log }));
}

// For Settings and the head itself: key saved?, model, limit, spent.
export function headsView(cfg, { env = {}, rows = [] } = {}) {
  return HEAD_IDS.map((id) => ({ id, name: HEADS[id].name, company: HEADS[id].company, limitId: limitOf(id), hidden: HEADS[id].hidden === true, fixed: HEADS[id].fixed === true, what: HEADS[id].what || '', keyFound: Boolean(env[keyNameOf(id)]), model: headModel(cfg, id), limit: headLimit(cfg, id), spent: Math.round(headSpent(rows, id) * 100) / 100, chat: headSession(id), on: cfg?.chatHeads?.[id] === true }));
}

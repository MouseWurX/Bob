// Dec 6 2026 (the owner: "I got the chat head to work but I can't add the API"; card answered: one monthly limit, no
// cards). Chat heads for Claude, OpenAI and Gemini that just work on your own key:
// - Settings, Connectors, <company>: paste the key once (saved locked, cloud.js saveCloudKey), turn the chat head on.
// - Click the head: its own chat opens (session head-<company>). Everything typed there is answered by that company's
//   model with your key; Bob's tools still run here, as with any rented brain.
// - One guard: a monthly limit per company, in dollars, beside the key (starts at $20). No Hire cards, no other limits.
//   Bob stops and says so when the month's limit is reached. Rented machines keep their own limits and cards.
// The model is the one picked beside the key (cfg.cloudHelpers[cloud].model), the same setting the Cloud helper uses.
import { CLOUD_PROVIDERS } from './cloud.js';

// $ per million words in / out, list prices (Dec 2026). A model not listed here is counted at UNKNOWN, on the high side.
export const PRICES = {
  'claude-opus-5-5': [4, 20], 'claude-sonnet-5-5': [2, 10], 'claude-haiku-5-5': [0.1, 0.5],
  'gemini-4-neon': [3, 15],
  'gpt-6.2-astra': [8, 40], 'gpt-6.2-sol': [2, 10], 'gpt-6-luna': [0.1, 0.5] // OpenAI pricing page, Dec 5 2026
};
export const UNKNOWN = [5, 25];
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 10000;

// company id -> its door. cloud: the Cloud helper whose key and model it shares.
export const HEADS = {
  claude: { name: 'Claude', cloud: 'anthropic', anthropic: true, baseUrl: 'https://api.anthropic.com/v1', model: 'claude-opus-5-5' },
  openai: { name: 'OpenAI', cloud: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-6.2-sol' },
  gemini: { name: 'Gemini', cloud: 'gemini', google: true, baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-4-neon' }
};
export const HEAD_IDS = Object.keys(HEADS);
export const headSession = (id) => `head-${id}`;
export function headOfSession(sessionId) { const m = /^head-([a-z]+)$/.exec(String(sessionId || '')); return m && HEADS[m[1]] ? m[1] : ''; }

export const keyNameOf = (id) => CLOUD_PROVIDERS.find((p) => p.id === HEADS[id]?.cloud)?.apiKeyEnv || '';
export function headModel(cfg, id) { const h = HEADS[id]; return String(cfg?.cloudHelpers?.[h?.cloud]?.model || '').trim() || h?.model || ''; }
export function headLimit(cfg, id) {
  const v = cfg?.headLimits?.[id];
  const n = Number(v);
  return v === undefined || v === null || v === '' || !Number.isFinite(n) || n < 0 ? DEFAULT_LIMIT : Math.min(MAX_LIMIT, Math.round(n * 100) / 100);
}
export function cleanHeadLimits(v) {
  const out = {};
  if (v && typeof v === 'object' && !Array.isArray(v)) for (const id of HEAD_IDS) if (id in v) { const n = Number(v[id]); if (Number.isFinite(n) && n >= 0) out[id] = Math.min(MAX_LIMIT, Math.round(n * 100) / 100); }
  return out;
}

// What the brain runs on for a head chat: looks like a rental (so the ledger, the chat notes and the fallback all work).
export function headRental(cfg, id) {
  const h = HEADS[id];
  if (!h) return null;
  const model = headModel(cfg, id);
  const [inPerM, outPerM] = PRICES[model] || UNKNOWN;
  return { id: `head${id}`, head: id, service: h.cloud, name: h.name, model, inPerM, outPerM, keyEnv: keyNameOf(id) };
}

// Spent this month on one head (from the rentals ledger rows it wrote).
export function headSpent(rows, id, now = Date.now()) {
  const d = new Date(now);
  const from = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  return [].concat(rows || []).filter((r) => r && r.rental === `head${id}` && r.at >= from).reduce((n, r) => n + (Number(r.usd) || 0), 0);
}

// Can this head answer now? A plain line says why not.
export function headReady(cfg, id, { env = {}, spent = 0 } = {}) {
  const h = HEADS[id];
  if (!h) return { ok: false, why: 'Unknown chat head.' };
  if (!env[keyNameOf(id)]) return { ok: false, why: `No ${h.name} key yet. Paste it in Settings, Connectors, ${h.name}.` };
  const limit = headLimit(cfg, id);
  if (spent >= limit) return { ok: false, why: `${h.name} reached this month's limit ($${limit.toFixed(2)}). Raise it in Settings, Connectors, ${h.name}, or wait for the 1st.` };
  return { ok: true };
}

// One turn on the head's model. chatOpenAI / chatAnthropic are passed in (rental.js / anthropic-chat.js).
export async function headTurn(rental, { key, messages, tools, signal, onToken, onThink, think, fetchImpl, log, chatOpenAI, chatAnthropic, scrub }) {
  const h = HEADS[rental.head];
  if (h.anthropic) return chatAnthropic({ url: h.baseUrl, key, model: rental.model, messages, tools, signal, onToken, onThink, think, fetchImpl, log, scrub });
  return chatOpenAI({ url: h.baseUrl, key, model: rental.model, messages, tools, signal, onToken, onThink, think, google: Boolean(h.google), fetchImpl, log });
}

// For Settings and the head itself: key saved?, model, limit, spent.
export function headsView(cfg, { env = {}, rows = [] } = {}) {
  return HEAD_IDS.map((id) => ({ id, name: HEADS[id].name, keyFound: Boolean(env[keyNameOf(id)]), model: headModel(cfg, id), limit: headLimit(cfg, id), spent: Math.round(headSpent(rows, id) * 100) / 100, chat: headSession(id), on: cfg?.chatHeads?.[id] === true }));
}

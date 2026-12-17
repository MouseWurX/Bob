// A reviewer on another computer (Dec 17 2026; the owner, about Inkling on his laptop: "that would be a good parallel
// reviewer"). Any brain behind an OpenAI-style door (llama-server, LM Studio, another Bob's /v1 door) can do Bob's
// reviews: the High and Max review turns, the plan checks and the moot's checks. The thinking happens there; the file
// reading still runs here, so the reviewer sees the same files. The main brain stays loaded here, so nothing swaps.
// If it can't be reached or comes back empty, Bob says so and checks the work himself, as before.
// No reply size is sent: the owner's rule is no caps on thinking or answers.
// rental.js is loaded only when a review runs, so Settings (config.js) can use cleanReviewServer without a loop.

const URL_RE = /^https?:\/\/[^\s/?#]+(\/[^\s?#]*)?$/i;

// What Settings keeps: { url, model, name }, or null (no reviewer on another computer).
export function cleanReviewServer(x) {
  if (!x || typeof x !== 'object') return null;
  let url = String(x.url || '').trim().replace(/\/+$/, '');
  if (!url) return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(url) && !/^https?:\/\//i.test(url)) return null; // ftp:// and the like
  if (!/^https?:\/\//i.test(url)) url = `http://${url}`;
  if (!URL_RE.test(url)) return null;
  if (!/\/v\d+$/.test(url)) url += '/v1'; // llama-server and most others answer on /v1/chat/completions
  const tidy = (s, n) => String(s || '').replace(/[\u0000-\u001f<>{}"`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
  return { url, model: tidy(x.model, 120), name: tidy(x.name, 40) || 'my review computer' };
}

// The reviewer for this job, or null. Side jobs and guests keep their own checks.
export function reviewServerFor(cfg, job) {
  const s = cleanReviewServer(cfg?.reviewServer);
  if (!s || job?.side || job?.guest) return null;
  return { server: true, name: s.name, brain: s.model || 'its brain', url: s.url, model: s.model };
}

export const serverCheckingLine = (copy, s) => `🛰 ${copy} checks it on ${s.name}${s.model ? ` (${s.model})` : ''}. If it can't, I check it here.`;

// One step of the review on the other computer. Same reply shape as the engine's. Throws when it can't, so the
// caller checks the work here instead.
export async function serverCheck(s, { messages, tools, signal, onToken, onThink, chat = null, log = () => {} }) {
  const talk = chat || (await import('./rental.js')).chatOpenAI;
  const { reply } = await talk({ url: s.url, key: '', model: s.model || 'reviewer', messages, tools, signal, onToken, onThink, maxTokens: null, log });
  if (!String(reply?.content || '').trim() && !(reply?.tool_calls || []).length) throw new Error('it came back empty');
  return reply;
}

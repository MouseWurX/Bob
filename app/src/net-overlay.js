// Bob-Net icons (the owner, Nov 13 2026: "think of it like a discord overlay"). Off unless you turn it on:
// Settings, Bob-Net, "Bob-Net icons" (cfg.netOverlay).
//
// A column of small round icons under Bob's cube (a row under the top bar on a phone). An icon is there only while
// what it stands for is there:
//   - another of your Bobs, while he's paired and answering on Bob-Net right now. His icon is a little porthole like
//     Bob's own, in a colour of his own, and its cube follows his state over there (no brain, loading, thinking,
//     replying, ready), read from him every few seconds while the icons show (GET /api/bob-net/cube, signed in);
//   - a coding agent you added (Settings, Connectors), with a moving sign in its app's colours.
// Click a Bob: his chat opens here in guest mode, and what you type goes to him (a "chat" job over Bob-Net, like the
// whole jobs in share-jobs.js) and never runs on this computer. Over there he has thinking, plus web search when it's on
// here: no files, folders, programs, Hands, reminders or memory on either computer. The chat isn't saved (a guest chat,
// guest-chat.js) and it stays in Bob's working memory while he's open, so you can go back and forth.
// Click an agent: its own page opens (Now running, Coding agents). Something new in one of those chats while you're
// elsewhere: a word bubble on its icon (public/net-overlay.js).
//
// Display and routing only: nothing here is added to what a brain is sent, except the one-line note a chat job carries
// to the Bob doing it (share-jobs.js guestNote), and only on that job.
import crypto from 'node:crypto';
import { COMPANIES, COMPANY_IDS, cleanChatHeads } from '../public/agent-companies.js';
import { HEADS, keyNameOf, headSession, headsOf } from './head-chat.js'; // Dec 6 2026 chat heads on your own key

export const overlayOn = (cfg) => cfg?.netOverlay === true;
export const NET_PREFIX = 'guest-net-';
export const CUBE_EVERY_MS = 2000; // how often the window asks; each Bob is asked at most this often
export const CUBE_WAIT_MS = 1500; // a Bob slower than this keeps his last state for now
// lending: his graphics card holds part of another Bob's brain. helping: that brain is writing right now (Nov 14).
export const MOODS = ['none', 'loading', 'thinking', 'replying', 'ready', 'lending', 'helping'];

// A short, steady name for a Bob's chat, from his address (never shown; it only has to match).
export const slugOf = (address) => crypto.createHash('sha256').update(String(address || '')).digest('hex').slice(0, 12);
export const chatIdFor = (address) => `${NET_PREFIX}${slugOf(address)}`;
export const isNetChat = (id) => typeof id === 'string' && /^guest-net-[0-9a-f]{12}$/.test(id);

// Which of your Bobs a chat goes to, or null (an ordinary chat). Only a Bob still on your list.
export function netChatTarget(bobs, sessionId) {
  if (!isNetChat(sessionId)) return null;
  return [].concat(bobs || []).find((b) => chatIdFor(b.address) === sessionId) || null;
}

// A colour of his own for each Bob, from his name: the same on every start. Kept away from teal (Bob's own light).
export function hueFor(name) {
  const h = crypto.createHash('sha256').update(String(name || '').toLowerCase()).digest();
  const hue = (h[0] * 256 + h[1]) % 300; // 0..299, then skip 160..200 (teal)
  return hue >= 160 ? hue + 40 : hue;
}

// Each coding agent's cube: its app's colours and a sign of our own that nods to it (never its logo).
export const AGENT_LOOKS = {
  claude: { hue: 15, sat: 63, sign: 'spark' },
  codex: { mono: true, sign: 'knot' },
  gemini: { hue: 222, sat: 85, sign: 'star' },
  qwen: { hue: 258, sat: 75, sign: 'ring' },
  opencode: { mono: true, sign: 'brackets' },
  custom: { mono: true, sign: 'brackets' }
};
export const agentLook = (kind) => AGENT_LOOKS[kind] || AGENT_LOOKS.custom;

// 1.5.228 Agents: one Settings section per company (public/agent-companies.js); turning its chat head on there
// (cfg.chatHeads[id], off unless turned on) puts its cube under Bob's, showing what its coding agents are doing.
export { COMPANIES, COMPANY_IDS, cleanChatHeads };
export const companyOf = (kind) => COMPANIES.find((c) => c.kind === kind) || null;
// The most pressing state among one company's agents: needs you, then working, failed, done, then ready.
const STATE_ORDER = ['needs-you', 'working', 'failed', 'done', 'stopped', 'idle'];
// Dec 6 2026 (head-chat.js): with that company's key saved, its head opens its own chat (chat: head-<id>).
export function companyHeads(cfg, agents, env = {}) {
  const on = cleanChatHeads(cfg?.chatHeads);
  const list = [].concat(agents?.agents || []);
  // Dec 6 (the owner: "the chat head should just show when you turn Claude on"): no separate switch. A company's head
  // shows while its chat is on (its helper ticked, with its key) or it has coding agents set up.
  const live = (c) => on[c.id] || (c.cloud && cfg?.cloudHelpers?.[c.cloud]?.enabled === true && HEADS[c.id] && env[keyNameOf(c.id)]) || list.some((a) => a.kind === c.kind);
  return COMPANIES.filter(live).flatMap((c) => {
    const mine = list.filter((a) => a.kind === c.kind);
    const state = STATE_ORDER.find((st) => mine.some((a) => a.state === st)) || 'idle';
    const top = mine.find((a) => a.state === state);
    const keyed = Boolean(HEADS[c.id] && env[keyNameOf(c.id)]);
    const one = { id: c.id, name: c.name, kind: c.kind, look: agentLook(c.kind), state, ...(keyed ? { chat: headSession(c.id) } : {}), agents: mine.length, needsYou: mine.filter((a) => a.state === 'needs-you').length, last: top ? clean([].concat(top.log || []).filter((l) => !/^[—!]/.test(l)).at(-1) || '', 160) : '' };
    // Dec 10 2026: a company with several heads of its own (Gemini: Carbon, Neon, Hydrogen) shows each, once its key is
    // saved; each opens its own chat on its own model. Its coding agents stay on the first.
    const several = headsOf(c.id);
    if (!keyed || several.length < 2) return [one];
    return several.map((id, i) => ({ ...one, id, name: HEADS[id].name, look: { ...agentLook(c.kind), hue: HEADS[id].hue ?? agentLook(c.kind).hue, sat: HEADS[id].sat ?? agentLook(c.kind).sat }, chat: headSession(id), ...(i ? { state: 'idle', agents: 0, needsYou: 0, last: '' } : {}) }));
  });
}

// This Bob's own cube, in one word, for another Bob's icon. state: brain.state.state; loaded: how many brains are in
// memory; tokenAt: when his last word streamed out.
export function cubeMood({ state = 'idle', loaded = 0, tokenAt = 0, lending = false, now = Date.now() } = {}) {
  if (state === 'waking' || state === 'loading') return 'loading';
  if (state === 'thinking') return now - tokenAt < 2000 ? 'replying' : 'thinking';
  if (state === 'busy' || state === 'painting') return 'replying';
  if (lending) return 'lending'; // his card runs part of another Bob's brain, even with no brain of his own
  if (!loaded) return 'none';
  return 'ready';
}

// How many Bobs lend him a graphics card right now (his cube shows a gap for each, at most 4).
export const cleanGaps = (n) => Math.max(0, Math.min(4, Math.floor(Number(n) || 0)));

// Reads each Bob's cube, at most every CUBE_EVERY_MS each, all at once; a Bob slow to answer keeps his last mood.
export function cubeReader({ now = Date.now } = {}) {
  const last = new Map(); // address -> { mood, gaps, at, pending }
  const said = (s) => (s.gaps ? { mood: s.mood, gaps: s.gaps } : s.mood);
  return async function read(lenders, bob) {
    const s = last.get(bob.address) || { mood: 'ready', gaps: 0, at: 0 };
    if (now() - s.at < CUBE_EVERY_MS - 200) return said(s);
    if (!s.pending) {
      s.pending = lenders.call(bob, '/api/bob-net/cube', { timeout: CUBE_WAIT_MS })
        .then(async (r) => { const j = r.ok ? await r.json().catch(() => ({})) : {}; if (MOODS.includes(j.mood)) s.mood = j.mood; s.gaps = cleanGaps(j.gaps); })
        .catch(() => {}).finally(() => { s.at = now(); s.pending = null; });
      last.set(bob.address, s);
    }
    await Promise.race([s.pending, new Promise((r) => setTimeout(r, CUBE_WAIT_MS))]);
    return said(s);
  };
}

const clean = (s, n = 40) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);

// What the icons show. bobs: your other Bobs (lenders.bobs()); seen(bob): his remembered hello; mood(bob): his cube.
// agents: the coding agents' view (only while "Run coding agents" is on).
// rooms (1.5.228): the chat bots that are on, [{ id, name, waiting, chat? }]: Discord opens its group chat, Telegram (chat:
// 'telegram') your own Telegram chat.
// lentToMe(bob): his card holds part of the brain I'm running; busyHere: that brain is working now. Both are known here,
// so his icon shows it even when he's an older Bob who can't say "lending" himself.
export async function overlayView(cfg, { bobs = [], seen = () => null, mood = async () => 'ready', agents = null, rooms = [], lentToMe = () => false, busyHere = false, env = {} } = {}) {
  // 1.5.228 chat heads: a chat bot you turned on (Discord, Telegram) shows its own head under Bob's cube, whether or
  // not Bob-Net icons is on. The owner, Nov 14: "they would only appear if you have them activated".
  const heads = [].concat(rooms || []).filter((r) => r && /^[a-z]{2,20}$/.test(String(r.id))).map((r) => ({ id: String(r.id), name: clean(r.name) || 'Group chat', waiting: Math.max(0, Number(r.waiting) || 0), ...(r.chat ? { chat: clean(r.chat, 40) } : {}) }));
  const companies = companyHeads(cfg, agents, env);
  if (!overlayOn(cfg)) return { on: false, bobs: [], agents: [], rooms: heads, companies };
  const headed = new Set(companies.map((c) => c.kind)); // an agent whose company has its own head shows there, not twice
  const up = bobs.filter((b) => seen(b)?.up === true); // only while he's on Bob-Net right now
  const moods = await Promise.all(up.map((b) => mood(b).catch(() => 'ready')));
  return {
    on: true,
    bobs: up.map((b, i) => {
      const s = seen(b) || {};
      const m = typeof moods[i] === 'object' && moods[i] ? moods[i] : { mood: moods[i] }; // a mood, or { mood, gaps }
      const lent = lentToMe(b) === true && ['none', 'ready', 'lending'].includes(m.mood);
      return { name: clean(b.name) || 'Another Bob', chat: chatIdFor(b.address), hue: hueFor(b.name), mood: lent ? (busyHere ? 'helping' : 'lending') : m.mood, gaps: cleanGaps(m.gaps), device: clean(s.device, 20), brain: clean(s.brain, 60), canChat: (s.jobs || []).includes('chat') && !s.jobsBusy };
    }),
    rooms: heads,
    companies,
    agents: agents?.on ? [].concat(agents.agents || []).filter((a) => !headed.has(a.kind)).map((a) => ({ id: String(a.id), name: clean(a.name), kind: String(a.kind || 'custom'), look: agentLook(a.kind), state: String(a.state || 'idle'), last: clean([].concat(a.log || []).filter((l) => !/^[—!]/.test(l)).at(-1) || '', 160) })) : []
  };
}

// A chat to a Bob who couldn't take it: say so in that chat, and never run it here.
export function failNetChat(brain, job, name, why = 'isn\'t taking chats right now') {
  const text = `${name} ${why}. On ${name}: Settings, Bob-Net, Accept jobs, and he needs this version of Bob too.`;
  Object.assign(job, { state: 'failed', away: undefined, error: `${name} ${why}`.slice(0, 200), doneAt: Date.now() });
  try { const msgs = brain.session(job.sessionId); msgs.push({ role: 'user', content: job.text, at: job.at || Date.now() }); msgs.push({ role: 'assistant', content: `*(${text})*`, at: Date.now() }); } catch {}
  brain.saveQueue();
  brain.broadcast({ type: 'error', text, turnId: job.id, sessionId: job.sessionId });
  brain.broadcast({ type: 'done', turnId: job.id, sessionId: job.sessionId });
}

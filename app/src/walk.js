// Dec 10 2026 Wizard card (the owner: "have bob generate a wizard that we could click through in the chat that would
// perform the action he wouldn't be able to do on his own"; shape from Matt Pocock's wizard skill, MIT,
// github.com/mattpocock/skills). Bob writes the steps only a person can do (a sign-in, a key from a website, a BIOS or
// admin setting); the chat shows them one at a time with Open, a box for a value, Back, Done and Stop.
// Keys never reach the brain: a step with `secret` saves what's pasted straight into the locked store (secret-box.js)
// under that name, and Bob only hears that it was saved. On by default (the owner's rule).
import { KEY_NAME } from './secret-box.js';

export const WALK_MAX_STEPS = 12;
export const WALK_TIMEOUT_MS = 60 * 60 * 1000; // getting a key from a website can take a while
const line = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const okUrl = (u) => { try { const x = new URL(String(u || '')); return /^(https?|ms-settings):$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };

// What the brain sent, made safe for the card. Throws when there's nothing to show.
export function cleanWalk({ title, steps } = {}) {
  const list = [].concat(steps || []).slice(0, WALK_MAX_STEPS).map((s, i) => {
    if (typeof s === 'string') s = { do: s };
    const secret = String(s?.secret || '').trim().toUpperCase();
    return {
      n: i + 1,
      title: line(s?.title, 80) || `Step ${i + 1}`,
      do: String(s?.do ?? s?.text ?? '').trim().slice(0, 1200),
      url: okUrl(s?.url),
      ask: line(s?.ask, 120),
      secret: KEY_NAME.test(secret) ? secret : '',
      final: s?.final === true,
      // Dec 10 2026 (the owner): a command they can run from the card with one press, or copy.
      run: String(s?.run ?? '').trim().slice(0, 4000),
      cwd: line(s?.cwd, 400)
    };
  }).filter((s) => s.do);
  if (!list.length) throw new Error('walk_me_through needs at least one step with what to do.');
  for (const s of list) if (s.secret && !s.ask) s.ask = `Paste ${s.secret} here`;
  return { title: line(title, 120) || 'Let\'s do this together', steps: list };
}

// The card's answer (JSON from the page) back into plain words for the brain. Secret values are never in it.
export function walkResult(walk, note, who = 'the user') {
  let a = null; try { a = JSON.parse(String(note || '')); } catch {}
  if (!a || typeof a !== 'object') return `${who} didn't finish the steps. Say what is still left for them to do, and carry on with what you can.`;
  const done = Math.max(0, Math.min(walk.steps.length, Number(a.done) || 0));
  const vals = a.values && typeof a.values === 'object' ? a.values : {};
  const lines = walk.steps.slice(0, done).map((s) => {
    if (s.secret) return `${s.n}. ${s.title}: done; ${a.saved?.includes?.(s.secret) ? `saved as ${s.secret} in the locked store (you can't see it, and don't ask for it)` : 'no key was saved'}`;
    const v = line(vals[s.n], 300);
    const ran = a.runs?.[s.n] ? `; the command ran: ${String(a.runs[s.n]).slice(0, 1500)}` : s.run ? '; they did it themselves (the command was not run from the card)' : '';
    return `${s.n}. ${s.title}: done${v ? `; they entered: ${v}` : ''}${ran}`;
  });
  const head = done >= walk.steps.length ? `${who} did all ${walk.steps.length} steps.` : a.stopped ? `${who} stopped after ${done} of ${walk.steps.length} steps${a.why ? `: "${line(a.why, 200)}"` : ''}.` : `${who} got through ${done} of ${walk.steps.length} steps.`;
  return [head, ...lines, done >= walk.steps.length ? 'Now carry on with the part you can do yourself.' : 'Say what is still left, and carry on with what you can.'].join('\n');
}

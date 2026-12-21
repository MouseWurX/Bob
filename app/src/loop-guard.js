// Reliability 151-164 (Nov 12): guard rails for Bob's own loop, always on. Common practice for agent loops: one small
// retry budget, a ceiling on calls and time per turn, catching loops that make no progress, and an honest ending.
// Nothing here adds to what the brain reads at the start of a job. The checks run in code; a note reaches the brain
// only when a check fires, and it is one line.
import crypto from 'node:crypto';
import { cleanJobHelps } from './job-helps.js';

// Nov 23 (the owner: "be a bit more generous with them, but be loud when we detect it"): the retry limits below were
// doubled or close to it (nothing-new rounds 3 -> 5, all-failed rounds 4 -> 6, a tool set aside after 5 fails, not 3), and each one that
// fires now says so in the chat (LOUD_LINES), not only in the logbook.
// 152, same as #275 (Nov 21, "nudges?"): no shared count. Each kind (claimChecked, cantRetried, promiseChecked,
// testsNudged... flags) still sends him back at most once a turn, so they can't loop.
export const NUDGE_BUDGET = Infinity;
export const CALLS_PER_TURN = Infinity; // 157: was 40 tool calls per turn; Nov 23 no cap (the owner's rule), progress checks stop runaways
// 161 (Nov 12): the safety net is always on and uses the job time limit's minutes (Settings, Jobs), whether
// that switch is on or off, so no Bob runs away. Card waits don't count (163).
// Read fresh from the live settings at every check, never copied, so a change in Settings counts at once, even for
// work already running.
// Nov 23 (the owner's rule: no step, time, thinking or reply caps): the always-on ceiling is off. The job time limit
// (Settings, Jobs) still ends a job on time when that switch is on, with its card asking for more first.
export const ALWAYS_ON_CEILING = false;
export const ceilingMins = (cfg) => {
  const override = Number(cfg?.defaultJobTimeoutMinutes);
  return (Number.isFinite(override) && override >= 1 && override <= 480) ? Math.round(override) : cleanJobHelps(cfg?.jobHelps).minutes;
};
export const ceilingMs = (cfg) => ceilingMins(cfg) * 60000;
export const STALE_ROUNDS = 5;          // 154: rounds in a row that find nothing new
// 159: rounds in a row where every call failed. Six: one tool is set aside after five fails in a row (item 200,
// the owner's rule), and its sixth call comes back "not run"; this is the backstop.
export const ERROR_ROUNDS = 6;
// Nov 23 (Legion Go: a small brain took names in a pasted file as files to open, and after each "outside the
// folders" it tried another folder): refusals by a safety rule this many calls in a row end the tools for the turn.
export const REFUSED_IN_A_ROW = 3;
// Dec 21 2026 (Lightsmith handoffs #100): a tool that is switched off (a Hand that's off or stopped) is not a safety
// refusal. It comes back unrun with its plain line and the turn carries on; it never counts toward ending the tools.
// A safety rule's refusal: quarantine.js LIMIT_TEXT's wording, plus the folder refusals in tools.js ("I'm not allowed to look in ...").
export const isRefusal = (text) => /is never run by Bob|That command is refused|The script .* is refused|"Don't send anything out" is on|isn't run while "Don't send anything out"|keys or passwords|is read-only|read-only project|Recycle Bin only|never types into password fields|own settings|is off-limits|outside the folders|I'm not allowed to (?:look|read|write|edit)/i.test(String(text || ''));
export const CARRIED_MIN_STEPS = 3;     // 164: a job that runs again keeps at least this many steps
// The owner, 16 Nov: "if he needs a couple more steps to finish the job we should allow that, but never an infinite
// loop". At his last step, a turn whose last round still found something new, with nothing failing and the call
// ceiling not reached, gets EXTRA_STEPS more, once a turn. The other guards (calls, time, repeats, no progress) still
// hold, so it always ends.
export const EXTRA_STEPS = 2;
export function extraSteps(ctx) {
  if (!ctx || ctx.extraSteps || ctx.capHit || ctx.noTools) return 0;
  const p = ctx.progress;
  if (!p || p.stale !== 0 || p.errors !== 0 || !p.trail.length) return 0;
  if ((ctx.callsRun || 0) >= CALLS_PER_TURN - 2) return 0;
  ctx.extraSteps = EXTRA_STEPS;
  return EXTRA_STEPS;
}

// ---------- 152 + 153: one retry budget per turn ----------
// Max's plan step (solo-effort.js) gets no "go and do it" nudges: its job is the plan, and the doing comes after.
export const planStep = (ctx) => Boolean(ctx?.job?.solo && ctx.job.soloPhase === 'plan');
export const nudgeOk = (ctx) => !planStep(ctx) && (ctx.nudges || 0) < NUDGE_BUDGET;
export function spendNudge(ctx) { ctx.nudges = (ctx.nudges || 0) + 1; return ctx.nudges; }

// ---------- 154 + 155 + 156: progress ----------
// A result's fingerprint: the same words (case and spacing aside) are the same result.
export const resultHash = (text) => crypto.createHash('sha1').update(String(text ?? '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 8000)).digest('hex').slice(0, 16);

export class Progress {
  constructor() { this.seen = new Set(); this.byKey = new Map(); this.trail = []; this.stale = 0; this.errors = 0; this.refused = 0; }
  // One call that ran: was it refused by a safety rule? Counts refusals in a row, across rounds.
  refusal(text) { this.refused = isRefusal(text) ? this.refused + 1 : 0; return this.refused; }
  // One call that ran: returns 'new', 'same' (this exact call gave this exact result before this turn, even with
  // an action in between, 156) or 'old' (another call already gave these words).
  record(key, text) {
    const h = resultHash(text);
    this.trail.push(`${key}#${h}`);
    const mine = this.byKey.get(key) || new Set();
    const was = mine.has(h) ? 'same' : this.seen.has(h) ? 'old' : 'new';
    mine.add(h); this.byKey.set(key, mine); this.seen.add(h);
    return was;
  }
  // A call that was not run (a repeat, a bounce): it still counts in the trail, so a cycle through it is seen.
  skipped(key) { this.trail.push(`${key}#skip`); }
  // End of a round: ran = how many calls really ran, fresh = how many found something new, failed = how many failed.
  // Returns 'stale' (STALE_ROUNDS with nothing new), 'errors' (ERROR_ROUNDS all failed), 'cycle' (back and forth) or ''.
  round({ ran, fresh, failed }) {
    this.stale = fresh ? 0 : this.stale + 1;
    if (ran) this.errors = failed === ran ? this.errors + 1 : 0;
    if (this.errors >= ERROR_ROUNDS) return 'errors';
    if (this.refused >= REFUSED_IN_A_ROW) return 'refused';
    if (findCycle(this.trail)) return 'cycle';
    if (this.stale >= STALE_ROUNDS) return 'stale';
    return '';
  }
}

// 155: the last calls go round the same short loop twice with the same results (read, write, read, write), and
// the loop has at least two different calls in it (an exact repeat is caught elsewhere). Returns the loop's length.
export function findCycle(trail, periods = [2, 3, 4]) {
  for (const p of periods) {
    if (trail.length < 2 * p) continue;
    const a = trail.slice(-2 * p, -p), b = trail.slice(-p);
    if (new Set(b).size < 2) continue;
    if (a.every((x, i) => x === b[i])) return p;
  }
  return 0;
}

// ---------- One-line notes, sent only when a check fires ----------
export const WRAP_NOTES = {
  stale: (who) => `The last ${STALE_ROUNDS} rounds of tools found nothing new. No more tool calls: tell ${who} what you found and what you couldn't.`,
  cycle: (who) => `You are going back and forth between the same calls with the same results. No more tool calls: tell ${who} what you have and where it's stuck.`,
  errors: (who) => `Every tool call failed ${ERROR_ROUNDS} rounds in a row. No more tool calls: tell ${who} plainly what failed and why.`,
  calls: (who) => `This turn has used the most tool calls one turn may. No more tool calls: tell ${who} what's done and what isn't.`,
  refused: (who) => `The last ${REFUSED_IN_A_ROW} calls were refused (off-limits). No more tool calls: answer ${who} from what's in the chat, a pasted file included, and say what you couldn't reach.`,
  time: (who, mins) => `This job has run ${mins} minutes, its time limit. No more tool calls: tell ${who} what's done and what's left.`
};
export const WRAP_LOGS = {
  stale: `${STALE_ROUNDS} rounds in a row found nothing new; the next round has no tools, so he answers`,
  cycle: 'going back and forth between the same calls; the next round has no tools, so he answers',
  errors: `every call failed ${ERROR_ROUNDS} rounds in a row; the next round has no tools, so he says what failed`,
  refused: `${REFUSED_IN_A_ROW} calls in a row were refused by a safety rule; the next round has no tools, so he answers from what he has`,
  calls: `${CALLS_PER_TURN} tool calls this turn; the next round has no tools, so he answers`,
  time: 'the job reached its time limit (the safety net); the next round has no tools, so he wraps up'
};
// Turns off the tools for the next round with one line to the brain, once per turn. Returns true when it fired.
// Said in the chat when a check ends the tools, so a stop is never silent (the owner, Nov 23: "be loud").
export const LOUD_LINES = {
  stale: `(I stopped using tools: ${STALE_ROUNDS} rounds in a row found nothing new. Here's what I have.)`,
  cycle: "(I stopped using tools: I was going back and forth between the same steps. Here's what I have.)",
  errors: `(I stopped using tools: every call failed ${ERROR_ROUNDS} rounds in a row. Here's what went wrong.)`,
  refused: `(I stopped looking: ${REFUSED_IN_A_ROW} places in a row were off-limits to me. Here's what I have.)`,
  calls: "(I stopped using tools: this turn used the most tool calls one turn may. Here's what I have.)",
  time: "(I stopped using tools: this job used its time limit. Here's what I have.)"
};
export const loudLine = (why) => LOUD_LINES[why] || '';
export function wrapUp(ctx, msgs, why, who, log = () => {}, mins = 10) {
  if (ctx.wrapped || !WRAP_NOTES[why]) return false;
  ctx.wrapped = why; ctx.noTools = true; ctx.lastRound = true;
  msgs.push({ role: 'system', content: WRAP_NOTES[why](who, mins), hidden: true });
  log('loop', WRAP_LOGS[why]);
  return true;
}

// 157: a call past the turn's ceiling is not run.
export const CAP_SKIP = `(Not run: this turn has used its ${CALLS_PER_TURN} tool calls.)`;

// 158: calls past the most one reply may run are named back to the brain, so he doesn't think they ran.
export function droppedNote(calls, max) {
  const names = [...new Set(calls.map((c) => String(c?.function?.name || 'a tool')))];
  // Dec 10 2026: only exact repeats within one reply are skipped now (no count cap); max is kept for old callers.
  return `(Not run: ${calls.length} exact cop${calls.length === 1 ? 'y' : 'ies'} of a call already in that reply: ${names.join(', ')}. Each call ran once.)`;
}

// ---------- 160: a real ending when the steps run out ----------
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
export function outOfStepsLine({ done = [], failed = [], looked = 0, lead = 'I ran out of steps before finishing.' } = {}) {
  const d = [...new Set(done.map((x) => clip(x, 80)).filter(Boolean))].slice(-4);
  const f = [...new Set(failed.map((x) => clip(x, 80)).filter(Boolean))].slice(-3);
  const parts = [];
  if (d.length) parts.push(`Done: ${d.join('; ')}.`);
  if (f.length) parts.push(`Didn't work: ${f.join('; ')}.`);
  if (!d.length && !f.length) parts.push(looked ? `I looked ${looked === 1 ? 'once' : `${looked} times`} but changed nothing yet.` : 'Nothing was changed yet.');
  return `(${lead} ${parts.join(' ')} Ask me to carry on, or say it another way.)`;
}

// ---------- 161 + 163: the turn's clock, without card waits ----------
// Card waits are kept per job signal, so approve() and ask_user don't need the turn's ctx.
const waits = new WeakMap();
export function noteWait(signal, ms) { if (signal && typeof signal === 'object' && ms > 0) waits.set(signal, (waits.get(signal) || 0) + ms); }
export const waitedFor = (signal) => (signal && typeof signal === 'object' ? waits.get(signal) || 0 : 0);
// The turn's own time: wall time less card waits.
export const busyMs = (startedAt, signal, now = Date.now()) => Math.max(0, now - startedAt - waitedFor(signal));
export const pastCeiling = (startedAt, signal, now = Date.now(), ceiling = 10 * 60000) => busyMs(startedAt, signal, now) >= ceiling;

// ---------- 162: the turn's stages in the log ----------
export const STAGES = ['reading', 'acting', 'checking', 'answering'];
export function stage(ctx, name, step, log = () => {}, extra = '') {
  if (ctx.stage === name && ctx.stageStep === step) return;
  ctx.stage = name; ctx.stageStep = step; ctx.stageAt = Date.now();
  log('loop', `step ${step + 1}: ${name}${extra ? ` (${extra})` : ''}`);
}

// ---------- 164: a job that runs again keeps its count ----------
// A job runs again after a session switch, a rented-brain card, Gaming or a restart. The run before used some steps
// and nudges; the next run carries on from there instead of getting a whole new budget each time. Try again and Edit
// are new asks, so they start fresh.
export function carriedBudget(job, maxSteps) {
  const used = job?.loopUsed;
  if (!used || job?.redo) return { maxSteps, steps: 0, nudges: 0, calls: 0 };
  const steps = Math.max(0, Number(used.steps) || 0);
  return {
    maxSteps: Math.max(CARRIED_MIN_STEPS, maxSteps - steps),
    steps,
    nudges: Math.min(NUDGE_BUDGET, Math.max(0, Number(used.nudges) || 0)),
    calls: Math.min(CALLS_PER_TURN - 1, Math.max(0, Number(used.calls) || 0))
  };
}
// Kept on the job (it is saved with the queue, so it lasts a restart). steps = steps this run has started.
export function keepBudget(job, ctx, steps) {
  if (!job || job.guest) return;
  job.loopUsed = { steps: (ctx.carriedSteps || 0) + steps, nudges: ctx.nudges || 0, calls: ctx.callsRun || 0 };
}

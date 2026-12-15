// Review -> fix -> test, until the work is done or Bob judges another round wouldn't help (the owner, Dec 14 2026: "a review fix test loop that only finishes when
// it's complete"; "work stuck repeating itself needs to be a pretty careful check"). Like the "keep going until the
// completion promise" loops in agent skills, but with no round count at all: the only ends are
//   done     the review says "Looks right." (it runs the checks and tests there are, and only says so when they pass);
//   settled  Bob's own judgement that another round wouldn't really improve it (judgeTask, Dec 15);
//   stuck    nothing changed: see stuckStep below (the last safety net);
//   stopped  the owner pressed Stop.
//
// The stuck rule, exactly:
//   Each round leaves a print of three parts, each compared as exact text (spaces and line breaks collapsed, nothing else
//   loosened, so similar wording is NOT the same):
//     findings  what the review said;
//     work      the answer as it stands plus every tool call made in the fix (name and arguments);
//     tests     every tool result in the fix (test and command output included).
//   A round is a repeat only when all three parts match a round before it, exactly (the one just before, or any earlier
//   one, which is going round in circles).
//   The first repeat doesn't stop anything: the next fix is told that the last round changed nothing and to try a
//   different approach. Only a repeat in the very next round after that change of tactic stops the loop, and the chat
//   then says so loudly, with the review's open points. Progress after the change of tactic resets it (Dec 15 npc
//   check: one early repeat, 7 rounds of progress, then one repeat stopped him at once).

const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

// One round's print. work/tests may be strings or lists.
export function roundPrint({ findings = '', work = '', tests = '' } = {}) {
  const j = (v) => flat(Array.isArray(v) ? v.join('\n') : v);
  return { findings: j(findings), work: j(work), tests: j(tests) };
}
export const samePrint = (a, b) => Boolean(a && b) && a.findings === b.findings && a.work === b.work && a.tests === b.tests;

// prints: the rounds so far, oldest first, the newest last. tacticTried: a change of tactic was already asked for, at
// round tacticAt (an index into prints). Returns 'go' (fix again), 'tactic' (fix again, differently) or 'stuck' (stop).
export function stuckStep(prints, { tacticAt = -1 } = {}) {
  const n = prints.length;
  if (n < 2) return 'go';
  const now = prints[n - 1];
  const repeat = prints.slice(0, n - 1).some((p) => samePrint(p, now));
  if (!repeat) return 'go';
  if (tacticAt < 0) return 'tactic';
  // Stuck only when the round after the change of tactic repeats too.
  return n - 1 > tacticAt ? 'stuck' : 'go';
}

export const TACTIC_NOTE = 'Your last round changed nothing: the review found the same things, the work came out the same and the checks gave the same results. Don\'t repeat it. Try a different approach this time (another way to fix it, another tool, another order, or check your assumptions from the start).';

// The loud line when it does stop stuck.
export function stuckLine(open) {
  const left = flat(open).replace(/^\W*(?:improve it:|needs fixes:?)\s*/i, '').slice(0, 1500);
  return `⚠️ **Stopped: stuck.** A round came back exactly the same as an earlier one (the same review, the same work and the same check results), and trying a different approach didn't get past it. It isn't finished. Still open:\n${left || '(the review gave no points)'}`;
}

// The tool calls and results in msgs from index `from`: the work and tests parts of a round's print.
export function roundWork(msgs, from, answer = '') {
  const added = (msgs || []).slice(from);
  const calls = added.flatMap((m) => (m.tool_calls || []).map((c) => `${c.function?.name || c.name}(${typeof c.function?.arguments === 'string' ? c.function.arguments : JSON.stringify(c.function?.arguments ?? c.arguments ?? {})})`));
  const results = added.filter((m) => m.role === 'tool').map((m) => String(m.content ?? ''));
  return { work: [String(answer || ''), ...calls], tests: results };
}

// Dec 15 2026 (the owner: "can he gauge how much another rework would help then decide on his own? why is that on
// us?"): after each review that still finds something (from the second one on), Bob himself judges whether another
// round would really improve the work, from what each review found and what each fix changed. He goes on or settles,
// and says why. The exact-repeat rule above stays only as the last safety net.
export const judgeTask = (history, latest) => `You have reviewed and reworked this ${history.length} time${history.length === 1 ? '' : 's'}. What each review found, oldest first:
${history.map((h, i) => `${i + 1}. ${flat(h).slice(0, 600)}`).join('\n')}

The latest review found:
${flat(latest).slice(0, 1500)}

Decide for yourself: would one more round of fixing make a real improvement the user would notice (something wrong made right, something missing added, a failing check passing), or are these points minor, matters of taste, things you can't fix, or the same points coming back? Don't fix anything now. Answer with exactly one first line, "Another round: yes" or "Another round: no", then one plain line saying why.`;
// Markdown (**Another round:** no) and quotes are read through, so his "no" is never missed.
const plainWords = (t) => String(t || '').replace(/[*_`"'#>]/g, '');
export const judgeSaysGo = (text) => !/another round:\s*no\b/i.test(plainWords(text)) || /another round:\s*yes\b/i.test(plainWords(text).split('\n')[0]);
export function settledLine(why, open) {
  const reason = flat(plainWords(why).replace(/^.*another round:\s*no\.?/i, '')).slice(0, 400);
  const left = flat(open).replace(/^\W*(?:improve it:|needs fixes:?)\s*/i, '').slice(0, 1200);
  return `⚠️ **Stopped here: I judged another round wouldn't improve it.**${reason ? ` ${reason}` : ''}${left ? `\nStill open (minor, or not mine to fix):\n${left}` : ''}`;
}

// The loop. review(): { text, v } ('ok' ends it). fix(text, { tactic }): one round of fixing. print(text): this round's
// print (after the fix). judge(task): Bob's own call on another round (text with "Another round: yes/no"); left out,
// only the safety net decides. stopped(): Stop was pressed. say(text): a line in the chat. Returns { end: 'done'|
// 'settled'|'stuck'|'stopped', rounds, last }.
export async function doneLoop({ review, fix, print, judge = null, stopped = () => false, say = () => {} }) {
  const prints = [], found = [];
  let tacticAt = -1, rounds = 0, res = null;
  for (;;) {
    if (stopped()) return { end: 'stopped', rounds, last: res };
    res = await review(rounds);
    if (res?.v === 'ok') return { end: 'done', rounds, last: res };
    if (stopped()) return { end: 'stopped', rounds, last: res };
    prints.push(await print(res?.text || '', rounds));
    const step = stuckStep(prints, { tacticAt });
    if (step === 'stuck') { say(`\n\n${stuckLine(res?.text)}`); return { end: 'stuck', rounds, last: res }; }
    if (judge && rounds > 0 && step !== 'tactic') {
      const call = await judge(judgeTask(found, res?.text || ''));
      if (stopped()) return { end: 'stopped', rounds, last: res };
      if (!judgeSaysGo(call)) { say(`\n\n${settledLine(call, res?.text)}`); return { end: 'settled', rounds, last: res, why: call }; }
    }
    found.push(res?.text || '');
    if (step === 'tactic') tacticAt = prints.length - 1;
    // Real progress after a change of tactic resets it: a later repeat gets its own different approach first.
    else if (step === 'go' && tacticAt >= 0 && prints.length - 1 > tacticAt) tacticAt = -1;
    await fix(res?.text || '', { tactic: step === 'tactic', round: ++rounds });
  }
}

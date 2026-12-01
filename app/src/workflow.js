// 30 Nov 2026: the workflow parts of Maximus as switches, so a test can find the best mix (the owner: "higher Effort =
// more workflow, never more thinking"). Off unless set: with no `workflow` setting, Maximus runs as before (plan and
// its check, each step, the answer, two reviews; subagents with their own switch). With one, Maximus runs exactly the
// parts it names. Unproven in our lab, as we have yet to test.
//
// The eight parts:
//   plan       A. a plan first, and its check (off: the whole ask is one job, and its own reply is the answer)
//   review     B. his own review of the answer in a fresh context, and one round to improve it (two at most)
//   checks     C. plain checks of the end state (code changed but never run, a changed file the answer leaves out,
//                 a failed call the answer never mentions, an answer with no result); a fault gets one fix round
//   bestOf     D. three drafts of the answer; the one with the fewest faults is shown (a short review breaks a tie)
//   subagents  E. each plan step on a fresh chat that holds only its brief (solo-effort.js subagentChat)
//   retry      F. up to two more fix rounds while the checks still find faults
//   narrow     G. each step loads only the tool groups its own words call for (use_tools can still add more)
//   escalate   H. faults still open after that: one more fix round on a bigger brain (escalateTo)
//   team       I. (the owner, 30 Nov) with subagents: they work as a team, one at a time on the one brain. Each reads a short
//                 notes board and may leave up to 2 notes; after the circle, one more round does the work the notes
//                 asked for ("Needs:", at most 3 jobs). Then the main chat writes the answer and a fresh review checks it.
import { weakAnswer, doneNote, WORDS_ONLY } from './solo-effort.js';

export const WORKFLOW_PARTS = ['plan', 'review', 'checks', 'bestOf', 'subagents', 'retry', 'narrow', 'escalate', 'team'];
export const FIX_ROUNDS = 2; // retry: fix rounds after the first one
export const DRAFTS = 3; // bestOf

// Only known parts, as true or false; escalateTo is a brain's name. Anything else is dropped. Without on: true (the
// switch; safe start turns it off) there is no workflow, and Maximus runs as before.
export function cleanWorkflow(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x) || x.on !== true) return null;
  const out = { on: true };
  for (const k of WORKFLOW_PARTS) out[k] = x[k] === true;
  const to = typeof x.escalateTo === 'string' ? x.escalateTo.trim().slice(0, 200) : '';
  if (to) out.escalateTo = to;
  return out;
}
// "plan,review,checks" (the lab's --workflow flag); "none" is every part off. An unknown name is an error, so a typo
// can never quietly test the wrong mix.
export function parseWorkflow(text) {
  const words = String(text ?? '').split(/[\s,+]+/).map((w) => w.trim()).filter(Boolean);
  const out = { on: true, ...Object.fromEntries(WORKFLOW_PARTS.map((k) => [k, false])) };
  for (const w of words) {
    if (/^none$/i.test(w)) continue;
    const k = WORKFLOW_PARTS.find((p) => p.toLowerCase() === w.toLowerCase());
    if (!k) throw new Error(`unknown workflow part "${w}" (known: ${WORKFLOW_PARTS.join(', ')}, none)`);
    out[k] = true;
  }
  return out;
}
export const workflowName = (wf) => (wf ? WORKFLOW_PARTS.filter((k) => wf[k]).join(',') || 'none' : 'default');
// The workflow for this turn: only at Maximus, only with Effort on one brain and a workflow set.
export function workflowFor(cfg, level) {
  if (level !== 'max' || cfg?.soloEffort !== true) return null;
  return cleanWorkflow(cfg?.workflow);
}

// The turn's tool calls with what came back: [{ name, args, result }].
export function turnCalls(msgs, from = 0) {
  const results = new Map();
  for (const m of msgs.slice(from)) if (m.role === 'tool' && m.tool_call_id) results.set(m.tool_call_id, String(m.content ?? ''));
  const out = [];
  for (const m of msgs.slice(from)) {
    if (m.role !== 'assistant' || !m.tool_calls?.length) continue;
    for (const c of m.tool_calls) {
      const name = String(c.function?.name || '');
      if (!name) continue;
      let args = {};
      try { args = JSON.parse(c.function?.arguments || '{}') || {}; } catch {}
      out.push({ name, args, result: results.get(c.id) ?? '' });
    }
  }
  return out;
}

const CODE = /\.(?:js|mjs|cjs|ts|tsx|jsx|py|sh|ps1|bat|cmd|rb|go|rs|c|cc|cpp|h|hpp|cs|java|kt|lua|php|pl|swift|gd|sql)$/i;
const CHANGE_FILE = new Set(['write_file', 'edit_file']);
const RUNS = new Set(['run_command', 'run_recipe', 'run_in_sandbox']);
const FAILED = /^\W*(?:error|failed|fail\b|couldn't|could not|can't|cannot|not found|no such|refused|denied|blocked|timed out)|\b(?:traceback|exception|exit code [1-9]|errno|syntaxerror|typeerror|referenceerror)\b/i;
const pathOf = (args) => String(args?.path || args?.name || args?.file || args?.filename || '').trim();
const base = (p) => p.split(/[\\/]/).pop();
export const failedResult = (text) => FAILED.test(String(text || '').slice(0, 300));

// Plain checks of the end state, no brain needed. Each fault is one line the fix round can act on.
// calls: turnCalls(...); answer: the reply shown; canRun: a run tool was on offer this turn.
export function endChecks({ calls = [], answer = '', canRun = false } = {}) {
  const faults = [];
  const said = String(answer || '');
  if (weakAnswer(said)) faults.push('The answer doesn\'t hold the result itself (it is empty, filler, or points to text the user can\'t see).');
  let lastCode = -1, lastRun = -1;
  const changed = new Set();
  calls.forEach((c, i) => {
    if (CHANGE_FILE.has(c.name) && !failedResult(c.result)) {
      const p = pathOf(c.args);
      if (p) changed.add(p);
      if (CODE.test(p)) lastCode = i;
    }
    if (RUNS.has(c.name)) lastRun = i;
  });
  if (canRun && lastCode >= 0 && lastRun < lastCode) faults.push(`Code was changed (${base(pathOf(calls[lastCode].args))}) but never run after the change, so it isn't known to work. Run it or its test, and fix what fails.`);
  const unnamed = [...changed].filter((p) => !said.includes(base(p)));
  if (unnamed.length) faults.push(`The answer doesn't name a file you changed: ${unnamed.slice(0, 4).map(base).join(', ')}. Say what changed in it.`);
  const last = calls.at(-1);
  if (last && failedResult(last.result) && !/\b(?:fail|error|couldn't|could not|didn't work|did not work|blocked|refused|not found|can't|cannot)/i.test(said)) faults.push(`Your last tool call (${last.name}) failed, and the answer doesn't say so. Fix it, or say plainly what didn't work.`);
  return faults;
}

export const fixNote = (faults, ledger = '') => `A check of your work found:\n${faults.map((f) => `- ${f}`).join('\n')}\n\nFix these now, with your tools where they help, and check that the fix worked. Then write the whole final answer for the user, fresh: it is the only reply they see, so never mention the check, the steps or "above". If one can't be fixed, say so plainly in the answer.${doneNote(ledger)}`;
// bestOf: three drafts, each its own way, so they differ.
export const DRAFT_WAYS = ['', ' Write this draft your own way: lead with the result, as short as it can be while complete.', ' Write this draft your own way: the fullest version, with every detail, the reasons and an example.'];
export const pickTask = (drafts, question) => `The user asked:\n${String(question || '').slice(0, 1500)}\n\n${drafts.map((d, i) => `Draft ${i + 1}:\n${String(d).slice(0, 3000)}`).join('\n\n')}\n\nWhich draft answers the ask best: correct, complete, and backed by what the tools showed? Reply with only its number. ${WORDS_ONLY}`;
export const pickNumber = (text, n) => { const m = /\b([1-9])\b/.exec(String(text || '')); const k = m ? Number(m[1]) : 0; return k >= 1 && k <= n ? k - 1 : -1; };
// The draft with the fewest faults; null when more than one ties (a review picks then).
export function bestDraft(faultCounts) {
  const low = Math.min(...faultCounts);
  const at = faultCounts.map((c, i) => (c === low ? i : -1)).filter((i) => i >= 0);
  return at.length === 1 ? at[0] : null;
}

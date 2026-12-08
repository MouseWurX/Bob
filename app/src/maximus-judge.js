// Maximus (the owner, Dec 8 2026, handoffs #29): one unmodified GVS5H run (gvs5h.js), then a judge from a different
// model family reads the WHOLE job record and passes or fails it. A fail sends the job back for another unmodified
// GVS5H round, with the judge's findings added to the job as given. Real tests (or Lean) run beside the judge wherever
// the job has them; a failing test fails the round whatever the judge says.
//
// Picking the judge (the owner, Dec 8, 4:55-4:57 AM): the first check is measured, never guessed. The record the judge
// will read is counted with each candidate judge's OWN tokenizer, room for its answer is added, and only a judge that
// loads on this device with more chat memory than that count is kept. There is no fixed size. Then a different family
// from the worker, then strength closest to the worker's. No judge fits: say so plainly; the record is never cut to fit.
// The Lightsmith harness does its own side of this (handoffs #30); this is Bob's.
import { GVS5H } from './gvs5h.js';

// Room for the judge's own answer, in tokens, on top of what it reads (its thinking and its verdict).
export const JUDGE_ANSWER_ROOM = 8192;

// A brain's family, so the judge doesn't share the worker's blind spots. Qwen 2.5 to Qwen 4 are one family (same
// maker, same training line); so are all Gemmas, all GPT-OSS, all Inklings. arch is the file's general.architecture.
export function familyKey(model, info = {}) {
  const hay = `${info.arch || ''} ${info.name || ''} ${model || ''}`.toLowerCase();
  const known = [['qwen', /qwen|qwq/], ['gemma', /gemma/], ['gpt-oss', /gpt[-_ ]?oss/], ['inkling', /inkling/], ['llama', /\bllama|meta-llama/], ['mistral', /mistral|devstral|magistral|ministral/], ['deepseek', /deepseek/], ['glm', /\bglm|chatglm/], ['kimi', /kimi|moonshot/], ['minimax', /minimax/], ['phi', /\bphi[-_ ]?\d/], ['granite', /granite/], ['nemotron', /nemotron/], ['raon', /raon/], ['ernie', /ernie/], ['ling', /\bling[-_ ]|\bring[-_ ]/], ['dory', /dory/]];
  for (const [k, re] of known) if (re.test(hay)) return k;
  const arch = String(info.arch || '').toLowerCase().replace(/[\d._-]+$/, '').replace(/moe$/, '');
  return arch || String(model || '').toLowerCase().split(/[^a-z]/).find(Boolean) || 'unknown';
}

// The full job record the judge reads: the job as given, the plan, the notes, the task list, every file read and
// changed, every test and its output, and the worker's steps and reasoning, call by call. Nothing is shortened.
export function jobRecord({ task, ws, files = [], tests = [], steps = [], answer = '', round = 1 }) {
  const parts = [];
  parts.push(`# The job as given\n${String(task || '').trim()}`);
  if (round > 1) parts.push(`(This is GVS5H round ${round}: earlier rounds were sent back by a judge.)`);
  const read = (n) => (ws ? ws.read(n).trim() : '');
  if (read('plan.md')) parts.push(`# The manager's plan (plan.md)\n${read('plan.md')}`);
  if (read('tasks.json')) parts.push(`# The task list (tasks.json)\n${read('tasks.json')}`);
  if (read('notes.md')) parts.push(`# The team's notes (notes.md)\n${read('notes.md')}`);
  if (files.length) {
    parts.push('# Files the worker read and changed');
    for (const f of files) parts.push(`## ${f.path} (${f.how || 'read'})\n~~~~\n${String(f.text ?? '')}\n~~~~`);
  }
  if (tests.length) {
    parts.push('# Tests that ran, and their output');
    for (const t of tests) parts.push(`## ${t.name || (t.iter ? `sample tests after round ${t.iter}` : 'tests')}: ${t.ran === false ? 'not run' : t.ok === true || (t.total && t.passed === t.total) ? 'PASSED' : 'FAILED'}${t.total ? ` (${t.passed}/${t.total})` : ''}\n${String(t.output ?? (t.fail ? JSON.stringify(t.fail) : '')).trim()}`);
  }
  const calls = ws ? ws.transcript().filter((r) => !r._meta) : [];
  if (calls.length) {
    parts.push('# Every step, in order (each call: who, what it was asked, its reasoning, what it said)');
    calls.forEach((c, i) => {
      const asked = (c.request || []).filter((m) => m.role === 'user').map((m) => String(m.content || '')).join('\n');
      parts.push(`## Step ${i + 1}: ${c.role}${c.finish_reason === 'length' ? ' (cut off at the length limit)' : ''}\n### Asked\n${asked}\n${c.reasoning ? `### Reasoning\n${c.reasoning}\n` : ''}${c.steps?.length ? `### Tool calls\n${c.steps.map((s) => `- ${s}`).join('\n')}\n` : ''}### Said\n${String(c.response || '')}`);
    });
  }
  for (const s of steps) parts.push(`- ${s}`);
  parts.push(`# The final answer\n${String(answer || read('answer.md') || read('solution.py') || '(none)').trim()}`);
  return parts.join('\n\n');
}

export const JUDGE_SYSTEM = 'You are the JUDGE. A team of workers (a different model from you) has finished a job. You see the whole record: the job as given, the plan, the notes, the files read and changed, the tests and their output, and every step with its reasoning. Decide whether the final answer really does the job, completely and correctly. Check the work against the record, not against what the workers say about it: a claim that something works needs a test or tool result that shows it. A failing test is a fail. Respond with EXACTLY these sections:\n### VERDICT\n<pass|fail>\n### FINDINGS\n<if fail: a bullet list of what is wrong or missing, most important first, each one concrete enough to fix; if pass: one line saying why>';
export const judgeUser = (record) => `${record}\n\nJudge the final answer now.`;

// { verdict: 'pass'|'fail', findings } from the judge's reply. No readable verdict counts as a fail, so a garbled
// judge can't wave work through.
export function readVerdict(text) {
  const t = String(text ?? '').replace(/<think>[\s\S]*?<\/think>/g, '');
  const m = /#{1,3}\s*VERDICT\s*\n+\s*\**\s*(pass|fail)/i.exec(t) || /\bVERDICT\s*:?\s*\**\s*(pass|fail)\b/i.exec(t);
  const f = /#{1,3}\s*FINDINGS\s*\n([\s\S]*)$/i.exec(t);
  return { verdict: m ? m[1].toLowerCase() : 'fail', findings: (f ? f[1] : t).trim(), readable: Boolean(m) };
}

// The job given to the next GVS5H round: the job as given, word for word, then what the judge found. The GVS5H loop
// itself is unchanged; only its problem text carries the findings.
export const againTask = (task, findings, round) => `${String(task).trim()}\n\nAN INDEPENDENT JUDGE CHECKED THE TEAM'S PREVIOUS ATTEMPT (round ${round}) AND FAILED IT:\n${String(findings).trim()}`;

// Picking the judge. candidates: [{ model, info, billions }]. worker: { model, info, billions }.
// count(model, text) -> the token count with that model's own tokenizer (null when it can't be counted).
// room(model, need) -> { ctx, fits } : the chat memory this brain loads with on THIS device for that need.
// Returns { pick, need, ruled: [{ model, why }] }. pick is null when none fits; ruled says why for each.
export async function pickJudge({ worker, candidates, record, count, room, answerRoom = JUDGE_ANSWER_ROOM }) {
  const ruled = [];
  const fit = [];
  const wf = familyKey(worker.model, worker.info);
  for (const c of candidates) {
    if (c.model === worker.model) { ruled.push({ model: c.model, why: 'it is the worker' }); continue; }
    const n = await Promise.resolve(count(c.model, record)).catch(() => null);
    if (!(n > 0)) { ruled.push({ model: c.model, why: "its own tokenizer couldn't count the record, so its fit can't be measured" }); continue; }
    const need = n + answerRoom;
    const r = await Promise.resolve(room(c.model, need)).catch(() => null);
    if (!r || !(r.ctx > need) || r.fits === false) { ruled.push({ model: c.model, why: `needs ${need.toLocaleString()} tokens (record ${n.toLocaleString()} + answer room ${answerRoom.toLocaleString()}); it loads here with ${r?.ctx ? r.ctx.toLocaleString() : 'no measured'} chat memory` }); continue; }
    fit.push({ ...c, need, ctx: r.ctx, family: familyKey(c.model, c.info) });
  }
  const other = fit.filter((c) => c.family !== wf);
  for (const c of fit) if (c.family === wf) ruled.push({ model: c.model, why: `same family as the worker (${wf})` });
  const strength = (c) => (worker.billions > 0 && c.billions > 0 ? Math.abs(Math.log(c.billions / worker.billions)) : Infinity);
  other.sort((a, b) => strength(a) - strength(b));
  const pick = other[0] || null;
  return { pick, need: pick?.need ?? null, ruled, family: wf };
}

// Maximus: GVS5H, then the judge, then GVS5H again on a fail. No count ends it: the loop stops when the judge passes
// and the tests pass, or when it is stuck (the same findings twice, or the same answer twice), and says so plainly.
// gvs({ task, round }) -> the runGvs5h result plus { files, tests }.
// judge(record) -> the judge's reply text. tests(result) -> [{ name, ok, output }] real tests/Lean, or [] when none.
export async function runMaximus({ task, gvs, judge, tests = async () => [], log = () => {}, signal = null }) {
  const rounds = [];
  let ask = task, lastFindings = '', lastAnswer = null;
  for (let round = 1; ; round++) {
    if (signal?.aborted) throw new Error('Stopped.');
    const r = await gvs({ task: ask, round });
    const real = await tests(r).catch((e) => [{ name: 'tests', ok: false, output: `the tests couldn't run: ${e.message}` }]);
    const record = jobRecord({ task: ask, ws: r.ws, files: r.files || [], tests: [...(r.tests || []), ...real], answer: r.answer, round });
    const reply = await judge(record, r);
    const v = readVerdict(reply);
    const testsFail = real.some((t) => t.ok === false);
    const pass = v.verdict === 'pass' && !testsFail;
    rounds.push({ round, verdict: v.verdict, testsFail, findings: v.findings, answer: r.answer, calls: r.calls });
    log(`[maximus] round ${round}: judge ${v.verdict}${testsFail ? ', real tests FAILED' : ''}`);
    if (pass) return { result: r, rounds, stop: 'pass' };
    const findings = [testsFail ? `Real tests failed:\n${real.filter((t) => t.ok === false).map((t) => `- ${t.name}: ${String(t.output || '').slice(0, 2000)}`).join('\n')}` : '', v.verdict === 'fail' ? v.findings : ''].filter(Boolean).join('\n\n');
    const same = (a, b) => String(a).replace(/\s+/g, ' ').trim() === String(b).replace(/\s+/g, ' ').trim();
    if ((lastFindings && same(findings, lastFindings)) || (lastAnswer !== null && same(r.answer, lastAnswer))) return { result: r, rounds, stop: 'stuck' };
    lastFindings = findings; lastAnswer = r.answer;
    ask = againTask(task, findings, round);
  }
}

// One GVS5H run's call budget times rounds is never a cap here; this is what the chat can say a round can cost.
export const roundCalls = () => 3 + GVS5H.maxIters * 3 + 1 + 1; // + the judge

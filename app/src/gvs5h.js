// GVS5H (arXiv 2608.26480, "Zero-Shot Self-Orchestration with Ledger-Based Control"), ported from the paper's own
// code: slee-persis/GVS5H, codebase/v2-current/escalation/multiagent.py (MIT, Copyright (c) 2026 Persis Capital Inc.).
// The owner, Dec 8 2026: Magnus is GVS5H built exactly as the paper, "we need to be true to their method". So the roles,
// the prompts, the temperatures, the ledger files, the round budget and the stop rules below are the paper's, word for
// word. Nothing here is tuned. Where Bob must differ (Bob's tools, thinking per role) the caller says so; this file
// only runs the loop.
//
// Every role is the same brain in a fresh context:
//   manager (primary_plan)   a 3-6 sentence plan and 3-6 tasks
//   brainstorm (ideation)    the core difficulty, distinct approaches and pitfalls; no solution, no code
//   manager (primary_manage) curates the task list, names the ONE next task, or says done
//   worker                   does that one task: rewrites the solution and the notes, proposes next steps
//   tester                   not a brain call: runs the public sample tests and feeds the first failure back
//   finisher (finalize)      writes the definitive solution when the loop ends without a clean "done"
//   cut-off summary          a short fresh call when a worker hits the length limit
// The ledger is a folder: task.md, plan.md (4,000 characters at most), notes.md (8,000), tasks.json, solution.py or
// answer.md, and transcript.jsonl (every call, word for word, with its reasoning).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

// The paper's numbers (multiagent.py): MULTIAGENT_MAX_ITERS=10, MULTIAGENT_MAX_TASKS=12, MAX_PLAN_CHARS=4000,
// MAX_ANSWER_CHARS=20000. The pinned runs set MULTIAGENT_STRICT_FORMAT=1.
export const GVS5H = Object.freeze({ maxIters: 10, maxTasks: 12, maxPlanChars: 4000, maxAnswerChars: 20000, strict: true });
// Temperatures per call, as the paper sends them.
export const TEMPS = Object.freeze({ primary_plan: 0.3, ideation: 0.4, primary_manage: 0.2, worker: 0.2, finalize: 0.2, cutoff_summary: 0.2 });
// Calls that plan (the manager and the brainstorm) and calls that do (worker, finisher, cut-off summary). Bob's
// thinking rule maps on these: plan roles may think, doing roles don't (see gvs5hThink).
export const PLAN_ROLES = Object.freeze(['primary_plan', 'ideation', 'primary_manage']);
export const roleOf = (role) => (String(role).startsWith('worker') ? 'worker' : String(role));

// The task specs (orchestrator.py CODE_SPEC, MATH_SPEC), word for word. `expert` is the phrase the manager prompt uses.
export const CODE_SPEC = Object.freeze({
  kind: 'code',
  expert: 'competitive programming',
  solver_system: 'You are an elite competitive programmer. Solve the given problem in Python. Think carefully about algorithmic complexity and edge cases. Output EXACTLY ONE complete, self-contained Python program inside a single ```python ...``` fenced block, and nothing else after it.'
});
export const MATH_SPEC = Object.freeze({
  kind: 'math',
  expert: 'olympiad mathematics',
  solver_system: "You are an elite mathematician solving an AIME problem. The answer is an integer from 0 to 999. Reason step by step, then on the FINAL line output exactly 'ANSWER: <integer>'."
});
// Bob's own jobs (not in the paper: its two specs are a Python puzzle and an AIME answer). The same loop; the worker
// writes its result under ### ANSWER, and Bob's loop lets it use his tools (brain-turns.js).
export function jobSpec(user = 'the user') {
  return Object.freeze({
    kind: 'job',
    expert: 'getting real jobs done on a computer with tools',
    solver_system: `doing ${user}'s job with your tools. Read, change and check files where the job needs it, and never claim something was done, tested or checked unless a tool result shows it.`
  });
}

// ---- parsing helpers (multiagent.py, line for line) ----
export const stripThink = (text) => String(text ?? '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
export const stripCode = (text) => String(text ?? '').replace(/```[\s\S]*?```/g, '[code omitted -- approach only]').trim();

export function sections(text) {
  const out = {};
  let cur = null, buf = [];
  for (const line of stripThink(text).split(/\r?\n/)) {
    const s = line.trim();
    const m = /^#{1,3}\s*([A-Za-z_]+)\s*$/.exec(s) || /^\*\*([A-Za-z_]+)\*\*\s*:?\s*$/.exec(s) || /^([A-Z_]{3,})\s*:\s*$/.exec(s);
    if (m) {
      if (cur !== null) out[cur] = buf.join('\n').trim();
      cur = m[1].toUpperCase(); buf = [];
    } else buf.push(line);
  }
  if (cur !== null) out[cur] = buf.join('\n').trim();
  return out;
}

export function bullets(text) {
  const items = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const m = /^\s*(?:[-*]|\d+[.)])\s+(.*\S)/.exec(line);
    if (m) items.push(m[1].trim());
  }
  return items;
}

export function extractPy(text) {
  const m = /```(?:python)?\s*\n([\s\S]*?)```/.exec(stripThink(text));
  return m ? m[1].trim() : '';
}

export function parseTasks(text, maxTasks = GVS5H.maxTasks) {
  const out = [];
  for (const b of bullets(text)) {
    const m = /^\[\s*([a-z_ ]+?)\s*\]\s*([\s\S]*)/i.exec(b);
    let desc, status;
    if (m) {
      const raw = m[1].toLowerCase().replace(/[ _]/g, '');
      desc = m[2].trim();
      status = raw === 'done' ? 'done' : (raw === 'wip' || raw === 'inprogress') ? 'in_progress' : 'pending';
    } else { desc = b; status = 'pending'; }
    if (desc) out.push({ id: out.length + 1, desc, status, result: '' });
  }
  return out.slice(0, maxTasks);
}

export function addTasks(tasks, descs, maxTasks = GVS5H.maxTasks) {
  const have = new Set(tasks.map((t) => t.desc.toLowerCase()));
  let nid = Math.max(0, ...tasks.map((t) => t.id));
  for (let d of descs) {
    d = String(d).trim();
    if (d && !have.has(d.toLowerCase()) && tasks.length < maxTasks) {
      nid += 1;
      tasks.push({ id: nid, desc: d, status: 'pending', result: '' });
      have.add(d.toLowerCase());
    }
  }
}

export const ANS_RE = /ANSWER:\s*\S/i;

// ---- the prompts (multiagent.py, word for word) ----
export function formatRule(first, ...rest) {
  const others = rest.map((r) => `, then the literal line '### ${r}'`).join('');
  return '\n\nTHE FORMAT IS MANDATORY AND YOUR REPLY IS PARSED BY A PROGRAM. '
    + `Begin your reply with the literal line '### ${first}'${others}. `
    + 'Write nothing before the first header and nothing outside these sections. '
    + 'Do NOT solve the problem and do NOT write code -- a later worker does that. '
    + 'A reply without these exact header lines is discarded.';
}

export function planSystem(spec, strict = GVS5H.strict) {
  let sys = 'You are the PRIMARY orchestrator (manager) of a small team of workers, all '
    + `expert at ${spec.expert}. `
    + 'Given a problem, produce a short overarching plan to solve it, then a task list '
    + 'the workers can pick up. Respond with EXACTLY these sections:\n'
    + '### PLAN\n<3-6 sentence strategy>\n'
    + '### TASKS\n<3-6 bullet tasks, each a concrete unit of work>';
  if (strict) sys += formatRule('PLAN', 'TASKS');
  return sys;
}

export function ideationSystem(strict = GVS5H.strict) {
  let sys = 'You are the FIRST WORKER. Do NOT solve the problem and do NOT write any code. '
    + 'Just think about it: identify the core difficulty, then list SEVERAL DISTINCT '
    + 'candidate approaches (genuinely different algorithms / data structures / problem '
    + 'reductions, not variations of one idea), and note pitfalls for each. Describe each '
    + 'approach in prose only -- absolutely no code blocks; a later worker will implement. '
    + 'Respond with EXACTLY:\n### NOTES\n<your analysis>\n'
    + '### NEXT\n<bullet list of distinct approaches to try next>';
  if (strict) sys += formatRule('NOTES', 'NEXT');
  return sys;
}

export function manageSystem(strict = GVS5H.strict) {
  let sys = 'You are the PRIMARY orchestrator and manager. You OWN the task list and decide '
    + "when the problem is solved. Review the current progress and the latest worker's "
    + 'result, then:\n'
    + '- The LATEST WORKER RESULT may include a SAMPLE TESTS verdict from actually running '
    + "the code. Treat it as ground truth: only set STATUS 'done' if the solution PASSED the "
    + "sample tests; if it FAILED, you MUST set STATUS 'continue' and choose a task that "
    + 'fixes the failing case or switches to a different approach.\n'
    + "- If the current solution/answer is complete and correct, set STATUS to 'done'.\n"
    + '- Otherwise CURATE the task list: merge duplicates, drop finished or irrelevant '
    + 'items, mark completed ones [done], and fold in ONLY genuinely new sub-tasks from '
    + 'the proposals. Then choose the single most valuable next task.\n'
    + '- IMPORTANT: if the current solution keeps failing, or the last worker made no real '
    + 'progress, do NOT keep refining the same idea. Switch to a DIFFERENT approach '
    + '(a different algorithm / data structure / reduction) from the notes, or ask for a '
    + 'new one. You have many rounds -- use them to try distinct approaches, not to polish '
    + 'a stuck one.\n'
    + 'Respond with EXACTLY these sections:\n'
    + '### STATUS\n<done|continue>\n'
    + '### NEXT\n<exact text of the ONE task to do next; omit if done>\n'
    + "### TASKS\n<curated list, one per line, each '- [done] ...' or '- [todo] ...'>";
  if (strict) sys += formatRule('STATUS', 'NEXT', 'TASKS');
  return sys;
}

export const CUTOFF_SYSTEM = "A worker's solution attempt was CUT OFF when it hit the token limit. Summarize its "
  + 'partial attempt in 3-5 sentences: which approach it was pursuing, what it established '
  + 'or ruled out, how far it got, and what remained unfinished. Be concrete so another '
  + 'worker can resume or judge it. Do NOT try to finish the solution yourself.';

const NOTES_FMT = '### NOTES\n<the COMPLETE notes file, rewritten. You are shown the current NOTES '
  + 'above: fold your findings into them, keep what still matters, and DELETE anything '
  + 'superseded, disproven, or now obvious. This REPLACES the file, so whatever you omit '
  + "is gone. Organise it as '- **Topic:** ...' bullets, under ~800 words. Do NOT use "
  + 'markdown headings (#, ##), bold-only lines, or ALLCAPS: lines anywhere inside this '
  + 'section -- the reply is split on those, so they would truncate your notes.>\n';

export function workerSystem(spec) {
  let outFmt;
  if (spec.kind === 'code') {
    outFmt = '### CODE\n```python\n<the FULL updated self-contained program>\n```\n'
      + NOTES_FMT
      + "### NEXT\n<bullet list of remaining steps, or 'none'>\n### STATUS\n<solved|continue>";
  } else if (spec.kind === 'math') {
    outFmt = '### ANSWER\n<full worked solution, ending with the exact final '
      + 'ANSWER: line your instructions require>\n'
      + NOTES_FMT
      + "### NEXT\n<bullet list of remaining checks, or 'none'>\n### STATUS\n<solved|continue>";
  } else {
    // Bob's jobs: the paper's answer format, without the AIME "ANSWER:" line.
    outFmt = '### ANSWER\n<the full result for the user, complete on its own>\n'
      + NOTES_FMT
      + "### NEXT\n<bullet list of remaining checks, or 'none'>\n### STATUS\n<solved|continue>";
  }
  return `You are a WORKER subagent, ${spec.solver_system} `
    + 'You share a workspace with the team. Build on the current work and notes where '
    + 'useful -- but if your task is to try a different approach, write a FRESH solution '
    + 'for that approach instead of patching the stuck one. '
    + `Respond with EXACTLY these sections:\n${outFmt}`;
}

// ---- the ledger (a folder per job) ----
const FILES = ['task.md', 'notes.md', 'transcript.jsonl', 'plan.md', 'solution.py', 'answer.md', 'tasks.json'];
export const slug = (text) => crypto.createHash('md5').update(String(text)).digest('hex').slice(0, 12);
export class Ledger {
  constructor(dir, { fsx = fs } = {}) { this.dir = dir; this.fs = fsx; this.fs.mkdirSync(dir, { recursive: true }); }
  file(name) { return path.join(this.dir, name); }
  read(name) { try { return this.fs.readFileSync(this.file(name), 'utf8').replace(/\r\n/g, '\n'); } catch { return ''; } }
  write(name, content) { this.fs.writeFileSync(this.file(name), String(content)); }
  append(name, content) { this.fs.appendFileSync(this.file(name), String(content)); }
  record(rec) { this.append('transcript.jsonl', JSON.stringify(rec) + '\n'); }
  transcript() { return this.read('transcript.jsonl').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); }
  fresh(problem) { for (const f of FILES) this.write(f, ''); this.write('task.md', problem); }
}

export const hasAnswer = (ws, spec) => (spec.kind === 'code' ? Boolean(ws.read('solution.py').trim()) : spec.kind === 'math' ? ANS_RE.test(ws.read('answer.md')) : Boolean(ws.read('answer.md').trim()));
const currentWork = (ws, spec) => ws.read(spec.kind === 'code' ? 'solution.py' : 'answer.md');

// ---- the sample tests (the "tester": harness logic, not a brain call) ----
export function sampleFeedback(res) {
  if (!res || !res.ran) return '';
  if (res.passed === res.total) return `[SAMPLE TESTS: PASSED all ${res.total} public samples -- the solution looks correct.] `;
  const f = res.fail || {};
  return `[SAMPLE TESTS: FAILED -- passed ${res.passed}/${res.total}. The current solution is WRONG. First failing `
    + `case: input=${pyRepr(f.input || '')} expected=${pyRepr(f.expected || '')} got=${pyRepr(f.got || '')}. Fix the bug or, if this approach keeps `
    + 'failing, switch to a DIFFERENT approach.] ';
}
// Python's repr() of a string, as the paper's {i!r} writes it (single quotes unless the text holds one and no double).
export function pyRepr(s) {
  s = String(s);
  const q = s.includes("'") && !s.includes('"') ? '"' : "'";
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (ch === '\\') out += '\\\\';
    else if (ch === q) out += `\\${q}`;
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (c < 0x20 || c === 0x7f) out += `\\x${c.toString(16).padStart(2, '0')}`;
    else out += ch;
  }
  return q + out + q;
}

// ---- the loop ----
// ask({ role, messages, temperature }) -> { content, reasoning?, finish?, promptTokens?, completionTokens? }
//   finish 'length' marks a reply cut at the length limit.
// worker (optional): Bob's tool-using worker. ({ role, system, user, finalize, task }) -> the same shape as ask.
// runSamples (optional): (ws) -> { ran, passed, total, fail }. The paper runs the public stdin samples for code only.
// Returns { answer, status, ws, calls, truncated, iters, stop }.
export async function runGvs5h({ problem, spec, ask, worker = null, runSamples = null, ws, log = () => {}, maxIters = GVS5H.maxIters, maxTasks = GVS5H.maxTasks, strict = GVS5H.strict, signal = null, meta = {} }) {
  if (!ws) throw new Error('GVS5H needs a ledger folder.');
  ws.fresh(problem);
  ws.record({ _meta: true, t: Date.now() / 1000, kind: spec.kind, max_iters: maxIters, problem, ...meta });
  const stopped = () => Boolean(signal?.aborted);
  const call = async (role, messages, temperature, viaWorker = null) => {
    if (stopped()) throw new Error('Stopped.');
    const r = (viaWorker ? await worker(viaWorker) : await ask({ role, messages, temperature })) || {};
    const content = String(r.content ?? '');
    ws.record({ t: Date.now() / 1000, role, request: messages, response: content, reasoning: r.reasoning ?? null, finish_reason: r.finish ?? null, completion_tokens: r.completionTokens ?? null, prompt_tokens: r.promptTokens ?? null, ...(r.steps ? { steps: r.steps } : {}) });
    return { content, finish: r.finish || null };
  };

  // primary_plan
  const plan = async () => {
    const reply = (await call('primary_plan', [{ role: 'system', content: planSystem(spec, strict) }, { role: 'user', content: problem }], TEMPS.primary_plan)).content;
    const sec = sections(reply);
    ws.write('plan.md', (sec.PLAN || reply.trim()).slice(0, GVS5H.maxPlanChars));
    const tasks = [];
    addTasks(tasks, bullets(sec.TASKS || ''), maxTasks);
    log(`[primary] plan + ${tasks.length} initial tasks`);
    return tasks;
  };
  // ideation (the brainstorm worker)
  const ideate = async () => {
    const reply = (await call('ideation', [{ role: 'system', content: ideationSystem(strict) }, { role: 'user', content: `PROBLEM:\n${problem}\n\nPLAN:\n${ws.read('plan.md')}` }], TEMPS.ideation)).content;
    const sec = sections(reply);
    ws.append('notes.md', `\n## ideation\n${stripCode(sec.NOTES || reply.trim()).slice(0, GVS5H.maxPlanChars * 2)}\n`);
    const proposals = bullets(sec.NEXT || '').map(stripCode);
    log(`[worker:ideate] proposed ${proposals.length} approaches`);
    return proposals;
  };
  // primary_manage
  const manage = async (tasks, proposals, lastSummary) => {
    const cur = currentWork(ws, spec).trim();
    const taskLines = tasks.map((t) => `- [${t.status === 'done' ? 'done' : 'todo'}] ${t.desc}`).join('\n') || '(none)';
    const propLines = proposals.map((p) => `- ${p}`).join('\n') || '(none)';
    const reply = (await call('primary_manage', [
      { role: 'system', content: manageSystem(strict) },
      { role: 'user', content: `PROBLEM:\n${problem}\n\nCURRENT ${spec.kind === 'code' ? 'SOLUTION' : 'ANSWER'}:\n${cur || '(none yet)'}\n\nNOTES:\n${ws.read('notes.md')}\n\nCURRENT TASK LIST:\n${taskLines}\n\nLATEST WORKER RESULT: ${lastSummary}\n\nPROPOSED NEW STEPS:\n${propLines}` }
    ], TEMPS.primary_manage)).content;
    const sec = sections(reply);
    const parsed = parseTasks(sec.TASKS || '', maxTasks);
    const curated = parsed.length ? parsed : tasks;
    let status = String(sec.STATUS || '').trim().toLowerCase().startsWith('done') ? 'done' : 'continue';
    if (status === 'done' && !cur) status = 'continue'; // can't be done with no answer produced yet
    let nxt = bullets(sec.NEXT || '')[0] ?? String(sec.NEXT || '').trim();
    nxt = nxt.replace(/^[-*]\s*/, '').trim();
    if (status === 'continue' && !nxt) { const todo = curated.filter((t) => t.status !== 'done'); nxt = todo.length ? todo[0].desc : ''; }
    if (!cur && !nxt) { status = 'continue'; nxt = 'Implement the full working solution for the most promising approach in the notes.'; }
    log(`[primary-manage] ${status}${status === 'continue' ? `, next: ${nxt.slice(0, 60)}` : ''}`);
    return { status, nxt, curated };
  };
  const summarizeCutoff = async (reply, taskDesc) => {
    const txt = stripThink(reply) || reply;
    const snippet = txt.length <= 9000 ? txt : `${txt.slice(0, 3500)}\n...[middle omitted]...\n${txt.slice(-5500)}`;
    const s = (await call('cutoff_summary', [{ role: 'system', content: CUTOFF_SYSTEM }, { role: 'user', content: `TASK: ${taskDesc}\n\nCUT-OFF ATTEMPT:\n${snippet}` }], TEMPS.cutoff_summary)).content;
    return stripThink(s).trim() || '(the cut-off attempt could not be summarized)';
  };
  // a worker, or the finisher
  const work = async (task, finalize = false) => {
    const cur = currentWork(ws, spec);
    const goal = finalize ? 'Produce the DEFINITIVE final solution now, using all notes and current work.' : `Complete this task: ${task.desc}`;
    const system = workerSystem(spec);
    const user = `PROBLEM:\n${problem}\n\nPLAN:\n${ws.read('plan.md')}\n\nNOTES:\n${ws.read('notes.md')}\n\nCURRENT WORK:\n${cur || '(none yet)'}\n\nYOUR TASK: ${goal}`;
    const role = finalize ? 'finalize' : `worker:${task.id}`;
    const messages = [{ role: 'system', content: system }, { role: 'user', content: user }];
    const r = await call(role, messages, TEMPS.worker, worker ? { role, system, user, finalize, task, temperature: TEMPS.worker } : null);
    const reply = r.content;
    const sec = sections(reply);
    let wrote = false;
    if (spec.kind === 'code') {
      const code = extractPy(sec.CODE || '') || extractPy(reply);
      if (code) { ws.write('solution.py', code); wrote = true; }
    } else {
      let ans = String(sec.ANSWER || '').trim();
      if (spec.kind === 'math') {
        if (!ans && ANS_RE.test(reply) && reply.length < GVS5H.maxAnswerChars) ans = stripThink(reply).trim();
        if (ans && (ANS_RE.test(ans) || !ws.read('answer.md').trim())) { ws.write('answer.md', ans); wrote = true; }
      } else if (ans) { ws.write('answer.md', ans); wrote = true; }
    }
    if (sec.NOTES && r.finish !== 'length') ws.write('notes.md', sec.NOTES.trim().slice(0, GVS5H.maxPlanChars * 2) + '\n');
    const nexts = bullets(sec.NEXT || '').filter((b) => b.toLowerCase() !== 'none');
    const status = String(sec.STATUS ?? 'continue').trim().toLowerCase();
    if (r.finish === 'length' && !finalize) {
      const digest = await summarizeCutoff(reply, task.desc);
      const summary = `worker EXCEEDED THE TOKEN LIMIT and was cut off before finishing task: ${task.desc.slice(0, 80)}. No complete solution was produced -- the approach was too long to finish in one call, so prefer a simpler or different approach next. Summary of its partial thinking: ${digest.slice(0, 500)}`;
      log(`[worker] task ${task.id} -> CUT OFF at token limit; summarized thinking, told manager`);
      return { status: 'continue', nexts, summary, wrote };
    }
    const summary = `worker reported '${status}' on: ${task.desc.slice(0, 80)}. ${String(sec.NOTES || '').slice(0, 200)}`;
    log(`[worker] task ${task.id} -> ${status}, +${nexts.length} next steps`);
    return { status, nexts, summary, wrote };
  };

  let tasks = await plan();
  const proposals = await ideate();
  let { status, nxt, curated } = await manage(tasks, proposals, 'ideation complete');
  tasks = curated;
  ws.write('tasks.json', JSON.stringify(tasks, null, 2));
  let iters = 0, prev = null, stop = '';
  const tests = [];
  while (status === 'continue' && nxt && iters < maxIters) {
    if (prev !== null && nxt.trim().toLowerCase() === prev.trim().toLowerCase()) { stop = 'repeat'; log(`[primary] reissued the same task; no progress, stopping after ${iters} iters`); break; }
    prev = nxt;
    iters += 1;
    const task = { id: iters, desc: nxt, status: 'in_progress', result: '' };
    const w = await work(task);
    let summary = w.summary, res = null;
    if (runSamples && w.wrote) {
      res = await runSamples(ws);
      if (res?.ran) { summary = sampleFeedback(res) + summary; tests.push({ iter: iters, ...res }); log(`[samples] ${res.passed}/${res.total} public tests passed`); }
    }
    ({ status, nxt, curated } = await manage(tasks, w.nexts, summary));
    tasks = curated;
    if (res?.ran && res.passed < res.total && status === 'done') {
      status = 'continue';
      if (!nxt) nxt = 'The solution fails the public sample tests; fix it or try a different approach.';
      log("[primary-manage] overriding 'done' -- sample tests still failing");
    }
    ws.write('tasks.json', JSON.stringify(tasks, null, 2));
  }
  if (!stop) stop = status === 'done' ? 'done' : iters >= maxIters ? 'budget' : 'no-task';
  let finalized = false;
  if (status === 'done' && hasAnswer(ws, spec)) log('[finalize] skipped (primary marked done)');
  else { await work({ id: 0, desc: 'finalize' }, true); finalized = true; }

  const recs = ws.transcript().filter((r) => !r._meta);
  const answer = spec.kind === 'code' ? (ws.read('solution.py') ? `\`\`\`python\n${ws.read('solution.py')}\n\`\`\`` : '') : ws.read('answer.md');
  return { answer, status, stop, iters, finalized, tests, ws, calls: recs.length, truncated: recs.filter((r) => r.finish_reason === 'length').length, finish: recs.at(-1)?.finish_reason ?? null };
}

// The most brain calls one run can make: plan, brainstorm, first manage, then per round a worker, maybe a cut-off
// summary, and a manage; then the finisher. The paper's "up to ten rounds".
export const maxCalls = (maxIters = GVS5H.maxIters) => 3 + maxIters * 3 + 1;

// Thinking per role on Bob's engine. The paper ran every role with reasoning on (Qwen3.8 27B "sent no reasoning_effort",
// the template default). Bob's standing rule (the owner, Nov 30 and Dec 1; Qwen 4 Dec 8): thinking is for planning and
// never at its maximum, and the doing is off. So the manager and the brainstorm think at 'medium' and the worker,
// finisher and cut-off summary don't think. `paper: true` (the benchmark check) sends the paper's setting: on for all.
export function gvs5hThink(role, { paper = false } = {}) {
  if (paper) return true;
  return PLAN_ROLES.includes(roleOf(role)) ? 'medium' : false;
}

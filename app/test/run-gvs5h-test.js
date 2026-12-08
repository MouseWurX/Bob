// Dec 8 2026: Magnus = GVS5H (src/gvs5h.js), Maximus = GVS5H plus a judge from another family (src/maximus-judge.js).
// The loop runs here on fake brains and an in-memory ledger: nothing reads the real computer.
import path from 'node:path';
import { GVS5H, TEMPS, CODE_SPEC, MATH_SPEC, jobSpec, sections, bullets, extractPy, parseTasks, stripCode, planSystem, ideationSystem, manageSystem, workerSystem, formatRule, Ledger, runGvs5h, sampleFeedback, pyRepr, maxCalls, gvs5hThink } from '../src/gvs5h.js';
import { gvs5hOn, gvs5hLevel, teamProblem, filesTouched, testsPassed } from '../src/gvs5h-bob.js';
import { stepThink } from '../src/step-thinking.js';
import { OPT_IN } from '../src/crash-catch.js';
import { HELP } from '../public/help-content.js';
import { TOOLS } from '../src/llama-tools.js';
import { familyKey, jobRecord, readVerdict, pickJudge, runMaximus, againTask, JUDGE_ANSWER_ROOM } from '../src/maximus-judge.js';

let pass = 0, fail = 0;
const check = (name, ok) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); };

// An in-memory folder for the ledger.
function memFs() {
  const files = new Map();
  return {
    files,
    mkdirSync() {},
    readFileSync(p) { if (!files.has(p)) { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; } return files.get(p); },
    writeFileSync(p, c) { files.set(p, String(c)); },
    appendFileSync(p, c) { files.set(p, (files.get(p) || '') + String(c)); }
  };
}
const ledger = () => new Ledger(path.join('mem', 'ws'), { fsx: memFs() });

// ---- the paper's numbers and words ----
check('paper budget: 10 rounds, 12 tasks, plan 4,000 chars, strict format as in the pinned runs', GVS5H.maxIters === 10 && GVS5H.maxTasks === 12 && GVS5H.maxPlanChars === 4000 && GVS5H.strict === true);
check('paper temperatures: plan 0.3, brainstorm 0.4, manage/worker/finish 0.2', TEMPS.primary_plan === 0.3 && TEMPS.ideation === 0.4 && TEMPS.primary_manage === 0.2 && TEMPS.worker === 0.2 && TEMPS.finalize === 0.2);
check('most calls in one run: 3 + 3 a round + the finisher', maxCalls() === 34);
check('manager prompt word for word', planSystem(CODE_SPEC, false) === 'You are the PRIMARY orchestrator (manager) of a small team of workers, all expert at competitive programming. Given a problem, produce a short overarching plan to solve it, then a task list the workers can pick up. Respond with EXACTLY these sections:\n### PLAN\n<3-6 sentence strategy>\n### TASKS\n<3-6 bullet tasks, each a concrete unit of work>');
check('strict format rule appended', planSystem(MATH_SPEC).endsWith(formatRule('PLAN', 'TASKS')) && formatRule('A', 'B', 'C').includes("'### A', then the literal line '### B', then the literal line '### C'"));
check('brainstorm forbids code', ideationSystem(false).startsWith('You are the FIRST WORKER. Do NOT solve the problem and do NOT write any code.'));
check('manager treats sample tests as ground truth', manageSystem(false).includes('Treat it as ground truth') && manageSystem(false).includes('### STATUS\n<done|continue>'));
check('worker prompt: code wants one full program; job wants an answer', workerSystem(CODE_SPEC).startsWith('You are a WORKER subagent, You are an elite competitive programmer.') && workerSystem(CODE_SPEC).includes('### CODE') && workerSystem(jobSpec('Sam')).includes('### ANSWER') && !workerSystem(jobSpec()).includes('ANSWER: line'));

// ---- the parsers ----
const s = sections('<think>x</think>\n### PLAN\nDo it.\n**TASKS**:\n- a\n- b\nSTATUS:\ndone');
check('sections: ### and **bold** and ALLCAPS: headers, thinking stripped', s.PLAN === 'Do it.' && s.TASKS === '- a\n- b' && s.STATUS === 'done');
check('bullets: - * and numbers', JSON.stringify(bullets('- a\n* b\n3. c\n4) d\nplain')) === '["a","b","c","d"]');
check('extractPy: the first python block', extractPy('x\n```python\nprint(1)\n```\n```python\nprint(2)\n```') === 'print(1)');
check('parseTasks: [done] [todo] [wip]', JSON.stringify(parseTasks('- [done] a\n- [todo] b\n- [in progress] c\n- d').map((t) => t.status)) === '["done","pending","in_progress","pending"]');
check('stripCode leaves the approach only', stripCode('use DP ```python\nx\n``` ok') === 'use DP [code omitted -- approach only] ok');
check("pyRepr writes Python's repr", pyRepr('1 2\n') === "'1 2\\n'" && pyRepr("it's") === '"it\'s"');
check('sample feedback says WRONG on a fail', sampleFeedback({ ran: true, passed: 1, total: 2, fail: { input: '3\n', expected: '6', got: '5' } }).startsWith('[SAMPLE TESTS: FAILED -- passed 1/2. The current solution is WRONG.') && sampleFeedback({ ran: true, passed: 2, total: 2 }).includes('PASSED all 2'));

// ---- thinking per role ----
check('plan roles think at medium, doing roles never (Bob rule); paper mode thinks on every role', gvs5hThink('primary_plan') === 'medium' && gvs5hThink('ideation') === 'medium' && gvs5hThink('primary_manage') === 'medium' && gvs5hThink('worker:3') === false && gvs5hThink('finalize') === false && gvs5hThink('cutoff_summary') === false && gvs5hThink('worker:1', { paper: true }) === true);

// ---- the loop on fake brains ----
const script = (replies) => { const asked = []; return { asked, ask: async ({ role, messages, temperature }) => { asked.push({ role, temperature, messages }); const r = replies[role.replace(/:\d+$/, '')]; const v = typeof r === 'function' ? r(asked) : r; return typeof v === 'string' ? { content: v } : v; } }; };
{
  let manages = 0;
  const b = script({
    primary_plan: '### PLAN\nSort and sweep.\n### TASKS\n- write it\n- test it',
    ideation: '### NOTES\nCore: overlap.\n```python\nx\n```\n### NEXT\n- sweep line\n- segment tree',
    primary_manage: () => (++manages === 1 ? '### STATUS\ncontinue\n### NEXT\n- Write the sweep\n### TASKS\n- [todo] Write the sweep' : manages === 2 ? '### STATUS\ndone\n### NEXT\n\n### TASKS\n- [done] Write the sweep' : '### STATUS\ndone\n### TASKS\n- [done] Fix'),
    worker: '### CODE\n```python\nprint(int(input())*2)\n```\n### NOTES\n- **Sweep:** works\n### NEXT\n- none\n### STATUS\nsolved'
  });
  let runs = 0;
  const runSamples = async () => (++runs === 1 ? { ran: true, passed: 0, total: 1, fail: { input: '3', expected: '6', got: '5' } } : { ran: true, passed: 1, total: 1 });
  const ws = ledger();
  const r = await runGvs5h({ problem: 'Double it.', spec: CODE_SPEC, ask: b.ask, ws, runSamples });
  const roles = b.asked.map((a) => a.role);
  check('loop: plan, brainstorm, manage, then worker+manage rounds', JSON.stringify(roles.slice(0, 4)) === '["primary_plan","ideation","primary_manage","worker:1"]');
  check("a failing sample test overrides the manager's done", roles.filter((x) => x === 'primary_manage').length === 3 && roles.includes('worker:2'));
  check('the manager saw the tester\'s FAILED line', b.asked.filter((a) => a.role === 'primary_manage')[1].messages[1].content.includes('LATEST WORKER RESULT: [SAMPLE TESTS: FAILED'));
  check('done with an answer on disk: the finisher is skipped', !roles.includes('finalize') && r.stop === 'done' && !r.finalized);
  check('ledger files written', ws.read('plan.md') === 'Sort and sweep.' && ws.read('solution.py').includes('print(') && ws.read('notes.md').includes('**Sweep:**') && JSON.parse(ws.read('tasks.json'))[0].status === 'done');
  check('brainstorm notes keep no code', ws.read('notes.md') !== '' && !b.asked.find((a) => a.role === 'primary_manage').messages[1].content.includes('```'));
  check('every call is in the transcript, word for word', r.calls === b.asked.length && ws.transcript().filter((x) => !x._meta).every((x) => x.request && 'response' in x));
  check('temperatures as the paper sends them', b.asked.every((a) => a.temperature === TEMPS[a.role.replace(/:\d+$/, '')]));
  check('answer is the program, fenced', r.answer.startsWith('```python\n'));
}
{
  // The same task twice in a row stops the loop (the paper's no-progress guard), and the finisher writes the answer.
  const b = script({
    primary_plan: '### PLAN\nP\n### TASKS\n- t',
    ideation: '### NOTES\nn\n### NEXT\n- a',
    primary_manage: '### STATUS\ncontinue\n### NEXT\n- Same task\n### TASKS\n- [todo] Same task',
    worker: '### ANSWER\nworking\nANSWER: 12\n### NOTES\n- **x:** y\n### NEXT\n- none\n### STATUS\ncontinue',
    finalize: '### ANSWER\nfinal\nANSWER: 12\n### NOTES\n- **x:** y\n### NEXT\n- none\n### STATUS\nsolved'
  });
  const r = await runGvs5h({ problem: 'AIME', spec: MATH_SPEC, ask: b.ask, ws: ledger() });
  check('no-progress guard: same task reissued stops after one round', r.stop === 'repeat' && r.iters === 1);
  check('finisher runs when the loop ends without done', r.finalized && b.asked.at(-1).role === 'finalize' && r.answer.includes('ANSWER: 12'));
}
{
  // A worker cut off at the length limit: notes are kept, a fresh cut-off summary goes to the manager.
  let m = 0;
  const b = script({
    primary_plan: '### PLAN\nP\n### TASKS\n- t', ideation: '### NOTES\nkeep me\n### NEXT\n- a',
    primary_manage: () => (++m < 3 ? `### STATUS\ncontinue\n### NEXT\n- task ${m}\n### TASKS\n- [todo] task` : '### STATUS\ndone\n### TASKS\n- [done] task'),
    worker: () => ({ content: '### CODE\n```python\nprint(1)\n```\n### NOTES\n- **lost:** x', finish: 'length' }),
    cutoff_summary: 'It tried a heap.'
  });
  const ws = ledger();
  await runGvs5h({ problem: 'p', spec: CODE_SPEC, ask: b.ask, ws });
  check('cut-off: summary call made and told to the manager', b.asked.some((a) => a.role === 'cutoff_summary') && b.asked.filter((a) => a.role === 'primary_manage')[1].messages[1].content.includes('EXCEEDED THE TOKEN LIMIT') && ws.read('notes.md').includes('keep me'));
}
{
  // Bob's tool-using worker plugs in where the paper's worker call was; the rest of the loop is the same.
  const b = script({ primary_plan: '### PLAN\nP\n### TASKS\n- t', ideation: '### NOTES\nn\n### NEXT\n- a', primary_manage: (a) => (a.filter((x) => x.role === 'primary_manage').length === 1 ? '### STATUS\ncontinue\n### NEXT\n- Edit the file\n### TASKS\n- [todo] Edit the file' : '### STATUS\ndone\n### TASKS\n- [done] Edit the file') });
  const seen = [];
  const worker = async (w) => { seen.push(w); return { content: '### ANSWER\nI changed the port to 8080 (read back: 8080).\n### NOTES\n- **port:** 8080\n### NEXT\n- none\n### STATUS\nsolved', steps: ['edit_file config.json -> ok'] }; };
  const ws = ledger();
  const r = await runGvs5h({ problem: 'Change the port.', spec: jobSpec('Sam'), ask: b.ask, worker, ws });
  check('tool worker gets the paper\'s worker prompt and task', seen[0].system.startsWith('You are a WORKER subagent, doing Sam\'s job with your tools.') && seen[0].user.endsWith('YOUR TASK: Complete this task: Edit the file') && seen[0].temperature === 0.2);
  check('tool worker steps are kept in the transcript', ws.transcript().some((x) => x.steps?.[0] === 'edit_file config.json -> ok') && r.answer.includes('8080'));
}

// ---- the judge ----
check('families: Qwen 3.6 and Qwen 4 are one family; Inkling and Gemma are not Qwen', familyKey('qwen3.6-35b-a3b') === familyKey('Qwen4-35B-A3B-Q4_K_M.gguf') && familyKey('inkling-2-mini') === 'inkling' && familyKey('x.gguf', { arch: 'gemma4' }) === 'gemma');
{
  const ws = ledger();
  ws.fresh('Do the job');
  ws.write('plan.md', 'the plan'); ws.write('notes.md', 'the notes');
  ws.record({ role: 'worker:1', request: [{ role: 'user', content: 'YOUR TASK: x' }], response: 'did x', reasoning: 'because y', steps: ['read_file a.js'] });
  const rec = jobRecord({ task: 'Do the job', ws, files: [{ path: 'a.js', how: 'changed', text: 'let a = 1;' }], tests: [{ name: 'npm test', ok: false, output: '1 failing' }], answer: 'Done.' });
  check('the judge reads the whole job: task, plan, notes, files, tests, reasoning, tool calls, answer', ['Do the job', 'the plan', 'the notes', 'a.js (changed)', 'let a = 1;', 'npm test: FAILED', '1 failing', 'because y', 'read_file a.js', 'Done.'].every((x) => rec.includes(x)));
}
check('verdict: pass/fail read; unreadable counts as fail', readVerdict('### VERDICT\npass\n### FINDINGS\nok').verdict === 'pass' && readVerdict('### VERDICT\n**FAIL**\n### FINDINGS\n- off by one').findings === '- off by one' && readVerdict('looks fine').verdict === 'fail');
{
  const worker = { model: 'qwen4-35b', billions: 35 };
  const candidates = [
    { model: 'qwen3.6-27b', billions: 27 },
    { model: 'inkling-2-mini', billions: 30 },
    { model: 'gemma4-31b', billions: 31 },
    { model: 'gpt-oss-20b', billions: 20 },
    { model: 'gpt-oss-120b', billions: 120 },
    { model: 'no-tokenizer', billions: 32 }
  ];
  const tokens = { 'qwen3.6-27b': 50000, 'inkling-2-mini': 70000, 'gemma4-31b': 52000, 'gpt-oss-20b': 48000, 'gpt-oss-120b': 48000 };
  const ctxs = { 'qwen3.6-27b': 262144, 'inkling-2-mini': 65536, 'gemma4-31b': 131072, 'gpt-oss-20b': 131072, 'gpt-oss-120b': 131072 };
  const counted = [];
  const r = await pickJudge({ worker, candidates, record: 'x', count: (m) => { counted.push(m); return tokens[m] ?? null; }, room: (m, need) => ({ ctx: ctxs[m], fits: true, need }) });
  check('each judge counted with its own tokenizer', counted.length === 6);
  check('a judge that loads at 64k is out for a 70k+answer record', r.ruled.some((x) => x.model === 'inkling-2-mini' && x.why.includes('78,')));
  check("can't count = ruled out, never guessed", r.ruled.some((x) => x.model === 'no-tokenizer'));
  check('same family as the worker is ruled out', r.ruled.some((x) => x.model === 'qwen3.6-27b' && /same family/.test(x.why)));
  check('closest strength from another family wins', r.pick?.model === 'gemma4-31b' && r.need === 52000 + JUDGE_ANSWER_ROOM);
  const none = await pickJudge({ worker, candidates: [{ model: 'inkling-2-mini', billions: 30 }], record: 'x', count: () => 200000, room: () => ({ ctx: 131072 }) });
  check('no judge fits: none picked, and why is said', none.pick === null && none.ruled.length === 1);
  const roomless = await pickJudge({ worker, candidates: [{ model: 'gemma4-31b', billions: 31 }], record: 'x', count: () => 1000, room: () => ({ ctx: 131072, fits: false }) });
  check("a judge that won't load on this device is out", roomless.pick === null);
}
{
  // Maximus: fail -> another unmodified GVS5H round with the findings -> pass.
  const asked = [];
  const verdicts = ['### VERDICT\nfail\n### FINDINGS\n- misses empty input', '### VERDICT\npass\n### FINDINGS\nall good'];
  const r = await runMaximus({ task: 'Write it', gvs: async ({ task, round }) => { asked.push(task); return { answer: `v${round}`, ws: ledger(), calls: 5 }; }, judge: async () => verdicts.shift() });
  check('Maximus: a fail sends it back with the findings, then passes', r.stop === 'pass' && r.rounds.length === 2 && asked[1] === againTask('Write it', '- misses empty input', 1) && asked[1].startsWith('Write it'));
  const t = await runMaximus({ task: 'T', gvs: async ({ round }) => ({ answer: `a${round}`, ws: ledger() }), judge: async () => '### VERDICT\npass\n### FINDINGS\nok', tests: async (res) => [{ name: 'npm test', ok: res.answer === 'a2', output: res.answer === 'a2' ? 'ok' : '2 failing' }] });
  check('real tests beat the judge: a pass with failing tests is a fail', t.rounds[0].verdict === 'pass' && t.rounds[0].testsFail && t.stop === 'pass' && t.rounds.length === 2);
  const stuck = await runMaximus({ task: 'T', gvs: async () => ({ answer: 'same', ws: ledger() }), judge: async () => '### VERDICT\nfail\n### FINDINGS\n- x' });
  check('no count ends it; stuck (same answer or findings twice) does, and says so', stuck.stop === 'stuck' && stuck.rounds.length === 2);
}

// ---- in Bob: off by default, owner's own jobs at High/Max only ----
const on = { gvs5hEffort: true };
check('off unless switched on (and switched off by the crash catcher)', !gvs5hOn({}) && gvs5hOn(on) && OPT_IN.includes('gvs5hEffort'));
check('Magnus = High, Maximus = Extreme; Low/Medium, side jobs and guests untouched', gvs5hLevel(on, { effort: 'high' }) === 'magnus' && gvs5hLevel(on, { effort: 'extreme' }) === 'maximus' && gvs5hLevel(on, { effort: 'medium' }) === null && gvs5hLevel(on, { effort: 'high', side: true }) === null && gvs5hLevel(on, { effort: 'high', guest: {} }) === null && gvs5hLevel({}, { effort: 'high' }) === null);
check("the worker's loop never thinks (job flag wins over every other rule)", stepThink({ soloEffort: true }, { think: 'high', job: { effort: 'extreme', gvs5hThink: false } }) === false);
check('the team gets the ask, with the recent chat above it', teamProblem([{ role: 'user', content: 'make a.js' }, { role: 'assistant', content: 'Done.' }, { role: 'assistant', content: '', tool_calls: [{}] }], 'now add tests').endsWith('### The ask\nnow add tests') && teamProblem([], 'x') === 'x');
check('files read and changed come from the worker\'s own calls', JSON.stringify(filesTouched([{ role: 'assistant', tool_calls: [{ function: { name: 'read_file', arguments: '{"path":"a.js"}' } }, { function: { name: 'edit_file', arguments: { path: 'a.js' } } }, { function: { name: 'read_file', arguments: { path: 'b.md' } } }, { function: { name: 'web_search', arguments: { q: 'x' } } }] }])) === '[{"path":"a.js","how":"changed"},{"path":"b.md","how":"read"}]');
check('tests pass only on exit code 0', testsPassed('Finished with exit code 0 (success).') && !testsPassed('Finished with exit code 1.'));
check('the judge counts with llama-tokenize', TOOLS.tokenize?.names?.includes('llama-tokenize'));
{
  const all = HELP.map((h) => h.html).join('\n');
  check('Help, FAQ and glossary cover it', HELP.some((h) => h.id === 'faq-gvs5h') && all.includes('<dt>GVS5H</dt>') && all.includes('Magnus and Maximus by the GVS5H paper'));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);

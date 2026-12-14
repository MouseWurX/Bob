// Dec 6 2026: the parent council (model-lab/council.mjs, src/lab-council.js, the Workbench's "Teach with parents").
// The plan's rules (one parent per kind of job; Claude, Gemini, OpenAI and OpenRouter refused; a paid parent needs a key
// and a cap), the objective checks before any parent sees an answer (hidden code tests, tool calls, lookups that open a
// page, closed thinking), a whole run with a fake child and fake parents (pairs, marked answers and rewards in the shape
// the Forge's preference heal reads, the cap, a check parent's flag), and the routes (the pay switch, keys never written).
// No network, no key, no brain: every reply comes from an injected fake.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cleanPlan, planProblems, readJobs, gate, runCode, runCouncil, estimate, rankPrompt, readVerdict, closedWhy, GROUPS } from '../model-lab/council.mjs';
import { councilRoute } from '../src/lab-council.js';
import { TOOLS, createBench } from '../public/lab-bench.js';

let pass = 0, fail = 0;
const ok = (name, cond, more = '') => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${more ? ` ${more}` : ''}`); } };
const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-council-'));
const starter = path.join(app, 'model-lab', 'council-jobs.jsonl');
const lines = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const hasPython = spawnSync(process.platform === 'win32' ? 'python' : 'python3', ['--version']).status === 0;

// ---- the plan ----
const mm = { name: 'MiniMax M4', where: 'minimax', jobs: ['code', 'lookup'], role: 'judge' };
const base = { child: { url: 'http://127.0.0.1:8080/v1' }, groups: ['code', 'lookup'], cap_usd: 3, parents: [mm] };
ok('a full plan with a key has no problems', planProblems(cleanPlan(base), { env: { MINIMAX_API_KEY: 'x' } }).length === 0, JSON.stringify(planProblems(cleanPlan(base), { env: { MINIMAX_API_KEY: 'x' } })));
ok('MiniMax with no key is a problem', planProblems(cleanPlan(base), { env: {} }).some((p) => /MiniMax key/.test(p)));
ok('a paid parent needs a cap', planProblems(cleanPlan({ ...base, cap_usd: 0 }), { env: { MINIMAX_API_KEY: 'x' } }).some((p) => /most you'll spend/.test(p)));
const two = cleanPlan({ ...base, parents: [mm, { name: 'Qwen 4', where: 'local', url: 'http://127.0.0.1:8081/v1', jobs: ['code'], role: 'judge' }] });
ok('two parents grading the same jobs is refused, naming which parents', planProblems(two, { env: { MINIMAX_API_KEY: 'x' } }).some((p) => /two parents \(Parent 1 \(MiniMax M4\) and Parent 2 \(Qwen 4\)\)/.test(p)));
const claude = cleanPlan({ ...base, parents: [{ name: 'Claude', where: 'local', url: 'https://api.anthropic.com/v1', jobs: ['code', 'lookup'] }] });
ok('Claude is refused as a parent (its terms)', planProblems(claude).some((p) => /Anthropic/.test(p)));
ok('Gemini, OpenAI and OpenRouter are refused', ['https://generativelanguage.googleapis.com/v1beta/openai', 'https://api.openai.com/v1', 'https://openrouter.ai/api/v1'].every((u) => closedWhy(u)));
ok('a local engine and MiniMax are allowed', !closedWhy('http://127.0.0.1:8081/v1') && !closedWhy('https://api.minimax.io/v1'));
ok('a local parent with no address is a problem', planProblems(cleanPlan({ ...base, parents: [{ where: 'local', jobs: ['code', 'lookup'] }] })).some((p) => /address/.test(p)));
ok('a job kind with no parent is said', planProblems(cleanPlan({ ...base, parents: [{ ...mm, jobs: ['code'] }] }), { env: { MINIMAX_API_KEY: 'x' } }).some((p) => /No parent grades Looking things up/.test(p)));
ok('a check parent grades no style', cleanPlan({ ...base, parents: [{ ...mm, role: 'check' }] }).parents[0].role === 'check');

// ---- the jobs ----
const jobs = lines(starter);
ok('the starter set has code and lookup jobs', jobs.filter((j) => j.group === 'code').length >= 8 && jobs.filter((j) => j.group === 'lookup').length >= 8);
ok('every starter job has a check', jobs.every((j) => j.check?.kind));
let threw = ''; try { readJobs(path.join(tmp, 'held-out.jsonl'), cleanPlan(base)); } catch (e) { threw = e.message; }
ok('held-out tests are never used to teach', /never used to teach/.test(threw));
ok('readJobs keeps only the picked kinds', readJobs(starter, cleanPlan({ ...base, groups: ['code'] })).every((j) => j.group === 'code'));

// ---- the checks ----
const right = {
  'council-code-py-slug': "import re\ndef slugify(text):\n    return re.sub(r'[^a-z0-9]+', '-', text.lower()).strip('-')",
  'council-code-py-merge': 'def merge_ranges(r):\n    out = []\n    for a, b in sorted(r):\n        if out and a <= out[-1][1]: out[-1][1] = max(out[-1][1], b)\n        else: out.append([a, b])\n    return out',
  'council-code-py-roman': "def to_roman(n):\n    v=[(1000,'M'),(900,'CM'),(500,'D'),(400,'CD'),(100,'C'),(90,'XC'),(50,'L'),(40,'XL'),(10,'X'),(9,'IX'),(5,'V'),(4,'IV'),(1,'I')]\n    s=''\n    for a,b in v:\n        while n>=a: s+=b; n-=a\n    return s",
  'council-code-py-csv': "def parse_line(line):\n    out, cur, q, i = [], '', False, 0\n    while i < len(line):\n        c = line[i]\n        if q:\n            if c == '\"' and i + 1 < len(line) and line[i+1] == '\"': cur += '\"'; i += 1\n            elif c == '\"': q = False\n            else: cur += c\n        elif c == '\"': q = True\n        elif c == ',': out.append(cur); cur = ''\n        else: cur += c\n        i += 1\n    out.append(cur)\n    return out",
  'council-code-js-debounce': 'function chunk(list, size) { const out = []; for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size)); return out; }',
  'council-code-js-deep': "function deepGet(obj, path, fallback) { let v = obj; for (const k of path.split('.')) { if (v == null) return fallback; v = v[k]; } return v == null ? fallback : v; }",
  'council-code-js-dur': "function parseDuration(t) { if (!/^(\\s*\\d+[hms]\\s*)+$/.test(t)) throw new Error('bad'); let s = 0; for (const m of t.matchAll(/(\\d+)([hms])/g)) s += Number(m[1]) * { h: 3600, m: 60, s: 1 }[m[2]]; return s; }",
  'council-code-js-lru': 'class LRU { constructor(n) { this.n = n; this.m = new Map(); } get(k) { if (!this.m.has(k)) return undefined; const v = this.m.get(k); this.m.delete(k); this.m.set(k, v); return v; } set(k, v) { this.m.delete(k); this.m.set(k, v); if (this.m.size > this.n) this.m.delete(this.m.keys().next().value); } }'
};
const codeAns = (lang, code) => ({ content: `Here it is:\n\`\`\`${lang}\n${code}\n\`\`\`` });
for (const j of jobs.filter((x) => x.group === 'code')) {
  if (j.check.lang === 'python' && !hasPython) { console.log(`SKIP ${j.id} (no Python here)`); continue; }
  const g = gate(j, codeAns(j.check.lang === 'js' ? 'js' : 'python', right[j.id]));
  ok(`a right answer passes ${j.id}'s hidden tests`, g.ok === true, g.why);
}
const lru = jobs.find((j) => j.id === 'council-code-js-lru');
ok('a wrong answer fails the hidden tests', gate(lru, codeAns('js', 'class LRU { constructor(){} get(){ return 1; } set(){} }')).ok === false);
ok('no code block fails', /no code block/.test(gate(lru, { content: 'Use a Map.' }).why));
ok('a stuck answer fails with the loop guard', runCode({ lang: 'js', code: 'while (true) {}', tests: '' }, { guardMs: 1500 }).ok === false);
ok('unclosed thinking fails', /never closed/.test(gate(lru, { content: '<think>hmm' }).why));
const call = (name, args) => ({ content: '', tool_calls: [{ type: 'function', function: { name, arguments: JSON.stringify(args) } }] });
const godot = jobs.find((j) => j.id === 'council-lookup-godot'), paris = jobs.find((j) => j.id === 'council-lookup-paris'), open = jobs.find((j) => j.id === 'council-lookup-open-godot');
ok('a lookup that searches passes', gate(godot, call('web_search', { query: 'Godot latest stable' })).ok === true);
ok('a lookup answered from memory fails', gate(godot, { content: 'Godot 4.2.' }).ok === false);
ok('a search with no words fails', /missing query/.test(gate(godot, call('web_search', {})).why));
ok('a tool it wasn\'t given fails', /wasn't given/.test(gate(godot, call('delete_file', { path: 'x' })).why));
ok('opening a page from the results passes', gate(open, call('fetch_page', { url: open.check.urls[0] })).ok === true);
ok('answering from snippets fails', /snippets/.test(gate(open, { content: 'Godot supports each release for a while.' }).why));
ok('opening a page not in the results fails', gate(open, call('fetch_page', { url: 'https://example.com' })).ok === false);
ok('something it should know, answered without a tool, passes', gate(paris, { content: 'Paris.' }).ok === true);
ok('searching for something it should know fails', gate(paris, call('web_search', { query: 'capital of France' })).ok === false);

// ---- parents' replies ----
ok('a verdict is read past thinking and words', readVerdict('<think>A is weak</think>Sure: {"ranking":["B","A"],"scores":{"A":3,"B":9}}').scores.B === 9);
ok('a reply with no JSON is no verdict', readVerdict('B is best') === null);
const rp = rankPrompt(godot, [{ content: 'one' }, { content: 'two' }], GROUPS.lookup.judge);
ok('the rank prompt shows the job and lettered answers', /Answer A/.test(rp[1].content) && /Answer B/.test(rp[1].content) && /latest stable version of Godot/.test(rp[1].content));
const est = estimate(cleanPlan(base), jobs);
ok('the cost is guessed per paid parent, a few dollars at most for the starter set', est.usd > 0 && est.usd < 5 && est.per['MiniMax M4'] === est.usd, JSON.stringify(est));
ok('local parents cost nothing', estimate(cleanPlan({ ...base, parents: [{ ...mm, where: 'local', url: 'http://127.0.0.1:1/v1' }] }), jobs).usd === 0);

// ---- a whole run with a fake child and fake parents ----
function fakes({ flag = false } = {}) {
  const seen = { child: 0, parent: 0, keys: [] };
  const post = async (url, body, o = {}) => {
    if (url.startsWith('http://127.0.0.1:8080')) {
      const j = jobs.find((x) => JSON.stringify(x.messages) === JSON.stringify(body.messages)); const n = seen.child++ % 3;
      if (j.group === 'code') return { choices: [{ message: { content: n === 0 ? 'no idea' : `\`\`\`${j.check.lang === 'js' ? 'js' : 'python'}\n${right[j.id]}\n\`\`\`${n === 2 ? '\nA much longer explanation.' : ''}` } }] };
      if (j.check.kind === 'answer') return { choices: [{ message: n === 0 ? { content: '', tool_calls: [{ function: { name: 'web_search', arguments: '{"query":"x"}' } }] } : { content: n === 1 ? 'Paris. 100.' : 'It is Paris, and water boils at 100 C at sea level.' } }] };
      if (j.check.kind === 'open') return { choices: [{ message: n === 0 ? { content: 'From the snippets: a while.' } : { content: '', tool_calls: [{ function: { name: 'fetch_page', arguments: JSON.stringify({ url: j.check.urls[n - 1] }) } }] } }] };
      return { choices: [{ message: n === 0 ? { content: 'Godot 3.5.' } : { content: '', tool_calls: [{ function: { name: 'web_search', arguments: JSON.stringify({ query: n === 1 ? 'godot' : 'Godot latest stable release' }) } }] } }] };
    }
    seen.parent++; seen.keys.push(o.key);
    if (/Flag an answer only/.test(body.messages[1].content)) return { choices: [{ message: { content: flag ? '{"flagged":["A"],"why":{"A":"made up a version"}}' : '{"flagged":[]}' } }], usage: { prompt_tokens: 3000, completion_tokens: 500 } };
    return { choices: [{ message: { content: '<think>…</think>{"ranking":["A","B"],"scores":{"A":9,"B":4}}' } }], usage: { prompt_tokens: 4000, completion_tokens: 1000 } };
  };
  return { post, seen };
}
const isPy = (j) => j.check?.lang === 'python';
const runJobs = jobs.filter((j) => hasPython || !isPy(j));
const f1 = fakes(), out1 = path.join(tmp, 'run1');
const lives = [];
const rep = await runCouncil(cleanPlan({ ...base, answers: 3 }), runJobs, out1, { env: { MINIMAX_API_KEY: 'secret-key-123' }, post: f1.post, live: (x) => lives.push(x) });
ok('every job is done', rep.done === runJobs.length && !rep.stoppedWhy, JSON.stringify(rep).slice(0, 300));
ok('the parent was asked and paid for', f1.seen.parent > 0 && rep.cost > 0 && rep.cost < 3);
ok('the key went to the parent only', f1.seen.keys.every((k) => k === 'secret-key-123'));
const pairs = lines(path.join(out1, 'pairs.jsonl')), kto = lines(path.join(out1, 'kto.jsonl')), rewards = lines(path.join(out1, 'rewards.jsonl')), sets = JSON.parse(fs.readFileSync(path.join(out1, 'toolsets.json'), 'utf8'));
ok('checks make pairs (passed against failed)', pairs.some((p) => p.source === 'council:checks'));
ok('the judge makes pairs (best against worst that passed)', pairs.some((p) => p.source === 'council:MiniMax M4'));
ok('pairs are in make-pairs.mjs\'s shape', pairs.every((p) => p.idea && Array.isArray(p.prompt) && p.chosen[0].role === 'assistant' && p.rejected[0].role === 'assistant' && sets[p.chosen[0].set]));
ok('no system line in the prompt (it lives in toolsets.json)', pairs.every((p) => !p.prompt.some((m) => m.role === 'system')) && Object.values(sets).every((s) => /Bob/.test(s.system)));
ok('lookup tool sets carry the tools', Object.values(sets).some((s) => s.tools.some((t) => t.function.name === 'fetch_page')));
ok('the chosen answer always passed its checks', pairs.every((p) => rewards.find((r) => r.idea === p.idea && r.check === 'pass')));
ok('marked answers: failed ones marked failed, good ones ok', kto.some((k) => k.ok === false) && kto.some((k) => k.ok === true));
ok('rewards: 0 for a failed check, the score out of 10 for a graded pass', rewards.every((r) => (r.check === 'fail' ? r.reward === 0 : r.reward > 0 && r.reward <= 1)) && rewards.some((r) => r.score === 9));
ok('nothing written holds the key', !fs.readdirSync(out1).some((f) => fs.readFileSync(path.join(out1, f), 'utf8').includes('secret-key-123')));
ok('progress went to the live file', lives.length >= runJobs.length && lives.every((l) => l.of === runJobs.length));
const r1 = JSON.parse(fs.readFileSync(path.join(out1, 'report.json'), 'utf8'));
ok('the report splits by kind of job', r1.byGroup.code?.jobs > 0 && r1.byGroup.lookup?.jobs > 0);

const f2 = fakes(), rep2 = await runCouncil(cleanPlan({ ...base, answers: 3, cap_usd: 0.01 }), runJobs, path.join(tmp, 'run2'), { env: { MINIMAX_API_KEY: 'k' }, post: f2.post });
ok('the cap stops the run', /cap/.test(rep2.stoppedWhy) && rep2.done < runJobs.length && rep2.cost < 0.03, JSON.stringify(rep2.stoppedWhy));
const f3 = fakes({ flag: true }), out3 = path.join(tmp, 'run3');
await runCouncil(cleanPlan({ ...base, answers: 3, parents: [mm, { name: 'Facts', where: 'local', url: 'http://127.0.0.1:9/v1', role: 'check' }] }), runJobs.slice(0, 3), out3, { env: { MINIMAX_API_KEY: 'k' }, post: f3.post });
ok('a check parent\'s flag turns an answer into a fail', lines(path.join(out3, 'rewards.jsonl')).some((r) => /Facts flagged it/.test(r.why)));
let n = 0; const rep4 = await runCouncil(cleanPlan(base), runJobs, path.join(tmp, 'run4'), { env: { MINIMAX_API_KEY: 'k' }, post: fakes().post, stopped: () => ++n > 2 });
ok('Stop ends the run after the job it\'s on, and keeps what it made', rep4.stoppedWhy === 'You stopped it.' && rep4.done === 2 && fs.existsSync(path.join(tmp, 'run4', 'pairs.jsonl')));
const rep5 = await runCouncil(cleanPlan(base), runJobs, path.join(tmp, 'run5'), { post: async () => { throw new Error('connection refused'); } });
ok('a child that stops answering ends the run with the reason', /child stopped answering: connection refused/.test(rep5.stoppedWhy));
const rep6 = await runCouncil(cleanPlan(base), runJobs, path.join(tmp, 'run6'), { post: async () => { const e = new Error('connect ECONNREFUSED 127.0.0.1:8080'); e.code = 'ECONNREFUSED'; throw e; } });
ok('a child that isn\'t running is said in plain words', /isn't running at http:\/\/127\.0\.0\.1:8080\/v1/.test(rep6.stoppedWhy) && !/ECONNREFUSED/.test(rep6.stoppedWhy), rep6.stoppedWhy);

// ---- the routes ----
const cfg = { dataDir: path.join(tmp, 'data'), settingsFile: path.join(tmp, 'settings.json'), rentals: { enabled: { runpod: true }, caps: { month: 1, job: 0.5, minutes: 0 }, list: [{ id: 'abc123', service: 'runpod', model: 'Org/Big', name: 'Big on RunPod', card: '80' }] } };
const lab = { cfg, brain: { cfg: { engine: 'llamacpp' }, engine: { url: 'http://127.0.0.1:8080', current: 'qwen4', child: { exitCode: null }, isBusy: () => false }, brainLabel: () => 'Qwen 4 35B' } };
// Fake agents: Bob's own brain as the child and a rented machine as a parent. Their answers come from fakes(), so no
// network and no real brain; the rented one charges 1 cent a reply and its machine 2 cents.
const AGENTS = [{ id: 'own', name: 'Qwen 4 35B (the brain Bob is running now)', kind: 'own', ready: true, teachOk: true }, { id: 'rental:abc123', name: 'Big on RunPod (rented: RunPod)', kind: 'rental', ready: true, teachOk: true }];
const fa = fakes(), asked = [], finished = [];
const caller = (_lab, id) => { const f = async ({ messages, tools }) => { asked.push(id); const r = await fa.post(id === 'own' ? 'http://127.0.0.1:8080/v1/chat/completions' : 'agent://x', { messages, tools }); return { message: r.choices[0].message, usd: id === 'own' ? 0 : 0.01 }; }; f.done = () => finished.push(id); f.machineCost = () => (id === 'own' ? 0 : 0.02); return f; };
const call2 = async (p, b, { method = 'POST', isLocal = true, keys = { MINIMAX_API_KEY: 'k' }, agents = AGENTS } = {}) => { let got; await councilRoute({ req: { method }, res: {}, p, isLocal, lab, body: async () => b, send: (_r, s, j) => { got = { s, j }; }, keys, agents, caller, wait: true }); return got; };
const v = await call2('/api/lab/council', null, { method: 'GET' });
ok('the page sees the brain Bob runs as the child', v.j.child.name === 'Qwen 4 35B' && v.j.hasMinimax === true && v.j.allowed === false);
ok('the page gets every agent and the brains good at each job', v.j.agents.length === 2 && v.j.suggested.code.includes('glm-5.3'));
ok('the page gets the kinds of job by name', v.j.groups.code === 'Code' && v.j.groups.lookup);
const plan = { child: { url: 'http://127.0.0.1:8080/v1' }, groups: ['code', 'lookup'], cap_usd: 2, parents: [mm] };
const c1 = await call2('/api/lab/council/check', { plan });
ok('a paid run needs the pay switch first', c1.j.ok === false && c1.j.problems.some((p) => /Let the Lab pay parent brains/.test(p)));
ok('the check sends no hours estimate for the shared box to draw (it showed NaN hours)', !('est' in c1.j) && c1.j.cost.usd > 0);
ok('the check shows the guessed cost and the cap', c1.j.notes.some((x) => /about \$[\d.]+.*\$2 cap/.test(x)));
ok('the check says MiniMax may keep what it is sent', c1.j.notes.some((x) => /improve its own service/.test(x)));
ok('another device can\'t start a run', (await call2('/api/lab/council/start', { plan }, { isLocal: false })).s === 403);
const savedCfg = path.join(tmp, 'settings-saved');
fs.mkdirSync(cfg.dataDir, { recursive: true });
lab.cfg.labCouncil = true; // (the allow route saves settings to disk; the switch itself is set here)
const rplan = { child: { agent: 'own' }, groups: ['lookup'], answers: 3, limit: 2, cap_usd: 5, parents: [{ name: 'Big', where: 'agent', agent: 'rental:abc123', jobs: ['lookup'], role: 'judge' }] };
const rc = await call2('/api/lab/council/check', { plan: rplan });
ok('the check says Start fits the rental limits to the cap', rc.j.ok === true && rc.j.notes.some((x) => /Start also sets this month's limit to \$5\.00, the per-job limit to \$5\.00, the machine timer to \d+ minutes/.test(x)), JSON.stringify(rc.j));
const bad = await call2('/api/lab/council/check', { plan: { ...rplan, parents: [{ ...rplan.parents[0], agent: 'rental:zzz999' }] } });
ok('a rented brain that isn\'t there any more is a problem', bad.j.problems.some((x) => /isn't in the list/.test(x)));
const closed = await call2('/api/lab/council/check', { plan: rplan }, { agents: [AGENTS[0], { ...AGENTS[1], teachOk: false, teachWhy: 'Claude can\'t teach.' }] });
ok('a brain whose terms forbid teaching is refused', closed.j.problems.some((x) => /Claude can't teach/.test(x)));
const s1 = await call2('/api/lab/council/start', { plan: rplan });
const live1 = JSON.parse(fs.readFileSync(path.join(s1.j.folder, 'live.json'), 'utf8')), rep1 = JSON.parse(fs.readFileSync(path.join(s1.j.folder, 'report.json'), 'utf8'));
ok('Start runs the council here, asking the child and the rented parent through Bob', s1.s === 200 && live1.state === 'done' && asked.includes('own') && asked.includes('rental:abc123'), JSON.stringify(live1));
ok('the rented parent\'s replies and its machine time count in the cost', rep1.cost >= 0.02 + 0.01 && live1.cost === rep1.cost, JSON.stringify(rep1.cost));
ok('every agent is told the run ended, so a machine stops', finished.includes('rental:abc123') && finished.includes('own'));
ok('Start raised Settings\' rental limits to fit the cap, never lowered', lab.cfg.rentals.caps.month === 5 && lab.cfg.rentals.caps.job === 5 && lab.cfg.rentals.caps.minutes > 60);
ok('no key in the saved plan', !/MINIMAX_API_KEY|"k"/.test(fs.readFileSync(path.join(s1.j.folder, 'plan.json'), 'utf8')));
ok('the stop route asks the run to stop', (await call2('/api/lab/council/stop', { id: s1.j.started })).s === 200 && fs.existsSync(path.join(s1.j.folder, 'stop')));
const v2 = await call2('/api/lab/council', null, { method: 'GET', isLocal: false });
ok('another device sees runs without folder paths', v2.j.runs.length === 1 && !('folder' in v2.j.runs[0]));
ok('Claude is refused by the route too', (await call2('/api/lab/council/check', { plan: { ...plan, parents: [{ name: 'Claude', where: 'local', url: 'https://api.anthropic.com/v1', jobs: ['code', 'lookup'] }] } })).j.problems.some((p) => /Anthropic/.test(p)));
void savedCfg;

// ---- the Workbench tool ----
ok('the Workbench has Teach with parents', TOOLS.some((t) => t.id === 'council' && /parents/i.test(t.label)));
const bench = createBench({ api: async (u) => (u === '/api/lab/council' ? { ...v.j, hasMinimax: false } : {}), view: () => ({ brains: [] }), reload: async () => {}, openPage: () => {} });
await bench.click({ dataset: { benchtool: 'council' }, getAttribute: () => null }, () => {});
const h = bench.html();
ok('the tool shows the child, the jobs, the parent and the spend buttons', /Teach with parents/.test(h) && /Qwen 4 35B/.test(h) && /data-bench="co-group"/.test(h) && /MiniMax M4/.test(h) && /data-cospend="5"/.test(h));
ok('the parent list offers your rented brains and Rent a brain', /<optgroup label="Your rented brains"><option value="rental:abc123"/.test(h) && /value="rent"[^>]*>Rent a brain/.test(h));
ok('the tool says closed brains can\'t be parents and open ones can', /Claude, Gemini, OpenAI's GPT and Grok can't/.test(h) && /Any open brain can be a parent/.test(h));
ok('with no key it says to save one', /Save a MiniMax key first/.test(h));
ok('Start stays off until Check everything passes', /data-costart disabled/.test(h));
ok('Start pressed without a passing check does nothing but say so', (await bench.click({ dataset: { costart: '' }, getAttribute: () => null }, () => {})) === 'draw' && /Press Check everything first/.test(bench.html()));
await bench.change({ dataset: { bench: 'co-childwho' }, value: 'address' });
ok('typing in a box doesn\'t redraw, so the next click lands', (await bench.change({ dataset: { bench: 'co-child' }, value: 'http://127.0.0.1:1/v1' }, () => {})) === false);
await bench.change({ dataset: { bench: 'co-where', i: '0' }, value: 'rent' });
const hr = bench.html();
ok('Rent a brain under a parent shows the picker, with Use this brain off until it\'s complete', /data-rp="service" data-rpp="p0"/.test(hr) && /data-corent="p0" disabled/.test(hr));

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

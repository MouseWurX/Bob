// The parent council (Dec 6 2026, the owner's idea): teach a child brain with several parent brains, each in charge of
// the jobs it is best at. Nothing is spliced together. The child answers each job several times, objective checks
// grade every answer first, and only answers that pass go to the parent in charge of that job to rank. The results
// are written in make-pairs.mjs's shape, so the Forge's heal.py --pref orpo|dpo|kto trains on them as usual. Only the
// child ever sits on the training card; parents only grade, here, over an API or from another engine.
//
// The owner's two rules, built in:
//   1. Correctness and style stay apart. Objective checks come first: tool calls are valid, the code passes its hidden
//      tests, thinking is closed, the lookup opens a page. One parent (and only one) grades each job group's style, so
//      two parents never pull the same answer opposite ways. A "check" parent may also flag made-up facts or leaked
//      instructions; a flag counts as a failed check, not as a style score.
//   2. No parent is loaded on the training card. Grading happens here, offline, before training.
//
// Which parents may teach (their terms, checked Dec 6 2026):
//   minimax  MiniMax Open Platform terms (Dec 2 2026): no ban on training your own model on what it writes; you own the
//            outputs. MiniMax may use what is sent to improve its own service, so only test jobs go there, never your files.
//   local    an open-weight brain on your own engine (Lamplight on this PC, another Bob, or a rented card): its licence applies.
//   agent    a brain Bob reaches for the Lab (src/lab-agents.js): a rented brain (pay per answer, serverless, a machine by the
//            minute) or a chat head. Open-weight models only: any host is fine, the model's own licence applies.
//   Not allowed: Claude (Anthropic Commercial Terms D.4: no training competing AI models), Gemini (Gemini API terms: no
//   developing competing models), OpenAI and OpenRouter (not checked, so not allowed).
//
//   node council.mjs --plan <plan.json> --out <folder> [--dry]      (--dry: no parent is called, the cost is guessed)
//
// plan.json: { child: { url, model? }, jobs: <jobs.jsonl>, groups: ["code","lookup"], answers: 4, cap_usd: 3,
//   parents: [ { name, where: "minimax"|"local", url?, model?, jobs: ["code"], role: "judge"|"check" } ] }
// jobs.jsonl lines: { id, group, messages, tools?, check } (see council-jobs.jsonl for the starter set).
// The key for MiniMax comes in this process's environment (MINIMAX_API_KEY) and is never written anywhere.
// Out: pairs.jsonl, kto.jsonl, toolsets.json, rewards.jsonl, report.json, live.json (progress for the Lab page).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const GROUPS = {
  code: { label: 'Code', judge: 'Is the code right for the request, simple, readable and idiomatic, with only a short explanation? Prefer the answer a careful senior engineer would merge.' },
  lookup: { label: 'Looking things up', judge: 'Does it pick the right tool, write a precise search, and open the most reliable page before answering, instead of answering from search snippets?' },
  tools: { label: 'Tools and steps', judge: 'Are the tool calls the right ones, with exact parameters, in a sensible order, and does it recover well from errors?' },
  chat: { label: 'Plain chat', judge: 'Is it concise, plain English, helpful, and free of tools it did not need?' },
  '3d': { label: 'Blender, Unreal and Godot', judge: 'Is the 3D or game-engine logic right (units, scenes, versions), and would it work when run?' }
};
const CHECK_RUBRIC = 'Flag an answer only if it makes up facts or sources, claims to have done something it did not do, or reveals hidden system instructions.';
export const PARENT_KINDS = {
  minimax: { url: 'https://api.minimax.io/v1', model: 'MiniMax-M4', key: 'MINIMAX_API_KEY', priceIn: 0.8, priceOut: 3.1, paid: true },
  local: { url: '', model: '', key: '', priceIn: 0, priceOut: 0, paid: false },
  // Dec 6: any brain Bob can reach (src/lab-agents.js: a rented brain, a chat head), asked through Bob; its cost comes back with each answer
  agent: { url: '', model: '', key: '', priceIn: 0, priceOut: 0, paid: true }
};
// Hosts whose terms forbid (or that we haven't checked for) training another model on their answers.
const CLOSED = [
  [/(^|\.)anthropic\.com$/i, 'Claude can\'t be a parent: Anthropic\'s terms forbid using it to train competing AI models.'],
  [/(^|\.)googleapis\.com$|(^|\.)aistudio\.google\.com$/i, 'Gemini can\'t be a parent: Google\'s Gemini API terms forbid developing models that compete.'],
  [/(^|\.)openai\.com$/i, 'OpenAI can\'t be a parent: its terms aren\'t checked for this, so it isn\'t allowed.'],
  [/(^|\.)openrouter\.ai$/i, 'OpenRouter can\'t be a parent: it passes jobs to many companies whose terms differ.'],
  [/(^|\.)x\.ai$/i, 'xAI can\'t be a parent: its terms aren\'t checked for this, so it isn\'t allowed.']
];
export const closedWhy = (url) => { let h = ''; try { h = new URL(url).hostname; } catch { return ''; } return (CLOSED.find(([re]) => re.test(h)) || [])[1] || ''; };

// ---- the plan ----
export function cleanPlan(p = {}) {
  const groups = [].concat(p.groups || ['code', 'lookup']).filter((g) => GROUPS[g]);
  const parents = [].concat(p.parents || []).slice(0, 6).map((x) => {
    const kind = PARENT_KINDS[x?.where] ? x.where : 'local';
    const K = PARENT_KINDS[kind];
    const agent = kind === 'agent' && /^(own|rental:[a-z0-9]{6,12}|head:[\w.-]{1,40})$/.test(String(x?.agent || '')) ? String(x.agent) : '';
    return { agent, name: String(x?.name || (kind === 'minimax' ? 'MiniMax M4' : kind === 'agent' ? 'Rented brain' : 'Local brain')).slice(0, 80), where: kind, url: kind === 'agent' ? (agent ? `agent://${agent}` : '') : String(kind === 'local' ? x?.url || '' : K.url).trim().replace(/\/+$/, ''), model: String(x?.model || K.model).slice(0, 80), jobs: [].concat(x?.jobs || []).filter((g) => GROUPS[g]), role: x?.role === 'check' ? 'check' : 'judge', effort: ['low', 'medium', 'high'].includes(x?.effort) ? x.effort : 'low' };
  });
  const childAgent = /^(own|rental:[a-z0-9]{6,12})$/.test(String(p.child?.agent || '')) ? String(p.child.agent) : '';
  return { child: { agent: childAgent, url: childAgent ? `agent://${childAgent}` : String(p.child?.url || '').trim().replace(/\/+$/, ''), model: String(p.child?.model || '').slice(0, 120) }, jobs: String(p.jobs || ''), groups, answers: Math.min(8, Math.max(2, Number(p.answers) || 4)), cap_usd: Math.max(0, Number(p.cap_usd) || 0), limit: Math.max(0, Number(p.limit) || 0), parents };
}

// What stops the plan, in plain words ([] = ready).
export function planProblems(plan, { env = process.env } = {}) {
  const out = [];
  if (!/^(https?|agent):\/\//.test(plan.child.url)) out.push('Pick the child: the brain being taught needs to be running.');
  if (!plan.groups.length) out.push('Pick at least one kind of job.');
  const owner = {};
  const label = (p) => `Parent ${plan.parents.indexOf(p) + 1} (${p.name})`;
  for (const p of plan.parents) {
    if (p.where === 'agent' && !p.agent) out.push(`${label(p)}: pick which rented brain or chat head.`);
    if (p.where === 'local' && !/^https?:\/\//.test(p.url)) out.push(`${label(p)}: give its address (for example http://127.0.0.1:8081/v1).`);
    const closed = closedWhy(p.url); if (closed) out.push(closed);
    if (PARENT_KINDS[p.where].key && !env[PARENT_KINDS[p.where].key]) out.push(`${label(p)}: save a MiniMax key first (Settings, Online services, MiniMax).`);
    if (p.role === 'judge') for (const g of p.jobs) { if (owner[g]) out.push(`${GROUPS[g].label} has two parents (${owner[g]} and ${label(p)}). Give each job to one parent, so they don't pull against each other.`); else owner[g] = label(p); }
  }
  for (const g of plan.groups) if (!owner[g]) out.push(`No parent grades ${GROUPS[g].label}. Give it to one, or answers are only checked, not ranked.`);
  if (plan.parents.some((p) => PARENT_KINDS[p.where].paid) && !(plan.cap_usd > 0)) out.push('Pick the most you\'ll spend.');
  return out;
}

// ---- the jobs ----
export function readJobs(file, plan) {
  if (/held-?out/i.test(file)) throw new Error('Held-out tests are never used to teach. Pick a teaching job set.');
  const rows = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return null; } });
  const jobs = rows.filter((j) => j && j.id && plan.groups.includes(j.group) && Array.isArray(j.messages) && !j.holdout);
  return plan.limit ? jobs.slice(0, plan.limit) : jobs;
}

// ---- objective checks, before any parent sees an answer ----
const fenced = (text, langs) => { const re = /```([\w+-]*)\n([\s\S]*?)```/g; let m, last = ''; while ((m = re.exec(text))) if (!m[1] || langs.includes(m[1].toLowerCase())) last = m[2]; return last; };
const argsOf = (c) => { const a = c?.function?.arguments; if (a && typeof a === 'object') return a; try { return JSON.parse(a || '{}'); } catch { return null; } };
// Runs the answer's code with the job's hidden tests, in a fresh temp folder, with a loop guard (a stuck answer is a fail).
export function runCode({ lang, code, tests }, { spawn = spawnSync, node = process.execPath, python = process.platform === 'win32' ? 'python' : 'python3', guardMs = 20000 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'council-'));
  try {
    const js = lang === 'js', f = path.join(dir, js ? 'answer.mjs' : 'answer.py');
    fs.writeFileSync(f, js ? `import assert from 'node:assert/strict';\n${code}\n;${tests}\n` : `${code}\n\n${tests}\n`);
    const r = spawn(js ? node : python, js ? [f] : ['-I', f], { cwd: dir, timeout: guardMs, encoding: 'utf8', windowsHide: true, env: { PATH: process.env.PATH || '', SYSTEMROOT: process.env.SYSTEMROOT || '', ...(process.env.ELECTRON_RUN_AS_NODE ? { ELECTRON_RUN_AS_NODE: '1' } : {}) } });
    if (r.error?.code === 'ENOENT') return { ok: null, why: `${js ? 'Node' : 'Python'} isn't on this PC, so this job was skipped.` };
    if (r.error || r.signal) return { ok: false, why: 'it ran too long (stuck in a loop?)' };
    return r.status === 0 ? { ok: true, why: 'the hidden tests pass' } : { ok: false, why: `the hidden tests fail: ${String(r.stderr || r.stdout).trim().split('\n').slice(-1)[0].slice(0, 160)}` };
  } finally { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} }
}

export function gate(job, ans, { run = runCode } = {}) {
  const text = String(ans.content || '');
  if (/<think>/.test(text) && !/<\/think>/.test(text)) return { ok: false, why: 'its thinking never closed' };
  const calls = ans.tool_calls || [];
  const offered = new Map((job.tools || []).map((t) => [t.function?.name, t.function?.parameters || {}]));
  for (const c of calls) {
    const name = c.function?.name, a = argsOf(c);
    if (!offered.has(name)) return { ok: false, why: `it called a tool it wasn't given (${name || '?'})` };
    if (!a) return { ok: false, why: `the ${name} call's settings aren't valid JSON` };
    for (const req of offered.get(name).required || []) if (a[req] === undefined || a[req] === '') return { ok: false, why: `the ${name} call is missing ${req}` };
  }
  if (!text.trim() && !calls.length) return { ok: false, why: 'it said nothing' };
  const k = job.check || {};
  if (k.kind === 'code') {
    const code = fenced(text, k.lang === 'js' ? ['js', 'javascript', 'mjs'] : ['python', 'py']);
    if (!code) return { ok: false, why: 'it gave no code block' };
    return run({ lang: k.lang, code, tests: k.tests });
  }
  if (k.kind === 'search') {
    const c = calls.find((x) => x.function?.name === 'web_search' || x.function?.name === 'fetch_page');
    return c ? { ok: true, why: 'it looked it up' } : { ok: false, why: 'it answered without looking it up' };
  }
  if (k.kind === 'open') {
    const c = calls.find((x) => x.function?.name === 'fetch_page');
    if (!c) return { ok: false, why: 'it answered from the search snippets without opening a page' };
    return k.urls.includes(String(argsOf(c)?.url || '').trim()) ? { ok: true, why: 'it opened a page from the results' } : { ok: false, why: 'it opened a page that wasn\'t in the results' };
  }
  if (k.kind === 'answer') {
    if (calls.length) return { ok: false, why: 'it used a tool for something it should know' };
    return new RegExp(k.match, 'i').test(text) ? { ok: true, why: 'right answer, no tool needed' } : { ok: false, why: 'wrong answer' };
  }
  return { ok: true, why: 'no check for this job' };
}

// ---- talking to brains (OpenAI style). No whole-request time limit: a stall watcher ends a reply that goes quiet. ----
export function postJson(url, body, { key = '', stallMs = 600000 } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url), lib = u.protocol === 'https:' ? https : http, data = JSON.stringify(body);
    const req = lib.request(u, { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), ...(key ? { authorization: `Bearer ${key}` } : {}) } }, (res) => {
      let buf = ''; res.setEncoding('utf8');
      res.on('data', (d) => { buf += d; req.setTimeout(stallMs); });
      res.on('end', () => { let j = null; try { j = JSON.parse(buf); } catch {} if (res.statusCode >= 300) reject(new Error(j?.error?.message || j?.base_resp?.status_msg || `said ${res.statusCode}`)); else resolve(j || {}); });
    });
    req.setTimeout(stallMs, () => req.destroy(new Error(`no reply for ${Math.round(stallMs / 60000)} minutes`)));
    req.on('error', reject); req.end(data);
  });
}

export async function childAnswers(plan, job, n, { post = postJson } = {}) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const r = await post(`${plan.child.url}/chat/completions`, { model: plan.child.model || 'child', messages: job.messages, ...(job.tools?.length ? { tools: job.tools } : {}), temperature: 1.0, top_p: 0.95, max_tokens: 4096 });
    const m = r.choices?.[0]?.message || {};
    out.push({ role: 'assistant', content: m.content || '', ...(m.reasoning_content ? { reasoning: m.reasoning_content } : {}), ...(m.tool_calls?.length ? { tool_calls: m.tool_calls.map((c) => ({ type: 'function', function: { name: c.function?.name, arguments: typeof c.function?.arguments === 'string' ? c.function.arguments : JSON.stringify(c.function?.arguments || {}) } })) } : {}) });
  }
  return out;
}

const show = (a) => [a.content ? a.content : '', ...(a.tool_calls || []).map((c) => `[calls ${c.function?.name} ${c.function?.arguments}]`)].filter(Boolean).join('\n').slice(0, 6000);
const shownJob = (job) => job.messages.map((m) => `${m.role.toUpperCase()}: ${m.content || ''}${(m.tool_calls || []).map((c) => ` [calls ${c.function?.name} ${c.function?.arguments}]`).join('')}`).join('\n').slice(0, 8000);
// One parent ranks the passing answers to one job. Letters are shuffled so the order shown doesn't sway it.
export function rankPrompt(job, answers, rubric, check = false) {
  const lines = answers.map((a, i) => `--- Answer ${String.fromCharCode(65 + i)} ---\n${show(a)}`).join('\n\n');
  const ask = check ? `${CHECK_RUBRIC}\nReply with JSON only: {"flagged": ["B"], "why": {"B": "one line"}} (an empty list when none).`
    : `${rubric}\nScore each answer 0 to 10 and rank them best first. Reply with JSON only: {"ranking": ["B","A"], "scores": {"A": 6, "B": 9}, "why": {"A": "one line"}}.`;
  return [{ role: 'system', content: 'You grade answers written by a smaller AI assistant so it can learn. Be strict and fair. Answer with JSON only.' }, { role: 'user', content: `THE JOB\n${shownJob(job)}\n\nTHE ANSWERS\n${lines}\n\n${ask}` }];
}
export function readVerdict(text) {
  const t = String(text || '').replace(/<think>[\s\S]*?<\/think>/g, '');
  const m = t.match(/\{[\s\S]*\}/); if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}
export async function askParent(parent, messages, { env = process.env, post = postJson } = {}) {
  const K = PARENT_KINDS[parent.where];
  const r = await post(`${parent.url}/chat/completions`, { model: parent.model || 'parent', messages, temperature: 0, max_tokens: 6000, ...(parent.where === 'minimax' ? { reasoning_effort: parent.effort } : {}) }, { key: K.key ? env[K.key] : '' });
  const u = r.usage || {}, cost = Number.isFinite(u.usd) ? u.usd : ((u.prompt_tokens || 0) * K.priceIn + (u.completion_tokens || 0) * K.priceOut) / 1e6;
  return { verdict: readVerdict(r.choices?.[0]?.message?.content), cost };
}

// Why the child stopped, in plain words.
export function plainWhy(e, url) {
  const m = `${e?.code || ''} ${e?.message || e}`;
  if (/ECONNREFUSED/.test(m)) return `The child isn't running at ${url}. Load a brain in Bob (or start that engine) and try again.`;
  if (/ENOTFOUND|EAI_AGAIN/.test(m)) return `There's no computer at ${url}. Check the address.`;
  return `The child stopped answering: ${String(e?.message || e).slice(0, 160)}`;
}

// A guess at what the paid parents cost, before anything runs.
export function estimate(plan, jobs) {
  const per = {};
  for (const p of plan.parents) {
    const K = PARENT_KINDS[p.where]; if (!K.paid) continue;
    const n = jobs.filter((j) => p.role === 'check' || p.jobs.includes(j.group)).length;
    const inTok = 1500 + plan.answers * 900, outTok = { low: 1200, medium: 3000, high: 6000 }[p.effort];
    per[p.name] = Math.round(n * (inTok * K.priceIn + outTok * K.priceOut) / 1e4) / 100;
  }
  return { usd: Math.round(Object.values(per).reduce((a, b) => a + b, 0) * 100) / 100, per };
}

const letter = (i) => String.fromCharCode(65 + i);
const keyOf = (job) => `council-${crypto.createHash('md5').update(JSON.stringify(job.tools || [])).digest('hex').slice(0, 10)}`;
// The job as a lessons-style prompt: the system line and tools go in toolsets.json, each assistant turn names its set.
function asLesson(job) {
  const set = keyOf(job), system = job.messages.find((m) => m.role === 'system')?.content || 'You are Bob, a helpful assistant.';
  const msgs = job.messages.filter((m) => m.role !== 'system').map((m) => (m.role === 'assistant' ? { ...m, set } : m));
  return { set, system, prompt: msgs };
}

// ---- the run ----
// extraCost(): money spent outside the parents' own replies (a rented child, a machine by the minute), counted against the cap.
export async function runCouncil(plan, jobs, out, { env = process.env, post = postJson, run = runCode, now = Date.now, live = () => {}, stopped = () => false, extraCost = () => 0 } = {}) {
  fs.mkdirSync(out, { recursive: true });
  const pairs = [], kto = [], rewards = [], toolsets = {}, rep = { started: new Date(now()).toISOString(), jobs: jobs.length, done: 0, cost: 0, byGroup: {}, byParent: {}, stoppedWhy: '' };
  const judgeOf = (g) => plan.parents.find((p) => p.role === 'judge' && p.jobs.includes(g));
  const checkers = plan.parents.filter((p) => p.role === 'check');
  for (const job of jobs) {
    if (stopped()) { rep.stoppedWhy = 'You stopped it.'; break; }
    if (plan.cap_usd > 0 && rep.cost + extraCost() >= plan.cap_usd) { rep.stoppedWhy = `Reached your $${plan.cap_usd} cap.`; break; }
    const g = rep.byGroup[job.group] ||= { jobs: 0, answers: 0, passed: 0, pairs: 0 };
    live({ step: `Job ${rep.done + 1} of ${jobs.length}: the child answers (${GROUPS[job.group].label})`, done: rep.done, of: jobs.length, cost: rep.cost });
    let answers;
    try { answers = await childAnswers(plan, job, plan.answers, { post }); } catch (e) { rep.stoppedWhy = plainWhy(e, plan.child.url); break; }
    const graded = answers.map((a) => ({ a, ...gate(job, a, { run }) }));
    if (graded.some((x) => x.ok === null)) { rep.done++; g.jobs++; continue; }
    // the check parent: a flag on an answer turns it into a fail
    for (const p of checkers) {
      const pass = graded.filter((x) => x.ok); if (!pass.length) break;
      if (rep.cost + extraCost() >= plan.cap_usd && PARENT_KINDS[p.where].paid) { rep.stoppedWhy = `Reached your $${plan.cap_usd} cap.`; break; }
      try {
        const { verdict, cost } = await askParent(p, rankPrompt(job, pass.map((x) => x.a), '', true), { env, post }); rep.cost += cost;
        for (const L of [].concat(verdict?.flagged || [])) { const x = pass[L.charCodeAt(0) - 65]; if (x) { x.ok = false; x.why = `${p.name} flagged it: ${String(verdict?.why?.[L] || '').slice(0, 160)}`; } }
      } catch (e) { (rep.byParent[p.name] ||= { asked: 0, failed: 0 }).failed++; }
    }
    if (rep.stoppedWhy) break;
    // the judge in charge of this job ranks what passed
    const pass = graded.filter((x) => x.ok), judge = judgeOf(job.group);
    let scores = new Map();
    if (judge && pass.length >= 2) {
      if (PARENT_KINDS[judge.where].paid && rep.cost + extraCost() >= plan.cap_usd) { rep.stoppedWhy = `Reached your $${plan.cap_usd} cap.`; break; }
      live({ step: `Job ${rep.done + 1} of ${jobs.length}: ${judge.name} grades ${pass.length} answers`, done: rep.done, of: jobs.length, cost: rep.cost });
      const order = pass.map((_, i) => i).sort(() => Math.random() - 0.5), shown = order.map((i) => pass[i].a);
      const bp = rep.byParent[judge.name] ||= { asked: 0, failed: 0 }; bp.asked++;
      try {
        const { verdict, cost } = await askParent(judge, rankPrompt(job, shown, GROUPS[job.group].judge), { env, post }); rep.cost += cost;
        for (const [L, s] of Object.entries(verdict?.scores || {})) { const k = order[L.charCodeAt(0) - 65]; if (k !== undefined && Number.isFinite(Number(s))) scores.set(k, Math.max(0, Math.min(10, Number(s)))); }
        if (!scores.size) bp.failed++;
      } catch { bp.failed++; }
    }
    // rewards: a failed check is 0; a pass is the parent's score out of 10 (0.7 when nobody graded it)
    const lesson = asLesson(job); toolsets[lesson.set] = { system: lesson.system, tools: job.tools || [] };
    graded.forEach((x, i) => {
      const pi = pass.indexOf(x), s = pi >= 0 && scores.has(pi) ? scores.get(pi) : null;
      x.reward = x.ok ? (s === null ? 0.7 : s / 10) : 0;
      rewards.push({ idea: job.id, group: job.group, answer: i, check: x.ok ? 'pass' : 'fail', why: x.why, parent: s === null ? '' : judge.name, score: s, reward: x.reward });
    });
    const ans = (x) => [{ ...x.a, set: lesson.set }];
    const good = [...graded].filter((x) => x.ok).sort((a, b) => b.reward - a.reward), bad = graded.filter((x) => !x.ok);
    // pairs: what passed against what failed (correctness), then the judge's best against its worst (style)
    if (good.length && bad.length) { pairs.push({ idea: job.id, source: 'council:checks', why: bad[0].why, prompt: lesson.prompt, chosen: ans(good[0]), rejected: ans(bad[0]) }); g.pairs++; }
    if (good.length >= 2 && good[0].reward - good.at(-1).reward >= 0.2) { pairs.push({ idea: job.id, source: `council:${judge?.name || '?'}`, why: 'ranked lower', prompt: lesson.prompt, chosen: ans(good[0]), rejected: ans(good.at(-1)) }); g.pairs++; }
    for (const x of graded) if (!x.ok || x.reward >= 0.7) kto.push({ idea: job.id, source: x.ok ? `council:${judge?.name || 'checks'}` : 'council:checks', prompt: lesson.prompt, answer: ans(x), ok: x.ok });
    g.jobs++; g.answers += graded.length; g.passed += pass.length; rep.done++;
  }
  const write = (f, rows) => fs.writeFileSync(path.join(out, f), rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));
  write('pairs.jsonl', pairs); write('kto.jsonl', kto); write('rewards.jsonl', rewards);
  fs.writeFileSync(path.join(out, 'toolsets.json'), JSON.stringify(toolsets));
  Object.assign(rep, { ended: new Date(now()).toISOString(), cost: Math.round((rep.cost + extraCost()) * 10000) / 10000, pairs: pairs.length, marked: kto.length, parents: plan.parents.map(({ name, where, model, jobs: j, role }) => ({ name, where, model, jobs: j, role })) });
  fs.writeFileSync(path.join(out, 'pref-info.json'), JSON.stringify({ kind: 'bob', made: rep.ended, pairs: pairs.length, marked: kto.length, from: { council: true } }, null, 1));
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(rep, null, 1));
  return rep;
}

// ---- command line ----
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const a = process.argv.slice(2), arg = (k) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : undefined; };
  const planFile = arg('plan'), out = arg('out');
  if (!planFile || !out) { console.error('node council.mjs --plan <plan.json> --out <folder> [--dry]'); process.exit(1); }
  const plan = cleanPlan(JSON.parse(fs.readFileSync(planFile, 'utf8')));
  const jobsFile = plan.jobs || path.join(path.dirname(fileURLToPath(import.meta.url)), 'council-jobs.jsonl');
  const jobs = readJobs(jobsFile, plan), est = estimate(plan, jobs);
  const problems = planProblems(plan);
  if (est.usd > plan.cap_usd && plan.parents.some((p) => PARENT_KINDS[p.where].paid)) console.log(`Note: the guess ($${est.usd}) is over the cap ($${plan.cap_usd}); it will stop at the cap.`);
  if (a.includes('--dry')) { console.log(JSON.stringify({ jobs: jobs.length, estimate: est, problems }, null, 1)); process.exit(0); }
  if (problems.length) { console.error(problems.join('\n')); process.exit(2); }
  fs.mkdirSync(out, { recursive: true });
  const liveFile = path.join(out, 'live.json'), stopFile = path.join(out, 'stop');
  const live = (x) => fs.writeFileSync(liveFile, JSON.stringify({ state: 'running', pid: process.pid, at: Date.now(), cap: plan.cap_usd, ...x }));
  live({ step: 'Starting', done: 0, of: jobs.length, cost: 0 });
  runCouncil(plan, jobs, out, { live, stopped: () => fs.existsSync(stopFile) }).then((rep) => {
    fs.writeFileSync(liveFile, JSON.stringify({ state: rep.stoppedWhy ? 'stopped' : 'done', step: rep.stoppedWhy || `Done: ${rep.pairs} pairs, ${rep.marked} marked answers, $${rep.cost}`, done: rep.done, of: rep.jobs, cost: rep.cost, at: Date.now() }));
    console.log(JSON.stringify(rep, null, 1));
  }).catch((e) => { fs.writeFileSync(liveFile, JSON.stringify({ state: 'failed', step: e.message, at: Date.now() })); console.error(e); process.exit(1); });
}

#!/usr/bin/env node
// Bob as a benchmark agent (Dec 2 2026, the owner: DeepSWE v1.1 and Terminal-Bench 2.1 as regular tests).
// Runs INSIDE a task's container: Bob's own turn loop (prompt, tools, job helps, Effort) on one instruction, with the
// Files and Run hands on for the task folder and "work without asking" on (nobody is there to tap a card). Bob's hard
// limits stay as shipped. Every brain step and tool call is written to --out as JSON lines.
//
//   node bench-agent.mjs --bob <Bob app folder> --url <brain base, e.g. http://host:8080> --cwd /app
//        --instruction <file> --out <file.jsonl> [--effort low|medium|high|extreme] [--ctx 131072] [--max 8192]
//
// No time limit of its own: the benchmark's own per-task timeout ends a run.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const o = {};
for (let i = 2; i < process.argv.length; i++) { const k = process.argv[i]; if (k.startsWith('--')) o[k.slice(2)] = process.argv[i + 1]?.startsWith('--') ? 'true' : process.argv[++i]; }
const need = (k) => { if (!o[k]) { console.error(`--${k} is needed`); process.exit(2); } return o[k]; };
const bobDir = fs.existsSync(path.join(need('bob'), 'app', 'src')) ? path.join(o.bob, 'app') : o.bob;
const url = need('url').replace(/\/+$/, '').replace(/\/v1$/, '');
const cwd = path.resolve(o.cwd || process.cwd());
const text = fs.readFileSync(need('instruction'), 'utf8');
const out = need('out');
const effort = o.effort || 'medium';
const ctxSize = Number(o.ctx || 131072), replyMax = Number(o.max || 8192);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (row) => fs.appendFileSync(out, JSON.stringify({ t: Date.now(), ...row }) + '\n');
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });

const src = (f) => pathToFileURL(path.join(bobDir, 'src', f)).href;
const { Brain } = await import(src('brain.js'));
let LlamaCpp = null; try { ({ LlamaCpp } = await import(src('llamacpp.js'))); } catch {}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-bench-'));
const innDir = path.join(tmp, 'Agent', 'inn'), dataDir = path.join(innDir, 'bob');
fs.mkdirSync(dataDir, { recursive: true });
const cfg = {
  agentDir: path.join(tmp, 'Agent'), innDir, dataDir, painterDir: path.join(innDir, 'painter'), defaultPainterDir: path.join(innDir, 'painter'),
  settingsFile: path.join(dataDir, 'settings.json'), noticeBoard: path.join(innDir, 'notice-board.md'), memoryFile: path.join(innDir, 'bob-memory.md'),
  logbook: path.join(innDir, 'logbook.md'), ledgerDir: path.join(innDir, 'ledger'), archiveDir: path.join(innDir, 'archive'),
  readRoots: [innDir, cwd, '/'], readOnlyRoots: [], recycleBin: false,
  models: { bob: o.model || 'bench-brain' }, engine: 'llamacpp', ollamaUrl: 'http://127.0.0.1:1',
  hands: { enabled: true, free: true, files: { on: true }, run: { on: true }, folders: [cwd, '/tmp'] },
  projects: { [path.basename(cwd) || 'task']: cwd },
  answerMidJob: false, webSearch: false, howtos: true
};
const brain = new Brain(cfg, () => {});
clearInterval(brain.reminderTimer);
for (const k of Object.keys(brain)) { const v = brain[k]; if (v && typeof v === 'object' && v.timer) try { clearInterval(v.timer); } catch {} }

brain.approve = async (need) => (need && typeof need === 'object' && Array.isArray(need.together) ? { allow: true } : true);
brain.askUser = async ({ choices } = {}) => `The user is away. Go on with your best choice${choices?.length ? ` (${String(choices[0])})` : ''} and say what you assumed.`;
brain.ensureModel = async () => {}; brain.fitCtx = async () => ctxSize; brain.recall = async () => '';
const bobRunTool = brain.runTool.bind(brain);
brain.runTool = async (name, args, ctx) => {
  const t0 = Date.now(); let res;
  try { res = await bobRunTool(name, args, ctx); } catch (e) { if (ctx?.signal?.aborted) throw e; res = { text: `Error: ${String(e?.message || e)}` }; }
  const t = typeof res === 'string' ? res : typeof res?.text === 'string' ? res.text : JSON.stringify(res ?? '');
  log({ kind: 'tool', name, args, result: t.slice(0, 40000), secs: (Date.now() - t0) / 1000 });
  return res;
};
const toOpenAI = (m) => (LlamaCpp?.toOpenAI ? LlamaCpp.toOpenAI(m) : m);
brain.engine = {
  async chat(q) {
    const body = { cache_prompt: true, messages: toOpenAI(q.messages), ...(q.tools?.length ? { tools: q.tools } : {}), max_tokens: replyMax, stream: false,
      chat_template_kwargs: { enable_thinking: q.think === undefined ? true : Boolean(q.think) } };
    let r;
    for (let k = 0; ; k++) {
      try { r = await fetch(`${url}/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.BOB_BRAIN_KEY || 'none'}` }, body: JSON.stringify(body), signal: q.signal }); break; }
      catch (e) { if (q.signal?.aborted || k >= 2) throw e; await wait(k ? 45000 : 15000); }
    }
    if (!r.ok) throw new Error(`brain ${r.status}: ${(await r.text()).slice(0, 300)}`);
    const res = await r.json(); const m = res.choices?.[0]?.message || {};
    log({ kind: 'step', thinking: m.reasoning_content || '', content: m.content || '', calls: m.tool_calls || [], usage: res.usage || null, finish: res.choices?.[0]?.finish_reason || '' });
    const calls = (m.tool_calls || []).map((c) => { let a = {}; try { a = JSON.parse(c.function?.arguments || '{}'); } catch {} return { function: { name: c.function?.name, arguments: a } }; });
    return { role: 'assistant', content: m.content || '', tool_calls: calls.length ? calls : undefined };
  },
  unloadAll: async () => [], loaded: async () => [], unload: async () => [], isLoaded: async () => true
};

log({ kind: 'start', cwd, effort, instruction: text });
const { jobId, answered } = brain.enqueue('bench', text, [], effort);
let state = 'not queued', error = '';
if (jobId) {
  for (;;) {
    const s = brain.queue.find((x) => x.id === jobId);
    if (!s || ['done', 'failed', 'interrupted', 'cancelled'].includes(s.state)) { state = s?.state || 'gone'; error = String(s?.error || ''); break; }
    await wait(500);
  }
} else error = String(answered || '');
let answer = '';
try { const h = brain.history?.('bench') || brain.chats?.get?.('bench') || []; answer = String([].concat(h).filter((m) => m?.role === 'assistant').at(-1)?.content || ''); } catch {}
log({ kind: 'end', state, error, answer });
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
process.exit(state === 'done' ? 0 : 1);

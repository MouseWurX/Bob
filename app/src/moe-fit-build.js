// Dec 8 2026: "Fit a big brain", a Workbench tool in the Lab (handoffs issue 33, from Lightsmith; the owner asked Bob
// to have it first). Pick a brain made of experts; Check says where its experts go on this PC (card, card and RAM, or
// streamed from the SSD when it doesn't fit, src/moe-fit.js); Start runs the job (src/moe-fit-worker.js): test with
// rerouting off and on, heal the rerouted experts on the processor (src/moe-heal.js), test again, and show the
// before and after table. The heal is saved as an adapter, and the brain's Set up page has a slot for it.
//
// Where it runs: the Lab's job queue folder (set once, shared with Digest into knowledge) or here. Pressing Start is
// the owner's go; Resume reuses it. Bob takes his own brain off the card first. Nothing goes online, nothing is
// deleted, and the brain file is never changed.
//
// Routes: GET /api/lab/moefit, POST /api/lab/moefit/check, start, stop, resume, adapter (the brain's adapter slot),
// stream (stream this brain's experts from the SSD in daily use).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { labDir, labOn, readJson, writeJson } from './lab-measure.js';
import { readGguf } from './lab-gguf.js';
import { nodeCmd } from './selftools.js';
import { alive } from './lab-forge.js';
import { cardGB } from './tuning.js';
import { condCacheFor, tableEnv } from './conductor.js';
import { queueDir, queueState, freeCard, defaultBrain } from './knowledge-build.js';
import { fitPlan, brainParts, GiB, FIT_PROMPTS, adaptersDir, adapterName, adaptersFor, adapterPicks, setAdapter, setStream, streamOn, cleanScale } from './moe-fit.js';
import { HEAL_DEFAULTS } from './moe-heal.js';

export const ROUTES = ['/api/lab/moefit', '/api/lab/moefit/check', '/api/lab/moefit/start', '/api/lab/moefit/stop', '/api/lab/moefit/resume', '/api/lab/moefit/adapter', '/api/lab/moefit/stream'];
export const FILES = ['moe-fit-worker.js', 'moe-fit.js', 'moe-heal.js', 'moe-dequant.js', 'lab-gguf.js'];
export const FINAL = ['done', 'failed', 'stopped'];
const JOB_RE = /^[a-z0-9-]{1,90}$/;
const here = path.dirname(fileURLToPath(import.meta.url));
// Lamplight's llama-act-dump (0327) beside the engine: with it the heal learns from what the experts really read.
export function actDumpBeside(exe, { exists = fs.existsSync } = {}) {
  if (!exe) return '';
  const f = path.join(path.dirname(exe), `llama-act-dump${path.extname(exe)}`);
  return exists(f) ? f : '';
}
export const jobsDir = (cfg) => path.join(labDir(cfg), 'moefit-jobs');
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'brain';
const stamp14 = (ms) => { const d = new Date(ms + -new Date(ms).getTimezoneOffset() * 60e3).toISOString(); return `${d.slice(0, 4)}${d.slice(5, 7)}${d.slice(8, 10)}-${d.slice(11, 13)}${d.slice(14, 16)}${d.slice(17, 19)}`; };
const localIso = (ms) => { const d = new Date(ms), off = -d.getTimezoneOffset(), s = off >= 0 ? '+' : '-', a = Math.abs(off); return `${new Date(ms + off * 60e3).toISOString().slice(0, 19)}${s}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`; };

// What a brain is, from its file(s): experts, arch, and the bytes that must be loaded. A lookup table bigger than
// 2 GB that isn't experts (Qwen 4's phrase table) is read from the drive as needed, so it isn't counted.
export function brainSize(gguf, { read = readGguf, parts = brainParts } = {}) {
  const files = parts(gguf);
  let body = 0, table = 0, arch = '', experts = 0;
  for (const f of files) {
    const g = read(f);
    if (!arch && g.meta['general.architecture']) { arch = g.meta['general.architecture']; experts = Number(g.meta[`${arch}.expert_count`]) || 0; }
    for (const t of g.tensors) { const b = Number(t.bytes) || 0; if (!/_exps\./.test(t.name) && b > 2 * GiB) table += b; else body += b; }
  }
  return { files, arch, experts, bodyBytes: body, tableBytes: table };
}
export function planFor(lab, brain, { size = brainSize, ram = os.totalmem() } = {}) {
  const s = size(brain.gguf);
  const plan = fitPlan({ bodyBytes: s.bodyBytes, cardBytes: cardGB(lab.cfg) * GiB, ramBytes: ram, experts: s.experts });
  return { ...plan, arch: s.arch, files: s.files, tableGB: Math.round((s.tableBytes / GiB) * 10) / 10 };
}
// How long, roughly: four tests and a count of 8 short jobs, plus the heal (about a minute a stand-in on 7 threads).
export const guessMinutes = (plan) => (plan.where === 'card' ? 8 : plan.where === 'drive' ? 150 : 90);

function cleanPlan(lab, b = {}) {
  const brains = lab.brains().filter((x) => x.gguf);
  const brain = brains.find((x) => x.id === b.brain) || (b.brain ? null : defaultBrain(brains, lab.cfg.models?.bob));
  const problems = [];
  if (!labOn(lab.cfg)) problems.push('The Computer Science Lab is off. Turn it on in Settings, How Bob works, Brains.');
  if (!brain) problems.push(b.brain ? 'That brain isn\'t on this computer any more.' : 'There\'s no brain on this computer to fit. Get one first.');
  else if (!fs.existsSync(brain.gguf)) problems.push(`${brain.name}'s file isn't there.`);
  const exe = lab.tools().server;
  if (!exe.found) problems.push('The Lab\'s engine (llama-server) isn\'t here. Get it in Settings, Engines.');
  if (!(cardGB(lab.cfg) > 0)) problems.push('Bob doesn\'t know this PC\'s graphics card yet. Set it in Settings, Brains.');
  return { brain, exe: exe.path, problems };
}
export function check(lab, b, opts = {}) {
  const c = cleanPlan(lab, b);
  let plan = null;
  if (c.brain && fs.existsSync(c.brain.gguf)) { try { plan = planFor(lab, c.brain, opts); } catch (e) { c.problems.push(`Bob couldn't read ${c.brain.name}'s file: ${e.message}`); } }
  if (plan && plan.where === 'none') c.problems.push(plan.why);
  return { ok: !c.problems.length, problems: c.problems, brain: c.brain ? { id: c.brain.id, name: c.brain.name } : null, plan, minutes: plan ? guessMinutes(plan) : 0, queueDir: queueDir(lab.cfg) };
}

// The queue's job file for one run (README of the npc job queue). `go` is the owner's go, given once.
export function queueEntry(job, dir, { node = nodeCmd(), now = Date.now() } = {}) {
  const q = (s) => `"${String(s).replace(/%/g, '%%')}"`;
  const run = `${q(node.file)} ${q(path.join(dir, 'moe-fit-worker.js'))} --job ${q(path.join(dir, 'job.json'))}`;
  const est = guessMinutes(job.plan);
  return {
    name: `Bob: fit ${job.brain.name}`.slice(0, 80), project: 'Bob', thread: 'Lab: Fit a big brain', queued_by: 'Bob (the app)',
    command: node.env?.ELECTRON_RUN_AS_NODE ? `set "ELECTRON_RUN_AS_NODE=1" & ${run}` : run,
    workdir: dir, gpu: true, ram_gb: Math.max(8, Math.ceil(job.plan.ramGB * 0.85)), disk_gb: 2,
    est_minutes: est, max_minutes: est * 3 + 30, heartbeat_minutes: 15, go: job.go, queued_at: localIso(now)
  };
}
// The job folder holds its own copy of the worker and what it imports, and says they're modules.
export function copyWorker(dir) {
  for (const f of FILES) fs.copyFileSync(path.join(here, f), path.join(dir, f));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ type: 'module', private: true }));
}
function launch(lab, id, { spawnFn = spawn, now = Date.now() } = {}) {
  const dir = path.join(jobsDir(lab.cfg), id), file = path.join(dir, 'job.json'), job = readJson(file, null);
  copyWorker(dir);
  for (const f of ['stop', 'card-free']) fs.rmSync(path.join(dir, f), { force: true });
  const q = queueDir(lab.cfg), live = readJson(path.join(dir, 'live.json'), {});
  if (q) {
    const qid = `${stamp14(now)}-fit-${slug(job.brain.name)}`.slice(0, 100);
    const tmp = path.join(q, 'jobs', `${qid}.json.part`);
    fs.writeFileSync(tmp, JSON.stringify(queueEntry(job, dir, { now }), null, 1)); fs.renameSync(tmp, path.join(q, 'jobs', `${qid}.json`));
    writeJson(file, { ...job, waitCard: true, queue: { dir: q, id: qid } });
    writeJson(path.join(dir, 'live.json'), { ...live, state: 'queued', step: 'Waiting in the job queue', pid: 0, at: now, error: '' });
  } else {
    writeJson(file, { ...job, waitCard: false, queue: null });
    const { file: node, env } = nodeCmd();
    const fd = fs.openSync(path.join(dir, 'out.txt'), 'a');
    const c = spawnFn(node, [path.join(dir, 'moe-fit-worker.js'), '--job', file], { cwd: dir, stdio: ['ignore', fd, fd], detached: true, windowsHide: true, env: { ...process.env, ...env } });
    c.unref?.(); fs.closeSync(fd);
    writeJson(path.join(dir, 'live.json'), { ...live, state: 'running', step: 'Starting', pid: c.pid, at: now, error: '' });
  }
  return id;
}

export async function start(lab, b, { spawnFn = spawn, now = Date.now, go = null, unload = null, size, ram, exists } = {}) {
  const c = cleanPlan(lab, b);
  if (c.problems.length) throw new Error(c.problems.join(' '));
  if (jobsView(lab).some((j) => j.active)) throw new Error('A fit job is already going. Wait for it, or stop it.');
  const plan = planFor(lab, c.brain, { ...(size ? { size } : {}), ...(ram ? { ram } : {}) });
  if (plan.where === 'none') throw new Error(plan.why);
  const t = now(), id = `${slug(c.brain.name)}-${stamp14(t).replace('-', '')}`.slice(0, 90), dir = path.join(jobsDir(lab.cfg), id);
  fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(adaptersDir(lab.cfg), { recursive: true });
  const heal = { rank: Math.max(2, Math.min(32, Math.round(Number(b.rank) || HEAL_DEFAULTS.rank))), strength: Math.max(0.05, Math.min(0.75, Number(b.strength) || HEAL_DEFAULTS.strength)) };
  writeJson(path.join(dir, 'job.json'), {
    id, brain: { id: c.brain.id, name: c.brain.name, gguf: c.brain.gguf, files: plan.files }, exe: c.exe, actDump: actDumpBeside(c.exe, exists ? { exists } : {}), plan, ctx: 16384,
    cacheMiB: plan.where === 'card' ? 0 : condCacheFor({ ctx: 16384, cardGB: cardGB(lab.cfg), arch: plan.arch }), baseEnv: tableEnv(plan.arch),
    heal, healScale: cleanScale(b.scale), prompts: FIT_PROMPTS, adapterFile: path.join(adaptersDir(lab.cfg), adapterName(c.brain.gguf, stamp14(t))),
    createdAt: t, go: { by: 'owner', at: localIso(t), note: go || 'pressed Start on Fit a big brain in Bob\'s Lab' }
  });
  writeJson(path.join(dir, 'live.json'), { state: 'new', at: t });
  if (!queueDir(lab.cfg)) await (unload || freeCard)(lab);
  launch(lab, id, { spawnFn, now: t });
  return jobView(lab, id);
}
export async function resume(lab, id, { spawnFn = spawn, now = Date.now, unload = null } = {}) {
  const j = jobView(lab, id);
  if (!j) throw new Error('There\'s no job by that name.');
  if (j.active) throw new Error('That job is still going.');
  if (!fs.existsSync(j.job.brain?.gguf || '')) throw new Error(`${j.job.brain?.name || 'Its brain'} isn't on this computer any more.`);
  if (!queueDir(lab.cfg)) await (unload || freeCard)(lab);
  launch(lab, id, { spawnFn, now: now() });
  return jobView(lab, id);
}
// Stop: a waiting run leaves the queue now; a running one stops after the answer it's on (or the heal layers going).
export function stop(lab, id) {
  const j = jobView(lab, id);
  if (!j) throw new Error('There\'s no job by that name.');
  if (!j.active) throw new Error('That job isn\'t going.');
  const dir = path.join(jobsDir(lab.cfg), id);
  fs.writeFileSync(path.join(dir, 'stop'), String(Date.now()));
  if (j.queue?.where === 'waiting' && j.job.queue?.dir) { try { fs.writeFileSync(path.join(j.job.queue.dir, 'cancel', j.job.queue.id), ''); } catch {} }
  if (!j.running) settle(lab, id, 'stopped');
  return jobView(lab, id);
}
function settle(lab, id, state, why = '') {
  const dir = path.join(jobsDir(lab.cfg), id), live = readJson(path.join(dir, 'live.json'), {});
  writeJson(path.join(dir, 'live.json'), { ...live, state, step: '', error: why, at: Date.now() });
}
export function jobView(lab, id) {
  const dir = path.join(jobsDir(lab.cfg), id), job = readJson(path.join(dir, 'job.json'), null);
  if (!job) return null;
  const live = readJson(path.join(dir, 'live.json'), {}), queue = job.queue ? queueState(job.queue.dir, job.queue.id) : null, final = FINAL.includes(live.state);
  const running = !final && (job.queue ? queue?.where === 'running' : ['loading', 'running'].includes(live.state) && alive(live.pid));
  const waiting = !final && Boolean(job.queue) && (queue?.where === 'waiting' || (!queue && live.state === 'queued'));
  const active = !final && live.state !== 'new' && (running || waiting);
  const state = final ? live.state : running ? (live.state === 'queued' ? 'loading' : live.state) : waiting ? 'queued' : live.state === 'new' ? 'new' : 'stopped';
  return { id, brain: job.brain?.name || '', job, live, queue, running, waiting, active, state, report: readJson(path.join(dir, 'report.json'), null) };
}
export function jobsView(lab) {
  let ids = []; try { ids = fs.readdirSync(jobsDir(lab.cfg)).filter((x) => JOB_RE.test(x)); } catch {}
  return ids.map((id) => jobView(lab, id)).filter(Boolean).sort((a, b) => (b.job.createdAt || 0) - (a.job.createdAt || 0));
}
// Every 15 seconds while a job goes: a queued job that has started gets the card; a job whose worker is gone says stopped.
export async function tick(lab, { unload = freeCard } = {}) {
  for (const j of jobsView(lab)) {
    const dir = path.join(jobsDir(lab.cfg), j.id);
    if (j.running && j.job.waitCard && !fs.existsSync(path.join(dir, 'card-free'))) { await unload(lab); fs.writeFileSync(path.join(dir, 'card-free'), String(Date.now())); }
    if (j.state === 'stopped' && !FINAL.includes(j.live.state) && j.live.state !== 'new') settle(lab, j.id, 'stopped', j.queue?.why ? `The queue says: ${j.queue.why}` : j.queue?.where === 'rejected' ? 'The queue refused it.' : '');
  }
}
let timer = null;
export function watchJobs(lab) { if (timer) return; timer = setInterval(() => { tick(lab).catch(() => {}); }, 15e3); timer.unref?.(); }

// The brain's adapter slot and streaming pick, for the Set up page and the tool.
export function slotView(cfg, model, gguf) {
  const pick = adapterPicks(cfg)[model] || null;
  return { adapter: pick && fs.existsSync(pick.file) ? pick : null, adapters: adaptersFor(cfg, gguf).map((a) => ({ file: a.file, name: a.name, mb: Math.round(a.bytes / 1048576), made: a.made, layers: a.layers || 0, experts: a.experts || 0 })), stream: streamOn(cfg, model) };
}
export function moefitView(lab, { local = true } = {}) {
  const brains = lab.brains().filter((b) => b.gguf), def = defaultBrain(brains, lab.cfg.models?.bob);
  const jobs = jobsView(lab).slice(0, 8).map((j) => ({ id: j.id, brain: j.brain, model: j.job.brain?.id, state: j.state, active: j.active, queue: j.queue, live: j.live, report: j.report ? { ...j.report, adapter: j.report.adapter ? { ...j.report.adapter, file: local ? j.report.adapter.file : '' } : null } : null, where: j.job.plan?.where }));
  return { on: labOn(lab.cfg), brains: brains.map((b) => ({ id: b.id, name: b.name })), defaultBrain: def?.id || '', jobs, queueDir: local ? queueDir(lab.cfg) : '', heal: { rank: HEAL_DEFAULTS.rank, strength: HEAL_DEFAULTS.strength },
    slots: local ? Object.fromEntries(brains.map((b) => [b.id, slotView(lab.cfg, b.id, b.gguf)])) : {} };
}

export async function moefitRoute({ req, res, p, isLocal, lab, body, send, spawnFn, unload, size, ram }) {
  if (!ROUTES.includes(p)) return false;
  watchJobs(lab);
  if (req.method === 'GET') { send(res, 200, moefitView(lab, { local: isLocal })); return true; }
  if (!isLocal) { send(res, 403, { error: 'Fit jobs and adapters can only be changed on this replicant matrix itself.' }); return true; }
  const b = await body(req);
  try {
    const o = { ...(spawnFn ? { spawnFn } : {}), ...(unload ? { unload } : {}) };
    if (p === '/api/lab/moefit/check') { send(res, 200, check(lab, b, { ...(size ? { size } : {}), ...(ram ? { ram } : {}) })); return true; }
    if (p === '/api/lab/moefit/start') { send(res, 200, { job: await start(lab, b, { ...o, ...(size ? { size } : {}), ...(ram ? { ram } : {}) }) }); return true; }
    if (p === '/api/lab/moefit/resume') { send(res, 200, { job: await resume(lab, String(b.id || ''), o) }); return true; }
    if (p === '/api/lab/moefit/stop') { send(res, 200, { job: stop(lab, String(b.id || '')) }); return true; }
    if (p === '/api/lab/moefit/adapter') {
      const brain = lab.brains().find((x) => x.id === b.model);
      if (!brain) throw new Error('That brain isn\'t on this computer any more.');
      send(res, 200, { adapter: setAdapter(lab.cfg, brain.id, String(b.file || ''), b.scale), slot: slotView(lab.cfg, brain.id, brain.gguf) }); return true;
    }
    if (p === '/api/lab/moefit/stream') {
      const brain = lab.brains().find((x) => x.id === b.model);
      if (!brain) throw new Error('That brain isn\'t on this computer any more.');
      send(res, 200, { stream: setStream(lab.cfg, brain.id, b.on === true), slot: slotView(lab.cfg, brain.id, brain.gguf) }); return true;
    }
  } catch (e) { send(res, 400, { error: e.message }); return true; }
  return false;
}

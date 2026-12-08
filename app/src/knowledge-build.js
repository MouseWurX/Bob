// Dec 8 2026: "Digest into knowledge", a Workbench tool in the Lab (the owner: Lightsmith isn't done, so Bob needs it
// now). Pick files or folders, the pack they go in and the brain that reads them; Start. Bob reads the words out of
// the files here (text, Markdown, web pages, Word, OpenDocument, RTF, e-books and PDFs, src/doc-text.js), cuts them
// into passages of 300 to 600 words (src/lab-build-read.js), and hands the job to src/knowledge-worker.js, which loads
// the brain in its own engine and writes down the facts in each passage. The packs it writes are Lightsmith's packs
// (see knowledge-worker.js), so they carry over.
//
// Where it runs: if the Lab has a job queue folder (the npc job queue: a JSON file in <queue>\jobs, the runner starts
// it when the card is free and keeps status.txt), the job goes there, with the owner's go: pressing Start (or asking
// Bob in chat) is that go, and Resume reuses it. With no queue folder it starts here at once. Either way Bob takes his
// own brain off the card first (pressing Start agrees to that), Stop stops it after the passages being read, and
// Resume reads only what's left. Nothing here goes online and nothing is deleted.
//
// Routes: GET /api/lab/knowledge, POST /api/lab/knowledge/check, start, stop, resume, queue, chat. Chat: build_knowledge,
// offered only while the tool's "Let Bob start these from chat" is ticked (off by default).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { labDir, labOn, readJson, writeJson } from './lab-measure.js';
import { listFiles, chunk, stripHtml, stripMarkdown } from './lab-build-read.js';
import { docText, isDoc } from './doc-text.js';
import { nodeCmd } from './selftools.js';
import { alive } from './lab-forge.js';
import { validPackId, writePack, progressOf, readLines, packFiles, FINAL, SLOTS, MAX_SLOTS } from './knowledge-worker.js';

export const ROUTES = ['/api/lab/knowledge', '/api/lab/knowledge/check', '/api/lab/knowledge/start', '/api/lab/knowledge/stop', '/api/lab/knowledge/resume', '/api/lab/knowledge/queue', '/api/lab/knowledge/chat'];
export const SECONDS_PER_PASSAGE = 4.2; // the npc trial: 200 passages in 14 minutes with Qwen 4 35B (Lightsmith, Dec 8)
export const MAX_ROOTS = 50;
const JOB_RE = /^[a-z0-9-]{1,90}$/;
const QUEUE_DIRS = ['jobs', 'running', 'done', 'failed', 'rejected'];
export const knowledgeDir = (cfg) => path.join(cfg.agentDir, 'knowledge');
export const jobsDir = (cfg) => path.join(labDir(cfg), 'knowledge-jobs');
const stateFile = (cfg) => path.join(labDir(cfg), 'knowledge.json');
export const workerFile = () => path.join(path.dirname(fileURLToPath(import.meta.url)), 'knowledge-worker.js');
export const packIdOf = (name) => String(name || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 58).replace(/-+$/, '');

// The job queue folder the Lab sends jobs to ('' = run here). Kept in the Lab's own file, not Settings.
export const queueDir = (cfg) => String(readJson(stateFile(cfg), {}).queueDir || '');
// "Let Bob start these from chat" (the tool's own tick box, off until ticked): offers build_knowledge to the brain.
export const chatOn = (cfg) => { try { return labOn(cfg) && readJson(stateFile(cfg), {}).chat === true; } catch { return false; } };
export function setChat(cfg, on) { fs.mkdirSync(labDir(cfg), { recursive: true }); writeJson(stateFile(cfg), { ...readJson(stateFile(cfg), {}), chat: on === true }); return on === true; }
export function setQueueDir(cfg, dir, { exists = fs.existsSync } = {}) {
  const d = String(dir || '').trim().replace(/[\\/]+$/, '');
  if (d && !(path.isAbsolute(d) && exists(path.join(d, 'jobs')))) throw new Error('That folder has no "jobs" folder in it, so it isn\'t a job queue.');
  fs.mkdirSync(labDir(cfg), { recursive: true });
  writeJson(stateFile(cfg), { ...readJson(stateFile(cfg), {}), queueDir: d });
  return d;
}

// The brain that reads by default: the owner's uncensored Qwen 4 35B (the IQ4_XS file first), else the brain Bob runs.
export function defaultBrain(brains, mainId = '') {
  const q4 = brains.filter((b) => /qwen.?4/i.test(`${b.id} ${b.name}`) && /35b/i.test(`${b.id} ${b.name}`));
  const pick = q4.find((b) => /uncensor|heretic|abliter/i.test(`${b.id} ${b.name} ${b.gguf}`) && /iq4_xs/i.test(b.gguf || '')) || q4.find((b) => /uncensor|heretic|abliter/i.test(`${b.id} ${b.name} ${b.gguf}`)) || q4[0];
  return pick || brains.find((b) => b.id === mainId) || brains[0] || null;
}

// The packs in the knowledge folder, each with its facts pack's numbers.
export function listPacks(cfg) {
  const dir = knowledgeDir(cfg); let names = [];
  try { names = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && validPackId(d.name) && !d.name.endsWith('-facts')).map((d) => d.name); } catch {}
  return names.map((id) => {
    const p = readJson(path.join(dir, id, 'pack.json'), null), f = readJson(path.join(dir, `${id}-facts`, 'pack.json'), null);
    if (!p) return null;
    return { id, name: p.name || id, passages: p.facts || 0, facts: f?.facts || 0, conflicts: readLines(path.join(dir, `${id}-facts`, 'conflicts.jsonl')).length, built: f?.built || p.built || '', folder: path.join(dir, `${id}-facts`) };
  }).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
}

// ---- reading the files ----
const hash = (s) => crypto.createHash('sha1').update(String(s).toLowerCase()).digest('hex').slice(0, 10);
export function fileText(file, { read = fs.readFileSync } = {}) {
  const ext = path.extname(file).slice(1).toLowerCase();
  if (['txt', 'text', 'md', 'markdown'].includes(ext)) { const t = read(file, 'utf8').replace(/\r\n/g, '\n'); return ext === 'txt' || ext === 'text' ? t : stripMarkdown(t); }
  if (['html', 'htm'].includes(ext)) return stripHtml(read(file, 'utf8'));
  if (isDoc(file)) return docText(file);
  return null;
}
// Every passage in the picked files and folders: { passages, files, unreadable, skipped }. A file's passages keep its
// place under the folder it was picked from, which becomes the fact's place in Lightsmith's topic tree. Each passage
// carries its file (`file`, a short hash of its path) and that file's size and time (`stamp`), so adding to a pack
// skips a file it has already read whole (`skip(key, stamp)` says so) without opening it, and reads a changed one again.
export const fileKey = (file) => hash(file);
export const stampOf = (f) => `${f.bytes}:${Math.round(f.mtime || 0)}`;
export async function readPassages(roots, { list = listFiles, text = fileText, skip = () => false } = {}) {
  const passages = [], unreadable = [], seen = new Set();
  let files = 0, skipped = 0;
  for (const root of roots.slice(0, MAX_ROOTS)) {
    const base = path.basename(String(root).replace(/[\\/]+$/, '')) || String(root);
    for (const f of list([root]).files) {
      if (seen.has(f.path.toLowerCase())) continue; seen.add(f.path.toLowerCase());
      if (!['text', 'office'].includes(f.kind) && !isDoc(f.path)) continue;
      const key = fileKey(f.path), stamp = stampOf(f);
      if (skip(key, stamp)) { skipped++; continue; }
      let t = null;
      try { t = text(f.path); } catch (e) { unreadable.push({ file: f.path, why: String(e.message || e).slice(0, 200) }); continue; }
      if (typeof t !== 'string') { unreadable.push({ file: f.path, why: 'Bob can\'t read the words out of this kind of file.' }); continue; }
      const rel = path.relative(String(root), f.path).split(path.sep).join('/') || f.name;
      let parts = chunk(t);
      const flat = t.replace(/\s+/g, ' ').trim();
      if (!parts.length && flat) parts = [{ text: flat }]; // a short file (a few lines, a list, a table) is one passage, however short
      if (!parts.length) { unreadable.push({ file: f.path, why: /\.pdf$/i.test(f.path) ? 'No words found. A scanned PDF is only pictures of pages.' : 'The file is empty.' }); continue; }
      files++;
      parts.forEach((p, i) => passages.push({ id: `${key}-${i}`, title: rel, text: p.text, source: `folder: ${base}: ${rel}`, file: key, stamp }));
      await new Promise((r) => setImmediate(r)); // let Bob answer other things between files
    }
  }
  return { passages, files, unreadable, skipped };
}
// Adding to a pack: the files it already holds whole, unchanged. A file it read only partly (a stopped job) is left to
// that job's Resume, so it isn't read twice either.
export function skipperFor(cfg, pack) {
  if (!validPackId(pack)) return () => false;
  const have = packFiles(jobsDir(cfg), pack);
  return (key, stamp) => { const f = have.get(key); return Boolean(f) && (f.stamp === stamp || !f.stamp) && (f.done || ['stopped', 'failed', 'new', 'queued', 'loading', 'reading', 'building'].includes(readJson(path.join(f.d, 'live.json'), {}).state)); };
}
export const guessMinutes = (passages, slots = SLOTS) => Math.ceil((passages * SECONDS_PER_PASSAGE * (SLOTS / Math.max(1, slots))) / 60) + 3;

// ---- jobs ----
function cleanPlan(lab, b = {}) {
  const roots = [...new Set((Array.isArray(b.roots) ? b.roots : []).map((r) => String(r || '').trim()).filter(Boolean))];
  const packName = String(b.packName || '').trim().slice(0, 80);
  const pack = validPackId(b.pack) ? b.pack : packIdOf(packName);
  const brains = lab.brains();
  const brain = brains.find((x) => x.id === b.brain) || (b.brain ? null : defaultBrain(brains, lab.cfg.models?.bob));
  const slots = Math.max(1, Math.min(MAX_SLOTS, Number(b.slots) || SLOTS));
  const problems = [];
  if (!labOn(lab.cfg)) problems.push('The Computer Science Lab is off. Turn it on in Settings, How Bob works, Brains.');
  if (!roots.length) problems.push('Add a file or a folder to read.');
  if (roots.length > MAX_ROOTS) problems.push(`Up to ${MAX_ROOTS} files and folders at a time.`);
  for (const r of roots) if (!path.isAbsolute(r) || !fs.existsSync(r)) problems.push(`${r} isn't there.`);
  if (!validPackId(pack)) problems.push('Name the pack (letters or digits).');
  if (!brain) problems.push(b.brain ? 'That brain isn\'t on this computer any more.' : 'There\'s no brain on this computer to read with. Get one first.');
  const exe = lab.tools().server;
  if (!exe.found) problems.push('The Lab\'s engine (llama-server) isn\'t here. Get it in Settings, Engines.');
  const existing = listPacks(lab.cfg).find((x) => x.id === pack);
  return { roots, pack, packName: existing?.name || packName || pack, brain, slots, exe: exe.path, problems };
}

export async function check(lab, b, { read = readPassages } = {}) {
  const plan = cleanPlan(lab, b);
  const there = plan.roots.filter((x) => fs.existsSync(x));
  const r = there.length ? await read(there, { skip: skipperFor(lab.cfg, plan.pack) }) : { passages: [], files: 0, unreadable: [], skipped: 0 };
  if (there.length && !r.passages.length) plan.problems.push(r.skipped ? `Nothing new: the pack already holds ${r.skipped === 1 ? 'that file' : `all ${r.skipped} files`}.` : 'Nothing to read in those files.');
  const q = queueDir(lab.cfg);
  return { ok: !plan.problems.length, problems: plan.problems, files: r.files, skipped: r.skipped || 0, adding: listPacks(lab.cfg).some((x) => x.id === plan.pack), passages: r.passages.length, unreadable: r.unreadable.slice(0, 20), unreadableCount: r.unreadable.length, minutes: guessMinutes(r.passages.length, plan.slots), brain: plan.brain ? { id: plan.brain.id, name: plan.brain.name } : null, pack: plan.pack, packName: plan.packName, where: q ? 'queue' : 'here' };
}

const localIso = (ms) => { const d = new Date(ms), off = -d.getTimezoneOffset(), s = off >= 0 ? '+' : '-', a = Math.abs(off); return `${new Date(ms + off * 60e3).toISOString().slice(0, 19)}${s}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`; };
const stamp14 = (ms) => { const d = new Date(ms + -new Date(ms).getTimezoneOffset() * 60e3).toISOString(); return `${d.slice(0, 4)}${d.slice(5, 7)}${d.slice(8, 10)}-${d.slice(11, 13)}${d.slice(14, 16)}${d.slice(17, 19)}`; };

// RAM the queue holds for a job. The engine maps the brain's file instead of loading it, so the part that isn't on the card
// is read from the drive as needed and Windows can drop it again: it isn't memory the job keeps. Lightsmith's same run on
// a 31 GB Qwen 4 asked for 8 GB and ran; asking for the spill (23 GB) left it waiting forever on a 32 GB PC.
export const ramFor = (gb = 0) => Math.max(2, Math.min(8, Math.ceil(Number(gb) || 0) + 2));
// The queue's job file for one run of a job (README of the npc job queue). `go` is the owner's go, given once.
export function queueEntry(job, dir, { node = nodeCmd(), now = Date.now(), todo = 0, gb = 0 } = {}) {
  const q = (s) => `"${String(s).replace(/%/g, '%%')}"`;
  const run = `${q(node.file)} ${q(path.join(dir, 'knowledge-worker.mjs'))} --job ${q(path.join(dir, 'job.json'))}`;
  const est = guessMinutes(todo, job.slots);
  return {
    name: `Bob: knowledge ${job.pack}`.slice(0, 80), project: 'Bob', thread: 'Lab: Digest into knowledge', queued_by: 'Bob (the app)',
    command: node.env?.ELECTRON_RUN_AS_NODE ? `set "ELECTRON_RUN_AS_NODE=1" & ${run}` : run,
    workdir: dir, gpu: true, ram_gb: ramFor(gb), disk_gb: 1,
    est_minutes: est, max_minutes: Math.max(60, est * 3 + 20), heartbeat_minutes: 15,
    go: job.go, queued_at: localIso(now)
  };
}
// Where a queued run is: waiting (with how many are ahead), running, done, failed or refused (with why).
export function queueState(qdir, qid) {
  if (!qdir || !qid) return null;
  for (const d of QUEUE_DIRS) {
    const f = path.join(qdir, d, `${qid}.json`);
    if (!fs.existsSync(f)) continue;
    const j = readJson(f, {});
    if (d === 'jobs') { let ahead = 0; try { ahead = fs.readdirSync(path.join(qdir, 'jobs')).filter((x) => x.endsWith('.json') && x < `${qid}.json`).length; } catch {} return { where: 'waiting', ahead }; }
    return { where: d, why: j.refused || j.result || '' };
  }
  return null;
}

function launch(lab, id, { spawnFn = spawn, now = Date.now() } = {}) {
  const dir = path.join(jobsDir(lab.cfg), id), file = path.join(dir, 'job.json'), job = readJson(file, null);
  fs.copyFileSync(workerFile(), path.join(dir, 'knowledge-worker.mjs'));
  for (const f of ['stop', 'card-free']) fs.rmSync(path.join(dir, f), { force: true });
  const { got } = progressOf(dir), todo = readLines(path.join(dir, 'passages.jsonl')).filter((p) => !got.has(p.id)).length;
  const q = queueDir(lab.cfg);
  const live = readJson(path.join(dir, 'live.json'), {});
  if (q) {
    let gb = 0; try { gb = fs.statSync(job.brain.gguf).size / 1e9; } catch {}
    const qid = `${stamp14(now)}-knowledge-${job.pack}`.slice(0, 100);
    const entry = queueEntry(job, dir, { now, todo, gb });
    const tmp = path.join(q, 'jobs', `${qid}.json.part`);
    fs.writeFileSync(tmp, JSON.stringify(entry, null, 1)); fs.renameSync(tmp, path.join(q, 'jobs', `${qid}.json`));
    writeJson(file, { ...job, waitCard: true, queue: { dir: q, id: qid } });
    writeJson(path.join(dir, 'live.json'), { ...live, state: 'queued', step: 'Waiting in the job queue', pid: 0, at: now, error: '' });
  } else {
    writeJson(file, { ...job, waitCard: false, queue: null });
    const { file: node, env } = nodeCmd();
    const fd = fs.openSync(path.join(dir, 'out.txt'), 'a');
    const c = spawnFn(node, [path.join(dir, 'knowledge-worker.mjs'), '--job', file], { cwd: dir, stdio: ['ignore', fd, fd], detached: true, windowsHide: true, env: { ...process.env, ...env } });
    c.unref?.(); fs.closeSync(fd);
    writeJson(path.join(dir, 'live.json'), { ...live, state: 'loading', step: 'Starting', pid: c.pid, at: now, error: '' });
  }
  return id;
}

// Start: read the files into passages, write the job, take Bob's brain off the card (here) and hand it on.
export async function start(lab, b, { read = readPassages, spawnFn = spawn, now = Date.now, go = null, unload = null } = {}) {
  const plan = cleanPlan(lab, b);
  if (plan.problems.length) throw new Error(plan.problems.join(' '));
  if (jobsView(lab).some((j) => j.active && j.pack === plan.pack)) throw new Error(`A job is already reading into ${plan.packName}. Wait for it, or stop it.`);
  const r = await read(plan.roots, { skip: skipperFor(lab.cfg, plan.pack) });
  if (!r.passages.length) throw new Error(r.skipped ? 'Nothing new: the pack already holds those files.' : 'Nothing to read in those files.');
  const t = now(), id = `${plan.pack}-${stamp14(t).replace('-', '')}`.slice(0, 90);
  const dir = path.join(jobsDir(lab.cfg), id);
  fs.mkdirSync(dir, { recursive: true });
  const fd = fs.openSync(path.join(dir, 'passages.jsonl'), 'w'); // line by line: thousands of PDFs make a big file
  try { for (const p of r.passages) fs.writeSync(fd, JSON.stringify(p) + '\n'); } finally { fs.closeSync(fd); }
  writeJson(path.join(dir, 'job.json'), { id, pack: plan.pack, packName: plan.packName, roots: plan.roots, brain: { id: plan.brain.id, name: plan.brain.name, gguf: plan.brain.gguf }, exe: plan.exe, slots: plan.slots, knowledgeDir: knowledgeDir(lab.cfg), createdAt: t, files: r.files, skipped: r.skipped || 0, unreadable: r.unreadable.slice(0, 50), go: { by: 'owner', at: localIso(t), note: go || 'pressed Start on Digest into knowledge in Bob\'s Lab' } });
  writeJson(path.join(dir, 'live.json'), { state: 'new', of: r.passages.length, done: 0, facts: 0, failed: 0, at: t });
  if (!queueDir(lab.cfg)) await (unload || freeCard)(lab);
  launch(lab, id, { spawnFn, now: t });
  return jobView(lab, id);
}
export async function resume(lab, id, { spawnFn = spawn, now = Date.now, unload = null, slots = 0 } = {}) {
  const j = jobView(lab, id);
  if (!j) throw new Error('There\'s no job by that name.');
  if (j.active) throw new Error('That job is still going.');
  // Passages at once as the page has it now (fewer, when the brain ran out of memory)
  if (Number(slots) > 0) writeJson(path.join(jobsDir(lab.cfg), id, 'job.json'), { ...j.job, slots: Math.max(1, Math.min(MAX_SLOTS, Number(slots))) });
  if (!fs.existsSync(j.job.brain?.gguf || '')) throw new Error(`${j.job.brain?.name || 'Its brain'} isn't on this computer any more.`);
  if (!queueDir(lab.cfg)) await (unload || freeCard)(lab);
  launch(lab, id, { spawnFn, now: now() });
  return jobView(lab, id);
}
// Stop: a waiting run leaves the queue now; a running one stops after the passages it's reading, so they're kept.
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
// A job whose reader is gone (stopped before it started, or Bob closed, or the queue stopped it): its pack is written
// from what it read, and it says stopped.
function settle(lab, id, state, why = '') {
  const dir = path.join(jobsDir(lab.cfg), id), job = readJson(path.join(dir, 'job.json'), {}), live = readJson(path.join(dir, 'live.json'), {});
  let w = null; try { w = writePack(knowledgeDir(lab.cfg), jobsDir(lab.cfg), job.pack); } catch {}
  writeJson(path.join(dir, 'live.json'), { ...live, state, step: '', error: why, at: Date.now(), ...(w ? { pack: w } : {}) });
}

export function jobView(lab, id) {
  const dir = path.join(jobsDir(lab.cfg), id);
  const job = readJson(path.join(dir, 'job.json'), null);
  if (!job) return null;
  const live = readJson(path.join(dir, 'live.json'), {});
  const queue = job.queue ? queueState(job.queue.dir, job.queue.id) : null;
  const final = FINAL.includes(live.state);
  // With a queue, the queue's folders say where the run is; a moment between two folders (not found) counts as waiting.
  const running = !final && (job.queue ? queue?.where === 'running' : ['loading', 'reading', 'building'].includes(live.state) && alive(live.pid));
  const waiting = !final && Boolean(job.queue) && (queue?.where === 'waiting' || (!queue && live.state === 'queued'));
  const active = !final && live.state !== 'new' && (running || waiting);
  const state = final ? live.state : running ? (live.state === 'queued' ? 'loading' : live.state) : waiting ? 'queued' : live.state === 'new' ? 'new' : 'stopped';
  return { id, pack: job.pack, packName: job.packName, brain: job.brain?.name || '', job, live, queue, running, waiting, active, state };
}
export function jobsView(lab) {
  let ids = []; try { ids = fs.readdirSync(jobsDir(lab.cfg)).filter((x) => JOB_RE.test(x)); } catch {}
  return ids.map((id) => jobView(lab, id)).filter(Boolean).sort((a, b) => (b.job.createdAt || 0) - (a.job.createdAt || 0));
}

// Bob's own brain leaves the card (pressing Start, or asking in chat, agreed to it).
export async function freeCard(lab) {
  const e = lab.brain?.engine;
  if (!e?.loaded) return;
  const loaded = (await e.loaded().catch(() => [])).filter((m) => m.vram > 0 || m.onCard || m.usesCard);
  if (loaded.length) await e.unloadAll().catch(() => {});
}
// Every 15 seconds while a job is going: a queued job that has just started loading gets the card (Bob's brain off,
// then "card-free"), and a job whose reader is gone gets its pack written and says stopped.
export async function tick(lab, { unload = freeCard } = {}) {
  for (const j of jobsView(lab)) {
    const dir = path.join(jobsDir(lab.cfg), j.id);
    if (j.live.state === 'loading' && j.job.waitCard && !fs.existsSync(path.join(dir, 'card-free'))) { await unload(lab); fs.writeFileSync(path.join(dir, 'card-free'), String(Date.now())); }
    if (j.state === 'stopped' && !FINAL.includes(j.live.state) && j.live.state !== 'new') settle(lab, j.id, 'stopped', j.queue?.why ? `The queue says: ${j.queue.why}` : j.queue?.where === 'rejected' ? 'The queue refused it.' : '');
  }
}
let timer = null;
export function watchJobs(lab) { if (timer) return; timer = setInterval(() => { tick(lab).catch(() => {}); }, 15e3); timer.unref?.(); }

export function knowledgeView(lab, { local = true } = {}) {
  const brains = lab.brains(), def = defaultBrain(brains, lab.cfg.models?.bob);
  const jobs = jobsView(lab).slice(0, 12).map((j) => ({ id: j.id, pack: j.pack, packName: j.packName, brain: j.brain, state: j.state, active: j.active, queue: j.queue, live: j.live, files: j.job.files || 0, unreadable: (j.job.unreadable || []).length }));
  const packs = listPacks(lab.cfg);
  return { on: labOn(lab.cfg), brains: brains.map((b) => ({ id: b.id, name: b.name })), defaultBrain: def?.id || '', slots: SLOTS, maxSlots: MAX_SLOTS, secondsPerPassage: SECONDS_PER_PASSAGE, jobs, packs: local ? packs : packs.map(({ folder: _f, ...p }) => p), queueDir: local ? queueDir(lab.cfg) : '', chat: chatOn(lab.cfg), folder: local ? knowledgeDir(lab.cfg) : '' };
}

export async function knowledgeRoute({ req, res, p, isLocal, lab, body, send, read, spawnFn, unload }) {
  if (!ROUTES.includes(p)) return false;
  watchJobs(lab);
  if (req.method === 'GET') { send(res, 200, knowledgeView(lab, { local: isLocal })); return true; }
  if (!isLocal) { send(res, 403, { error: 'Knowledge jobs can only be started on this replicant matrix itself.' }); return true; }
  const b = await body(req);
  try {
    if (p === '/api/lab/knowledge/check') { send(res, 200, await check(lab, b, read ? { read } : {})); return true; }
    if (p === '/api/lab/knowledge/start') { send(res, 200, { job: await start(lab, b, { ...(read ? { read } : {}), ...(spawnFn ? { spawnFn } : {}), ...(unload ? { unload } : {}) }) }); return true; }
    if (p === '/api/lab/knowledge/resume') { send(res, 200, { job: await resume(lab, String(b.id || ''), { slots: Number(b.slots) || 0, ...(spawnFn ? { spawnFn } : {}), ...(unload ? { unload } : {}) }) }); return true; }
    if (p === '/api/lab/knowledge/stop') { send(res, 200, { job: stop(lab, String(b.id || '')) }); return true; }
    if (p === '/api/lab/knowledge/chat') { send(res, 200, { chat: setChat(lab.cfg, b.on) }); return true; }
    if (p === '/api/lab/knowledge/queue') { send(res, 200, { queueDir: setQueueDir(lab.cfg, b.dir) }); return true; }
  } catch (e) { send(res, 400, { error: e.message }); return true; }
  return false;
}

// The chat tool: Bob queues folders through the same job (Lab on only).
const say = (j) => `${j.packName}: ${j.state}${j.live.of ? `, ${j.live.done || 0} of ${j.live.of} passages read, ${j.live.facts || 0} facts` : ''}${j.queue?.where === 'waiting' ? `, ${j.queue.ahead} job(s) ahead in the queue` : ''}${j.live.error ? `. ${j.live.error}` : ''}`;
export function knowledgeTool(labOrGet, { spawnFn = spawn } = {}) { // spawnFn: tests pass a fake
  const L = () => (typeof labOrGet === 'function' ? labOrGet() : labOrGet);
  return {
    schema: { type: 'function', function: { name: 'build_knowledge', description: 'Turn {{USER}}\'s files or folders into a knowledge pack: a brain reads them and writes down the facts. A Lab job that may take hours. start needs paths and pack.', parameters: { type: 'object', properties: { action: { type: 'string', enum: ['start', 'status', 'stop'] }, paths: { type: 'array', items: { type: 'string' }, description: 'Full paths.' }, pack: { type: 'string', description: 'Pack name; an existing pack gets the new facts.' } }, required: ['action'] } } },
    async run({ action, paths = [], pack = '' } = {}) {
      const lab = L();
      if (!lab) return 'The Lab isn\'t ready yet. Try again in a moment.';
      if (!chatOn(lab.cfg)) return 'Building knowledge from chat is off. It\'s in the Lab: Workbench, Digest into knowledge, "Let Bob start these from chat".';
      if (action === 'status') { const js = jobsView(lab).slice(0, 5); return js.length ? js.map(say).join('\n') : 'No knowledge jobs yet.'; }
      if (action === 'stop') { const j = jobsView(lab).find((x) => x.active && (!pack || x.pack === packIdOf(pack) || x.packName === pack)); if (!j) return 'No knowledge job is going.'; return `Stopping. ${say(stop(lab, j.id))}. Resume it in the Lab (Workbench, Digest into knowledge).`; }
      if (action !== 'start') return 'action must be start, status or stop.';
      const existing = listPacks(lab.cfg).find((x) => x.name.toLowerCase() === String(pack).trim().toLowerCase() || x.id === packIdOf(pack));
      const j = await start(lab, { roots: [].concat(paths || []), pack: existing?.id || '', packName: existing ? '' : pack }, { go: 'asked Bob in chat to build knowledge from these files', spawnFn });
      return `Started. ${say(j)}. ${j.queue ? 'It waits its turn in the job queue.' : 'It runs here now.'} About ${guessMinutes(j.live.of, j.job.slots)} minutes. Facts go in the pack "${j.packName}" (folder ${path.join(knowledgeDir(lab.cfg), `${j.pack}-facts`)}).`;
    },
    summary: ({ action, pack }) => `knowledge: ${action}${pack ? ` ${pack}` : ''}`
  };
}

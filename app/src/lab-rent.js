// Dec 6 2026: the Workbench's rented jobs (Make quants on a rented card). The Lab writes the job, runs every check with
// model-lab/forge/rent-job.mjs (the upload proof, the keys, the balance, the cap against the guess), and on "Rent and
// run" starts rent-job.mjs --go in its own process, which rents one card, watches it, pulls its out folder and deletes
// it. The page reads <job>.live.json. Keys go to that process in its environment only, never to the page or a file.
//
// Routes: GET /api/lab/rent, POST /api/lab/rent/check, /api/lab/rent/start, /api/lab/rent/stop, /api/lab/rent/forget.
// Starting needs the Lab's "Let the Lab rent cards" switch (labForgeStart, off by default) and this computer itself.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { forgeDir } from './lab-forge.js';
import { labDir, slugOf, readJson, writeJson } from './lab-measure.js';
import { nodeCmd } from './selftools.js';
import { keyValue } from './secret-box.js';
import { alive } from './lab-forge.js';


export const ID_RE = /^[a-z0-9-]{1,80}$/;
const ROUTES = ['/api/lab/rent', '/api/lab/rent/check', '/api/lab/rent/start', '/api/lab/rent/stop', '/api/lab/rent/forget'];
export const rentDir = (cfg) => path.join(labDir(cfg), 'rented-jobs');
const ownForge = () => path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'model-lab');

// rent-job.mjs: from the Forge's folder if it has one, else from Bob's own model-lab.
export function rentScript(cfg) {
  for (const d of [forgeDir(cfg), ownForge()].filter(Boolean)) { const f = path.join(d, 'forge', 'rent-job.mjs'); if (fs.existsSync(f)) return f; }
  return '';
}
// The keys, from the environment Bob started with, then Bob's locked secrets. Values never leave this file but to the child.
export function rentKeys({ env = process.env, key = keyValue } = {}) {
  const out = {};
  for (const k of ['RUNPOD_API_KEY', 'HF_TOKEN']) { const v = String(env[k] || key(k) || '').trim(); if (v) out[k] = v; }
  return out;
}

export function rentView(lab, { keys = rentKeys() } = {}) {
  const dir = rentDir(lab.cfg);
  let jobs = [];
  try {
    jobs = fs.readdirSync(dir).filter((f) => /^[\w.-]+\.json$/.test(f) && !/\.(live|check)\.json$/.test(f)).map((f) => {
      const id = f.replace(/\.json$/, ''), job = readJson(path.join(dir, f), {}), live = readJson(path.join(dir, `${id}.live.json`), null);
      const running = live?.state === 'running' || live?.state === 'checking';
      return { id, job, live, running: running && alive(live?.pid), lost: running && !alive(live?.pid), log: tail(path.join(dir, `${id}.log`), 30) };
    }).sort((a, b) => (b.live?.at || 0) - (a.live?.at || 0));
  } catch {}
  return { allowed: lab.cfg.labForgeStart === true, hasRunpod: Boolean(keys.RUNPOD_API_KEY), hasHf: Boolean(keys.HF_TOKEN), found: Boolean(rentScript(lab.cfg)), jobs };
}
function tail(f, n) { try { return fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n').trim().split('\n').slice(-n); } catch { return []; } }

export async function rentRoute({ req, res, p, isLocal, lab, body, send, spawnFn = spawn, keys = null, fetchFn }) {
  if (!ROUTES.includes(p)) return false;
  const k = keys || rentKeys();
  if (req.method === 'GET') { send(res, 200, rentView(lab, { keys: k })); return true; }
  if (!isLocal) { send(res, 403, { error: 'Rented jobs can only be started on this replicant matrix itself.' }); return true; }
  const b = await body(req);
  const script = rentScript(lab.cfg);
  if (!script) { send(res, 400, { error: 'The rented jobs part of the Lab isn\'t here. Update Bob.' }); return true; }
  const R = await import(pathToFileURL(script).href);
  const dir = rentDir(lab.cfg); fs.mkdirSync(dir, { recursive: true });
  if (p === '/api/lab/rent/check') { const c = await R.check(b.job || {}, { env: k, ...(fetchFn ? { fetchFn } : {}) }); send(res, 200, { ok: c.ok, problems: c.problems, notes: c.notes, steps: c.steps, est: c.est, price: c.price }); return true; }
  if (p === '/api/lab/rent/start') {
    if (lab.cfg.labForgeStart !== true) { send(res, 400, { error: 'Switch on "Let the Lab rent cards" first.' }); return true; }
    const job = R.cleanJob(b.job || {});
    if (!job.name) { send(res, 400, { error: 'Give the files a name.' }); return true; }
    if (rentView(lab, { keys: k }).jobs.some((j) => j.running)) { send(res, 400, { error: 'A rented job is already running. One at a time.' }); return true; }
    const id = `${slugOf(job.name).slice(0, 30)}-${new Date(lab.now ? lab.now() : Date.now()).toISOString().replace(/[^0-9]/g, '').slice(0, 14)}`;
    const file = path.join(dir, `${id}.json`); writeJson(file, job);
    const fd = fs.openSync(path.join(dir, `${id}.out.txt`), 'a');
    const { file: node, env: nodeEnv } = nodeCmd();
    const c = spawnFn(node, [script, '--job', file, '--go'], { cwd: path.dirname(script), stdio: ['ignore', fd, fd], detached: true, windowsHide: true, env: { ...process.env, ...nodeEnv, ...k } });
    c.unref?.(); fs.closeSync(fd);
    writeJson(path.join(dir, `${id}.live.json`), { state: 'checking', step: 'Checking everything before renting', pid: c.pid, at: Date.now() });
    send(res, 200, { started: id }); return true;
  }
  if (p === '/api/lab/rent/stop') {
    // Stop = delete the card now. The watcher is stopped first, so it can't rent or wait any more.
    const id = String(b.id || ''); const live = ID_RE.test(id) ? readJson(path.join(dir, `${id}.live.json`), null) : null;
    if (!live) { send(res, 400, { error: 'There\'s no rented job by that name.' }); return true; }
    if (live.pid && alive(live.pid)) { try { process.kill(live.pid); } catch {} }
    let why = 'You stopped it.';
    if (live.podId) { try { await R.killPod(live.podId, { env: k, ...(fetchFn ? { fetchFn } : {}) }); why = 'You stopped it; the card is deleted.'; } catch (e) { why = `You stopped it, but deleting the card failed (${String(e.message).slice(0, 120)}). Delete it by hand in RunPod now.`; } }
    writeJson(path.join(dir, `${id}.live.json`), { ...live, state: 'stopped', step: why, at: Date.now() });
    send(res, 200, { stopped: id, why }); return true;
  }
  if (p === '/api/lab/rent/forget') {
    const id = String(b.id || ''); if (!ID_RE.test(id)) { send(res, 400, { error: 'no' }); return true; }
    const v = rentView(lab, { keys: k }).jobs.find((j) => j.id === id);
    if (v?.running) { send(res, 400, { error: 'Stop it first.' }); return true; }
    for (const f of fs.readdirSync(dir)) if (f.startsWith(`${id}.`)) fs.rmSync(path.join(dir, f), { force: true });
    send(res, 200, { forgot: id }); return true;
  }
  return false;
}

// Dec 6 2026: the Workbench's "Teach with parents" tool (the parent council, model-lab/council.mjs). The page picks the
// child (the brain Bob is running now, or an address), the kinds of job, and the parents with the jobs each one grades.
// Check shows the problems and the guessed cost; Start runs council.mjs in its own process, which writes live.json
// for the bar and, at the end, pairs.jsonl/kto.jsonl/toolsets.json in the shape the Forge's preference heal reads.
// Paid parents (MiniMax) need the "Let the Lab pay parent brains" switch (labCouncil, off by default) and a $ cap; the
// person presses Start. The MiniMax key goes to that process in its environment only, never to the page or a file.
// Routes: GET /api/lab/council, POST /api/lab/council/check, start, stop, allow.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { labDir, readJson, writeJson } from './lab-measure.js';
import { learnBrain } from './lab-learn.js';
import { nodeCmd } from './selftools.js';
import { keyValue } from './secret-box.js';
import { alive } from './lab-forge.js';
import { saveSettings } from './config.js';

const ROUTES = ['/api/lab/council', '/api/lab/council/check', '/api/lab/council/start', '/api/lab/council/stop', '/api/lab/council/allow'];
const ID_RE = /^[a-z0-9-]{1,80}$/;
export const councilDir = (cfg) => path.join(labDir(cfg), 'council');
export const councilScript = () => path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'model-lab', 'council.mjs');
export const councilKeys = ({ env = process.env, key = keyValue } = {}) => { const v = String(env.MINIMAX_API_KEY || key('MINIMAX_API_KEY') || '').trim(); return v ? { MINIMAX_API_KEY: v } : {}; };

export function councilView(lab, { keys = councilKeys() } = {}) {
  const dir = councilDir(lab.cfg); let runs = [];
  try {
    runs = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && ID_RE.test(d.name)).map((d) => {
      const live = readJson(path.join(dir, d.name, 'live.json'), null), rep = readJson(path.join(dir, d.name, 'report.json'), null);
      const on = live?.state === 'running';
      return { id: d.name, live, report: rep, folder: path.join(dir, d.name), running: on && alive(live?.pid), lost: on && !alive(live?.pid) };
    }).sort((a, b) => (b.live?.at || 0) - (a.live?.at || 0)).slice(0, 10);
  } catch {}
  const b = learnBrain(lab.brain);
  return { allowed: lab.cfg.labCouncil === true, hasMinimax: Boolean(keys.MINIMAX_API_KEY), child: b.ready ? { url: `${String(b.url).replace(/\/+$/, '')}/v1`, name: lab.brain?.brainLabel?.(b.model) || b.model } : { why: b.why }, runs };
}

async function council() { return import(pathToFileURL(councilScript()).href); }

export async function councilRoute({ req, res, p, isLocal, lab, body, send, spawnFn = spawn, keys = null }) {
  if (!ROUTES.includes(p)) return false;
  const k = keys || councilKeys();
  if (req.method === 'GET') { const C = await council(), v = councilView(lab, { keys: k }); if (!isLocal) v.runs = v.runs.map(({ folder: _f, ...r }) => r); send(res, 200, { ...v, groups: Object.fromEntries(Object.entries(C.GROUPS).map(([id, g]) => [id, g.label])) }); return true; }
  if (!isLocal) { send(res, 403, { error: 'Teaching with parents can only be started on this replicant matrix itself.' }); return true; }
  const b = await body(req), C = await council();
  if (p === '/api/lab/council/allow') { saveSettings(lab.cfg, { labCouncil: b.on === true }); lab.cfg.labCouncil = b.on === true; send(res, 200, { allowed: lab.cfg.labCouncil }); return true; }
  const dir = councilDir(lab.cfg);
  if (p === '/api/lab/council/stop') {
    const id = String(b.id || ''); if (!ID_RE.test(id) || !fs.existsSync(path.join(dir, id))) { send(res, 400, { error: 'There\'s no run by that name.' }); return true; }
    fs.writeFileSync(path.join(dir, id, 'stop'), String(Date.now())); // the run stops after the job it's on, so what's paid for is kept
    send(res, 200, { stopping: id }); return true;
  }
  const plan = C.cleanPlan(b.plan || {});
  let jobs = [];
  try { jobs = C.readJobs(plan.jobs || path.join(path.dirname(councilScript()), 'council-jobs.jsonl'), plan); } catch (e) { send(res, 400, { error: e.message }); return true; }
  const problems = C.planProblems(plan, { env: k });
  const paid = plan.parents.some((x) => C.PARENT_KINDS[x.where].paid);
  if (paid && lab.cfg.labCouncil !== true) problems.push('Switch on "Let the Lab pay parent brains" first.');
  if (!jobs.length) problems.push('There are no jobs of those kinds in the job set.');
  const est = C.estimate(plan, jobs);
  const notes = [`${jobs.length} jobs, ${plan.answers} answers each from the child.`, paid ? `Paid parents, guessed: about $${est.usd}. It stops at your $${plan.cap_usd} cap, whatever the guess.` : 'Every parent runs on your own engines: nothing to pay.'];
  if (paid) notes.push('MiniMax may use what it is sent to improve its own service, so only these test jobs go to it, never your files.');
  if (p === '/api/lab/council/check') { send(res, 200, { ok: !problems.length, problems, notes, cost: est }); return true; } // cost, not est: the shared check box draws est as hours
  // start
  if (problems.length) { send(res, 400, { error: problems[0] }); return true; }
  if (councilView(lab, { keys: k }).runs.some((r) => r.running)) { send(res, 400, { error: 'A teaching run is already going. One at a time.' }); return true; }
  const id = `council-${new Date(lab.now ? lab.now() : Date.now()).toISOString().replace(/[^0-9]/g, '').slice(0, 14)}`;
  const out = path.join(dir, id); fs.mkdirSync(out, { recursive: true });
  writeJson(path.join(out, 'plan.json'), plan);
  const fd = fs.openSync(path.join(out, 'log.txt'), 'a');
  const { file: node, env: nodeEnv } = nodeCmd();
  const c = spawnFn(node, [councilScript(), '--plan', path.join(out, 'plan.json'), '--out', out], { cwd: path.dirname(councilScript()), stdio: ['ignore', fd, fd], detached: true, windowsHide: true, env: { ...process.env, ...nodeEnv, ...k } });
  c.unref?.(); fs.closeSync(fd);
  writeJson(path.join(out, 'live.json'), { state: 'running', step: 'Starting', pid: c.pid, at: Date.now(), done: 0, of: jobs.length, cost: 0, cap: plan.cap_usd });
  send(res, 200, { started: id, folder: out }); return true;
}

// Dec 6 2026: the Workbench's "Teach with parents" tool (the parent council, model-lab/council.mjs). The page picks the
// child (the brain Bob is running now, a rented brain, or an address), the kinds of job, and the parents with the jobs
// each one grades: MiniMax, a brain at an address, or any agent the Lab can reach (src/lab-agents.js: rented brains by
// the answer, by the second or by the minute, and chat heads). Check shows the problems and the guessed cost; Start runs
// the council here in Bob (so rented brains go through Bob's own Rentals, caps and ledger), writing live.json for the
// bar and, at the end, pairs.jsonl/kto.jsonl/toolsets.json in the shape the Forge's preference heal reads.
// Anything paid needs the "Let the Lab pay parent brains" switch (labCouncil, off by default) and a $ cap; the person
// presses Start, which is the press for that one job on any rented brain it uses. Keys never reach the page or a file.
// Routes: GET /api/lab/council, GET /api/lab/agents, POST /api/lab/council/check, start, stop, allow.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { labDir, readJson, writeJson } from './lab-measure.js';
import { keyValue } from './secret-box.js';
import { alive } from './lab-forge.js';
import { saveSettings } from './config.js';
import { labAgents, agentCaller } from './lab-agents.js';
import { GOOD_AT, capsFor } from './rent-choices.js';
import { rentalsOf, serviceOf, CARDS } from './rental.js';

const ROUTES = ['/api/lab/council', '/api/lab/agents', '/api/lab/council/check', '/api/lab/council/start', '/api/lab/council/stop', '/api/lab/council/allow'];
const ID_RE = /^[a-z0-9-]{1,80}$/;
export const councilDir = (cfg) => path.join(labDir(cfg), 'council');
export const councilScript = () => path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'model-lab', 'council.mjs');
export const councilKeys = ({ env = process.env, key = keyValue } = {}) => { const v = String(env.MINIMAX_API_KEY || key('MINIMAX_API_KEY') || '').trim(); return v ? { MINIMAX_API_KEY: v } : {}; };

export function councilView(lab, { keys = councilKeys(), agents = null } = {}) {
  const dir = councilDir(lab.cfg); let runs = [];
  try {
    runs = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && ID_RE.test(d.name)).map((d) => {
      const live = readJson(path.join(dir, d.name, 'live.json'), null), rep = readJson(path.join(dir, d.name, 'report.json'), null);
      const on = live?.state === 'running';
      return { id: d.name, live, report: rep, folder: path.join(dir, d.name), running: on && alive(live?.pid), lost: on && !alive(live?.pid) };
    }).sort((a, b) => (b.live?.at || 0) - (a.live?.at || 0)).slice(0, 10);
  } catch {}
  const list = agents || labAgents(lab), own = list.find((a) => a.id === 'own');
  return { allowed: lab.cfg.labCouncil === true, hasMinimax: Boolean(keys.MINIMAX_API_KEY), child: own?.ready ? { name: own.name.replace(/ \(the brain Bob is running now\)$/, '') } : { why: own?.why || 'No brain is running.' }, agents: list, runs };
}

async function council() { return import(pathToFileURL(councilScript()).href); }

// What the agents in a plan add to its problems (a brain that can't teach, a rented brain not ready).
export function agentProblems(plan, agents) {
  const out = [], byId = new Map(agents.map((a) => [a.id, a]));
  if (plan.child.agent) { const a = byId.get(plan.child.agent); if (!a) out.push('The child isn\'t in the list any more.'); else if (!a.ready) out.push(`The child: ${a.why}`); }
  plan.parents.forEach((p, i) => {
    if (p.where !== 'agent' || !p.agent) return;
    const a = byId.get(p.agent), who = `Parent ${i + 1} (${p.name})`;
    if (!a) out.push(`${who} isn't in the list any more.`);
    else if (!a.teachOk) out.push(`${who}: ${a.teachWhy}`);
    else if (!a.ready) out.push(`${who}: ${a.why}`);
  });
  return out;
}
const paidPlan = (C, plan) => plan.parents.some((x) => C.PARENT_KINDS[x.where].paid) || /^agent:\/\/rental:/.test(plan.child.url);
// Dec 6: the rented brains a plan uses, and the Settings limits they need for this run's cap (raised, never lowered).
// The owner picks the most to spend once, here; the run then fits Settings' month, per-job and machine-timer limits to it.
export function rentalCaps(lab, plan, spent = 0) {
  const st = rentalsOf(lab.cfg), ids = [plan.child.agent, ...plan.parents.map((x) => x.agent)].filter((a) => /^rental:/.test(a || '')).map((a) => a.slice(7));
  const used = st.list.filter((r) => ids.includes(r.id));
  if (!used.length || !(plan.cap_usd > 0)) return { caps: st.caps, said: [] };
  const machines = used.filter((r) => serviceOf(r.service)?.kind !== 'answer');
  const perHour = machines.reduce((a, r) => Math.max(a, r.perHour ?? (CARDS[r.card || '48']?.perHour ?? 2) * (r.cards || 1)), 0);
  return capsFor(st.caps, { cap: plan.cap_usd, spent, perHour, machine: machines.length > 0 });
}

export async function councilRoute({ req, res, p, isLocal, lab, body, send, keys = null, agents = null, caller = agentCaller, wait = null }) {
  if (!ROUTES.includes(p)) return false;
  const k = keys || councilKeys();
  const list = () => agents || labAgents(lab);
  if (req.method === 'GET' && p === '/api/lab/agents') { send(res, 200, { agents: list() }); return true; }
  if (req.method === 'GET') { const C = await council(), v = councilView(lab, { keys: k, agents: list() }); if (!isLocal) v.runs = v.runs.map(({ folder: _f, ...r }) => r); send(res, 200, { ...v, groups: Object.fromEntries(Object.entries(C.GROUPS).map(([id, g]) => [id, g.label])), suggested: GOOD_AT }); return true; }
  if (!isLocal) { send(res, 403, { error: 'Teaching with parents can only be started on this replicant matrix itself.' }); return true; }
  const b = await body(req), C = await council();
  if (p === '/api/lab/council/allow') { saveSettings(lab.cfg, { labCouncil: b.on === true }); lab.cfg.labCouncil = b.on === true; send(res, 200, { allowed: lab.cfg.labCouncil }); return true; }
  const dir = councilDir(lab.cfg);
  if (p === '/api/lab/council/stop') {
    const id = String(b.id || ''); if (!ID_RE.test(id) || !fs.existsSync(path.join(dir, id))) { send(res, 400, { error: 'There\'s no run by that name.' }); return true; }
    fs.writeFileSync(path.join(dir, id, 'stop'), String(Date.now())); // the run stops after the job it's on, so what's paid for is kept
    send(res, 200, { stopping: id }); return true;
  }
  const plan = C.cleanPlan(b.plan || {}), ag = list();
  let jobs = [];
  try { jobs = C.readJobs(plan.jobs || path.join(path.dirname(councilScript()), 'council-jobs.jsonl'), plan); } catch (e) { send(res, 400, { error: e.message }); return true; }
  const problems = [...C.planProblems(plan, { env: k }), ...agentProblems(plan, ag)];
  const paid = paidPlan(C, plan), rented = [plan.child.agent, ...plan.parents.map((x) => x.agent)].some((a) => /^(rental|head):/.test(a || ''));
  if (paid && !(plan.cap_usd > 0) && !problems.some((x) => /most you'll spend/.test(x))) problems.push('Pick the most you\'ll spend.');
  if (paid && lab.cfg.labCouncil !== true) problems.push('Switch on "Let the Lab pay parent brains" first.');
  if (!jobs.length) problems.push('There are no jobs of those kinds in the job set.');
  const est = C.estimate(plan, jobs);
  const notes = [`${jobs.length} jobs, ${plan.answers} answers each from the child.`, !paid ? 'Every brain runs on your own engines: nothing to pay.' : `${est.usd ? `MiniMax, guessed: about $${est.usd}. ` : ''}${rented ? 'Rented brains and chat heads are priced by their service; your limits in Settings, Online services hold too. ' : ''}It stops at your $${plan.cap_usd || 0} cap, whatever the guess.`];
  if (plan.parents.some((x) => x.where === 'minimax')) notes.push('MiniMax may use what it is sent to improve its own service, so only these test jobs go to it, never your files.');
  if (rented) notes.push('A machine by the minute takes a few minutes to start, and stops itself when the run ends.');
  const rc = rentalCaps(lab, plan, lab.brain?.rentals?.spent?.() || 0);
  if (rc.said.length) notes.push(`Start also sets ${rc.said.join(', ')} in Settings, Online services, so this run fits.`);
  if (p === '/api/lab/council/check') { send(res, 200, { ok: !problems.length, problems, notes, cost: est }); return true; } // cost, not est: the shared check box draws est as hours
  // start: the council runs here, in Bob, so rented brains go through Bob's own Rentals
  if (problems.length) { send(res, 400, { error: problems[0] }); return true; }
  if (councilView(lab, { keys: k, agents: ag }).runs.some((r) => r.running)) { send(res, 400, { error: 'A teaching run is already going. One at a time.' }); return true; }
  const id = `council-${new Date(lab.now ? lab.now() : Date.now()).toISOString().replace(/[^0-9]/g, '').slice(0, 14)}`;
  const out = path.join(dir, id); fs.mkdirSync(out, { recursive: true });
  writeJson(path.join(out, 'plan.json'), plan);
  if (rc.said.length) { const st = rentalsOf(lab.cfg); st.caps = rc.caps; saveSettings(lab.cfg, { rentals: st }); lab.cfg.rentals = st; }
  const callers = new Map();
  try { for (const a of [plan.child.agent, ...plan.parents.map((x) => x.agent)].filter(Boolean)) if (!callers.has(a)) callers.set(a, caller(lab, a, { jobId: id })); }
  catch (e) { send(res, 400, { error: e.message }); return true; }
  // money outside the parents' own replies: a rented child's answers, and machines by the minute
  let childUsd = 0;
  const post = async (url, reqBody, o) => {
    if (!url.startsWith('agent://')) return C.postJson(url, reqBody, o);
    const a = url.slice(8).replace(/\/chat\/completions$/, '');
    const r = await callers.get(a)({ messages: reqBody.messages, tools: reqBody.tools, temperature: reqBody.temperature });
    if (a === plan.child.agent) childUsd += Number(r.usd) || 0;
    return { choices: [{ message: r.message }], usage: { usd: a === plan.child.agent ? 0 : Number(r.usd) || 0 } };
  };
  const extraCost = () => childUsd + [...callers.values()].reduce((a, c) => a + (c.machineCost?.() || 0), 0);
  const liveFile = path.join(out, 'live.json');
  const live = (x) => writeJson(liveFile, { state: 'running', pid: process.pid, at: Date.now(), cap: plan.cap_usd, ...x });
  live({ step: 'Starting', done: 0, of: jobs.length, cost: 0 });
  const done = C.runCouncil(plan, jobs, out, { env: k, post, live: (x) => live({ ...x, cost: Math.round(((x.cost || 0) + extraCost()) * 100) / 100 }), stopped: () => fs.existsSync(path.join(out, 'stop')), extraCost })
    .then((rep) => writeJson(liveFile, { state: rep.stoppedWhy ? 'stopped' : 'done', step: rep.stoppedWhy || `Done: ${rep.pairs} pairs, ${rep.marked} marked answers, $${rep.cost}`, done: rep.done, of: rep.jobs, cost: rep.cost, at: Date.now() }))
    .catch((e) => writeJson(liveFile, { state: 'failed', step: String(e.message || e).slice(0, 300), at: Date.now() }))
    .finally(() => { for (const c of callers.values()) try { c.done?.(); } catch {} });
  if (wait) await done;
  send(res, 200, { started: id, folder: out }); return true;
}

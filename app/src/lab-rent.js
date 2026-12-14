// Dec 6 2026: the Workbench's rented jobs (Make quants on a rented card). The Lab writes the job, runs every check with
// model-lab/forge/rent-job.mjs (the upload proof, the keys, the balance, the cap against the guess), and on "Rent and
// run" starts rent-job.mjs --go in its own process, which rents one card, watches it, pulls its out folder and deletes
// it. The page reads <job>.live.json. Keys go to that process in its environment only, never to the page or a file.
//
// A cut (kind "cut") also sends the person's lessons or keep file, and waits for their pick: /api/lab/rent/pick writes
// <job>.pick (download, upload or both) and the watcher tells the card. Downloads land in the Lab's brains folder under
// rented/<job>; /api/lab/rent/use puts one into Bob like any brain made in the Lab.
// A chat (kind "chat"): /api/lab/rent/chat passes the person's messages to the card (streamed back as the engine's own
// events, with its timings for words a second) and marks the job used; /api/lab/rent/mark saves an exchange as a lesson
// (thumbs up, into the job's lesson set) or a test (thumbs down, into my-tests.jsonl, never taught).
// Routes: GET /api/lab/rent, POST /api/lab/rent/check, start, stop, forget, pick, use, chat, mark.
// Starting needs the Lab's "Let the Lab rent cards" switch (labForgeStart, off by default) and this computer itself.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { forgeDir } from './lab-forge.js';
import { labDir, labModelsDir, slugOf, readJson, writeJson, madeFile, mergeMadeBrains, round1, GB } from './lab-measure.js';
import { lessonSets, lessonSkills, lessonSetsDir } from './lab-plan.js';
import { caseFor, saveTest } from './my-tests.js';
import { saveSettings } from './config.js';
import { nodeCmd } from './selftools.js';
import { keyValue } from './secret-box.js';
import { alive } from './lab-forge.js';


export const ID_RE = /^[a-z0-9-]{1,80}$/;
const ROUTES = ['/api/lab/rent', '/api/lab/rent/check', '/api/lab/rent/start', '/api/lab/rent/stop', '/api/lab/rent/forget', '/api/lab/rent/pick', '/api/lab/rent/use', '/api/lab/rent/chat', '/api/lab/rent/mark'];
// The messages a chat may send: user, assistant and system text only (no tool calls in a rental chat), bounded.
export function chatMessages(list) {
  return (Array.isArray(list) ? list : []).filter((m) => ['system', 'user', 'assistant'].includes(m?.role) && typeof m.content === 'string').slice(-200).map((m) => ({ role: m.role, content: m.content.slice(0, 200000) }));
}
// A thumbs-up exchange as a lesson line, through the usual filter: a person's question, an answer the person marked
// good, no tool calls (a rental chat has none to be clean or not), and nothing marked bad.
export function lessonLine(messages, { model = '', now = Date.now() } = {}) {
  const m = chatMessages(messages);
  if (m.length < 2 || m.at(-1).role !== 'assistant' || !m.some((x) => x.role === 'user') || !m.at(-1).content.trim()) return null;
  return { messages: m, skill: 'chat', source: 'rental-chat', model, judged: 'person: good', at: new Date(now).toISOString() };
}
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
  let sets = []; try { sets = lessonSets(lab.cfg).map(({ id, name, count }) => ({ id, name, count })); } catch {}
  return { sets, allowed: lab.cfg.labForgeStart === true, hasRunpod: Boolean(keys.RUNPOD_API_KEY), hasHf: Boolean(keys.HF_TOKEN), found: Boolean(rentScript(lab.cfg)), jobs };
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
    if (job.kind === 'cut') {
      job.download_dir = path.join(labModelsDir(lab.cfg), 'rented', id);
      if (job.cut.count_on === 'lessons') {
        const set = lessonSets(lab.cfg).find((x) => x.id === String(b.lessonSet || ''));
        if (!set) { send(res, 400, { error: 'Pick the lesson set to count the experts on.' }); return true; }
        const text = [...lessonSkills(lab.cfg, { kind: 'file', file: set.file }).values()].flat().join('\n');
        if (text.length < 20000) { send(res, 400, { error: `${set.name} is too small to count experts on (it needs at least a few pages). Pick a bigger set, or general text.` }); return true; }
        fs.writeFileSync(path.join(dir, `${id}-lessons.txt`), text);
      }
      if (job.cut.count_on === 'file') {
        const k2 = readJson(String(b.keepFile || ''), null);
        if (!Array.isArray(k2?.layers)) { send(res, 400, { error: 'That keep file has no list of experts in it.' }); return true; }
        writeJson(path.join(dir, `${id}-keep.json`), { layers: k2.layers });
      }
    }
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
    try { fs.rmSync(path.join(dir, `${id}.key`), { force: true }); } catch {}
    writeJson(path.join(dir, `${id}.live.json`), { ...live, state: 'stopped', step: why, at: Date.now() });
    send(res, 200, { stopped: id, why }); return true;
  }
  if (p === '/api/lab/rent/forget') {
    const id = String(b.id || ''); if (!ID_RE.test(id)) { send(res, 400, { error: 'no' }); return true; }
    const v = rentView(lab, { keys: k }).jobs.find((j) => j.id === id);
    if (v?.running) { send(res, 400, { error: 'Stop it first.' }); return true; }
    for (const f of fs.readdirSync(dir)) if (f.startsWith(`${id}.`) || f === `${id}-lessons.txt` || f === `${id}-keep.json`) fs.rmSync(path.join(dir, f), { recursive: true, force: true });
    send(res, 200, { forgot: id }); return true;
  }
  if (p === '/api/lab/rent/chat') {
    const id = String(b.id || ''); const v = ID_RE.test(id) ? rentView(lab, { keys: k }).jobs.find((j) => j.id === id) : null;
    const key = (() => { try { return fs.readFileSync(path.join(dir, `${id}.key`), 'utf8').trim(); } catch { return ''; } })();
    if (!v?.running || !v.live?.chatReady || !v.live.podId || !key) { send(res, 400, { error: 'That chat isn\'t ready (or it has ended).' }); return true; }
    const messages = chatMessages(b.messages);
    if (!messages.length) { send(res, 400, { error: 'Type a message.' }); return true; }
    fs.writeFileSync(path.join(dir, `${id}.used`), String(Date.now()));
    const r = await (fetchFn || fetch)(`https://${v.live.podId}-8766.proxy.runpod.net/v1/chat/completions`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ messages, stream: true, ...(Number.isFinite(Number(b.temperature)) ? { temperature: Number(b.temperature) } : {}), timings_per_token: false }) }).catch((e) => ({ status: 0, text: async () => e.message }));
    if (r.status !== 200 || !r.body) { send(res, 502, { error: `The card didn't answer (${r.status || ''} ${String(await r.text?.() || '').slice(0, 160)}).` }); return true; }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
    try { for await (const chunk of r.body) res.write(chunk); } catch {}
    fs.writeFileSync(path.join(dir, `${id}.used`), String(Date.now()));
    res.end(); return true;
  }
  if (p === '/api/lab/rent/mark') {
    const id = String(b.id || ''); const v = ID_RE.test(id) ? rentView(lab, { keys: k }).jobs.find((j) => j.id === id) : null;
    if (!v || v.job?.kind !== 'chat') { send(res, 400, { error: 'There\'s no rental chat by that name.' }); return true; }
    const model = `${v.job.source?.repo || ''}/${v.job.source?.file || ''}`;
    if (b.kind === 'lesson') {
      const line = lessonLine(b.messages, { model });
      if (!line) { send(res, 400, { error: 'A lesson needs your question and the answer you liked.' }); return true; }
      const setDir = path.join(lessonSetsDir(lab.cfg), v.job.lesson_set || 'rental-chat'); fs.mkdirSync(setDir, { recursive: true });
      if (!fs.existsSync(path.join(setDir, 'write.json'))) writeJson(path.join(setDir, 'write.json'), { name: 'Lessons from rental chats', skills: ['chat'], note: 'Thumbs-up answers from chats with a brain on a rented card.' });
      fs.appendFileSync(path.join(setDir, 'lessons.jsonl'), JSON.stringify(line) + '\n');
      const count = fs.readFileSync(path.join(setDir, 'lessons.jsonl'), 'utf8').split('\n').filter((x) => x.trim()).length;
      send(res, 200, { saved: 'lesson', set: v.job.lesson_set, count }); return true;
    }
    if (b.kind === 'test') {
      const m = chatMessages(b.messages).map((x, i) => ({ ...x, id: `m${i}` }));
      const c = caseFor(m, `m${m.length - 1}`, { why: String(b.why || 'marked bad in a rental chat') });
      if (!c) { send(res, 400, { error: 'A test needs your question and the answer that went wrong.' }); return true; }
      send(res, 200, { saved: 'test', count: saveTest(lab.cfg, { ...c, job: 'rental-chat', model }) }); return true;
    }
    send(res, 400, { error: 'Mark it a lesson or a test.' }); return true;
  }
  if (p === '/api/lab/rent/pick') {
    const id = String(b.id || ''), pick = String(b.pick || '');
    if (!ID_RE.test(id) || !['download', 'upload', 'both'].includes(pick)) { send(res, 400, { error: 'Pick Download, Upload or both.' }); return true; }
    const v = rentView(lab, { keys: k }).jobs.find((j) => j.id === id);
    if (!v?.running || v.live?.phase !== 'waiting') { send(res, 400, { error: 'That job isn\'t waiting for a pick.' }); return true; }
    if (pick !== 'download' && !v.live.canUpload) { send(res, 400, { error: 'This job has no Hugging Face repo, so it can only download.' }); return true; }
    fs.writeFileSync(path.join(dir, `${id}.pick`), pick);
    send(res, 200, { picked: pick }); return true;
  }
  if (p === '/api/lab/rent/use') {
    // Put a downloaded file into Bob, like a brain made in the Lab.
    const id = String(b.id || ''); const v = ID_RE.test(id) ? rentView(lab, { keys: k }).jobs.find((j) => j.id === id) : null;
    const f = (v?.live?.downloaded || []).find((x) => x.name === String(b.file || ''));
    if (!f || !fs.existsSync(f.path)) { send(res, 400, { error: 'That file isn\'t on this PC.' }); return true; }
    const bid = `lab-${slugOf(f.name.replace(/\.gguf$/i, '')).slice(0, 60)}`;
    const list = readJson(madeFile(lab.cfg), []).filter((m) => m.id !== bid);
    list.push({ id: bid, name: `${f.name.replace(/\.gguf$/i, '')} (made in the Lab)`, fromName: v.job?.source?.repo || '', family: 'Lab', category: 'chat', jobs: ['bob'], license: '', gguf: f.path, mmproj: null, sizeGB: round1(f.bytes / GB), what: `Cut in the Lab on a rented card from ${v.job?.source?.repo || 'a Hugging Face brain'}: ${v.job?.cut?.keep ? `${v.job.cut.keep} experts kept in each layer` : 'experts from your keep file'}. Untested; test it in Challenges.`, at: Date.now() });
    writeJson(madeFile(lab.cfg), list);
    saveSettings(lab.cfg, { llamacpp: { models: { [bid]: { gguf: f.path } } } });
    if (lab.shop?.catalog) mergeMadeBrains(lab.shop.catalog, lab.cfg);
    send(res, 200, { id: bid }); return true;
  }
  return false;
}

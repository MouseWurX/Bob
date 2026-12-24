// Dec 6 2026: the Workbench's rented "Make quants" job (model-lab/forge/rent-job.mjs). Every check before renting (the
// upload proof above all), the money cap against the guess, and every way a run ends: done (files checked on Hugging
// Face, the card's out folder pulled and matched, then the card deleted), a crawled download, a stall, the cap, a card
// that never answers. A fake RunPod, a fake Hugging Face and a fake card answer through an injected fetch: no network,
// no key, no rental.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cleanJob, estimate, check, decide, go, podBody, kitBlob, POD_CMD, LEVELS, ANSWER_MIN, STALE_MIN, chatNeedGB } from '../model-lab/forge/rent-job.mjs';

let pass = 0, fail = 0;
const ok = (name, cond, more = '') => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${more ? ` ${more}` : ''}`); } };
const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-rent-'));
const readJsonF = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

// ---- a fake world: Hugging Face, RunPod and the card's out folder ----
function world({ role = 'write', srcGB = 16, balance = 100, gated = false, podFiles = () => ({}), cardPrice = 0.86, uploadEcho = true, config = null } = {}) {
  const w = { hfFiles: new Map(), created: [], deleted: [], rented: [], calls: [], posts: [] };
  const res = (status, body, type = 'json') => ({ status, ok: status >= 200 && status < 300, json: async () => body, body: (async function* () { yield Buffer.isBuffer(body) ? body : Buffer.from(String(body)); })(), text: async () => (type === 'json' ? JSON.stringify(body) : String(body)), arrayBuffer: async () => (Buffer.isBuffer(body) ? body : Buffer.from(String(body))) });
  w.fetch = async (url, o = {}) => {
    const u = new URL(url); w.calls.push(`${o.method || 'GET'} ${u.host}${u.pathname}`);
    if (u.host === 'huggingface.co') {
      if (u.pathname === '/api/whoami-v2') return o.headers?.authorization ? res(200, { name: 'MouseWurX', auth: { accessToken: { role } } }) : res(401, 'no');
      if (u.pathname.startsWith('/api/models/unsloth/')) return res(200, { siblings: [{ rfilename: 'B-Q4_K_M.gguf', size: 22e9 }, { rfilename: 'B-Q8_0-00001-of-00002.gguf', size: 20e9 }, { rfilename: 'B-Q8_0-00002-of-00002.gguf', size: 14e9 }, { rfilename: 'mmproj-F16.gguf', size: 1e9 }] });
      if (u.pathname.startsWith('/api/models/Qwen/')) return u.pathname.includes('Nope') ? res(404, 'no') : res(200, { gated, siblings: [{ rfilename: 'model-00001.safetensors', size: srcGB * 0.5e9 }, { rfilename: 'model-00002.safetensors', size: srcGB * 0.5e9 }, { rfilename: 'config.json', size: 1000 }] });
      if (u.pathname === '/api/repos/create') { w.created.push(JSON.parse(o.body)); return res(200, {}); }
      if (/\/commit\/main$/.test(u.pathname)) { const lines = o.body.split('\n').map((l) => JSON.parse(l)); const f = lines.find((l) => l.key === 'file').value; w.hfFiles.set(f.path, Buffer.from(f.content, 'base64').toString()); return res(200, {}); }
      if (/^\/Qwen\/.*\/config\.json$/.test(u.pathname)) return config ? res(200, config) : res(404, 'no');
      if (/\/resolve\/main\//.test(u.pathname)) { const f = u.pathname.split('/resolve/main/')[1]; return w.hfFiles.has(f) && uploadEcho ? res(200, w.hfFiles.get(f), 'text') : res(404, 'no'); }
      if (u.pathname.startsWith('/api/models/MouseWurX/')) return res(200, { siblings: [...(w.uploaded || [])].map(([rfilename, size]) => ({ rfilename, size })) });
    }
    if (u.host === 'api.runpod.io' && u.pathname === '/graphql') return res(200, { data: { gpuTypes: [{ id: 'NVIDIA L40S', securePrice: cardPrice }, { id: 'NVIDIA RTX A5000', securePrice: 0.27 }], myself: { clientBalance: balance } } });
    if (u.host === 'api.runpod.io' && u.pathname === '/v2/pods' && o.method === 'POST') { const b = JSON.parse(o.body); w.rented.push(b); return res(200, { id: 'pod123abc', cost: { perHour: cardPrice }, gpu: { id: b.gpu.id } }); }
    if (u.host === 'api.runpod.io' && u.pathname.startsWith('/v2/pods/') && o.method === 'DELETE') { w.deleted.push(u.pathname.split('/').pop()); return res(200, {}); }
    if (u.host === 'pod123abc-8766.proxy.runpod.net') { w.chats = (w.chats || []).concat({ auth: o.headers?.authorization, body: JSON.parse(o.body) }); return res(200, 'data: {"choices":[{"delta":{"content":"Hi"}}]}\n\n', 'text'); }
    if (u.host === 'pod123abc-8765.proxy.runpod.net' && o.method === 'POST') { w.posts.push({ path: u.pathname, secret: o.headers?.['x-pick-secret'] || '', body: String(o.body) }); return res(200, 'ok', 'text'); }
    if (u.host === 'pod123abc-8765.proxy.runpod.net' && u.pathname.startsWith('/files/')) {
      const b = (w.ready || {})[u.pathname.slice(7)]; if (!b || !o.headers?.['x-pick-secret']) return res(404, 'no');
      const from = Number((o.headers.range || '').replace(/^bytes=(\d+)-$/, '$1')) || 0;
      // the first try of every file breaks halfway, so the resume is tested
      w.tries = (w.tries || 0) + 1; const part = from ? b.subarray(from) : b.subarray(0, Math.floor(b.length / 2));
      return res(from ? 206 : 200, part, 'buf'); }
    if (u.host === 'pod123abc-8765.proxy.runpod.net') { const files = podFiles(w); const f = u.pathname.slice(1); return f in files ? res(200, files[f], Buffer.isBuffer(files[f]) ? 'buf' : 'text') : res(404, 'no'); }
    return res(404, `nothing at ${url}`);
  };
  return w;
}
const env = { RUNPOD_API_KEY: 'rpa_test', HF_TOKEN: 'hf_test' };
const job = { name: 'Qwen3-8B', source: { repo: 'Qwen/Qwen3-8B' }, upload: { repo: 'MouseWurX/Qwen3-8B-GGUF' }, levels: ['Q4_K_M', 'Q8_0', 'nope'], cards: ['NVIDIA L40S', 'bogus'], cap_usd: 15 };

// ---- the job ----
{ const j = cleanJob(job);
  ok('a job keeps only known sizes and cards, and the importance matrix is on unless switched off', j.levels.join() === 'Q4_K_M,Q8_0' && j.cards.join() === 'NVIDIA L40S' && j.imatrix === true && j.cap_usd === 15);
  ok('a name becomes a safe file name', cleanJob({ name: '../a b/c' }).name === 'a-b-c');
  const e = estimate(j, 16e9, 0.86);
  ok('the guess has hours, dollars, disk and file sizes, and grows with more sizes', e.hours > 0.5 && e.usd > 0 && e.diskGB > 40 && e.qGB.length === 2 && estimate({ ...j, levels: LEVELS }, 16e9, 0.86).hours > e.hours, JSON.stringify(e)); }

// ---- the checks ----
{ const w = world(); const c = await check(job, { env: {}, fetchFn: w.fetch });
  ok('with no keys nothing is asked of anyone, and both keys are named', !c.ok && c.problems.some((p) => /RUNPOD_API_KEY/.test(p)) && c.problems.some((p) => /HF_TOKEN/.test(p)) && !w.calls.length); }
{ const w = world(); const c = await check(job, { env, fetchFn: w.fetch });
  ok('a good job passes every check', c.ok && !c.problems.length, JSON.stringify(c.problems));
  ok('the upload check made the repo private and wrote and read back a file before anything was rented', w.created[0]?.private === true && w.hfFiles.has('upload-check.txt') && c.steps.some((s) => /Upload check/.test(s.what) && s.ok) && !w.rented.length);
  ok('the guess and the live price are shown', c.est && c.price === 0.86 && c.steps.some((s) => /About .* h/.test(s.what))); }
{ const w = world({ role: 'read' }); const c = await check(job, { env, fetchFn: w.fetch });
  ok('a read-only Hugging Face key is refused in words', !c.ok && c.problems.some((p) => /only read/.test(p))); }
{ const w = world({ uploadEcho: false }); const c = await check(job, { env, fetchFn: w.fetch });
  ok('an upload that can\'t be read back is refused', !c.ok && c.problems.some((p) => /read it back/.test(p))); }
{ const w = world(); const c = await check({ ...job, source: { repo: 'Qwen/Nope' } }, { env, fetchFn: w.fetch });
  ok('a brain that isn\'t on Hugging Face is refused in words', !c.ok && c.problems.some((p) => /no brain called Qwen\/Nope/.test(p))); }
{ const w = world({ srcGB: 70 }); const c = await check({ ...job, levels: LEVELS, cap_usd: 2 }, { env, fetchFn: w.fetch });
  ok('a cap below the guess is refused, with the cap to type', !c.ok && c.problems.some((p) => /above your \$2 cap. Raise the cap to at least/.test(p))); }
{ const w = world({ balance: 10 }); const c = await check(job, { env, fetchFn: w.fetch });
  ok('a RunPod balance below the cap plus $20 is refused', !c.ok && c.problems.some((p) => /balance/.test(p))); }

// ---- the pod: the kit travels in the environment; the script passes the safety check ----
{ const kit = kitBlob(path.join(app, 'model-lab', 'forge'));
  const files = JSON.parse((await import('node:zlib')).gunzipSync(Buffer.from(kit, 'base64')).toString());
  ok('the kit carries the pod script and safety.sh', /kc_safety_start/.test(files['quants-pod.sh']) && /kc_watchdog/.test(files['kit-common/safety.sh']) && !/\r/.test(files['quants-pod.sh']));
  const b = podBody(cleanJob(job), { kit, hfToken: 'hf_x', price: 0.86, est: { diskGB: 90 } });
  ok('the pod gets the cap, the price, the kit, a disk from the guess and one port, and never the RunPod key', b.env.CAP_USD === '15' && b.env.PRICE_HR === '0.86' && b.env.JOB_KIT === kit && b.volumeInGb === 90 && b.ports.join() === '8765/http' && !JSON.stringify(b).includes('rpa_'));
  ok('the pod waits after its job, so a finished card is never restarted into a second run', POD_CMD.endsWith('sleep infinity'));
  // Python may be missing (on Windows "python3" can be a shop link that prints nothing useful): then this check is skipped.
  const py = ['python3', 'python'].map((exe) => spawnSync(exe, [path.join(app, 'model-lab', 'forge', 'kit-common', 'safety_check.py'), path.join(app, 'model-lab', 'forge', 'jobs', 'quants-pod.sh')], { encoding: 'utf8' })).find((x) => /SAFETY (OK|REFUSED)/.test(`${x.stdout}${x.stderr}`));
  ok('the pod script passes kit-common\'s safety check (or python is not here)', !py || /SAFETY OK/.test(py.stdout), py ? py.stdout + py.stderr : '');
  ok('the kit carries Bob\'s own cutter for a cut', /writeGguf/.test(files['cut-pod.mjs']) && /export async function writeGguf/.test(files['lab-gguf.js']));
  const sh = fs.readFileSync(path.join(app, 'model-lab', 'forge', 'jobs', 'quants-pod.sh'), 'utf8');
  const chat = fs.readFileSync(path.join(app, 'model-lab', 'forge', 'jobs', 'chat-pod.sh'), 'utf8');
  ok('both pod scripts build Lamplight from its llama.cpp folder when it has one', [sh, chat].every((x) => /-f "\$LL\/llama\.cpp\/CMakeLists\.txt"/.test(x) && /cmake -S "\$LL" /.test(x) && !/cmake -S ll /.test(x)) && !/\$W\/ll\/convert_hf/.test(sh));
  ok('the chat script leaves out the web page, whose download can break the build', /-DLLAMA_BUILD_UI=OFF -DLLAMA_USE_PREBUILT_UI=OFF/.test(chat));
  ok('the pod script proves the upload first, watches for a crawl, and never deletes its own pod', sh.indexOf('upload check') < sh.indexOf('Downloading the brain') && /the download crawled/.test(sh) && !/DELETE|podTerminate|runpodctl remove/.test(sh)); }

// ---- deciding, tick by tick ----
{ const t0 = 1e12, base = { startedAt: t0, price: 1, cap: 10, status: { phase: 'run', at: 1 }, done: null, lastAnswer: t0 + 60e3, lastChange: t0 + 60e3 };
  ok('a busy card is left to work', decide({ ...base, now: t0 + 120e3 }).act === 'wait');
  ok('the cap deletes the card whatever it is doing', decide({ ...base, now: t0 + 10.1 * 3.6e6, lastAnswer: t0 + 10 * 3.6e6, lastChange: t0 + 10 * 3.6e6 }).act === 'delete');
  ok('a card that never answers is deleted', /never answered/.test(decide({ ...base, lastAnswer: 0, lastChange: 0, now: t0 + (ANSWER_MIN + 1) * 60e3 }).why));
  ok('a card that stops answering is deleted', /stopped answering/.test(decide({ ...base, now: t0 + 60e3 + (ANSWER_MIN + 1) * 60e3 }).why));
  ok(`nothing new for ${STALE_MIN} minutes deletes the card`, /nothing new/.test(decide({ ...base, lastAnswer: t0 + (STALE_MIN + 1) * 60e3, now: t0 + (STALE_MIN + 1.5) * 60e3 }).why));
  ok('a card that stopped its own job (the crawl) is pulled then deleted, with its reason', (() => { const d = decide({ ...base, now: t0 + 120e3, status: { phase: 'stopped', why: 'the download crawled' } }); return d.act === 'delete' && d.stopped && /crawled/.test(d.why); })());
  ok('safety.sh\'s stall stop (out.done but not done) is read as stopped', decide({ ...base, now: t0 + 120e3, done: 'abc' }).stopped === true);
  ok('done needs both the done status and out.done', decide({ ...base, now: t0 + 120e3, status: { phase: 'done' }, done: null }).act === 'wait' && decide({ ...base, now: t0 + 120e3, status: { phase: 'done' }, done: 'x' }).act === 'finish'); }

// ---- whole runs, with a clock that jumps ----
const runWith = async (w, j = job) => {
  const file = path.join(tmp, `job-${Math.random().toString(36).slice(2)}.json`); fs.writeFileSync(file, JSON.stringify(j));
  let t = 1e12; const now = () => t; const wait = async (ms) => { t += ms; };
  const r = await go(file, { env, fetchFn: w.fetch, now, wait, kit: 'KIT' });
  return { r, live: JSON.parse(fs.readFileSync(file.replace(/\.json$/, '.live.json'), 'utf8')), log: fs.readFileSync(file.replace(/\.json$/, '.log'), 'utf8'), dir: file.replace(/\.json$/, '-out') };
};
{ const delta = Buffer.from('a packed delta'); const man = `000001.tgz ${sha(delta)} ${delta.length} t files=3\n`;
  let tick = 0;
  const w = world({ podFiles: (w) => { tick++; if (tick < 4) return { 'out/status.json': JSON.stringify({ phase: 'run', step: 'Making Q4_K_M', at: tick }) }; w.uploaded = [['Qwen3-8B-Q4_K_M.gguf', 5e9], ['Qwen3-8B-Q8_0.gguf', 8.5e9]]; return { 'out/status.json': JSON.stringify({ phase: 'done', step: 'Done', at: 99, files: [{ name: 'Qwen3-8B-Q4_K_M.gguf', bytes: 5e9 }, { name: 'Qwen3-8B-Q8_0.gguf', bytes: 8.5e9 }] }), 'out/job.log': 'all done', 'out.live/manifest.txt': man, 'out.live/000001.tgz': delta, 'out.done': sha(man) + '\n', 'out.live.sha': sha(man) }; } });
  const { r, live, log, dir } = await runWith(w);
  ok('a good run rents one card, checks the files on Hugging Face, pulls the out folder and deletes the card', r.rented && r.ok && w.rented.length === 1 && w.deleted.join() === 'pod123abc' && live.state === 'done' && fs.existsSync(path.join(dir, 'out.live', '000001.tgz')) && /match its checksum/.test(log), log);
  ok('the keys never reach the log or the live file', !/rpa_test|hf_test/.test(log + JSON.stringify(live))); }
{ const w = world({ podFiles: () => ({ 'out/status.json': JSON.stringify({ phase: 'done', at: 5, files: [{ name: 'Qwen3-8B-Q4_K_M.gguf', bytes: 5e9 }] }), 'out.done': 'x' }) });
  w.uploaded = [['Qwen3-8B-Q4_K_M.gguf', 4e9]];
  const { r, live } = await runWith(w);
  ok('a file that is on Hugging Face at the wrong size is reported, and the card is still deleted', r.ok === false && live.missing?.join() === 'Qwen3-8B-Q4_K_M.gguf' && w.deleted.length === 1); }
{ const w = world({ podFiles: () => ({ 'out/status.json': JSON.stringify({ phase: 'stopped', why: 'the download crawled: only 12 MB in the last 10 minutes', at: 3 }), 'out.done': 'x' }) });
  const { r, live } = await runWith(w);
  ok('a crawled download stops the run at once and deletes the card, with the reason in plain words', r.rented && !r.ok && /crawled/.test(live.step) && w.deleted.length === 1 && live.state === 'stopped'); }
{ let tick = 0; const w = world({ podFiles: () => { tick++; return { 'out/status.json': JSON.stringify({ phase: 'run', step: 'Downloading', at: tick }) }; } });
  const { live } = await runWith(w, { ...job, cap_usd: 1.2, levels: ['Q4_K_M'], cards: ['NVIDIA RTX A5000'] });
  ok('a run that reaches its cap is deleted at the cap', /cap was reached/.test(live.step) && w.deleted.length === 1 && live.cost >= 1.2 && live.cost < 1.3, JSON.stringify(live)); }
{ const w = world({ podFiles: () => ({}) });
  const { live } = await runWith(w);
  ok('a card that never answers is deleted within the time it gets', /never answered/.test(live.step) && w.deleted.length === 1 && live.cost < 1); }
{ const w = world({ role: 'read' });
  const { r, live } = await runWith(w);
  ok('a run whose checks fail rents nothing', r.rented === false && !w.rented.length && live.state === 'refused'); }

// ---- a cut: experts checked on Hugging Face, lessons sent, the person's pick, the download resumed and checked ----
const cutJob = { ...job, kind: 'cut', name: 'Qwen3-30B-cut', source: { repo: 'Qwen/Qwen3-30B-A3B' }, upload: { repo: '' }, levels: ['Q4_K_M'], cut: { keep: 64, count_on: 'lessons' }, wait_min: 30, cap_usd: 40 };
{ const j = cleanJob(cutJob);
  ok('a cut job keeps its experts, what to count on and the wait', j.kind === 'cut' && j.cut.keep === 64 && j.cut.count_on === 'lessons' && j.wait_min === 30 && cleanJob({ kind: 'cut', wait_min: 9999 }).wait_min === 240 && cleanJob({ kind: 'cut', cut: { count_on: 'x' } }).cut.count_on === 'general');
  ok('a cut\'s guess is smaller than the whole brain and counts the wait', estimate(j, 60e9, 0.86, { experts: 128 }).cutGB < 60 && estimate(j, 60e9, 0.86, { experts: 128 }).hours > estimate({ ...j, wait_min: 10 }, 60e9, 0.86, { experts: 128 }).hours); }
{ const w = world({ config: { num_experts: 128 } }); const c = await check(cutJob, { env, fetchFn: w.fetch });
  ok('a cut with no upload repo passes, says the files can only come to this PC, and makes no repo', c.ok && c.notes.some((n) => /only come to this PC/.test(n)) && !w.created.length && c.steps.some((s) => /keeping 64 of 128/.test(s.what)), JSON.stringify(c.problems)); }
{ const w = world({ config: { num_experts: 128 } }); const c = await check({ ...cutJob, cut: { keep: 128 } }, { env, fetchFn: w.fetch });
  ok('keeping every expert is refused with the range', !c.ok && c.problems.some((p) => /between 1 and 127/.test(p))); }
{ const w = world({ config: { hidden_size: 4096 } }); const c = await check(cutJob, { env, fetchFn: w.fetch });
  ok('a brain without experts is refused for a cut', !c.ok && c.problems.some((p) => /isn't a mixture-of-experts/.test(p))); }
{ const files = { 'Qwen3-30B-cut-Q4_K_M.gguf': crypto.randomBytes(5000) };
  const ready = Object.entries(files).map(([name, b]) => ({ name, bytes: b.length, sha256: sha(b) }));
  const delta = Buffer.from('packed'); const man = `000001.tgz ${sha(delta)} ${delta.length} t files=1\n`;
  let file = '';
  const w = world({ config: { num_experts: 128 }, podFiles: (w) => {
    w.ready = files; const done = w.posts.some((p) => p.path === '/pick' && p.body === 'done');
    const picked = w.posts.some((p) => p.path === '/pick' && p.body === 'download');
    if (done) return { 'out/status.json': JSON.stringify({ phase: 'done', at: 99, ready }), 'out.live/manifest.txt': man, 'out.live/000001.tgz': delta, 'out.done': sha(man), 'out.live.sha': sha(man) };
    if (picked) return { 'out/status.json': JSON.stringify({ phase: 'sending', at: Date.now(), ready }) };
    return { 'out/status.json': JSON.stringify({ phase: 'waiting', step: 'Ready', at: Date.now(), ready, can_upload: 'no' }) }; } });
  file = path.join(tmp, 'cutjob.json'); fs.writeFileSync(file, JSON.stringify(cutJob));
  fs.writeFileSync(path.join(tmp, 'cutjob-lessons.txt'), 'lesson text');
  fs.writeFileSync(path.join(tmp, 'cutjob.pick'), 'download');
  let t = 1e12; const r = await go(file, { env, fetchFn: w.fetch, now: () => t, wait: async (ms) => { t += ms; await new Promise((y) => setTimeout(y, 5)); }, kit: 'KIT' }); // lets the file checks run between ticks
  const live = JSON.parse(fs.readFileSync(path.join(tmp, 'cutjob.live.json'), 'utf8')), log = fs.readFileSync(path.join(tmp, 'cutjob.log'), 'utf8');
  const got = path.join(tmp, 'cutjob-files', 'Qwen3-30B-cut-Q4_K_M.gguf');
  const secret = w.rented[0]?.env?.PICK_SECRET || '';
  ok('the card gets a secret, and every post to it carries it', secret.length === 48 && w.posts.length && w.posts.every((p) => p.secret === secret));
  ok('the lessons go to the card, then "ready"', w.posts[0]?.path === '/put/lessons.txt' && w.posts[0].body === 'lesson text' && w.posts[1]?.path === '/put/ready');
  ok('the person\'s pick goes to the card', w.posts.some((p) => p.path === '/pick' && p.body === 'download'));
  ok('the download breaks, resumes where it stopped, and matches the card\'s checksum', fs.existsSync(got) && sha(fs.readFileSync(got)) === ready[0].sha256 && /resuming/.test(log) && /matches/.test(log), log);
  ok('"done" goes to the card only after the copy matches, then the card is deleted', w.posts.at(-1)?.body === 'done' && w.deleted.length === 1 && r.ok && live.state === 'done' && /on this PC/.test(live.step) && live.downloaded?.[0]?.path === got, JSON.stringify(live));
  ok('the secret never reaches the log or the live file', !log.includes(secret) && !JSON.stringify(live).includes(secret)); }

// ---- the Lab's routes for a cut: lessons written for the card, the pick, a downloaded file into Bob ----
{ const { rentRoute, rentDir } = await import('../src/lab-rent.js');
  const cfg = { dataDir: path.join(tmp, 'data'), bobModelsDir: path.join(tmp, 'models'), agentDir: tmp, labForgeStart: true, settingsFile: path.join(tmp, 'settings.json') };
  const setDir = path.join(cfg.dataDir, 'lab', 'lessons', 'mine'); fs.mkdirSync(setDir, { recursive: true });
  fs.writeFileSync(path.join(setDir, 'lessons.jsonl'), Array.from({ length: 60 }, (_, i) => JSON.stringify({ skill: 'code', messages: [{ role: 'user', content: `question ${i} ${'x'.repeat(400)}` }] })).join('\n'));
  const lab = { cfg, now: () => Date.UTC(2026, 11, 6, 9) };
  const call = async (p, b, method = 'POST') => { let out; const spawned = []; await rentRoute({ req: { method }, res: {}, p, isLocal: true, lab, body: async () => b, send: (_, s, j) => { out = j; }, keys: env, spawnFn: (...a) => { spawned.push(a); return { pid: 999999, unref() {} }; } }); return { out, spawned }; };
  const st = await call('/api/lab/rent/start', { job: { ...cutJob, name: 'Cut' }, lessonSet: 'mine' });
  const id = st.out.started, dir = rentDir(cfg);
  ok('starting a cut writes the job with a download folder in the Lab\'s brains, and the lessons for the card', /^cut-\d{14}$/.test(id || '') && readJsonF(path.join(dir, `${id}.json`)).download_dir === path.join(cfg.bobModelsDir, 'lab', 'rented', id) && fs.readFileSync(path.join(dir, `${id}-lessons.txt`), 'utf8').includes('question 59') && st.spawned.length === 1, JSON.stringify(st.out));
  const { out: tooSmall } = await call('/api/lab/rent/start', { job: { ...cutJob, name: 'Cut2' }, lessonSet: 'nope' });
  ok('a cut on a lesson set that isn\'t there is refused in words', /Pick the lesson set/.test(tooSmall.error || ''));
  fs.writeFileSync(path.join(dir, `${id}.live.json`), JSON.stringify({ state: 'running', pid: process.pid, phase: 'waiting', canUpload: false }));
  const p1 = await call('/api/lab/rent/pick', { id, pick: 'upload' });
  const p2 = await call('/api/lab/rent/pick', { id, pick: 'download' });
  ok('Upload is refused with no repo; Download writes the pick for the watcher', /only download/.test(p1.out.error || '') && p2.out.picked === 'download' && fs.readFileSync(path.join(dir, `${id}.pick`), 'utf8') === 'download');
  const gg = path.join(tmp, 'Cut-Q4_K_M.gguf'); fs.writeFileSync(gg, 'GGUF');
  fs.writeFileSync(path.join(dir, `${id}.live.json`), JSON.stringify({ state: 'done', downloaded: [{ name: 'Cut-Q4_K_M.gguf', path: gg, bytes: 4 }] }));
  const u = await call('/api/lab/rent/use', { id, file: 'Cut-Q4_K_M.gguf' });
  const made = readJsonF(path.join(cfg.dataDir, 'lab', 'made.json'));
  ok('Use in Bob puts the downloaded file with the brains made in the Lab', u.out.id === 'lab-cut-q4-k-m' && made.some((m) => m.gguf === gg && /rented card/.test(m.what)), JSON.stringify(u.out)); }

// ---- a chat on a rented card ----
const chatJob = { kind: 'chat', source: { repo: 'unsloth/B-GGUF', file: 'B-Q4_K_M.gguf' }, ctx: 32768, cards: ['NVIDIA RTX A5000', 'NVIDIA L40S'], cap_usd: 6, idle_min: 15 };
{ const j = cleanJob(chatJob);
  ok('a chat job keeps the file, the memory, the idle minutes and a safe set name', j.kind === 'chat' && j.source.file === 'B-Q4_K_M.gguf' && j.ctx === 32768 && j.idle_min === 15 && j.guess === true && j.lesson_set === 'rental-chat' && j.name === 'B-Q4_K_M' && cleanJob({ kind: 'chat', source: { file: '../x.gguf' } }).source.file === '' && cleanJob({ kind: 'chat', ctx: 5 }).ctx === 32768); }
{ const w = world(); const c = await check(chatJob, { env: { RUNPOD_API_KEY: 'rpa_test' }, fetchFn: w.fetch });
  ok('a chat leaves out a card too small to hold it all, needs no Hugging Face key, and lists the files', c.ok && c.job.cards.join() === 'NVIDIA L40S' && c.notes.some((n) => /too small/.test(n)) && c.files.map((f) => f.name).join() === 'B-Q4_K_M.gguf,B-Q8_0-00001-of-00002.gguf' && chatNeedGB(22e9, 32768) > 24, JSON.stringify(c)); }
{ const w = world(); const c = await check({ ...chatJob, source: { repo: 'unsloth/B-GGUF', file: 'B-Q8_0-00001-of-00002.gguf' }, cards: ['NVIDIA RTX A5000'] }, { env: { RUNPOD_API_KEY: 'rpa_test' }, fetchFn: w.fetch });
  ok('a split file counts every part, and a card that can\'t hold it is refused in words', !c.ok && c.srcBytes === 34e9 && c.problems.some((p) => /Pick a bigger card/.test(p))); }
{ const w = world(); const c = await check({ ...chatJob, cap_usd: 0.5 }, { env: { RUNPOD_API_KEY: 'rpa_test' }, fetchFn: w.fetch });
  ok('a cap that leaves under half an hour of chat is refused', !c.ok && c.problems.some((p) => /half an hour/.test(p))); }
{ const b = podBody(cleanJob(chatJob), { kit: 'K', hfToken: '', price: 0.86, est: { diskGB: 52 }, secret: 'abc' });
  ok('a chat card opens the chat port, gets its key and runs chat-pod.sh, with no Hugging Face key when there is none', b.ports.join() === '8765/http,8766/http' && b.env.CHAT_KEY === 'abc' && !('HF_TOKEN' in b.env) && /chat-pod\.sh; sleep infinity$/.test(b.dockerStartCmd[0]));
  const sh = fs.readFileSync(path.join(app, 'model-lab', 'forge', 'jobs', 'chat-pod.sh'), 'utf8');
  ok('the chat script puts every layer on the card with lossless settings only, behind the key, and stops if it doesn\'t all fit', /-ngl 999 -fa on/.test(sh) && /--api-key "\$CHAT_KEY"/.test(sh) && /only \$a layers fit/.test(sh) && !/cache-type-k q|ctk q|--cache-type-k/.test(sh) && /kc_safety_start/.test(sh)); }
{ const file = path.join(tmp, 'chatjob.json'); fs.writeFileSync(file, JSON.stringify(chatJob));
  let tick = 0, keySeen = '';
  const w = world({ podFiles: () => { tick++; if (fs.existsSync(path.join(tmp, 'chatjob.key'))) keySeen = fs.readFileSync(path.join(tmp, 'chatjob.key'), 'utf8'); return { 'out/status.json': JSON.stringify(tick < 3 ? { phase: 'loading', at: tick } : { phase: 'ready', tps: '151.2', on_card: 'offloaded 49/49 layers to GPU', at: tick }) }; } });
  let t = 1e12; const r = await go(file, { env: { RUNPOD_API_KEY: 'rpa_test' }, fetchFn: w.fetch, now: () => t, wait: async (ms) => { t += ms; }, kit: 'KIT' });
  const live = JSON.parse(fs.readFileSync(path.join(tmp, 'chatjob.live.json'), 'utf8'));
  ok('a chat card is rented with the key in a file for the Lab, ends after the idle minutes, and the key goes with it', r.rented && r.ok && keySeen === w.rented[0].env.CHAT_KEY && keySeen.length === 48 && /no message for 15 minutes/.test(live.step) && live.state === 'done' && w.deleted.length === 1 && !fs.existsSync(path.join(tmp, 'chatjob.key')), JSON.stringify(live));
  ok('the idle end comes about 15 minutes after the card was ready, not at the cap', live.cost < 0.5); }
{ const { rentRoute, rentDir } = await import('../src/lab-rent.js');
  const cfg = { dataDir: path.join(tmp, 'data2'), bobModelsDir: path.join(tmp, 'models2'), agentDir: tmp, labForgeStart: true, settingsFile: path.join(tmp, 'settings2.json') };
  const lab = { cfg, now: () => Date.now() }, w = world(), dir = rentDir(cfg); fs.mkdirSync(dir, { recursive: true });
  const id = 'b-q4-k-m-20261206090000';
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(cleanJob(chatJob)));
  fs.writeFileSync(path.join(dir, `${id}.live.json`), JSON.stringify({ state: 'running', pid: process.pid, podId: 'pod123abc', chatReady: true }));
  fs.writeFileSync(path.join(dir, `${id}.key`), 'k'.repeat(48));
  const chunks = []; let head = null, out = null;
  const res = { writeHead: (s2, h2) => { head = [s2, h2]; }, write: (c) => chunks.push(String(c)), end: () => {} };
  await rentRoute({ req: { method: 'POST' }, res, p: '/api/lab/rent/chat', isLocal: true, lab, body: async () => ({ id, messages: [{ role: 'user', content: 'Hi' }, { role: 'tool', content: 'x' }] }), send: (_, s2, j) => { out = j; }, keys: env, fetchFn: w.fetch });
  ok('a chat message goes to the card with its key, tool lines dropped, and the answer streams back', head?.[0] === 200 && w.chats?.[0]?.auth === `Bearer ${'k'.repeat(48)}` && w.chats[0].body.stream === true && w.chats[0].body.messages.length === 1 && /Hi/.test(chunks.join('')) && fs.existsSync(path.join(dir, `${id}.used`)), JSON.stringify(out));
  const mark = async (b2) => { let o; await rentRoute({ req: { method: 'POST' }, res: {}, p: '/api/lab/rent/mark', isLocal: true, lab, body: async () => ({ id, ...b2 }), send: (_, s2, j) => { o = j; }, keys: env, fetchFn: w.fetch }); return o; };
  const ex = [{ role: 'user', content: 'What is 2+2?' }, { role: 'assistant', content: '4' }];
  const l = await mark({ kind: 'lesson', messages: ex });
  const lines = fs.readFileSync(path.join(cfg.dataDir, 'lab', 'lessons', 'rental-chat', 'lessons.jsonl'), 'utf8').trim().split('\n').map((x) => JSON.parse(x));
  ok('👍 adds the exchange to the rental-chat lesson set, marked as judged good by a person', l.saved === 'lesson' && l.count === 1 && lines[0].messages.length === 2 && lines[0].judged === 'person: good' && /unsloth\/B-GGUF/.test(lines[0].model));
  const t2 = await mark({ kind: 'test', messages: [{ role: 'user', content: 'Capital of France?' }, { role: 'assistant', content: 'Berlin' }] });
  const tests = fs.readFileSync(path.join(cfg.dataDir, 'my-tests.jsonl'), 'utf8');
  ok('👎 adds it to my tests (never taught), with the question and the wrong answer', t2.saved === 'test' && /Capital of France/.test(tests) && /Berlin/.test(tests) && /rental-chat/.test(tests));
  const bad = await mark({ kind: 'lesson', messages: [{ role: 'user', content: 'Q' }] });
  ok('a lesson without an answer is refused', /needs your question and the answer/.test(bad.error || '')); }

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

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
import { cleanJob, estimate, check, decide, go, podBody, kitBlob, POD_CMD, LEVELS, ANSWER_MIN, STALE_MIN } from '../model-lab/forge/rent-job.mjs';

let pass = 0, fail = 0;
const ok = (name, cond, more = '') => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${more ? ` ${more}` : ''}`); } };
const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-rent-'));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

// ---- a fake world: Hugging Face, RunPod and the card's out folder ----
function world({ role = 'write', srcGB = 16, balance = 100, gated = false, podFiles = () => ({}), cardPrice = 0.86, uploadEcho = true } = {}) {
  const w = { hfFiles: new Map(), created: [], deleted: [], rented: [], calls: [] };
  const res = (status, body, type = 'json') => ({ status, ok: status >= 200 && status < 300, json: async () => body, text: async () => (type === 'json' ? JSON.stringify(body) : String(body)), arrayBuffer: async () => (Buffer.isBuffer(body) ? body : Buffer.from(String(body))) });
  w.fetch = async (url, o = {}) => {
    const u = new URL(url); w.calls.push(`${o.method || 'GET'} ${u.host}${u.pathname}`);
    if (u.host === 'huggingface.co') {
      if (u.pathname === '/api/whoami-v2') return o.headers?.authorization ? res(200, { name: 'MouseWurX', auth: { accessToken: { role } } }) : res(401, 'no');
      if (u.pathname.startsWith('/api/models/Qwen/')) return u.pathname.includes('Nope') ? res(404, 'no') : res(200, { gated, siblings: [{ rfilename: 'model-00001.safetensors', size: srcGB * 0.5e9 }, { rfilename: 'model-00002.safetensors', size: srcGB * 0.5e9 }, { rfilename: 'config.json', size: 1000 }] });
      if (u.pathname === '/api/repos/create') { w.created.push(JSON.parse(o.body)); return res(200, {}); }
      if (/\/commit\/main$/.test(u.pathname)) { const lines = o.body.split('\n').map((l) => JSON.parse(l)); const f = lines.find((l) => l.key === 'file').value; w.hfFiles.set(f.path, Buffer.from(f.content, 'base64').toString()); return res(200, {}); }
      if (/\/resolve\/main\//.test(u.pathname)) { const f = u.pathname.split('/resolve/main/')[1]; return w.hfFiles.has(f) && uploadEcho ? res(200, w.hfFiles.get(f), 'text') : res(404, 'no'); }
      if (u.pathname.startsWith('/api/models/MouseWurX/')) return res(200, { siblings: [...(w.uploaded || [])].map(([rfilename, size]) => ({ rfilename, size })) });
    }
    if (u.host === 'api.runpod.io' && u.pathname === '/graphql') return res(200, { data: { gpuTypes: [{ id: 'NVIDIA L40S', securePrice: cardPrice }, { id: 'NVIDIA RTX A5000', securePrice: 0.27 }], myself: { clientBalance: balance } } });
    if (u.host === 'api.runpod.io' && u.pathname === '/v2/pods' && o.method === 'POST') { const b = JSON.parse(o.body); w.rented.push(b); return res(200, { id: 'pod123abc', cost: { perHour: cardPrice }, gpu: { id: b.gpu.id } }); }
    if (u.host === 'api.runpod.io' && u.pathname.startsWith('/v2/pods/') && o.method === 'DELETE') { w.deleted.push(u.pathname.split('/').pop()); return res(200, {}); }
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
  const py = spawnSync('python3', [path.join(app, 'model-lab', 'forge', 'kit-common', 'safety_check.py'), path.join(app, 'model-lab', 'forge', 'jobs', 'quants-pod.sh')], { encoding: 'utf8' });
  ok('the pod script passes kit-common\'s safety check (or python is not here)', py.error ? true : /SAFETY OK/.test(py.stdout), py.stdout + py.stderr);
  const sh = fs.readFileSync(path.join(app, 'model-lab', 'forge', 'jobs', 'quants-pod.sh'), 'utf8');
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

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

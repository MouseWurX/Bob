// Dec 6 2026: a rented card for one Workbench job, run start to end by this PC with nobody watching.
//   node rent-job.mjs --job <job.json> --check            every check, nothing rented (prints and writes <job>.check.json)
//   node rent-job.mjs --job <job.json> --go               the checks again, then rent, watch, pull, delete
//   node rent-job.mjs --kill <podId>                      delete that pod now
//   node rent-job.mjs --job <job.json> --pick download    a cut is ready: download | upload | both (the --go run acts on it)
// Three kinds of job: "quants" (make running files, upload each), "cut" (cut experts, make running files, then wait for
// the person to pick Download to this PC, Upload to Hugging Face, or both), both in jobs/quants-pod.sh; and "chat" (a
// brain on a card that holds all of it, for the Lab's rental chat; jobs/chat-pod.sh). A chat ends when the person ends
// it, when it sits unused for idle_min, or at the cap.
// Keys come from the environment only (the Lab passes them from Bob's locked secrets): RUNPOD_API_KEY, HF_TOKEN (a key
// that can write). Neither is ever printed, logged or written to a file.
//
// the owner's rules, all enforced here or in the pod script (jobs/quants-pod.sh, which sources kit-common/safety.sh):
//   - a dollar cap only, typed by the person; the PC deletes the pod at the cap whatever it is doing.
//   - before anything is rented, the upload path is proved: a small file is written to the upload repo and read back.
//   - progress watchdogs: the pod stops itself when a download crawls (under CRAWL_MB in CRAWL_MIN minutes) or nothing
//     is written for 30 min (safety.sh); the PC deletes the pod when the pod never answers, or stops answering.
//   - the pod never deletes itself; the PC deletes it after its copy of the pod's out folder matches out.done.
//   - one job per card; a container that restarts never runs the job twice.
// Everything the PC sees goes to <job>.live.json (what the Lab shows) and <job>.log, in plain words.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { V2, createPod, podV1 } from './runpod-v2.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const IMAGE = 'runpod/pytorch:2.8.0-py3.11-cuda12.8.1-cudnn-devel-ubuntu22.04';
export const LEVELS = ['Q8_0', 'Q6_K', 'Q5_K_M', 'Q4_K_M', 'IQ4_XS', 'Q3_K_M', 'Q2_K'];
// Cards offered, cheapest sensible first. Prices are a fallback only: the live price is read before renting.
export const CARDS = [
  { id: 'NVIDIA RTX A5000', label: 'RTX A5000 (24 GB)', price: 0.27 },
  { id: 'NVIDIA L40S', label: 'L40S (48 GB)', price: 0.86 },
  { id: 'NVIDIA RTX A6000', label: 'RTX A6000 (48 GB)', price: 0.49 },
  { id: 'NVIDIA H100 80GB HBM3', label: 'H100 (80 GB)', price: 2.69 }
];
const GB = 1e9;
export const CARD_GB = { 'NVIDIA RTX A5000': 24, 'NVIDIA L40S': 48, 'NVIDIA RTX A6000': 48, 'NVIDIA H100 80GB HBM3': 80 };
// Card memory a chat needs: the file, the chat memory for the context (a rough 1 GB per 16K words, f16), and room.
export const chatNeedGB = (fileBytes, ctx) => Math.round(((fileBytes / GB) * 1.04 + ctx / 16384 + 1.5) * 10) / 10;
export const STALE_MIN = 40, ANSWER_MIN = 25, TICK_S = 30;

// ---- the job, cleaned ----
const REPO_RE = /^[A-Za-z0-9][\w.-]{0,95}\/[\w.-]{1,96}$/;
export const COUNT_ON = ['general', 'lessons', 'file'];
export function cleanJob(j = {}) {
  const levels = [...new Set([].concat(j.levels || []).map(String))].filter((x) => LEVELS.includes(x));
  const kind = j.kind === 'cut' ? 'cut' : j.kind === 'chat' ? 'chat' : 'quants';
  if (kind === 'chat') {
    const file = String(j.source?.file || '').trim();
    return {
      kind, name: String(j.name || file.replace(/\.gguf$/i, '').replace(/-00001-of-\d+$/, '')).replace(/[^\w.-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 60),
      source: { repo: String(j.source?.repo || '').trim(), file: /^[\w./-]{1,200}\.gguf$/i.test(file) && !file.includes('..') ? file : '', revision: String(j.source?.revision || 'main').trim() || 'main' },
      ctx: [4096, 8192, 16384, 32768, 65536, 131072, 262144].includes(Number(j.ctx)) ? Number(j.ctx) : 32768,
      idle_min: Math.max(5, Math.min(120, Math.floor(Number(j.idle_min) || 15))), guess: j.guess !== false,
      lesson_set: String(j.lesson_set || 'rental-chat').replace(/[^\w-]+/g, '-').slice(0, 40) || 'rental-chat',
      cards: [].concat(j.cards || []).map(String).filter((c) => CARDS.some((x) => x.id === c)), cap_usd: Math.round(Number(j.cap_usd) * 100) / 100,
      lamplight: /^[\w.-]{1,64}$/.test(String(j.lamplight || '')) ? String(j.lamplight) : 'lamplight',
      crawl_mb: Math.max(100, Math.min(20000, Number(j.crawl_mb) || 1024)), crawl_min: Math.max(3, Math.min(60, Number(j.crawl_min) || 10))
    };
  }
  return {
    kind,
    ...(kind === 'cut' ? { cut: { keep: Math.floor(Number(j.cut?.keep) || 0), count_on: COUNT_ON.includes(j.cut?.count_on) ? j.cut.count_on : 'general' }, wait_min: Math.max(10, Math.min(240, Math.floor(Number(j.wait_min) || 60))), download_dir: typeof j.download_dir === 'string' ? j.download_dir : '' } : {}),
    name: String(j.name || '').replace(/[^\w.-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 60),
    source: { repo: String(j.source?.repo || '').trim(), revision: String(j.source?.revision || 'main').trim() || 'main' },
    upload: { repo: String(j.upload?.repo || '').trim() },
    levels, imatrix: j.imatrix !== false, keep_full: j.keep_full === true,
    cards: [].concat(j.cards || []).map(String).filter((c) => CARDS.some((x) => x.id === c)),
    cap_usd: Math.round(Number(j.cap_usd) * 100) / 100,
    lamplight: /^[\w.-]{1,64}$/.test(String(j.lamplight || '')) ? String(j.lamplight) : 'lamplight',
    crawl_mb: Math.max(100, Math.min(20000, Number(j.crawl_mb) || 1024)), crawl_min: Math.max(3, Math.min(60, Number(j.crawl_min) || 10))
  };
}

// ---- the estimate: hours from sizes, on paper (unproven in our lab until a run measures it) ----
export function estimate(job, srcBytes, price, { experts = 0 } = {}) {
  const whole = srcBytes * 1.02; // BF16 GGUF is about the size of the safetensors
  // A cut keeps the non-expert part (about a tenth of a mixture-of-experts brain) and keep/experts of the rest.
  const share = job.kind === 'cut' && experts ? 0.1 + 0.9 * (job.cut.keep / experts) : 1;
  const full = whole * share;
  const bits = { Q8_0: 8.5, Q6_K: 6.6, Q5_K_M: 5.7, Q4_K_M: 4.9, IQ4_XS: 4.3, Q3_K_M: 3.9, Q2_K: 3.0 };
  const qBytes = job.levels.map((l) => (full * bits[l]) / 16);
  const cutSec = job.kind === 'cut' ? (job.cut.count_on === 'file' ? 0 : Math.max(15 * 60, (whole / GB) * 60)) /* count */ + whole / 200e6 /* cut */ + job.wait_min * 60 /* the longest wait for a pick */ : 0;
  const sec = 15 * 60 /* card start, tools */ + srcBytes / (150e6) /* download */ + whole / (250e6) /* convert */ + cutSec
    + (job.imatrix ? Math.max(10 * 60, (full / GB) * 40) : 0) + qBytes.reduce((s, b) => s + full / 200e6 + b / 60e6, 0) + (job.keep_full ? full / 60e6 : 0);
  const hours = Math.round((sec / 3600) * 10) / 10;
  const diskGB = Math.ceil((srcBytes + whole + (job.kind === 'cut' ? full + qBytes.reduce((a, b) => a + b, 0) : Math.max(0, ...qBytes))) / GB * 1.15 + 20);
  return { hours, cutGB: Math.round((full / GB) * 10) / 10, sendGB: Math.round(((qBytes.reduce((a, b) => a + b, 0) + (job.keep_full ? full : 0)) / GB) * 10) / 10, diskGB, usd: Math.round(hours * price * 100) / 100, qGB: qBytes.map((b) => Math.round((b / GB) * 10) / 10) };
}

// ---- Hugging Face, with the key only in the Authorization header, only to huggingface.co ----
export function hf(token, fetchFn = fetch) {
  const h = (extra = {}) => ({ ...extra, ...(token ? { authorization: `Bearer ${token}` } : {}), 'user-agent': 'bob-lab/1.0' });
  const get = async (p) => { const r = await fetchFn(`https://huggingface.co${p}`, { headers: h() }); return { status: r.status, j: r.status === 200 ? await r.json().catch(() => null) : null, text: r.status === 200 ? '' : await r.text().catch(() => '') }; };
  return {
    whoami: () => get('/api/whoami-v2'),
    model: (repo, rev = 'main') => get(`/api/models/${repo}/revision/${encodeURIComponent(rev)}?blobs=true`),
    async createRepo(repo) {
      const [owner, name] = repo.split('/');
      const me = await get('/api/whoami-v2');
      const body = { type: 'model', name, private: true, ...(me.j?.name && me.j.name !== owner ? { organization: owner } : {}) };
      const r = await fetchFn('https://huggingface.co/api/repos/create', { method: 'POST', headers: h({ 'content-type': 'application/json' }), body: JSON.stringify(body) });
      return r.status === 200 || r.status === 409 ? { ok: true } : { ok: false, status: r.status, text: (await r.text().catch(() => '')).slice(0, 200) };
    },
    async putFile(repo, file, text, summary) {
      const lines = [{ key: 'header', value: { summary, description: '' } }, { key: 'file', value: { content: Buffer.from(text).toString('base64'), path: file, encoding: 'base64' } }].map((x) => JSON.stringify(x)).join('\n');
      const r = await fetchFn(`https://huggingface.co/api/models/${repo}/commit/main`, { method: 'POST', headers: h({ 'content-type': 'application/x-ndjson' }), body: lines });
      return { ok: r.status === 200, status: r.status, text: r.status === 200 ? '' : (await r.text().catch(() => '')).slice(0, 200) };
    },
    async config(repo, rev = 'main') {
      const r = await fetchFn(`https://huggingface.co/${repo}/resolve/${encodeURIComponent(rev)}/config.json`, { headers: h() });
      return r.status === 200 ? await r.json().catch(() => null) : null;
    },
    async readFile(repo, file) {
      const r = await fetchFn(`https://huggingface.co/${repo}/resolve/main/${file}?t=${Date.now()}`, { headers: h() });
      return r.status === 200 ? await r.text() : null;
    }
  };
}

// ---- the checks: every one before a card is rented. Problems stop it; notes don't. ----
export async function check(jobIn, { env = process.env, fetchFn = fetch, now = Date.now } = {}) {
  const job = cleanJob(jobIn), problems = [], notes = [], steps = [];
  const ok = (what) => steps.push({ what, ok: true }), bad = (what, why) => { steps.push({ what, ok: false, why }); problems.push(why); };
  if (job.kind === 'chat') return checkChat(job, { env, fetchFn, now, ok, bad, problems, notes, steps });
  if (!job.name) bad('Name', 'Give the files a name.');
  if (!REPO_RE.test(job.source.repo)) bad('The brain', 'Type the brain\'s Hugging Face name, like Qwen/Qwen3-8B.');
  if (job.kind === 'quants' ? !REPO_RE.test(job.upload.repo) : job.upload.repo && !REPO_RE.test(job.upload.repo)) bad('Where the files go', 'Type where the files go on Hugging Face, like YourName/Qwen3-8B-GGUF.');
  if (job.kind === 'cut' && !job.upload.repo) notes.push('No Hugging Face repo: the files can only come to this PC, so if nobody picks Download in time they go with the card.');
  if (!job.levels.length) bad('Sizes', 'Pick at least one size.');
  if (!job.cards.length) bad('Card', 'Pick at least one card.');
  if (!(job.cap_usd > 0)) bad('Money cap', 'Type the most you want to spend, in dollars.');
  const runpodKey = env.RUNPOD_API_KEY, hfKey = env.HF_TOKEN;
  if (!runpodKey) bad('Rental key', 'There\'s no RunPod key. Save it as RUNPOD_API_KEY in Settings, This replicant matrix, Locked secrets.');
  if (!hfKey) bad('Hugging Face key', 'There\'s no Hugging Face key. Save one that can write as HF_TOKEN in Settings, This replicant matrix, Locked secrets.');
  const H = hf(hfKey, fetchFn);
  let srcBytes = 0, price = 0, experts = 0;
  if (hfKey && REPO_RE.test(job.source.repo)) {
    const m = await H.model(job.source.repo, job.source.revision).catch((e) => ({ status: 0, text: e.message }));
    if (m.status === 200 && m.j) {
      const files = (m.j.siblings || []).filter((s) => /\.safetensors$/.test(s.rfilename));
      srcBytes = files.reduce((s, x) => s + (Number(x.size) || Number(x.lfs?.size) || 0), 0);
      if (!files.length) bad('The brain', `${job.source.repo} has no .safetensors files. This job starts from the original weights, not from GGUF files.`);
      else ok(`The brain: ${job.source.repo}, ${Math.round((srcBytes / GB) * 10) / 10} GB`);
      if (job.kind === 'cut' && files.length) {
        const cfg = await H.config(job.source.repo, job.source.revision).catch(() => null);
        const c = cfg?.text_config || cfg || {};
        experts = Number(c.num_experts || c.num_local_experts || c.n_routed_experts || 0);
        if (!cfg) bad('Experts', `Couldn't read ${job.source.repo}'s config.json to count its experts.`);
        else if (!experts) bad('Experts', `${job.source.repo} isn't a mixture-of-experts brain, so it has no experts to cut.`);
        else if (job.cut.count_on !== 'file' && !(job.cut.keep >= 1 && job.cut.keep < experts)) bad('Experts to keep', `Keep between 1 and ${experts - 1} of its ${experts} experts in each layer.`);
        else ok(job.cut.count_on === 'file' ? `Experts: ${experts} in each layer; your keep file says which stay` : `Experts: keeping ${job.cut.keep} of ${experts} in each layer, the ones ${job.cut.count_on === 'lessons' ? 'your lessons' : 'general text'} use most`);
      }
      if (m.j.gated) notes.push(`${job.source.repo} is gated: your Hugging Face account must have accepted its terms on its page.`);
    } else bad('The brain', m.status === 401 || m.status === 403 ? `Hugging Face won't open ${job.source.repo} with your key. If it's gated, accept its terms on its page first.` : m.status === 404 ? `There's no brain called ${job.source.repo} on Hugging Face (check the spelling and the capitals).` : `Couldn't reach Hugging Face (${m.status || m.text}).`);
  }
  // The upload check: write a small file to the upload repo and read it back, before any money is spent.
  if (hfKey && REPO_RE.test(job.upload.repo || '')) {
    const me = await H.whoami().catch(() => ({ status: 0 }));
    const role = me.j?.auth?.accessToken?.role;
    if (me.status !== 200) bad('Upload check', 'Hugging Face didn\'t accept your key. Make a new one at huggingface.co/settings/tokens and save it as HF_TOKEN.');
    else if (role === 'read') bad('Upload check', 'Your Hugging Face key can only read. Make one with write access and save it as HF_TOKEN.');
    else {
      const made = await H.createRepo(job.upload.repo).catch((e) => ({ ok: false, text: e.message }));
      const stamp = `upload check from Bob's Lab ${new Date(now()).toISOString()}\n`;
      const put = made.ok ? await H.putFile(job.upload.repo, 'upload-check.txt', stamp, 'Upload check').catch((e) => ({ ok: false, text: e.message })) : made;
      const back = put.ok ? await H.readFile(job.upload.repo, 'upload-check.txt').catch(() => null) : null;
      if (back === stamp) ok(`Upload check: wrote and read back a file in ${job.upload.repo}`);
      else bad('Upload check', !made.ok ? `Couldn't make ${job.upload.repo} on Hugging Face (${made.status || ''} ${made.text || ''}). Is the first part your Hugging Face name, or an organisation you can write to?` : !put.ok ? `Couldn't write to ${job.upload.repo} (${put.status || ''} ${put.text || ''}).` : 'Wrote a file but couldn\'t read it back. Try the check again in a minute.');
    }
  }
  // The rental key and the live price.
  if (runpodKey && job.cards.length) {
    const r = await fetchFn(`https://api.runpod.io/graphql?api_key=${encodeURIComponent(runpodKey)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: 'query { gpuTypes { id securePrice } myself { clientBalance } }' }) }).catch(() => null);
    const j = r && r.status === 200 ? await r.json().catch(() => null) : null;
    if (!j?.data) bad('Rental key', r && (r.status === 401 || r.status === 403) ? 'RunPod didn\'t accept your key. Make a new one in RunPod, Settings, API keys.' : 'Couldn\'t reach RunPod. Try again in a minute.');
    else {
      const live = new Map((j.data.gpuTypes || []).map((g) => [g.id, Number(g.securePrice) || 0]));
      price = Math.max(...job.cards.map((c) => live.get(c) || CARDS.find((x) => x.id === c).price));
      const bal = Number(j.data.myself?.clientBalance);
      ok(`Rental key works; the dearest card you picked is $${price.toFixed(2)} an hour`);
      if (Number.isFinite(bal) && bal < job.cap_usd + 20) bad('RunPod balance', `Your RunPod balance is $${bal.toFixed(2)}. Keep the cap plus $20 free: top up, or lower the cap.`);
    }
  }
  const est = srcBytes && price ? estimate(job, srcBytes, price, { experts }) : null;
  if (est && job.kind === 'cut') notes.push(`The cut and its files come to about ${est.sendGB} GB. The guess counts the longest wait for your pick (${job.wait_min} min); picking sooner costs less. How fast a download to this PC goes is unproven in our lab, as we have yet to test; the card keeps running (and costing) while it sends.`);
  if (est) {
    ok(`About ${est.hours} h, about $${est.usd} at that price, ${est.diskGB} GB of disk (a guess from the sizes; unproven in our lab until a run measures it)`);
    if (est.usd > job.cap_usd) bad('Money cap', `The guess is about $${est.usd}, above your $${job.cap_usd} cap. Raise the cap to at least $${Math.ceil(est.usd * 1.3)}, pick fewer sizes or a cheaper card.`);
    else if (est.usd * 1.3 > job.cap_usd) notes.push(`The cap is close to the guess ($${est.usd}). If it runs slow it stops at the cap; files already uploaded stay on Hugging Face.`);
  }
  return { job, ok: !problems.length, problems, notes, steps, est, price, srcBytes, experts, at: now() };
}

// A chat: the running file is there, a card picked holds all of it, the RunPod key works, and the cap covers the start.
async function checkChat(job, { env, fetchFn, now, ok, bad, problems, notes, steps }) {
  if (!REPO_RE.test(job.source.repo)) bad('The brain', 'Type the Hugging Face repo of the running file, like unsloth/Qwen3-30B-A3B-GGUF.');
  if (!job.source.file) bad('The file', 'Pick which .gguf file in that repo to chat with.');
  if (!job.cards.length) bad('Card', 'Pick at least one card.');
  if (!(job.cap_usd > 0)) bad('Money cap', 'Type the most you want to spend, in dollars.');
  if (!env.RUNPOD_API_KEY) bad('Rental key', 'There\'s no RunPod key. Save it as RUNPOD_API_KEY in Settings, This replicant matrix, Locked secrets.');
  let bytes = 0, price = 0, files = [];
  if (REPO_RE.test(job.source.repo)) {
    const m = await hf(env.HF_TOKEN, fetchFn).model(job.source.repo, job.source.revision).catch((e) => ({ status: 0, text: e.message }));
    if (m.status === 200 && m.j) {
      const all = (m.j.siblings || []).map((x) => ({ name: x.rfilename, bytes: Number(x.size) || Number(x.lfs?.size) || 0 }));
      files = all.filter((x) => /\.gguf$/i.test(x.name) && !/mmproj/i.test(x.name) && !/-0000[2-9]-of-|-000[1-9]\d-of-/.test(x.name));
      const split = job.source.file.match(/^(.*)-00001-of-(\d+)\.gguf$/);
      const parts = split ? all.filter((x) => x.name.startsWith(`${split[1]}-`) && x.name.endsWith(`-of-${split[2]}.gguf`)) : all.filter((x) => x.name === job.source.file);
      bytes = parts.reduce((a, x) => a + x.bytes, 0);
      if (job.source.file && !parts.length) bad('The file', `${job.source.repo} has no ${job.source.file}.`);
      else if (bytes) ok(`The brain: ${job.source.file}, ${Math.round((bytes / GB) * 10) / 10} GB`);
      if (m.j.gated) notes.push(`${job.source.repo} is gated: your Hugging Face account must have accepted its terms, and your key must be saved as HF_TOKEN.`);
    } else bad('The brain', m.status === 404 ? `There's no repo called ${job.source.repo} on Hugging Face.` : m.status === 401 || m.status === 403 ? `Hugging Face won't open ${job.source.repo}${env.HF_TOKEN ? ' with your key' : ' without a key'}. If it's gated, accept its terms and save HF_TOKEN.` : `Couldn't reach Hugging Face (${m.status || m.text}).`);
  }
  const need = bytes ? chatNeedGB(bytes, job.ctx) : 0;
  if (need) {
    const fit = job.cards.filter((c) => CARD_GB[c] >= need);
    if (!fit.length) bad('Card', `It needs about ${need} GB on the card for all of it plus ${job.ctx / 1024}K of chat memory. Pick a bigger card${job.ctx > 8192 ? ' or less chat memory' : ''}.`);
    else { if (fit.length < job.cards.length) notes.push(`Left out ${job.cards.filter((c) => !fit.includes(c)).join(', ')}: too small to hold all of it.`); job.cards = fit; ok(`Fits all on the card: about ${need} GB of ${CARD_GB[fit[0]]} GB`); }
  }
  if (env.RUNPOD_API_KEY && job.cards.length) {
    const r = await fetchFn(`https://api.runpod.io/graphql?api_key=${encodeURIComponent(env.RUNPOD_API_KEY)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: 'query { gpuTypes { id securePrice } myself { clientBalance } }' }) }).catch(() => null);
    const j = r && r.status === 200 ? await r.json().catch(() => null) : null;
    if (!j?.data) bad('Rental key', r && (r.status === 401 || r.status === 403) ? 'RunPod didn\'t accept your key. Make a new one in RunPod, Settings, API keys.' : 'Couldn\'t reach RunPod. Try again in a minute.');
    else {
      const live = new Map((j.data.gpuTypes || []).map((g) => [g.id, Number(g.securePrice) || 0]));
      price = Math.max(...job.cards.map((c) => live.get(c) || CARDS.find((x) => x.id === c).price));
      ok(`Rental key works: $${price.toFixed(2)} an hour while it's on`);
      const bal = Number(j.data.myself?.clientBalance);
      if (Number.isFinite(bal) && bal < job.cap_usd + 20) bad('RunPod balance', `Your RunPod balance is $${bal.toFixed(2)}. Keep the cap plus $20 free: top up, or lower the cap.`);
    }
  }
  // Start: the card, Lamplight, the download (150 MB/s, unproven) and loading. The rest is chat time.
  const startH = (12 * 60 + bytes / 150e6 + bytes / 1e9 * 2) / 3600;
  const est = price ? { startMin: Math.round(startH * 60), startUsd: Math.round(startH * price * 100) / 100, perHour: price, chatHours: Math.max(0, Math.floor(((job.cap_usd / price) - startH) * 10) / 10), diskGB: Math.ceil((bytes / GB) * 1.2 + 30), usd: Math.round(startH * price * 100) / 100, hours: Math.round(startH * 10) / 10 } : null;
  if (est) {
    ok(`Ready in about ${est.startMin} minutes (about $${est.startUsd}); then $${price.toFixed(2)} an hour, so your cap gives about ${est.chatHours} hours of chat`);
    if (est.chatHours < 0.5) bad('Money cap', `The cap leaves under half an hour of chat. Raise it to at least $${Math.ceil(est.startUsd + price)}.`);
    notes.push(`It ends itself after ${job.idle_min} minutes with no message, so it doesn't spend while you're away.`);
  }
  return { job, ok: !problems.length, problems, notes, steps, est, price, srcBytes: bytes, needGB: need, files: files.slice(0, 80), at: now() };
}

// ---- the pod's command: the kit (pod script + safety.sh) and the job, gzipped and base64'd into the environment ----
export function kitBlob(dir = here) {
  const read = (...p) => fs.readFileSync(path.join(dir, ...p), 'utf8').replace(/\r\n/g, '\n');
  const files = { 'quants-pod.sh': read('jobs', 'quants-pod.sh'), 'chat-pod.sh': read('jobs', 'chat-pod.sh'), 'cut-pod.mjs': read('jobs', 'cut-pod.mjs'), 'lab-gguf.js': read('..', '..', 'src', 'lab-gguf.js'), 'kit-common/safety.sh': read('kit-common', 'safety.sh'), 'kit-common/hf_names.py': read('kit-common', 'hf_names.py') };
  return zlib.gzipSync(Buffer.from(JSON.stringify(files))).toString('base64');
}
export const podCmd = (script) => `mkdir -p /workspace/kit && python3 -c "import os,json,gzip,base64; f=json.loads(gzip.decompress(base64.b64decode(os.environ['JOB_KIT']))); [ (os.makedirs(os.path.dirname('/workspace/kit/'+k), exist_ok=True), open('/workspace/kit/'+k,'w').write(v)) for k,v in f.items() ]" && bash /workspace/kit/${script}; sleep infinity`;
export const POD_CMD = podCmd('quants-pod.sh');
export function podBody(job, { kit, hfToken, price, est, secret = '' }) {
  return {
    name: `bob-lab-${job.kind}-${job.name}`.slice(0, 60), imageName: IMAGE, cloudType: 'SECURE', gpuCount: 1, volumeMountPath: '/workspace',
    volumeInGb: Math.max(60, est?.diskGB || 200), containerDiskInGb: 40, ports: job.kind === 'chat' ? ['8765/http', '8766/http'] : ['8765/http'],
    env: { JOB_KIT: kit, JOB_JSON: JSON.stringify(job), ...(hfToken ? { HF_TOKEN: hfToken } : {}), CAP_USD: String(job.cap_usd), PRICE_HR: String(price), CRAWL_MB: String(job.crawl_mb), CRAWL_MIN: String(job.crawl_min), KC: '/workspace/kit/kit-common', ...(secret ? { [job.kind === 'chat' ? 'CHAT_KEY' : 'PICK_SECRET']: secret } : {}) },
    dockerEntrypoint: ['bash', '-c'], dockerStartCmd: [podCmd(job.kind === 'chat' ? 'chat-pod.sh' : 'quants-pod.sh')]
  };
}

// ---- watching: one tick decides what to do. Pure, so the tests can walk every path. ----
// s: the pod's status.json or null; done: the pod's out.done text or null. Returns { act: 'wait'|'finish'|'delete', why }
export function decide({ startedAt, now, price, cap, status, done, lastAnswer, lastChange }) {
  const cost = (price * (now - startedAt)) / 3.6e6;
  if (cost >= cap) return { act: 'delete', why: `the $${cap} cap was reached ($${cost.toFixed(2)})`, cost };
  if (!lastAnswer && now - startedAt > ANSWER_MIN * 60e3) return { act: 'delete', why: `the card never answered in ${ANSWER_MIN} minutes`, cost };
  if (lastAnswer && now - lastAnswer > ANSWER_MIN * 60e3) return { act: 'delete', why: `the card stopped answering ${ANSWER_MIN} minutes ago`, cost };
  if (status?.phase === 'done' && done) return { act: 'finish', why: 'done', cost };
  if ((status?.phase === 'stopped' || status?.phase === 'failed') || (done && status?.phase !== 'done')) return { act: 'delete', why: status?.why || 'the card stopped the job (its stall watchdog: nothing new for 30 minutes)', cost, stopped: true };
  if (lastChange && now - lastChange > STALE_MIN * 60e3) return { act: 'delete', why: `nothing new from the card for ${STALE_MIN} minutes`, cost };
  return { act: 'wait', cost };
}

// ---- the run ----
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function go(jobFile, { env = process.env, fetchFn = fetch, now = Date.now, wait = sleep, kit = kitBlob() } = {}) {
  const base = jobFile.replace(/\.json$/, ''), liveFile = `${base}.live.json`, logFile = `${base}.log`, pullDir = `${base}-out`;
  const say = (t) => { const line = `${new Date(now()).toISOString().slice(11, 19)} ${t}`; console.log(line); fs.appendFileSync(logFile, line + '\n'); };
  const live = (x) => { const cur = (() => { try { return JSON.parse(fs.readFileSync(liveFile, 'utf8')); } catch { return {}; } })(); fs.writeFileSync(liveFile, JSON.stringify({ ...cur, ...x, at: now() }, null, 1)); };
  const job = cleanJob(JSON.parse(fs.readFileSync(jobFile, 'utf8')));
  live({ state: 'checking', step: 'Checking everything before renting' });
  const c = await check(job, { env, fetchFn, now });
  for (const s of c.steps) say(`${s.ok ? 'ok' : 'NO'}  ${s.ok ? s.what : s.why}`);
  job.cards = c.job.cards; // a chat leaves out cards too small to hold the brain
  if (!c.ok) { live({ state: 'refused', problems: c.problems, step: 'Not rented' }); say('not rented: fix the line marked NO and press Check again'); return { rented: false, problems: c.problems }; }
  const rp = async (method, p, body) => {
    const r = await fetchFn(V2 + p, { method, headers: { authorization: `Bearer ${env.RUNPOD_API_KEY}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
    if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${t.slice(0, 200)}`);
    return j;
  };
  say(`renting one card for ${job.name}: ${job.cards.join(' or ')}, cap $${job.cap_usd}`);
  const secret = crypto.randomBytes(24).toString('hex'); // lets only this PC fetch the files and pick (never logged)
  let pod;
  try { pod = await createPod(rp, podBody(job, { kit, hfToken: env.HF_TOKEN, price: c.price, est: c.est, secret }), job.cards); }
  catch (e) { live({ state: 'refused', step: 'No card was free', problems: [String(e.message).slice(0, 300)] }); say(`no card rented: ${String(e.message).slice(0, 300)}`); return { rented: false, problems: [e.message] }; }
  const podId = pod.id, startedAt = now(), price = Number(pod.costPerHr) || c.price;
  // A chat: the Lab needs the card's key to pass messages; it sits next to the job, readable by this user only, and
  // goes when the card goes.
  const keyFile = `${base}.key`;
  if (job.kind === 'chat') fs.writeFileSync(keyFile, secret, { mode: 0o600 });
  const dropKey = () => { try { fs.rmSync(keyFile, { force: true }); } catch {} };
  live({ state: 'running', podId, startedAt, price, cap: job.cap_usd, step: 'Starting the card', estHours: c.est?.hours || null });
  say(`rented ${podId} on ${pod.machine?.gpuTypeId || 'a card'} at $${price.toFixed(2)}/h`);
  const kill = async (why) => {
    say(`deleting the card (${why})`);
    for (let i = 0; i < 6; i++) { try { await rp('DELETE', `/pods/${podId}`); say('card deleted; nothing more is spent'); return true; } catch (e) { say(`delete failed (${String(e.message).slice(0, 120)}); trying again`); await wait(10e3); } }
    say(`COULD NOT DELETE ${podId}: delete it by hand in RunPod now`); return false;
  };
  const url = (p) => `https://${podId}-8765.proxy.runpod.net/${p}`;
  const fetchText = async (p) => { try { const r = await fetchFn(url(p), { headers: { 'user-agent': 'bob-lab/1.0' } }); return r.status === 200 ? await r.text() : null; } catch { return null; } };
  // Pull the pod's out folder: every live delta (checked against the manifest) and out.done; true when they match.
  const pull = async () => {
    fs.mkdirSync(path.join(pullDir, 'out.live'), { recursive: true });
    for (const f of ['out/status.json', 'out/job.log', 'out/safety.log', 'out/progress.log']) { const t = await fetchText(f); if (t !== null) fs.writeFileSync(path.join(pullDir, path.basename(f)), t); }
    const man = await fetchText('out.live/manifest.txt'), doneSha = (await fetchText('out.done'))?.trim();
    if (man === null) return false;
    for (const row of man.split('\n').filter(Boolean)) {
      const [name, sha] = row.split(/\s+/), dest = path.join(pullDir, 'out.live', name);
      if (fs.existsSync(dest) && crypto.createHash('sha256').update(fs.readFileSync(dest)).digest('hex') === sha) continue;
      const r = await fetchFn(url(`out.live/${name}`)).catch(() => null);
      if (!r || r.status !== 200) return false;
      const b = Buffer.from(await r.arrayBuffer());
      if (crypto.createHash('sha256').update(b).digest('hex') !== sha) return false;
      fs.writeFileSync(dest, b);
    }
    fs.writeFileSync(path.join(pullDir, 'out.live', 'manifest.txt'), man);
    return Boolean(doneSha) && crypto.createHash('sha256').update(man).digest('hex') === doneSha;
  };
  // A cut: send the lessons or the keep file once the card answers; then act on the person's pick (<job>.pick).
  const post = async (p, body) => { try { const r = await fetchFn(url(p), { method: 'POST', headers: { 'x-pick-secret': secret, 'user-agent': 'bob-lab/1.0' }, body }); return r.status === 200; } catch { return false; } };
  let sentInputs = job.kind !== 'cut' || job.cut.count_on === 'general', picked = '', dl = null;
  const filesDir = job.download_dir || `${base}-files`;
  // Download every ready file to this PC, resuming where a broken one stopped, then check its sha256.
  const download = async (files) => {
    fs.mkdirSync(filesDir, { recursive: true });
    const got = [];
    for (const f of files) {
      const dest = path.join(filesDir, f.name), part = `${dest}.part`;
      if (fs.existsSync(dest) && fs.statSync(dest).size === f.bytes) { got.push({ ...f, path: dest }); continue; }
      for (let tries = 0; ; tries++) {
        const have = fs.existsSync(part) ? fs.statSync(part).size : 0;
        if (have >= f.bytes) break;
        const r = await fetchFn(url(`files/${f.name}`), { headers: { 'x-pick-secret': secret, 'user-agent': 'bob-lab/1.0', ...(have ? { range: `bytes=${have}-` } : {}) } }).catch(() => null);
        if (r && (r.status === 200 || r.status === 206)) {
          if (r.status === 200 && have) fs.truncateSync(part, 0);
          const fd = fs.openSync(part, 'a');
          try { for await (const chunk of r.body) { fs.writeSync(fd, chunk); dl.bytes += chunk.length; } } catch {} finally { fs.closeSync(fd); }
          if (fs.statSync(part).size >= f.bytes) break;
        }
        if (tries >= 20) throw new Error(`${f.name} wouldn't download (20 tries)`);
        say(`${f.name}: the download broke at ${Math.round(fs.statSync(part).size / 1e6)} MB; resuming`); await wait(15e3);
      }
      const h = crypto.createHash('sha256');
      await new Promise((ok, no) => fs.createReadStream(part).on('data', (b) => h.update(b)).on('end', ok).on('error', no));
      if (h.digest('hex') !== f.sha256) { fs.rmSync(part, { force: true }); throw new Error(`${f.name} came down different from the card's copy (checksum); deleted it`); }
      fs.renameSync(part, dest); got.push({ ...f, path: dest }); say(`${f.name} is on this PC and matches: ${dest}`);
    }
    return got;
  };
  // "Something new" is any change in the pod's out folder (its live checksum moves with every log line), not only the
  // status line: a long step (an importance matrix on a big brain) writes its log without changing its status.
  let lastAnswer = 0, lastChange = 0, lastSeen = null, status = null, readyAt = 0;
  for (;;) {
    await wait(TICK_S * 1000);
    const t = await fetchText('out/status.json');
    if (t !== null) { lastAnswer = now(); try { status = JSON.parse(t); } catch {} }
    const seen = `${status?.at || ''}|${(await fetchText('out.live.sha')) || ''}`;
    if (t !== null && seen !== lastSeen) { lastSeen = seen; lastChange = now(); }
    const done = await fetchText('out.done');
    if (!sentInputs && t !== null) {
      const f = job.cut.count_on === 'lessons' ? `${base}-lessons.txt` : `${base}-keep.json`;
      if (fs.existsSync(f) && await post(`put/${path.basename(f).replace(/^.*-(lessons\.txt|keep\.json)$/, '$1')}`, fs.readFileSync(f)) && await post('put/ready', 'ok')) { sentInputs = true; say(job.cut.count_on === 'lessons' ? 'sent your lessons to the card' : 'sent your keep file to the card'); }
      else if (!fs.existsSync(f)) { sentInputs = true; await post('put/ready', 'ok'); say('no lessons file on this PC: the card counts on general text'); }
    }
    if (job.kind === 'cut' && status?.phase === 'waiting' && !picked) {
      const p = (() => { try { return fs.readFileSync(`${base}.pick`, 'utf8').trim(); } catch { return ''; } })();
      if (['download', 'upload', 'both'].includes(p) && await post('pick', p)) { picked = p; say(`picked: ${p}`); }
    }
    if (job.kind === 'cut' && (picked === 'download' || picked === 'both') && status?.phase === 'sending' && !dl) {
      dl = { bytes: 0, of: (status.ready || []).reduce((a, f) => a + f.bytes, 0), files: null, error: '' };
      download(status.ready || []).then(async (files) => { dl.files = files; for (let i = 0; i < 5 && !(await post('pick', 'done')); i++) await wait(10e3); }).catch((e) => { dl.error = e.message; say(`download stopped: ${e.message}`); });
    }
    if (dl?.error) { status = { ...status, phase: 'failed', why: `the download to this PC failed: ${dl.error}` }; }
    const d = decide({ startedAt, now: now(), price, cap: job.cap_usd, status, done, lastAnswer, lastChange });
    if (job.kind === 'chat' && d.act === 'wait' && status?.phase === 'ready') {
      // Idle: no message through the Lab for idle_min (the Lab writes <job>.used on every message).
      const used = Number((() => { try { return fs.readFileSync(`${base}.used`, 'utf8'); } catch { return 0; } })()) || 0;
      if (!readyAt) readyAt = now();
      if (now() - Math.max(readyAt, used) > job.idle_min * 60e3) { d.act = 'delete'; d.why = `no message for ${job.idle_min} minutes`; d.idle = true; }
    }
    live({ ...(job.kind === 'chat' ? { tps: Number(status?.tps) || 0, onCard: status?.on_card || '', idleMin: job.idle_min, chatReady: status?.phase === 'ready' } : {}), ...(job.kind === 'cut' ? { ready: status?.ready || [], canUpload: status?.can_upload === 'yes', waitMin: job.wait_min, waitingS: Number(status?.waiting_s) || 0, picked, dlBytes: dl?.bytes || 0, dlOf: dl?.of || 0, downloaded: dl?.files || [] } : {}), state: 'running', step: status?.step || 'Starting the card', phase: status?.phase || 'starting', cost: Math.round(d.cost * 100) / 100, files: status?.files || [], got: Number(status?.got_bytes) || 0, want: Number(status?.want_bytes) || 0, done: Number(status?.done) || 0, of: Number(status?.of) || (job.levels || []).length });
    if (d.act === 'wait') continue;
    if (d.act === 'finish') {
      // The files must be on Hugging Face at their sizes before the card goes.
      const m = await hf(env.HF_TOKEN, fetchFn).model(job.upload.repo).catch(() => null);
      const there = new Map((m?.j?.siblings || []).map((s) => [s.rfilename, Number(s.size) || Number(s.lfs?.size) || 0]));
      if (job.kind === 'cut' && (picked === 'download' || picked === 'both') && !dl?.files) { status = { ...status, why: 'the card says done but this PC doesn\'t have its copies yet' }; }
      const missing = (status.files || []).filter((f) => there.get(f.name) !== Number(f.bytes)).map((f) => f.name);
      const pulled = await pull();
      say(pulled ? 'the card\'s log and status are on this PC and match its checksum' : 'the card\'s log didn\'t fully come home (the files on Hugging Face are what count)');
      await kill(missing.length ? `done, but ${missing.join(', ')} isn't on Hugging Face at its size` : 'done');
      const where = job.kind !== 'cut' ? 'every file is on Hugging Face' : [dl?.files ? `the files are on this PC (${filesDir})` : '', (status.files || []).length ? 'on Hugging Face' : ''].filter(Boolean).join(' and ') || 'nothing was kept';
      live({ state: missing.length ? 'failed' : 'done', step: missing.length ? `Done, but ${missing.length} file(s) are missing on Hugging Face` : `Done: ${where}`, missing, cost: Math.round(d.cost * 100) / 100, repo: job.upload.repo, ...(dl?.files ? { downloaded: dl.files } : {}) });
      return { rented: true, ok: !missing.length, missing };
    }
    // delete: pull what can be pulled quickly (a stopped card has packed), then delete
    if (d.stopped) { await pull(); if (!status?.why) { const st = ((await fetchText('out/safety.log')) || '').split('\n').reverse().find((l) => /STALL:/.test(l)); if (st) d.why = `the card's stall watchdog stopped it: ${st.replace(/^.*STALL:\s*/, '').replace(/; packing.*$/, '')}`; } }
    say(`stopping: ${d.why}`);
    await kill(d.why); dropKey();
    if (d.idle) { live({ state: 'done', step: `Ended: ${d.why}`, why: d.why, cost: Math.round(d.cost * 100) / 100, chatReady: false }); return { rented: true, ok: true, why: d.why }; }
    live({ state: d.stopped ? 'stopped' : 'failed', chatReady: false, step: `Stopped: ${d.why}`, why: d.why, cost: Math.round(d.cost * 100) / 100, files: status?.files || [], repo: job.upload.repo });
    return { rented: true, ok: false, why: d.why };
  }
}

export async function killPod(podId, { env = process.env, fetchFn = fetch } = {}) {
  if (!/^[a-z0-9]{6,32}$/i.test(String(podId))) throw new Error('That isn\'t a card id.');
  const r = await fetchFn(`${V2}/pods/${podId}`, { method: 'DELETE', headers: { authorization: `Bearer ${env.RUNPOD_API_KEY}` } });
  if (!r.ok && r.status !== 404) throw new Error(`RunPod said ${r.status}`);
  return { deleted: podId };
}

// ---- command line ----
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), arg = (k) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : undefined; };
  (async () => {
    if (arg('kill')) { console.log(JSON.stringify(await killPod(arg('kill')))); return; }
    const jobFile = arg('job'); if (!jobFile) { console.log('node rent-job.mjs --job <job.json> --check | --go,  or --kill <podId>'); process.exit(2); }
    if (a.includes('--check')) { const c = await check(JSON.parse(fs.readFileSync(jobFile, 'utf8'))); fs.writeFileSync(jobFile.replace(/\.json$/, '.check.json'), JSON.stringify(c, null, 1)); for (const s of c.steps) console.log(`${s.ok ? 'ok' : 'NO'}  ${s.ok ? s.what : s.why}`); for (const n of c.notes) console.log(`note: ${n}`); console.log(c.ok ? 'CHECK OK: nothing rented' : 'CHECK REFUSED: nothing rented'); process.exit(c.ok ? 0 : 1); }
    if (arg('pick')) { if (!['download', 'upload', 'both'].includes(arg('pick'))) { console.log('--pick download | upload | both'); process.exit(2); } fs.writeFileSync(jobFile.replace(/\.json$/, '.pick'), arg('pick')); console.log(`picked ${arg('pick')}: the running --go acts on it within a minute`); return; }
    if (a.includes('--go')) { const r = await go(jobFile); process.exit(r.rented && r.ok ? 0 : 1); }
  })().catch((e) => { console.error(`ERROR ${String(e.message).replace(/(hf_|rpa_)[A-Za-z0-9]+/g, '$1***')}`); process.exit(1); });
}

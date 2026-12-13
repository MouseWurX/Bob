// Nov 30 GUPPI: every layer on the card when it fits (src/guppi-whole.js, guppi-calibrate.js, measured-db.js,
// llamacpp.js). The owner: "If guppi needs fixing to do his job fix it! Make sure it remains device agnostic and keeps
// his table". Fakes only: no real card, engine or brain is read.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { placedWhole, wholeVerdict, loadShape, fitPlaced, covers, wholeAtLoad, placeWholeArgs, dropMtpArgs, wholeFlags, devicesFree } from '../src/guppi-whole.js';
import { wholeFor, settingsFromCmd, cleanRow, kvSize, readLocal } from '../src/measured-db.js';
import { startGuppiCalibrate } from '../src/guppi-calibrate.js';
import { pcNow, readProfile, saveProfile, profileFor } from '../src/guppi-profile.js';
import { memArgs, mtpArgs, everydayTurboArgs } from '../src/engine-extras.js';
import { writeGgufFrom } from '../src/lab-gguf.js';
import { LlamaCpp } from '../src/llamacpp.js';
import { parseThrottle } from '../src/guppi-heat.js';

process.env.BOB_TEST = '1';
let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' ' + extra : ''}`); };
const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const GB = 1024 ** 3;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob guppi whole '));

// ---------- reading the engine's log ----------
check('every layer on the card: "offloaded 65/65 layers"', placedWhole('load_tensors: offloaded 65/65 layers to GPU') === true);
check('some layers left in RAM: false', placedWhole('load_tensors: offloaded 58/65 layers to GPU') === false);
check('tensors moved to RAM by the fit ("with overrides"): false', placedWhole('fit: 65 layers on the card, with overrides\noffloaded 65/65 layers') === false);
check('the log doesn\'t say: null', placedWhole('') === null && placedWhole('something else') === null);

// ---------- the verdict on the pair ----------
{
  const fit = { id: 'fit', readTps: 1000, tps: 45 }, whole = { id: 'whole', readTps: 2400, tps: 110, peakMiB: 14894, minFreeMiB: 1200 };
  const w = wholeVerdict([{ id: 'bob' }, fit, whole], { ctx: 32768, kv: 'q4_0', mtp: true, mmproj: '' });
  check('whole wins: kept with the chat memory, its type, MTP, the peak and the speeds', w.whole?.ctx === 32768 && w.whole.kv === 'q4_0' && w.whole.mtp === true && w.whole.mmproj === false && w.whole.peakMiB === 14894 && w.whole.minFreeMiB === 1200 && w.whole.tps === 110 && w.whole.fitTps === 45 && /writing 110 against 45/.test(w.why), w.why);
  const close = wholeVerdict([fit, { ...whole, readTps: 1010, tps: 46 }], { ctx: 32768 });
  check('not 5% faster: the fit places it, and it says why', close.whole === null && /wasn't 5% faster/.test(close.why), close.why);
  const tripped = wholeVerdict([fit, { id: 'whole', trip: 'card: only 300 MB left free on the card' }], { ctx: 32768 });
  check('whole tripped (card under 512 MB): the fit places it', tripped.whole === null && /didn't run safely/.test(tripped.why) && /300 MB/.test(tripped.why));
  const already = wholeVerdict([{ ...fit, whole: true }, whole], { ctx: 32768 });
  check('the fit already put every layer on the card: nothing changes', already.whole === null && /already put every layer/.test(already.why));
  const fitFailed = wholeVerdict([{ id: 'fit', failed: 'Didn\'t start' }, whole], { ctx: 32768 });
  check('the fit didn\'t run but whole did safely: whole is kept', fitFailed.whole?.tps === 110 && /didn't run here/.test(fitFailed.why));
  const unread = wholeVerdict([fit, { ...whole, peakMiB: undefined, minFreeMiB: undefined }], { ctx: 32768 });
  check('a card whose free memory can\'t be read: no spill and no trip is the check, and it says so', unread.whole?.peakMiB === null && /can't be read/.test(unread.why));
}

// ---------- the load ----------
{
  const load = ['-m', 'x.gguf', '-c', '32768', '-fa', 'on', '-ctk', 'q4_0', '-ctv', 'q4_0', '--fit', 'on', '--spec-type', 'ngram-mod,draft-mtp', '--spec-draft-n-max', '3', '--mmproj', 'eyes.gguf', '--no-mmproj-offload'];
  const s = loadShape(load);
  check('what the load asks for: chat memory, its type, MTP, the picture reader on the processor', s.ctx === 32768 && s.kv === 'q4_0' && s.mtp === true && s.mmproj === false, JSON.stringify(s));
  check('only a load the engine\'s fit places', fitPlaced(load) && !fitPlaced(['--fit', 'off']) && !fitPlaced(['--fit', 'on', '--n-cpu-moe', '3']) && !fitPlaced(['--fit', 'on', '--rpc', 'a:1']) && !fitPlaced(['--fit', 'on', '--moe-cache-mib', '4096']) && !fitPlaced(['-ngl', '20']));
  const w = { ctx: 49152, kv: 'q8_0', mtp: true, mmproj: false, peakMiB: 14894, tps: 110, fitTps: 45 };
  check('a measured whole load covers a smaller or equal chat memory of a type as small or smaller', covers(w, s) && !covers({ ...w, ctx: 16384 }, s) && !covers({ ...w, kv: 'q3_0' }, s) && !covers({ ...w, mtp: false }, s) && covers(w, { ...s, mmproj: false }) && !covers(w, { ...s, mmproj: true }));
  const prof = { cap: 0, keepBob: true, whole: w };
  const p = wholeAtLoad({ args: load, prof, cardFreeMiB: 15800 });
  check('this PC\'s calibration measured it: every layer on the card, and the logbook line says why', p?.from === 'profile' && /this PC's GUPPI calibration measured it/.test(p.why) && /110 tokens a second against 45/.test(p.why), JSON.stringify(p));
  check('something else holds part of the card now: the fit places it', wholeAtLoad({ args: load, prof, cardFreeMiB: 15000 }) === null);
  check('a card whose free memory can\'t be read: this PC\'s own measurement still counts (any card)', wholeAtLoad({ args: load, prof, cardFreeMiB: null })?.from === 'profile');
  check('after a whole load failed at this chat memory size: the fit, until the engine restarts', wholeAtLoad({ args: load, prof, cardFreeMiB: 15800, bad: 32768 }) === null && wholeAtLoad({ args: [...load, '-c', '16384'], prof, cardFreeMiB: 15800, bad: 32768 })?.from === 'profile');
  check('no profile and the table off (the default): the fit, as before', wholeAtLoad({ args: load, prof: null, rows: [{}], cardFreeMiB: 15800 }) === null);
  const rows = [cleanRow({ source: 'speed-matrix', brain: { file: 'models/Qwen3.6-27B-Q3_K_M.gguf' }, pc: { card: 'Rented card held to 16 GB', cardMiB: 16376, ramMB: 64000 }, settings: { ctx: 49152, kv: 'q4_0', place: 'whole', mtp: true }, result: { writeTps: 98, cardPeakMiB: 14894, minFreeMiB: 1100 }, fit: { ok: true } })].filter(Boolean);
  const file = '/x/Qwen3.6-27B-Q3_K_M.gguf';
  const t = wholeAtLoad({ args: load, rows, file, table: true, cardFreeMiB: 15800 });
  check('the table on: the same file ran whole with its peak measured, and the card has that free now plus 512 MB', t?.from === 'table' && /14894 MB of the card whole/.test(t.why) && /another PC/.test(t.why), JSON.stringify(t));
  check('the table on, but not enough free now: the fit', wholeAtLoad({ args: load, rows, file, table: true, cardFreeMiB: 15300 }) === null);
  check('the table on, but this card\'s free memory can\'t be read: only this PC\'s calibration counts', wholeAtLoad({ args: load, rows, file, table: true, cardFreeMiB: null }) === null);
  const whole = placeWholeArgs(load);
  check('the fit\'s flags out, every layer on the card in', !whole.includes('--fit') && whole.slice(-2).join(' ') === '-ngl 999' && whole.includes('-ctk'));
  const noMtp = dropMtpArgs(load);
  check('MTP out, the copy guesser and its counts kept', noMtp.join(' ').includes('--spec-type ngram-mod --spec-draft-n-max 3') && !noMtp.join(' ').includes('draft-mtp'));
  const onlyMtp = dropMtpArgs(['-c', '8', '--spec-type', 'draft-mtp', '-md', 'side.gguf', '--spec-draft-n-max', '3']);
  check('MTP alone out: its file beside it and its counts go too', onlyMtp.join(' ') === '-c 8', onlyMtp.join(' '));
}

// ---------- his table ----------
{
  const st = settingsFromCmd('llama-server -m x.gguf -c 49152 -ngl 999 -fa on -ctk q4_0 -ctv q4_0 --spec-type draft-mtp --mmproj e.gguf');
  check('a run with every layer on the card is marked whole in the table', st.place === 'whole' && st.mmproj === true, JSON.stringify(st));
  check('a run placed by the fit, or with experts in RAM, isn\'t', !settingsFromCmd('llama-server -m x.gguf -ngl 999 --fit on').place && !settingsFromCmd('llama-server -m x.gguf -ngl 999 --n-cpu-moe 4').place && settingsFromCmd('llama-server -m x.gguf -ngl 999 --fit off').place === 'whole');
  const r = cleanRow({ source: 's', brain: { file: 'a/B.gguf' }, pc: { cardMiB: 16376 }, settings: { place: 'whole', ctx: 32768, kv: 'q8_0' }, result: { writeTps: 1, cardPeakMiB: 14000.4, minFreeMiB: 900 } });
  check('a row keeps the card\'s peak use and its lowest free', r.result.cardPeakMiB === 14000.4 && r.result.minFreeMiB === 900 && r.settings.place === 'whole');
  check('chat memory types by size', kvSize('f16') > kvSize('q8_0') && kvSize('q8_0') > kvSize('q4_0') && kvSize('q4_0') > kvSize('q3_0') && kvSize() === 2);
  const rows = [r, { ...r, pc: { cardMiB: 16376, ramMB: 32768 }, result: { ...r.result, cardPeakMiB: 13500 } }];
  const got = wholeFor(rows, { file: '/z/b.gguf', ctx: 32768, kv: 'q4_0' });
  check('the least peak of the same file at as big a chat memory', got?.peakMiB === 13500 && got.level === 'another PC');
  check('none at a bigger chat memory, a bigger type, or with the picture reader on the card', wholeFor(rows, { file: 'b.gguf', ctx: 65536 }) === null && wholeFor(rows, { file: 'b.gguf', kv: 'f16' }) === null && wholeFor(rows, { file: 'b.gguf', mmproj: true }) === null);
  check('this PC\'s own rows first', wholeFor(rows, { file: 'b.gguf', kv: 'q4_0', pc: { cardMiB: 16376, ramMB: 0 } })?.peakMiB === 14000.4);
  const seed = JSON.parse(read('src/measured-seed.json'));
  const q27 = (Array.isArray(seed) ? seed : seed.rows || []).filter((x) => x.settings?.place === 'whole' && x.result?.cardPeakMiB > 0);
  check('the shipped table has the 27B on 16 GB measured whole, with its peak', q27.some((x) => /27B/i.test(x.brain.file)), `${q27.length} rows`);
}


// ---------- the card's free memory on any backend ----------
{
  const amd = 'ggml_vulkan: Found 1 Vulkan devices:\nAvailable devices:\n  Vulkan0: AMD Radeon RX 7800 XT (16368 MiB, 15210 MiB free)\n';
  check('AMD or Intel through Vulkan: the engine\'s own list gives the free memory', devicesFree(amd)?.freeMiB === 15210 && devicesFree(amd).totalMiB === 16368 && /Radeon/.test(devicesFree(amd).name));
  check('CUDA, ROCm, SYCL and Metal lines read the same; no card: null', devicesFree('  CUDA0: NVIDIA GeForce RTX 5070 Ti (16302 MiB, 15012 MiB free)')?.freeMiB === 15012 && devicesFree('  ROCm0: AMD Radeon PRO W7900 (49136 MiB, 48000 MiB free)')?.freeMiB === 48000 && devicesFree('  SYCL0: Intel Arc A770 (16225 MiB, 15800 MiB free)')?.freeMiB === 15800 && devicesFree('  Metal: Apple M3 Max (98304 MiB, 98304 MiB free)')?.freeMiB === 98304 && devicesFree('Available devices:\n') === null);
  const d = fs.mkdtempSync(path.join(tmp, 'dev'));
  const e = new LlamaCpp({ agentDir: d, dataDir: d, llamacpp: { models: {} } }); clearInterval(e.idleTimer);
  e.cardReaders = { card: async () => null, devices: async () => amd };
  check('no NVIDIA reading: the load asks the engine, so the check works on every card', (await e.cardFreeMiB()) === 15210);
  e.cardReaders = { card: async () => ({ freeMB: 9000 }), devices: async () => amd };
  check('NVIDIA\'s own reading first where there is one', (await e.cardFreeMiB()) === 9000);
  e.cardReaders = { card: async () => null, devices: async () => 'error' };
  check('neither: unknown, so only this PC\'s own calibration counts', (await e.cardFreeMiB()) === null);
}

// ---------- GUPPI calibrates this PC: the pair ----------
const dense = path.join(tmp, 'Dense-27B-Q3_K_M.gguf');
{ const buf = Buffer.alloc(4096); await writeGgufFrom(dense, { kvs: [{ key: 'general.architecture', type: 8, value: 'qwen35' }, { key: 'qwen35.block_count', type: 4, value: 4 }, { key: 'qwen35.attention.key_length', type: 4, value: 128 }, { key: 'qwen35.attention.head_count_kv', type: 4, value: 4 }], tensors: [{ name: 'blk.0.ffn_up.weight', dims: [32, 16, 2], type: 0, bytes: buf.length, data: async () => buf }] }); }
// Dec 13: the size of the 27B Q3_K_M is faked, never made. truncateSync to 13.5 GB is not sparse on Windows (NTFS
// sets the whole 13.5 GB aside), and the old test never removed it, so every npm test filled npc's drive by 13.5 GB.
const realStat = fs.statSync, denseBytes = Math.round(13.5 * GB);
fs.statSync = function (p, ...rest) { const st = realStat.call(fs, p, ...rest); if (st && path.resolve(String(p)) === path.resolve(dense)) { const o = Object.create(Object.getPrototypeOf(st)); Object.assign(o, st, { size: denseBytes }); return o; } return st; };
check('the fake 27B file takes almost no disk, and Bob still sees 13.5 GB', realStat(dense).size < 1e6 && fs.statSync(dense).size === denseBytes);
const mkLab = ({ fitWhole = false, wholeFree = 1200, wholeFast = true } = {}) => {
  let cur = null;
  const served = [];
  const speeds = { bob: { read: 900, write: 40 }, fit: { read: 1000, write: 45 }, whole: wholeFast ? { read: 2400, write: 110 } : { read: 1010, write: 46 } };
  const lab = {
    cfg: { dataDir: fs.mkdtempSync(path.join(tmp, 'd')), engine: 'llamacpp', gpuVramGB: 16 }, job: null, runs: [], served,
    now: () => 1795700000000, save() {}, tell() {}, broadcast() {}, runView: (r) => r, stop() { return { stopped: false }; },
    tools: () => ({ server: { path: 'llama-server', found: true } }),
    brain: { engine: { resolve: () => ({ gguf: dense, mmproj: '' }), lc: { ctx: 32768 }, beNo: () => 46, buildNo: () => 9000, memCaps: () => ({}), loaded: async () => [], unloadAll: async () => {}, guppiReload: () => {}, recentPrompts: [] } },
    guppiFns: {
      serve: async (o) => {
        served.push(o);
        const key = o.place?.includes('999') ? 'whole' : o.extra.includes('-ctk') ? 'fit' : 'bob';
        cur = key;
        return { url: `fake:${key}`, memLog: () => (key === 'fit' && !fitWhole ? 'load_tensors: offloaded 58/65 layers to GPU' : 'load_tensors: offloaded 65/65 layers to GPU'), stop() { cur = null; } };
      },
      chat: async (url, msgs, { maxTokens }) => { const s = speeds[url.slice(5)]; return { text: 'same', timings: maxTokens === 24 ? { prompt_per_second: s.read, prompt_ms: 4000, prompt_n: 16000 } : { predicted_per_second: s.write } }; },
      health: async () => ({ gpu: 'Test card', tempC: 40, smMHz: 2800, freeMiB: 16094, totalMiB: 16303 }),
      card: async () => ({ freeMB: cur === 'whole' ? wholeFree : cur ? 3000 : 16094, totalMB: 16303, others: [] }),
      throttle: async () => parseThrottle('0x0000000000000004'), ram: () => 12000, shared: async () => null, sleep: async () => {}, watchMs: 0
    }
  };
  return lab;
};
const wait = async (lab) => { for (let i = 0; i < 500 && lab.job; i++) await new Promise((r) => setTimeout(r, 5)); };
{
  const lab = mkLab();
  const r = await startGuppiCalibrate(lab, { model: 'q27', name: 'Qwen 27B', osKey: 'linux' });
  check('a brain between half the card and the card: two more tries, Bob\'s load with the fit, then every layer on the card', r.started?.steps.map((s) => s.id).join() === 'pc,bob,fit,whole,save', r.started?.steps.map((s) => s.id).join());
  await wait(lab);
  const b = readProfile(lab.cfg)?.brains?.q27;
  const fitO = lab.served.find((o) => !o.place && o.extra.includes('-ctk')), wholeO = lab.served.find((o) => o.place?.includes('999'));
  check('both run Bob\'s load as it is: his chat memory size and type', fitO?.ctx === 32768 && wholeO?.ctx === 32768 && wholeO.extra.join(' ').includes('-fa on -ctk') && !wholeO.extra.includes('--fit-target'), JSON.stringify(wholeO?.extra));
  check('whole won here: the profile keeps it, with the card\'s peak use', b?.whole?.ctx === 32768 && b.whole.peakMiB === 16094 - 1200 && b.whole.tps === 110 && /GUPPI loads it this way here from now on/.test(b.wholeWhy), JSON.stringify(b?.whole) + ' ' + b?.wholeWhy);
  check('the pair doesn\'t change GUPPI\'s step verdict (only his own tries count)', b.rows.length === 3 && typeof b.keepBob === 'boolean');
  const mine = readLocal(lab.cfg).filter((x) => x.source === 'guppi-calibrate');
  const wRow = mine.find((x) => x.settings.place === 'whole');
  check('his table gets both, the whole one marked whole with its peak and lowest free', mine.length === 3 && wRow?.result.cardPeakMiB === 14894 && wRow.result.minFreeMiB === 1200 && wRow.settings.ctx === 32768 && !mine.find((x) => x !== wRow && x.settings.place), JSON.stringify(wRow?.settings));
  const pc = readProfile(lab.cfg).pc;
  check('the profile passes whole on to the load', profileFor(lab.cfg, 'q27', pc)?.whole?.peakMiB === 14894);
}
{
  const lab = mkLab({ wholeFree: 300 });
  await startGuppiCalibrate(lab, { model: 'q27', osKey: 'linux' }); await wait(lab);
  const b = readProfile(lab.cfg).brains.q27;
  check('whole left the card under 512 MB: not kept, and no step edge from it', !b.whole && /didn't run safely/.test(b.wholeWhy) && b.rows.find((x) => x.id === 'whole')?.trip?.startsWith('card'), b.wholeWhy);
}
{
  const lab = mkLab({ fitWhole: true });
  await startGuppiCalibrate(lab, { model: 'q27', osKey: 'linux' }); await wait(lab);
  const b = readProfile(lab.cfg).brains.q27;
  check('the fit already put every layer on the card: the whole try is skipped, nothing changes', !b.whole && /already put every layer/.test(b.wholeWhy) && !lab.served.some((o) => o.place?.includes('999')) && b.rows.find((x) => x.id === 'whole')?.skip === true);
}
{
  const lab = mkLab({ wholeFast: false });
  await startGuppiCalibrate(lab, { model: 'q27', osKey: 'linux' }); await wait(lab);
  check('whole ran but wasn\'t 5% faster: not kept', !readProfile(lab.cfg).brains.q27.whole);
}
{
  const lab = mkLab(); lab.cfg.sharedGraphics = true;
  const r = await startGuppiCalibrate(lab, { model: 'q27', osKey: 'linux' }); await wait(lab);
  check('built-in graphics: no pair (the card is the computer\'s memory there)', !r.started?.steps.some((s) => s.id === 'whole'));
}

{
  const lab = mkLab(); let cur = null;
  const serve = lab.guppiFns.serve; lab.guppiFns.serve = async (o) => { const s = await serve(o); cur = s.url.slice(5); const stop = s.stop; return { ...s, stop() { cur = null; stop(); } }; };
  lab.guppiFns.health = async () => null; lab.guppiFns.card = async () => null; // an AMD or Intel card: no NVIDIA tool
  lab.guppiFns.devFree = async () => (cur === 'whole' ? 1300 : cur ? 3000 : 16000);
  await startGuppiCalibrate(lab, { model: 'q27', osKey: 'linux' }); await wait(lab);
  const b = readProfile(lab.cfg).brains.q27;
  const wRow = readLocal(lab.cfg).find((x) => x.settings.place === 'whole');
  check('a card NVIDIA\'s tool can\'t read: the engine\'s own reading measures the peak, kept in the profile and the table', b.whole?.peakMiB === 14700 && b.whole.minFreeMiB === 1300 && wRow?.result.cardPeakMiB === 14700, JSON.stringify(b.whole));
}
{
  const lab = mkLab(); let cur = null;
  const serve = lab.guppiFns.serve; lab.guppiFns.serve = async (o) => { const s = await serve(o); cur = s.url.slice(5); const stop = s.stop; return { ...s, stop() { cur = null; stop(); } }; };
  lab.guppiFns.health = async () => null; lab.guppiFns.card = async () => null;
  lab.guppiFns.devFree = async () => (cur === 'whole' ? 200 : cur ? 3000 : 16000);
  await startGuppiCalibrate(lab, { model: 'q27', osKey: 'linux' }); await wait(lab);
  check('and under 512 MB free there stops it the same as on NVIDIA', !readProfile(lab.cfg).brains.q27.whole && /^card/.test(readProfile(lab.cfg).brains.q27.rows.find((x) => x.id === 'whole')?.trip || ''));
}

// ---------- at load ----------
{
  const d = fs.mkdtempSync(path.join(tmp, 'load'));
  const mk = (cfg = {}) => { const e = new LlamaCpp({ agentDir: d, dataDir: d, gpuVramGB: 16, ...cfg, llamacpp: { models: { q27: dense } } }); clearInterval(e.idleTimer); e.beNo = () => 46; e.buildNo = () => 13000; e.totalRam = () => 32 * GB; e.said = []; e.log = (_k, t) => e.said.push(t); return e; };
  const pc = pcNow({ gpuVramGB: 16 }, { beNo: 46, ramBytes: 32 * GB });
  const plain = mk(); const a0 = plain.buildArgs('q27');
  check('no profile: GUPPI drives and the fit places it, as before', plain.condChat > 0 && a0.includes('--fit') && plain.wholePick('q27', a0, 16000) === null, a0.join(' '));
  saveProfile({ dataDir: d }, { v: 1, pc, brains: { q27: { cap: 0, keepBob: true, whole: { ctx: 32768, kv: 'f16', mtp: false, mmproj: false, peakMiB: 14894, tps: 110, fitTps: 45 } } } });
  const e = mk(); const a1 = e.buildArgs('q27');
  const pick = e.wholePick('q27', a1, 16000);
  check('this PC\'s calibration found whole: GUPPI picks every layer on the card', pick?.from === 'profile', JSON.stringify(pick) + ' ' + a1.join(' '));
  check('not when the card has too little free now', e.wholePick('q27', a1, 14000) === null);
  const cpuE = mk(); const a2 = cpuE.buildArgs('q27', { cpu: true });
  check('never for the processor-only load', cpuE.wholePick('q27', a2, 16000) === null);
  const apu = mk({ sharedGraphics: true }); const a3 = apu.buildArgs('q27');
  check('never on built-in graphics (apu-fit.js places those)', apu.wholePick('q27', a3, 16000) === null);
  // the fallback: a whole load that doesn't start loads again at once with the fit
  const fb = mk(); const calls = [];
  fb.startEngineNow = async (model, signal, o) => { calls.push(fb.wholeBad?.[model] || 0); if (calls.length === 1) { fb.wholeNow = { model, ctx: 32768 }; fb.lastLoadOut = 'CUDA error: out of memory'; throw new Error('the engine stopped'); } fb.wholeNow = null; return 1.5; };
  fb.resolve = () => ({ gguf: '' });
  const secs = await fb.startCareful('q27', undefined, {}).catch((x) => x.message);
  check('a whole load that doesn\'t start: loaded again at once with the fit, and not whole again at that size', secs === 1.5 && calls.join() === '0,32768' && fb.said.some((t) => /every layer on the card didn't start/.test(t)), `${secs} ${calls.join()} ${fb.said.join(' | ')}`);
}

// ---------- calibration flags, Help, settings ----------
{
  const f = wholeFlags({ cfg: {}, model: 'q27', eng: { lc: { ctx: 49152 }, resolve: () => ({ mmproj: 'eyes.gguf' }), buildNo: () => 9000, memCaps: () => ({}) }, gguf: dense, memArgs, mtpArgs, everydayTurboArgs });
  check('the try uses Bob\'s chat memory size and type and his picture reader', f.ctx === 49152 && f.flags.includes('-ctk') && f.mmproj === 'eyes.gguf' && f.mtp === false, JSON.stringify(f));
  check('the setting is off by default and saved', /'guppiWholeTable'/.test(read('src/config.js')) && /guppiWholeTable: cfg\.guppiWholeTable === true/.test(read('src/server.js')) && /sswitch\('guppiWholeTable', settings\.guppiWholeTable === true/.test(read('public/cellar-engines.js')));
  const help = read('public/help-content.js');
  check('Help: the setting, an FAQ and a glossary entry, with where it doesn\'t run', /set\('Whole on the card from GUPPI\\'s table'/.test(help) && /id: 'faq-guppi-whole'/.test(help) && /<dt>Every layer on the card \(whole\)<\/dt>/.test(help) && /AMD and Intel through Vulkan/.test(help.slice(help.indexOf('faq-guppi-whole'))) && !/NVIDIA for now|NVIDIA cards for now/.test(help));
}

fs.statSync = realStat;
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} // every run cleans up its own folder
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

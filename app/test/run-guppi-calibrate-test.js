// Nov 26 GUPPI calibrates this PC (src/guppi-calibrate.js, src/guppi-profile.js, public/guppi-cal.js, llamacpp.js).
// No real engine, card, RAM or temperature: a fake Lab in a temp folder, scripted speeds and a scripted card.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeMiBOf, FILL_SPARE_MIB, parseHealth, guppiTries, tryArgs, tripWhy, guppiVerdict, spillLimitMiB, coolDown, heatOf, startGuppiCalibrate, guppiCalLock, guppiCalView, forgetProfile, COOL, RAM_FLOOR_MIB, HEAT_STOP_C, layersKept } from '../src/guppi-calibrate.js';
import { pcNow, pcChanged, profileFor, readProfile, seedSpeeds, profileFile, speedsFile, saveProfile, calibrateSpeeds } from '../src/guppi-profile.js';
import { guppiCalHtml } from '../public/guppi-cal.js';
import { writeGgufFrom } from '../src/lab-gguf.js';
import { LlamaCpp } from '../src/llamacpp.js';
import { parseThrottle, readThrottle, heatStep, CLEAR_MS } from '../src/guppi-heat.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ' ' + extra}`); };
const here = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => fs.readFileSync(path.join(here, '..', f), 'utf8').replace(/\r\n/g, '\n');
const GB = 2 ** 30;

// ---------- the pieces ----------
{
  const h = parseHealth('NVIDIA GeForce RTX 5070 Ti, 41, 2850, 14001, 32.10, 15000, 16303\r\n');
  check('the card\'s health line: name, temperature, clocks, power, free and total memory', h.gpu === 'NVIDIA GeForce RTX 5070 Ti' && h.tempC === 41 && h.smMHz === 2850 && h.memMHz === 14001 && h.powerW === 32.1 && h.freeMiB === 15000 && h.totalMiB === 16303, JSON.stringify(h));
  check('unknown values are null, and nothing read is null', parseHealth('Card, [N/A], [N/A], [N/A], [N/A], 900, 4096').tempC === null && parseHealth('Card, [N/A], [N/A], [N/A], [N/A], 900, 4096').freeMiB === 900 && parseHealth('') === null && parseHealth(null) === null);
  check('no copy cache: only Bob\'s pick is timed (GUPPI keeps Bob\'s step then)', guppiTries({ bobStep: 2048 }).map((t) => t.id).join() === 'bob');
  check('with the copy cache: Bob\'s pick first, then GUPPI\'s steps smallest first', guppiTries({ bobStep: 2048, cache: true }).map((t) => `${t.id}:${t.step}:${t.cache}`).join() === 'bob:2048:false,g2048:2048:true,g4096:4096:true,g6144:6144:true');
  check('Bob\'s step 0 is llama-server\'s own 512; built-in graphics stop at 2048', guppiTries({ cache: true }).map((t) => t.step).join() === '512,2048,4096,6144' && guppiTries({ bobStep: 512, cache: true, apu: true }).map((t) => t.step).join() === '512,512');
  const a = tryArgs({ step: 4096, cache: true }, { beNo: 45 });
  check('GUPPI\'s try loads the way he does: the step, the copy cache, filled to the card around that step', a.extra.join(' ') === '-b 4096 -ub 4096 --moe-cache-mib 4096 --load-mode mmap' && a.env.LLAMA_MOE_CACHE_FILL === '1' && a.env.LLAMA_MOE_CACHE_FILL_STEP === '4096');
  check('the copy cache fill leaves GUPPI\'s margin plus a little, or more when a try asked for more', a.env.LLAMA_MOE_CACHE_FILL_SPARE_MIB === String(FILL_SPARE_MIB) && FILL_SPARE_MIB > 512 && tryArgs({ step: 4096, cache: true }, { beNo: 45, spareMiB: 1500 }).env.LLAMA_MOE_CACHE_FILL_SPARE_MIB === '1500' && tryArgs({ step: 4096, cache: false }, { spareMiB: 1500 }).env === null);
  check('Bob\'s pick: no cache, no fill; step 512 adds no flags', tryArgs({ step: 2048, cache: false }).extra.join(' ') === '-b 2048 -ub 2048' && tryArgs({ step: 2048 }).env === null && tryArgs({ step: 512 }).extra.length === 0);
  check('trips: heat, the RAM floor, the card margin, a spill past the step\'s own staging buffer', /^heat/.test(tripWhy({ tempC: HEAT_STOP_C })) && /^ram/.test(tripWhy({ ramMiB: RAM_FLOOR_MIB - 1 })) && /^card/.test(tripWhy({ freeMiB: 511 })) && /^spill/.test(tripWhy({ sharedRiseMiB: spillLimitMiB(4096) + 1 }, { step: 4096 })));
  check('the edge rides: 512 MB free, the floor exactly, a staging-buffer rise are all fine', tripWhy({ freeMiB: 512, ramMiB: 512, tempC: 89, sharedRiseMiB: spillLimitMiB(6144) }, { step: 6144 }) === '' && spillLimitMiB(4096) === 512 + 512 + 80);
  check('built-in graphics: the 1.5 GB floor and 95 C, and the card margin isn\'t theirs', /^ram/.test(tripWhy({ ramMiB: 1400 }, { apu: true })) && tripWhy({ tempC: 92, freeMiB: 10 }, { apu: true }) === '' && /^heat/.test(tripWhy({ tempC: 95 }, { apu: true })));
  check('the card margin only counts while a try\'s engine is up', tripWhy({ freeMiB: 100 }, { card: false }) === '');
}

// ---------- the verdict ----------
{
  const bob = { id: 'bob', step: 2048, readTps: 2000, tps: 80 };
  const v = guppiVerdict([bob, { id: 'g2048', step: 2048, readTps: 2100, tps: 84 }, { id: 'g4096', step: 4096, readTps: 3400, tps: 83 }, { id: 'g6144', step: 6144, trip: 'card: only 300 MB left free on the card, under the 512 MB margin' }]);
  check('GUPPI beats Bob\'s pick: his fastest safe step, the edge named, the cap below it', v.beatsBob && !v.keepBob && v.guppiStep === 4096 && v.cap === 4096 && /beat Bob's pick/.test(v.why) && /Step 6144 was the edge/.test(v.why), JSON.stringify(v));
  check('only GUPPI\'s own rows become his speeds', JSON.stringify(v.speeds) === JSON.stringify({ read: { 2048: 2100, 4096: 3400 }, write: { 2048: 84, 4096: 83 } }));
  const close = guppiVerdict([bob, { id: 'g2048', step: 2048, readTps: 2050, tps: 81 }]);
  check('under 5% better isn\'t beating Bob: Bob\'s pick is kept, and it says so', close.keepBob && !close.beatsBob && close.guppiStep === 0 && /keeps Bob's own step and adds no copy cache/.test(close.why));
  check('nothing of GUPPI\'s ran: Bob\'s pick, no cap', guppiVerdict([bob, { id: 'g2048', step: 2048, failed: 'x' }]).keepBob && guppiVerdict([bob, { id: 'g2048', step: 2048, failed: 'x' }]).cap === 0);
  check('no copy cache: only Bob\'s pick, kept, in plain words', /No copy cache/.test(guppiVerdict([bob]).why) && guppiVerdict([bob]).keepBob);
  check('Bob\'s pick didn\'t run but GUPPI did: GUPPI, and it says why', guppiVerdict([{ id: 'bob', step: 2048, failed: 'Didn\'t start' }, { id: 'g2048', step: 2048, readTps: 2000, tps: 70 }]).beatsBob);
}

// ---------- the profile ----------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob guppi '));
{
  const cfg = { dataDir: tmp, gpuVramGB: 16 };
  const now = pcNow(cfg, { beNo: 46, ramBytes: 32 * GB, osKey: 'windows' });
  check('this PC: the card, the RAM, the graphics kind and the engine build', now.cardGB === 16 && now.ramGB === 32 && now.be === 46 && now.sharedGraphics === false);
  check('a profile from another card, RAM or engine doesn\'t fit, and says why', pcChanged(now, now) === '' && /Brain Engine 46/.test(pcChanged(now, { ...now, be: 47 })) && /16 GB card and this one has 12 GB/.test(pcChanged(now, { ...now, cardGB: 12 })) && /RAM/.test(pcChanged(now, { ...now, ramGB: 64 })) && pcChanged(now, { ...now, ramGB: 32.4 }) === '');
  saveProfile(cfg, { v: 1, pc: now, brains: { big: { cap: 4096, keepBob: false, why: 'w' }, small: { cap: 0, keepBob: true } } });
  check('for GUPPI at load: the cap and the verdict for a brain, stale on another PC, nothing for an unknown brain', profileFor(cfg, 'big', now).cap === 4096 && profileFor(cfg, 'small', now).keepBob === true && /Brain Engine/.test(profileFor(cfg, 'big', { ...now, be: 45 }).stale) && profileFor(cfg, 'other', now) === null);
  check('the profile lives in the conductor folder of the data folder', profileFile(cfg) === path.join(tmp, 'conductor', 'pc-profile.json') && readProfile(cfg).v === 1 && readProfile({ dataDir: path.join(tmp, 'nope') }) === null);
  fs.mkdirSync(path.dirname(speedsFile(cfg)), { recursive: true });
  fs.writeFileSync(speedsFile(cfg), JSON.stringify({ be: 46, speeds: { big: { read: { 2048: 1 }, write: { 2048: 1, 6144: 9 } }, other: { read: { 2048: 5 }, write: {} } } }));
  seedSpeeds(cfg, 'big', { read: { 2048: 2100, 4096: 3400 }, write: { 2048: 84, 4096: 83 } }, 46);
  const s = JSON.parse(fs.readFileSync(speedsFile(cfg), 'utf8'));
  check('measured speeds replace GUPPI\'s learned ones for those steps, and keep the rest', s.be === 46 && s.speeds.big.read[2048] === 2100 && s.speeds.big.write[6144] === 9 && s.speeds.other.read[2048] === 5);
  seedSpeeds(cfg, 'big', { read: { 2048: 7 }, write: { 2048: 7 } }, 47);
  const s2 = JSON.parse(fs.readFileSync(speedsFile(cfg), 'utf8'));
  check('another engine build\'s speeds are carried over as old, and the calibrated steps are fresh', s2.be === 47 && s2.speeds.other.read[2048] === 5 && s2.speeds.other.old.read.includes(2048) && s2.speeds.big.read[2048] === 7 && !s2.speeds.big.old.read.includes(2048) && s2.speeds.big.old.read.includes(4096));
  fs.rmSync(path.join(tmp, 'conductor'), { recursive: true, force: true });
}

// ---------- cooling down ----------
{
  const slept = []; const temps = [52, 48, 44, 43];
  const fx = { sleep: async (ms) => { slept.push(ms); }, health: async () => ({ tempC: temps.length ? temps.shift() : 43 }) };
  const c = await coolDown(fx, { idleC: 40 });
  check('cool down: at least 35 s, then until within 3 C of idle', c.cool === true && c.startC === 43 && c.waitedS === COOL.minS + 3 * COOL.everyS && slept[0] === 35000, JSON.stringify(c));
  const hotFx = { sleep: async () => {}, health: async () => ({ tempC: 70 }) };
  const h = await coolDown(hotFx, { idleC: 40 });
  check('cool down gives up after 5 minutes and says it isn\'t cool', h.cool === false && h.waitedS >= COOL.maxS && h.waitedS < COOL.maxS + COOL.everyS);
  const none = await coolDown({ sleep: async () => {}, health: async () => null }, { idleC: null });
  check('no temperature (no NVIDIA card): the 35 s wait, cool unknown', none.cool === null && none.waitedS === COOL.minS);
  const hs = heatOf([{ tempC: 50, smMHz: 2800, freeMiB: 900, ramMiB: 9000.4 }, { tempC: 63, smMHz: 2600, freeMiB: 700, ramMiB: 8000.2, sharedRiseMiB: 300 }, { tempC: 58, smMHz: 2700 }]);
  check('each try logs the peak temperature, median and lowest clock, lowest card and RAM free, the spill', hs.peakC === 63 && hs.smMedMHz === 2700 && hs.smMinMHz === 2600 && hs.minFreeMiB === 700 && hs.minRamMiB === 8000 && hs.spillMiB === 300, JSON.stringify(hs));
}

// ---------- the job, with a made-up engine and card ----------
const moe = path.join(tmp, 'moe.gguf');
{ const buf = Buffer.alloc(4096); await writeGgufFrom(moe, { kvs: [{ key: 'general.architecture', type: 8, value: 'qwen3moe' }, { key: 'qwen3moe.block_count', type: 4, value: 2 }, { key: 'qwen3moe.expert_count', type: 4, value: 8 }, { key: 'qwen3moe.attention.key_length', type: 4, value: 128 }, { key: 'qwen3moe.attention.head_count_kv', type: 4, value: 4 }], tensors: [{ name: 'blk.0.ffn_up_exps.weight', dims: [32, 16, 2], type: 0, bytes: buf.length, data: async () => buf }] }); }
// speeds: { tryKey: { read, write } }, cardFree: { tryKey: MiB }, plus temp/ram/shared scripts. tryKey = `${step}:${cache}`
const mkLab = ({ speeds = {}, cardFree = {}, fitHelps = false, throttle = () => '0x0000000000000004', temp = () => 40, ram = () => 12000, shared = () => null, loaded = [], other = null, over = {} } = {}) => {
  let cur = null;
  const served = [], slept = [];
  const lab = {
    cfg: { dataDir: tmp, settingsFile: path.join(tmp, 'settings.json'), engine: 'llamacpp', gpuVramGB: 1e-6, ...over.cfg }, job: null, runs: [], served, slept,
    now: () => 1795700000000, save() {}, tell() {}, broadcast() {}, runView: (r) => r, stop() { if (!this.job) return { stopped: false }; this.job.ac.abort(); return { stopped: true }; },
    tools: () => ({ server: { path: 'llama-server', found: true } }),
    brain: { engine: { resolve: () => ({ gguf: moe }), beNo: () => 46, loaded: async () => loaded, unloadAll: async () => { lab.unloaded = true; }, guppiReload: () => { lab.reloaded = (lab.reloaded || 0) + 1; }, recentPrompts: [] } },
    guppiFns: {
      serve: async (o) => {
        served.push(o);
        const ub = o.extra.lastIndexOf('-ub'); const step = ub >= 0 ? Number(o.extra[ub + 1]) : 512; const cache = o.extra.includes('--moe-cache-mib');
        const key = `${step}:${cache}`;
        if (!speeds[key]) throw new Error('out of memory');
        cur = key; const ft = o.extra.indexOf('--fit-target'); lab.fitRoom = fitHelps && ft >= 0 ? Number(o.extra[ft + 1]) - 1024 : 0;
        return { url: `fake:${key}`, stop() { served.stopped = (served.stopped || 0) + 1; cur = null; } };
      },
      chat: async (url, msgs, { maxTokens }) => { const s = speeds[url.slice(5)]; return { text: s.text || 'same', timings: maxTokens === 24 ? { prompt_per_second: s.read, prompt_ms: 4000 } : { predicted_per_second: s.write } }; },
      health: async () => ({ gpu: 'Test card', tempC: temp(cur), smMHz: 2800, memMHz: 14000, freeMiB: null, totalMiB: 16303 }),
      card: async () => (other ? { freeMB: 1000, totalMB: 16303, others: [other] } : { freeMB: cur ? (cardFree[cur] ?? 900) + (lab.fitRoom || 0) : 15000, totalMB: 16303, others: [] }),
      throttle: async () => parseThrottle(throttle(cur)), ram: () => ram(cur), shared: async () => shared(cur), sleep: async (ms) => { slept.push(ms); }, watchMs: 0
    },
    ...over.lab
  };
  return lab;
};
const wait = async (lab) => { for (let i = 0; i < 500 && lab.job; i++) await new Promise((r) => setTimeout(r, 5)); };
const fast = { '512:false': { read: 1000, write: 60, text: 'bob words' }, '2048:true': { read: 1100, write: 70, text: 'bob words' }, '4096:true': { read: 3000, write: 72, text: 'other words' }, '6144:true': { read: 3500, write: 71 } };

{
  const lab = mkLab({ speeds: fast, cardFree: { '6144:true': 300 } });
  const r = await startGuppiCalibrate(lab, { model: 'big', name: 'Big Brain', osKey: 'windows' });
  check('it starts as one job: measure, Bob\'s pick, GUPPI\'s three steps, save', r.started?.kind === 'guppi-calibrate' && r.started.steps.map((s) => s.id).join() === 'pc,bob,g2048,g4096,g6144,save' && r.started.name === 'GUPPI calibrates this PC: Big Brain');
  await wait(lab);
  const p = readProfile(lab.cfg), b = p?.brains?.big;
  check('the job ends done and says what it found', lab.runs[0].state === 'done' && /Big Brain: GUPPI at step 4096 beat Bob's pick/.test(lab.runs[0].report?.saw || ''), lab.runs[0].report?.saw || lab.runs[0].error);
  check('the step that left the card under 512 MB is the edge: GUPPI is capped below it', b.cap === 4096 && b.beatsBob === true && b.keepBob === false && /^card/.test(b.rows.find((x) => x.id === 'g6144').trip));
  check('Bob\'s pick ran with no cache at his own step; GUPPI\'s with the cache and the fill', lab.served[0].extra.length === 0 && !lab.served[0].env && lab.served[2].extra.join(' ') === '-b 4096 -ub 4096 --moe-cache-mib 4096 --load-mode mmap' && lab.served[2].env.LLAMA_MOE_CACHE_FILL_STEP === '4096');
  check('every try cooled down first (35 s at least) and every trial engine was stopped', lab.slept.filter((ms) => ms === 35000).length === 7 && lab.served.stopped >= 7);
  const sp6 = lab.served.filter((o) => o.extra.includes('-ub') && o.extra[o.extra.indexOf('-ub') + 1] === '6144').map((o) => o.env?.LLAMA_MOE_CACHE_FILL_SPARE_MIB);
  check('a filled try that left the card short runs again with the cache leaving more, three times at most, then it is the edge', sp6.join() === `${FILL_SPARE_MIB},${FILL_SPARE_MIB + 468},${FILL_SPARE_MIB + 936},${FILL_SPARE_MIB + 1404}` && !lab.served.some((o) => o.place || o.extra.includes('--fit-target')), sp6.join());
  check('three reads and writes per try, the median kept; the words checked against Bob\'s pick', b.rows.find((x) => x.id === 'g4096').readTps === 3000 && b.rows.find((x) => x.id === 'g2048').sameWords === true && b.rows.find((x) => x.id === 'g4096').sameWords === false);
  check('temperature and clocks are logged with each try', b.rows.every((x) => x.peakC === 40) && b.rows.find((x) => x.id === 'g4096').smMedMHz === 2800 && p.pc.gpu === 'Test card' && p.pc.idleC === 40);
  const sp = JSON.parse(fs.readFileSync(speedsFile(lab.cfg), 'utf8'));
  check('GUPPI\'s measured speeds are seeded for this engine build, and the engine reads them again', sp.be === 46 && sp.speeds.big.read[4096] === 3000 && sp.speeds.big.write[2048] === 70 && lab.reloaded === 1);
  check('calibrating changes no setting', !fs.existsSync(lab.cfg.settingsFile));
  const view = guppiCalView(lab.cfg, lab, p.pc);
  check('Settings sees the result: the cap, the verdict and each try', view.brains[0].cap === 4096 && view.brains[0].beatsBob && view.brains[0].rows.length === 4 && view.stale === '' && view.run === null);
  const html = guppiCalHtml(view, { models: ['big'], pick: 'big' });
  check('the Settings box: the button, what was found, each try in plain words, and Forget', /Calibrate GUPPI for this PC/.test(html) && /reading step at most 4096/.test(html) && /stopped, card: only 300 MB/.test(html) && /reads 3000 and writes 72 tokens a second/.test(html) && /different words/.test(html) && /data-gcforget/.test(html));
  check('the box says when the result is from another PC', /isn't used: it was made with Brain Engine 46/.test(guppiCalHtml(guppiCalView(lab.cfg, lab, { ...p.pc, be: 47 }), { models: ['big'] })));
}

{
  const lab = mkLab({ speeds: { '512:false': { read: 1000, write: 60 }, '2048:true': { read: 1010, write: 61 }, '4096:true': { read: 1020, write: 61 }, '6144:true': { read: 1030, write: 60 } } });
  await startGuppiCalibrate(lab, { model: 'close', osKey: 'linux' }); await wait(lab);
  const b = readProfile(lab.cfg).brains.close;
  check('when GUPPI doesn\'t beat Bob\'s pick by 5%, the profile keeps Bob\'s pick for that brain', b.keepBob === true && b.beatsBob === false && b.cap === 6144 && readProfile(lab.cfg).brains.big?.cap === 4096);
}

{
  const lab = mkLab({ speeds: fast, temp: (cur) => (cur === '2048:true' ? 91 : 40) });
  await startGuppiCalibrate(lab, { model: 'hot', osKey: 'windows' }); await wait(lab);
  const b = readProfile(lab.cfg).brains.hot;
  check('too hot: the try stops at once and nothing after it runs', /^heat/.test(b.rows.find((x) => x.id === 'g2048').trip) && /too hot/.test(b.rows.find((x) => x.id === 'g4096').failed) && lab.served.length === 2 && b.keepBob);
}

{
  const lab = mkLab({ speeds: fast, ram: (cur) => (cur === '4096:true' ? 400 : 12000) });
  await startGuppiCalibrate(lab, { model: 'tight', osKey: 'windows' }); await wait(lab);
  const b = readProfile(lab.cfg).brains.tight;
  check('free RAM under the 512 MB floor stops the try and makes that step the edge', /^ram/.test(b.rows.find((x) => x.id === 'g4096').trip) && /past the edge/.test(b.rows.find((x) => x.id === 'g6144').failed) && b.cap === 2048 && lab.served.length === 3);
}

{
  const lab = mkLab({ speeds: fast, shared: (cur) => (cur === '4096:true' ? 2000 : 100) });
  await startGuppiCalibrate(lab, { model: 'spill', osKey: 'windows' }); await wait(lab);
  const b = readProfile(lab.cfg).brains.spill;
  check('a spill into shared memory makes that step the edge', /^spill/.test(b.rows.find((x) => x.id === 'g4096').trip) && b.cap === 2048);
}

{
  const lab = mkLab({ speeds: fast, loaded: [{ name: 'Qwen', vram: 9 }] });
  const r = await startGuppiCalibrate(lab, { model: 'big', osKey: 'windows' });
  check('a brain on the card: it asks before unloading it', r.needUnload === true && r.names[0] === 'Qwen' && !lab.job);
  let why = '';
  try { await startGuppiCalibrate(mkLab({ speeds: fast, other: { name: 'StarGame', mb: 9000 } }), { model: 'big', osKey: 'windows' }); } catch (e) { why = e.message; }
  check('another program holding the card: it waits, and names it', /StarGame/.test(why));
  try { why = ''; await startGuppiCalibrate(mkLab({ over: { cfg: { session: 'light' } } }), { model: 'big', osKey: 'windows' }); } catch (e) { why = e.message; }
  check('Gaming on: it waits', /Gaming is on/.test(why));
  check('not on a Mac, not without my engine, not without a brain', /Mac/.test(guppiCalLock(mkLab(), 'big', { osKey: 'mac' })) && /built-in engine/.test(guppiCalLock(mkLab({ over: { cfg: { engine: 'ollama' } } }), 'big', { osKey: 'linux' })) && /Pick a brain/.test(guppiCalLock(mkLab(), '', { osKey: 'linux' })) && guppiCalLock(mkLab(), 'big', { osKey: 'windows' }) === '');
  const brainOnly = mkLab({ speeds: fast, over: { cfg: { gpuVramGB: 64 } } });
  await startGuppiCalibrate(brainOnly, { model: 'fits', osKey: 'windows' }); await wait(brainOnly);
  check('a brain that fits the card (no copy cache): only Bob\'s pick is timed, and kept', brainOnly.served.length === 1 && readProfile(brainOnly.cfg).brains.fits.keepBob === true);
  const f = forgetProfile(brainOnly.cfg, brainOnly.brain.engine);
  check('Forget deletes this PC\'s profile and the engine reads again', f.forgotten && readProfile(brainOnly.cfg) === null && brainOnly.reloaded >= 2);
}

// ---------- the laptop, Nov 27: the fit's default left 266 MB free on the 6 GB card ----------
{
  const lab = mkLab({ speeds: fast, fitHelps: true, cardFree: { '512:false': 266, '2048:true': 266, '4096:true': 266, '6144:true': 266 } });
  await startGuppiCalibrate(lab, { model: 'tight', osKey: 'windows' }); await wait(lab);
  const b = readProfile(lab.cfg).brains.tight;
  check('the laptop: Bob\'s pick runs again with the fit leaving room, and every later try keeps it', b.rows.every((x) => !x.trip && x.readTps > 0) && b.fitTargetMiB === 1526 && lab.served.slice(1).every((o) => o.extra.join(' ').includes('--fit-target 1526')), JSON.stringify(b.rows.map((x) => x.trip || x.readTps)));
  check('GUPPI at load gets the room the fit should leave', profileFor(lab.cfg, 'tight', readProfile(lab.cfg).pc).fitTargetMiB === 1526);
}
// ---------- the laptop's second run: the fit's room alone changed nothing; a spill counts, Windows' budget is used ----------
{
  const lab = mkLab({ speeds: fast, shared: (cur) => (cur ? 2756 + 0 : 0) });
  lab.guppiFns.sharedOf = null;
  await startGuppiCalibrate(lab, { model: 'spilly', osKey: 'windows' }); await wait(lab);
  const bob = lab.served.filter((o) => o.extra.length === 0 || (o.extra.includes('--fit-target') && !o.extra.includes('--moe-cache-mib') && !o.extra.includes('-ub')));
  check('a spill reruns the try with the spill counted in the fit\'s room, and the engine planning by Windows\' budget', bob.length === 3 && bob[1].env?.GGML_CUDA_WDDM_BUDGET === '1' && Number(bob[1].extra[bob[1].extra.indexOf('--fit-target') + 1]) >= 1024 + 2756 - 656 + 512, JSON.stringify(bob.map((o) => [o.extra.join(' '), o.env])));
  const b = readProfile(lab.cfg).brains.spilly;
  check('Windows\' budget is kept for loading this brain', profileFor(lab.cfg, 'spilly', readProfile(lab.cfg).pc).wddmBudget === true, JSON.stringify(b.rows[0]));
}
{
  // only the trial engine's own shared memory counts (not the built-in graphics or other programs)
  const lab = mkLab({ speeds: fast, shared: () => 5000 });
  lab.guppiFns.sharedOf = async () => 100;
  lab.guppiFns.serve = ((orig) => async (o) => ({ ...(await orig(o)), pid: 4242 }))(lab.guppiFns.serve);
  await startGuppiCalibrate(lab, { model: 'own', osKey: 'windows' }); await wait(lab);
  const b = readProfile(lab.cfg).brains.own;
  check('the spill counts the trial engine\'s own shared memory, by its process', b.rows.every((x) => !x.trip) && b.rows[0].spillMiB === 100, JSON.stringify(b.rows.map((x) => x.trip || x.spillMiB)));
}
// ---------- the laptop's third run: the fit kept the card full whatever room it was told; place it as Bob does ----------
{
  const lab = mkLab({ speeds: fast, over: { cfg: { llamacpp: { nCpuMoe: { pinned: 1 } } } } });
  await startGuppiCalibrate(lab, { model: 'pinned', osKey: 'linux' }); await wait(lab);
  check('a brain placed by hand on the Brains page is timed where Bob runs it, not by the fit', lab.served.length === 4 && lab.served.every((o) => o.place?.join(' ') === '--n-cpu-moe 1 -ngl 999' && !o.extra.includes('--fit-target')) && readProfile(lab.cfg).brains.pinned.cpuMoe === 1);
  const lab2 = mkLab({ speeds: fast, cardFree: { '512:false': 266 }, over: { cfg: { llamacpp: { nCpuMoe: { tight: 0 } } } } });
  await startGuppiCalibrate(lab2, { model: 'tight', osKey: 'linux' }); await wait(lab2);
  check('short of room when placed by hand: more layers\' experts go to RAM, not a bigger fit room', lab2.served.slice(0, 2).map((o) => o.place?.[1]).join() === '0,2' && readProfile(lab2.cfg).brains.tight.cpuMoe >= 1, JSON.stringify(lab2.served.map((o) => o.place)) + JSON.stringify(readProfile(lab2.cfg).brains.tight.rows.map((x) => x.trip)));
  const lines = []; const { startServer } = await import('../src/lab-test.js');
  const fakeChild = () => { const h = {}; return { exitCode: null, pid: 7, kill() {}, stderr: { on: (_e, f) => { h.f = f; setTimeout(() => f('\x1b[32mload_tensors: CUDA0 model buffer size = 3000 MiB\n'), 1); } } }; };
  await startServer({ exe: 'x', gguf: 'g', cpuOk: false, logAll: true, log: (t) => lines.push(t), spawnFn: fakeChild, timeoutMs: 1500 }).catch(() => {});
  check('the engine\'s own lines go in the calibration log, colour codes stripped', lines.some((t) => t === '  engine: load_tensors: CUDA0 model buffer size = 3000 MiB'), lines.join(' | '));
}
// ---------- the laptop's probe: Inkling's working memory (7.4 GB at step 512, 32K) is the fill; a smaller step ----------
{
  const ubOf = (o) => { const i = o.extra.lastIndexOf('-ub'); return i >= 0 ? Number(o.extra[i + 1]) : 512; };
  const lab = mkLab({ speeds: fast });
  let ubNow = 512;
  lab.guppiFns.serve = async (o) => { lab.served.push(o); ubNow = ubOf(o); return { url: 'fake:512:false', memLog: () => `sched_reserve:      CUDA0 compute buffer size =  ${(7434.9 * ubNow / 512).toFixed(2)} MiB`, stop() {} }; };
  lab.guppiFns.card = async () => ({ freeMB: Math.round(5130 - 946 - 1758 - 7434.9 * ubNow / 512 + 2000), totalMB: 6144, others: [] });
  await startGuppiCalibrate(lab, { model: 'inkling', osKey: 'linux' }); await wait(lab);
  const b = readProfile(lab.cfg).brains.inkling;
  check('the engine\'s working memory filled the card: the try runs again at a smaller step, enough to leave the margin', b.rows[0].ub > 0 && b.rows[0].ub < 512 && !b.rows[0].trip && b.ubCap === b.rows[0].ub && lab.served.map(ubOf).slice(0, 2).join() === `512,${b.ubCap}`, JSON.stringify({ ub: b.ubCap, trips: b.rows.map((x) => x.trip), served: lab.served.map(ubOf) }));
  check('it reads the working memory from the engine\'s own line', computeMiBOf('x\nsched_reserve:      CUDA0 compute buffer size =  7425.59 MiB\nsched_reserve:  CUDA_Host compute buffer size =    46.52 MiB') === 7425.59 && computeMiBOf('') === 0);
}
// ---------- the matrix rentals: the copy cache fills the card to its spare, so the lever is the spare ----------
{
  const lab = mkLab({ speeds: fast });
  let spare = 0;
  lab.guppiFns.serve = ((orig) => async (o) => { spare = Number(o.env?.LLAMA_MOE_CACHE_FILL_SPARE_MIB) || 0; return orig(o); })(lab.guppiFns.serve);
  lab.guppiFns.card = async () => ({ freeMB: spare ? spare - 300 : 900, totalMB: 16303, others: [] }); // the first long read takes 300 MiB past the spare
  await startGuppiCalibrate(lab, { model: 'filled', osKey: 'linux' }); await wait(lab);
  const b = readProfile(lab.cfg).brains.filled;
  const spares = lab.served.map((o) => o.env?.LLAMA_MOE_CACHE_FILL_SPARE_MIB || '-');
  check('a filled cache short of the margin runs again leaving more, not moving experts or shrinking the step', b.fillSpareMiB > FILL_SPARE_MIB && b.rows.filter((x) => x.cache).every((x) => !x.trip && !x.failed) && b.cpuMoe == null && !b.ubCap && spares.slice(0, 3).join() === `-,${FILL_SPARE_MIB},${b.fillSpareMiB}`, JSON.stringify({ spares, rows: b.rows.map((x) => x.trip || x.failed || x.tps) }));
  check('the profile keeps the room the cache leaves', profileFor(lab.cfg, 'filled', readProfile(lab.cfg).pc).fillSpareMiB === b.fillSpareMiB);
}
{
  // a trip ends the try's request at once, and the engine is waited for until it has ended
  const lab = mkLab({ speeds: fast, cardFree: { '4096:true': 100 } });
  let aborted = 0, waited = 0;
  lab.guppiFns.chat = ((orig) => async (url, msgs, o) => { if (url.endsWith('4096:true')) { lab.guppiFns.watchMs = 0; return new Promise((_r, rej) => o.signal.addEventListener('abort', () => { aborted++; rej(new Error('aborted')); })); } return orig(url, msgs, o); })(lab.guppiFns.chat);
  lab.guppiFns.serve = ((orig) => async (o) => { const s = await orig(o); return { ...s, stop: async () => { s.stop(); await new Promise((r) => setTimeout(r, 2)); waited++; } }; })(lab.guppiFns.serve);
  const card = lab.guppiFns.card; let calls = 0;
  lab.guppiFns.card = async () => { const c = await card(); if (c.freeMB === 100 && ++calls < 2) return { ...c, freeMB: 900 }; return c; }; // fine at load, short during the long read
  lab.guppiFns.watchMs = 1;
  await startGuppiCalibrate(lab, { model: 'midread', osKey: 'linux' }); await wait(lab);
  const b = readProfile(lab.cfg).brains.midread;
  check('a trip during a long read ends that request at once', aborted >= 1 && /^card/.test(b.rows.find((x) => x.id === 'g4096')?.trip || ''), JSON.stringify({ aborted, rows: b?.rows.map((x) => x.trip || x.failed || x.tps) }));
  check('every try\'s engine is waited for until it has ended', waited >= lab.served.length, `${waited} of ${lab.served.length}`);
  const { stopChild } = await import('../src/lab-test.js');
  const { EventEmitter } = await import('node:events');
  const stubborn = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null, sigs: [], kill(sig = 'SIGTERM') { this.sigs.push(sig); if (sig === 'SIGKILL') setTimeout(() => { this.signalCode = 'SIGKILL'; this.emit('exit'); }, 1); } });
  const ok = await stopChild(stubborn, { graceMs: 20 });
  check('an engine that doesn\'t end when asked is ended outright, and stop waits for it', ok && stubborn.sigs.join() === 'SIGTERM,SIGKILL', stubborn.sigs.join());
  const polite = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null, sigs: [], kill(sig = 'SIGTERM') { this.sigs.push(sig); setTimeout(() => { this.exitCode = 0; this.emit('exit'); }, 1); } });
  check('one that ends when asked is asked only once', (await stopChild(polite, { graceMs: 200 })) && polite.sigs.join() === 'SIGTERM');
}
// ---------- GUPPI at load ----------
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-guppi-load-'));
  const mk = () => { const e = new LlamaCpp({ agentDir: d, dataDir: d, gpuVramGB: 1e-6, llamacpp: { models: { moe } } }); clearInterval(e.idleTimer); e.beNo = () => 46; e.totalRam = () => 32 * GB; e.said = []; e.log = (_k, t) => e.said.push(t); return e; };
  const pc = pcNow({ gpuVramGB: 1e-6 }, { beNo: 46, ramBytes: 32 * GB });
  const plain = mk(); const a0 = plain.buildArgs('moe');
  check('no profile: GUPPI loads as before (copy cache on, reads up to the read step)', a0.includes('--moe-cache-mib') && plain.condMax > 2048, a0.join(' '));
  saveProfile({ dataDir: d }, { v: 1, pc, brains: { moe: { cap: 2048, keepBob: false } } });
  const capped = mk(); capped.buildArgs('moe');
  check('the profile\'s edge caps GUPPI\'s step for that brain, and the logbook says so', capped.condMax <= 2048 && capped.said.some((t) => /GUPPI calibration: reading step at most 2048/.test(t)), capped.said.join(' | '));
  saveProfile({ dataDir: d }, { v: 1, pc, brains: { moe: { cap: 6144, keepBob: true } } });
  const keep = mk(); const a2 = keep.buildArgs('moe');
  check('GUPPI didn\'t beat Bob\'s pick here: no copy cache and no step past Bob\'s', !a2.includes('--moe-cache-mib') && keep.condMax === keep.condChat && keep.said.some((t) => /keeps Bob's step/.test(t)), a2.join(' '));
  saveProfile({ dataDir: d }, { v: 1, pc, brains: { moe: { cap: 4096, keepBob: false, fitTargetMiB: 1526 } } });
  const roomy = mk(); roomy.fitsItself = () => true; const a4 = roomy.buildArgs('moe');
  check('the calibrated room is passed to the fit at load, and the logbook says so', a4.join(' ').includes('--fit on') && a4.join(' ').includes('--fit-target 1526') && roomy.said.some((t) => /the fit leaves 1526 MiB free/.test(t)), a4.join(' '));
  saveProfile({ dataDir: d }, { v: 1, pc, brains: { moe: { cap: 4096, keepBob: false, cpuMoe: 3 } } });
  const placed = mk(); placed.fitsItself = () => true; const a5 = placed.buildArgs('moe');
  check('at load the calibrated placement replaces the fit, and the logbook says so', !a5.includes('--fit') && a5.join(' ').includes('--n-cpu-moe 3 -ngl 999') && placed.said.some((t) => /3 layers' experts in RAM, as calibrated/.test(t)), a5.join(' '));
  saveProfile({ dataDir: d }, { v: 1, pc, brains: { moe: { cap: 512, keepBob: true, ubCap: 128 } } });
  const small = mk(); const a6 = small.buildArgs('moe');
  check('at load a calibrated smaller step replaces the 512 one, and the logbook says why', a6.join(' ').includes('-b 512 -ub 128') && a6.filter((x) => x === '-ub').length === 1 && small.condChat === 128 && small.said.some((t) => /reading step 128, because at 512/.test(t)), a6.join(' '));
  saveProfile({ dataDir: d }, { v: 1, pc, brains: { moe: { cap: 4096, keepBob: false, fillSpareMiB: 1068 } } });
  const spared = mk(); spared.buildArgs('moe');
  check('at load the copy cache leaves the room calibrating found, and the logbook says so', spared.tuneEnv?.LLAMA_MOE_CACHE_FILL === '1' && spared.tuneEnv?.LLAMA_MOE_CACHE_FILL_SPARE_MIB === '1068' && spared.said.some((t) => /copy cache leaves 1068 MiB/.test(t)), JSON.stringify(spared.tuneEnv));
  saveProfile({ dataDir: d }, { v: 1, pc: { ...pc, be: 45 }, brains: { moe: { cap: 2048, keepBob: true } } });
  const stale = mk(); const a3 = stale.buildArgs('moe');
  check('a profile from another engine build isn\'t used, and the logbook says to calibrate again', a3.includes('--moe-cache-mib') && stale.said.some((t) => /isn't used: it was made with Brain Engine 45.*Calibrate again/.test(t)));
  fs.rmSync(d, { recursive: true, force: true });
}


// ---------- throttle reasons (Nov 26, the owner: logged with every run, and GUPPI adjusts for them) ----------
{
  const t = parseThrottle('0x0000000000000024\r\n');
  check('throttle reasons: the driver\'s bit mask in plain names', t.mask === 0x24 && t.ids.join() === 'power-cap,sw-thermal' && t.hot === true && t.hard === false);
  check('the power cap alone or an idle card isn\'t heat; the hardware brakes are hard', parseThrottle('0x4').hot === false && parseThrottle('0x1').hot === false && parseThrottle('0x40').hard && parseThrottle('0x80').hard && parseThrottle('0x8').hard);
  check('nothing or [N/A] read is null', parseThrottle('') === null && parseThrottle('[N/A]') === null && parseThrottle(null) === null);
  const asked = [];
  const r = await readThrottle(async (args) => { asked.push(args[0]); return args[0].includes('event') ? '[N/A]' : '0x20'; });
  check('the newer field name first, the older one on older drivers', r.ids.join() === 'sw-thermal' && asked.join() === '--query-gpu=clocks_event_reasons.active,--query-gpu=clocks_throttle_reasons.active');
  let st = heatStep(null, parseThrottle('0x20'), 1000);
  check('hot as soon as a heat reason shows, with why', st.hot && st.since === 1000 && /driver thermal slowdown/.test(st.why));
  st = heatStep(st, parseThrottle('0x4'), 2000);
  check('a clear reading doesn\'t end it at once', st.hot && st.clearSince === 2000);
  check('an unknown reading changes nothing', heatStep(st, null, 99999).hot === true);
  check('heat again restarts the clear clock', heatStep(st, parseThrottle('0x40'), 3000).clearSince === 0);
  check('clear for a minute: carries on as before', heatStep(st, parseThrottle('0x0'), 2000 + CLEAR_MS).hot === false);
  check('calibrating: the driver slowing the card is logged, not a stop (only 90 C stops a try)', tripWhy({ throttle: parseThrottle('0x40') }) === '' && tripWhy({ throttle: parseThrottle('0x24') }) === '' && /^heat/.test(tripWhy({ tempC: 90, throttle: parseThrottle('0x40') })));
}
{
  const lab = mkLab({ speeds: fast, throttle: (cur) => (cur === '4096:true' ? '0x24' : cur === '6144:true' ? '0x44' : '0x4') });
  await startGuppiCalibrate(lab, { model: 'slowed', osKey: 'windows' }); await wait(lab);
  const b = readProfile(lab.cfg).brains.slowed;
  check('each try logs the driver\'s throttle reasons beside temperature and clocks', b.rows.find((x) => x.id === 'g4096').throttle.join() === 'power-cap,sw-thermal' && b.rows.find((x) => x.id === 'bob').throttle.join() === 'power-cap' && Array.isArray(readProfile(lab.cfg).pc.idleThrottle));
  check('a hardware thermal slowdown (the laptop at 67 C) is logged with the try and it carries on', !b.rows.find((x) => x.id === 'g6144').trip && b.rows.find((x) => x.id === 'g6144').throttle.includes('hw-thermal') && b.cap === 6144);
  const html = guppiCalHtml(guppiCalView(lab.cfg, lab, readProfile(lab.cfg).pc), { models: ['slowed'], pick: 'slowed' });
  check('Settings shows when the driver slowed the card (not for the normal power cap)', /the driver slowed the card \(sw-thermal\)/.test(html) && !/slowed the card \(power-cap\)/.test(html));
}
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-guppi-heat-'));
  const e = new LlamaCpp({ agentDir: d, dataDir: d, llamacpp: { models: { moe } } }); clearInterval(e.idleTimer); e.beNo = () => 46;
  const said = []; e.log = (_k, t) => said.push(t);
  let reading = '0x24'; e.throttleRead = async () => parseThrottle(reading);
  const switched = []; e.condSwitch = async (_m, step) => { switched.push(step); e.condStep = step; return true; };
  Object.assign(e, { condChat: 2048, condStep: 4096, condMax: 4096, condCacheBase: 4096, current: 'moe', slotDir: d, child: { exitCode: null }, active: 1, condHeld: 0 });
  const msgs = [{ role: 'user', content: 'x'.repeat(60000) }];
  await e.conduct({ model: 'moe', messages: msgs, tools: [], task: 'chat' });
  check('GUPPI live: the card slowed for heat, so he steps back to the chat step and says why', switched.join() === '2048' && said.some((t) => /GUPPI: the card is slowed \(driver thermal slowdown\), so he backs off to the chat step 2048/.test(t)), said.join(' | '));
  switched.length = 0; e.heatAt = 0;
  await e.conduct({ model: 'moe', messages: msgs, tools: [], task: 'chat' });
  check('while it stays slowed he takes no bigger step for a long read', switched.length === 0);
  reading = '0x4'; e.heatAt = 0; await e.guppiHot('moe');
  e.heatAt = 0; e.heat.clearSince = Date.now() - CLEAR_MS - 1; await e.guppiHot('moe');
  check('clear for a minute: he carries on as before, and says so', e.heat.hot === false && said.some((t) => /clear of heat and power limits for a minute/.test(t)));
  check('he reads the card at most every 10 s', await (async () => { let n = 0; e.throttleRead = async () => { n++; return null; }; e.heatAt = 0; await e.guppiHot('moe'); await e.guppiHot('moe'); return n === 1; })());
  fs.rmSync(d, { recursive: true, force: true });
}

// ---------- measurements we already have (Nov 27, the owner: "didn't we do that already?") ----------
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-guppi-old-'));
  const cfg = { dataDir: d };
  fs.mkdirSync(path.join(d, 'lab', 'calibrate'), { recursive: true });
  const rows = [{ id: 'read-normal', reading: 'normal', tps: 87.7, readTps: 1232 }, { id: 'read-faster-hot', reading: 'faster', cache: true, tps: 109.2, readTps: 2290 }, { id: 'read-fastest-hot', reading: 'fastest', cache: true, tps: 102, readTps: 3276 }, { id: 'read-normal-hot', reading: 'normal', cache: true, failed: 'x' }, { id: 'turbo', turbo: true, tps: 120 }];
  fs.writeFileSync(path.join(d, 'lab', 'calibrate', 'qwen3-6-35b.json'), JSON.stringify([{ model: 'Qwen3.6 35B', speedRows: rows }]));
  const c = calibrateSpeeds(cfg, 'Qwen3.6 35B');
  check('the Brains page\'s Calibrate rows with the copy cache become GUPPI\'s starting speeds, marked old', JSON.stringify(c.read) === JSON.stringify({ 2048: 2290, 4096: 3276 }) && c.write[2048] === 109.2 && c.old.write.join() === '2048,4096' && calibrateSpeeds(cfg, 'Other') === null && calibrateSpeeds({}, 'x') === null);
  const e = new LlamaCpp({ agentDir: d, dataDir: d, llamacpp: { models: {} } }); clearInterval(e.idleTimer); e.beNo = () => 46;
  const said = []; e.log = (_k, t) => said.push(t);
  check('GUPPI starts from them for a brain he has no speeds for, and says so once', e.condSpeedsFor('Qwen3.6 35B').write[4096] === 102 && said.filter((t) => /starts from the Brains page's Calibrate numbers/.test(t)).length === 1 && (e.condSpeedsFor('Qwen3.6 35B'), said.length === 1));
  fs.mkdirSync(path.join(d, 'conductor'), { recursive: true });
  fs.writeFileSync(speedsFile(cfg), JSON.stringify({ be: 46, speeds: { m: { read: { 2048: 1, 4096: 2 }, write: { 2048: 1, 4096: 2 }, old: { read: [2048, 4096], write: [2048, 4096] } } } }));
  seedSpeeds(cfg, 'm', { read: { 4096: 3000 }, write: { 4096: 80 } }, 46);
  const m = JSON.parse(fs.readFileSync(speedsFile(cfg), 'utf8')).speeds.m;
  check('a calibrated step is no longer old; the rest stay old', m.old.read.join() === '2048' && m.old.write.join() === '2048' && m.read[4096] === 3000);
  fs.rmSync(d, { recursive: true, force: true });
}
// ---------- wiring, Help ----------
{
  const srv = read('src/server.js'), help = read('public/help-content.js'), eng = read('public/cellar-engines.js'), cel = read('public/cellar.js');
  check('the routes: GET the view, POST start, stop and forget, from this computer only', /p === '\/api\/guppi-cal'\)/.test(srv) && /\/api\/guppi-cal\/start/.test(srv) && /\/api\/guppi-cal\/stop/.test(srv) && /\/api\/guppi-cal\/forget/.test(srv) && /GUPPI can only be calibrated on this computer itself/.test(srv));
  check('the box sits under Let the Conductor drive and is mounted', /guppi-cal-box/.test(eng) && /mountGuppiCal\(dlg\.querySelector\('\.guppi-cal-box'\)\)/.test(cel));
  check('Help: the setting, an FAQ and a glossary entry, with where it doesn\'t run', /set\('GUPPI calibrates this PC'/.test(help) && /id: 'faq-guppi-calibrate'/.test(help) && /<dt>GUPPI calibrates this PC<\/dt>/.test(help) && /not on a Mac or my Android app/.test(help));
  check('nothing runs until pressed: no timer or start-up hook calls it', !/startGuppiCalibrate/.test(read('src/llamacpp.js')) && (srv.match(/startGuppiCalibrate\(/g) || []).length === 1);
}

{ // Dec 6: Qwen 4's tries load as GUPPI now loads it: memory-mapped, a fixed cache for the chat size, no fill, the step capped
  const q = tryArgs({ step: 4096, cache: true }, { arch: 'qwen4exp', ctx: 1048576, cardGB: 16 });
  check('Qwen 4 at 1M: step 512, a 2000 MiB cache, memory-mapped, no fill, its phrase table read from the drive', q.extra.join(' ') === '-b 512 -ub 512 --moe-cache-mib 2000 --load-mode mmap' && q.env?.LLAMA_TABLE_DIRECT === '1' && !('LLAMA_MOE_CACHE_FILL' in q.env), q.extra.join(' '));
  check('the layers kept on the card come from the engine log, so a try that lost some is not a winner', layersKept('load_tensors: offloaded 30/42 layers to GPU').kept === 30 && layersKept('offloaded 42/42 layers').total === 42 && layersKept('fit kept for later contexts: 41 layers on the card', 42).kept === 41 && layersKept('nothing') === null);
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

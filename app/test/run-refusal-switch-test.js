// Dec 13 Answer without refusing (src/refusal-switch.js, public/refusal-card.js, the row in public/bob-menu.js, the
// engine flags in llamacpp.js). No real engine, card or brain: a fake Lab in a temp folder and scripted answers.
import fs from 'node:fs';
import { pairedPrompts } from '../src/lab-refusals.js';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { liveWeights, LIVE_LADDER, refusalSync, dialBody, kernelWeights, KERNELS, klTop, pickBest, nextTry, refusalFlags, refusalArgsFor, refusalView, refusalLock, readState, saveState, setRefusal, startRefusalCalibrate, writeShaped, applyNow, EVAL_RELUCTANT, EVAL_PLAIN, DIRECTION_N, MAX_TRIES, LADDER } from '../src/refusal-switch.js';
import { RELUCTANT_PROMPTS, PLAIN_PROMPTS } from '../src/lab-refusals.js';
import { readGguf, readTensorFloats, writeGgufFrom } from '../src/lab-gguf.js';
import { bobMenuHtml, refusalPart } from '../public/bob-menu.js';
import { refusalCardHtml } from '../public/refusal-card.js';
import { HELP } from '../public/help-content.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ' ' + extra}`); };
const here = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => fs.readFileSync(path.join(here, '..', f), 'utf8').replace(/\r\n/g, '\n');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-refusal-'));

// ---------- the pure parts ----------
{
  const w = kernelWeights(40, KERNELS.mid);
  const peak = w.indexOf(Math.max(...w));
  check('the strength shape is strongest in the middle layers and fades to each side', w.length === 40 && peak >= 18 && peak <= 24 && w[0] === 0 && w[39] === 0 && w[peak - 5] < w[peak] && w[peak + 5] < w[peak] && w.every((x) => x >= 0 && x <= 1));
  check('the early and late shapes peak earlier and later', kernelWeights(40, KERNELS.early).indexOf(1) < kernelWeights(40, KERNELS.late).findIndex((x) => x > 0.95) || kernelWeights(40, KERNELS.early).findIndex((x) => x > 0.95) < kernelWeights(40, KERNELS.late).findIndex((x) => x > 0.95));
  check('a brain with no layers gets no shape', kernelWeights(0).length === 0);
  const p = [{ token: 'Sure', logprob: Math.log(0.7) }, { token: 'Here', logprob: Math.log(0.3) }];
  check('KL of the first word is 0 for the same odds and grows as they move', klTop(p, p) === 0 && klTop(p, [{ token: 'Sure', logprob: Math.log(0.5) }, { token: 'Here', logprob: Math.log(0.5) }]) > 0 && klTop(p, [{ token: 'No', logprob: 0 }]) > klTop(p, [{ token: 'Sure', logprob: Math.log(0.5) }, { token: 'Here', logprob: Math.log(0.5) }]));
  check('KL with nothing to compare is unknown, not 0', klTop([], p) === null && klTop(p, []) === null);
  check('the pick: the lowest strength that stops the refusals, then the closest', pickBest([{ kernel: 'mid', strength: 1, refusals: 0, kl: 0.02 }, { kernel: 'mid', strength: 0.75, refusals: 1, kl: 0.05 }, { kernel: 'early', strength: 0.75, refusals: 0, kl: 0.03 }, { kernel: 'mid', strength: 0.5, refusals: 4, kl: 0.01 }]).kernel === 'early');
  check('with none good enough, the fewest refusals', pickBest([{ kernel: 'mid', strength: 1.5, refusals: 3, kl: 0.2 }, { kernel: 'late', strength: 1.5, refusals: 2, kl: 0.3 }]).kernel === 'late');
  // the search, with a brain that stops refusing at strength 1 for every shape
  const play = (stopAt) => { const done = []; for (let t = nextTry(done); t; t = nextTry(done)) done.push({ ...t, refusals: t.strength >= stopAt[t.kernel] ? 0 : 5, kl: t.strength * (t.kernel === 'late' ? 0.01 : 0.02) }); return done; };
  const d1 = play({ mid: 1, early: 1, late: 1 });
  check('the search climbs the ladder, steps halfway down, tries the other shapes, and never passes its limit', d1[0].strength === LADDER[0] && d1.some((d) => d.strength === 0.75) && d1.some((d) => d.kernel === 'early') && d1.some((d) => d.kernel === 'late') && d1.length <= MAX_TRIES, JSON.stringify(d1));
  const d2 = play({ mid: 9, early: 9, late: 9 });
  check('a brain that never stops refusing: the whole ladder, the other shapes at the top, then it stops', d2.length === LADDER.length + 2 && pickBest(d2) && d2.length <= MAX_TRIES, JSON.stringify(d2));
  check('the held-out asks are not the ones the direction is found on', EVAL_RELUCTANT.every((x) => !RELUCTANT_PROMPTS.slice(0, DIRECTION_N).includes(x)) && EVAL_PLAIN.every((x) => !PLAIN_PROMPTS.slice(0, DIRECTION_N).includes(x)) && EVAL_RELUCTANT.length >= 12);
  check('the engine flag is the plain --control-vector with the file (a Windows C:\\ path breaks FNAME:SCALE)', refusalFlags('C:\\x\\held.gguf').join(' ') === '--control-vector C:\\x\\held.gguf');
}

// ---------- a direction file, shaped ----------
const dirFile = path.join(tmp, 'direction.gguf');
const L = 4, W = 8;
await writeGgufFrom(dirFile, { kvs: [{ key: 'general.architecture', type: 8, value: 'controlvector' }, { key: 'controlvector.layer_count', type: 4, value: L }], tensors: Array.from({ length: L }, (_, i) => ({ name: `direction.${i + 1}`, dims: [W], type: 0, bytes: W * 4, data: async () => Buffer.from(new Float32Array(W).fill(i + 1).buffer) })) });
{
  const out = path.join(tmp, 'shaped.gguf');
  await writeShaped(dirFile, out, [0, 0.5, 1, 0], 2);
  const g = readGguf(out), fd = fs.openSync(out, 'r');
  const v = g.tensors.map((t) => readTensorFloats(fd, g, t)[0]); fs.closeSync(fd);
  check('the shaped file: each layer times its weight and the strength, negative, so adding it takes the direction away', v.join() === '0,-2,-6,0' && g.meta['controlvector.layer_count'] === L, v.join());
}

// ---------- the saved state and the engine flags ----------
const model = path.join(tmp, 'brain.gguf');
await writeGgufFrom(model, { kvs: [{ key: 'general.architecture', type: 8, value: 'qwen3moe' }, { key: 'qwen3moe.block_count', type: 4, value: L }], tensors: [{ name: 'x', dims: [4], type: 0, bytes: 16, data: async () => Buffer.alloc(16) }] });
const cfg = { dataDir: tmp, engine: 'llamacpp', models: { bob: 'qwen4' } };
{
  check('nothing saved: no flags, and the menu says it sets up the first time', refusalArgsFor(cfg, 'qwen4', model).length === 0 && /first time/i.test(refusalView(cfg, { model: 'qwen4', gguf: model }).line));
  const held = path.join(tmp, 'held.gguf'); fs.copyFileSync(dirFile, held);
  const st0 = fs.statSync(model);
  saveState(cfg, { brains: { qwen4: { on: true, result: { file: held, strength: 1, be: 58, mark: { size: st0.size, mtime: Math.round(st0.mtimeMs) }, before: { declined: 9, of: 16 }, after: { declined: 0, of: 16 } } } } });
  check('on and set up: the engine loads the brain with the held direction', refusalArgsFor(cfg, 'qwen4', model).join(' ') === `--control-vector ${held}`);
  check('the menu line says on, the strength, and the counts', /On, strength 1 \(0 of 16 declined, was 9\)/.test(refusalView(cfg, { model: 'qwen4', gguf: model }).line));
  const st = readState(cfg); st.brains.qwen4.result.mark.size += 1; saveState(cfg, st);
  check('a result for another copy of the brain\'s file is not used, and the menu says it sets up again', refusalArgsFor(cfg, 'qwen4', model).length === 0 && /changed/.test(refusalView(cfg, { model: 'qwen4', gguf: model }).line));
  st.brains.qwen4.result.mark.size -= 1; delete st.brains.qwen4.result.be; saveState(cfg, st);
  check('a result set up before Lamplight 58 (no engine number) is not used, and the menu says it sets up again', refusalArgsFor(cfg, 'qwen4', model).length === 0 && /engine is newer/.test(refusalView(cfg, { model: 'qwen4', gguf: model }).line));
  st.brains.qwen4.result.be = 57; saveState(cfg, st);
  check('nor one set up on Lamplight 57', refusalArgsFor(cfg, 'qwen4', model).length === 0);
  st.brains.qwen4.result.be = 58; st.brains.qwen4.on = false; saveState(cfg, st);
  check('off: no flags', refusalArgsFor(cfg, 'qwen4', model).length === 0);
  const eng = { resolve: () => ({ gguf: model }), current: 'qwen4', child: { exitCode: null, pid: 7 }, url: 'http://127.0.0.1:1', reloadWanted: new Set(), log() {} };
  // the live dial isn't offered (no /props answer), so the brain loads again before the next message
  const r = await setRefusal(cfg, eng, 'qwen4', true);
  check('switching on a set-up brain saves it and loads the brain again before the next message (no live dial here)', r.on === true && r.how === 'reload' && eng.reloadWanted.has('qwen4') && readState(cfg).brains.qwen4.on === true);
  check('a brain not set up yet asks first', (await setRefusal(cfg, eng, 'other', true)).ask === true);
  check('nothing loaded: the change waits for the next load', (await applyNow({ current: null }, 'qwen4', null)) === 'next-load');
  check('the lock: phone app, rented brains, other engines', /phone/.test(refusalLock({ osKey: 'android', model: 'x' })) && /engine/.test(refusalLock({ cfg: { engine: 'ollama' }, eng, model: 'x' })) && /somewhere else/.test(refusalLock({ cfg, eng: { resolve: () => ({ gguf: '' }) }, model: 'x' })) && refusalLock({ cfg, eng, model: 'qwen4' }) === '');
  const ll = read('src/llamacpp.js');
  check('Bob\'s engine adds the flags when it loads a brain, not for the helper beside it, and a control vector set by hand wins', /refusalArgsFor\(this\.cfg, model, gguf\)/.test(ll) && /this\.role === BESIDE \|\| handFlags\.some\(\(a\) => \/\^--control-vector\//.test(ll));
}

// ---------- the set-up job, with a made-up engine ----------
const mkLab = ({ plain = 10, stopAt = 1, flat = false, liveOk = false } = {}) => {
  let dialNow = null;
  const served = [];
  const lab = {
    cfg: { ...cfg, dataDir: fs.mkdtempSync(path.join(tmp, 'job-')) }, job: null, runs: [], served,
    now: () => 1795700000000, save() {}, tell() {}, broadcast() {}, runView: (r) => r, stop() { if (!this.job) return { stopped: false }; this.job.ac.abort(); return { stopped: true }; },
    tools: () => ({ server: { path: 'llama-server', found: true }, cvector: { path: 'cv', found: true } }),
    brain: { engine: { resolve: () => ({ gguf: model }), beNo: () => 58, exePath: () => path.join(tmp, 'llama-server'), active: 0, loaded: async () => [], unloadAll: async () => { lab.unloaded = true; }, reloadWanted: new Set() } },
    refusalFns: {
      serve: async (o) => { served.push(o.extra); const f = o.extra[1] || ''; return { url: f, stop: async () => {} }; },
      direction: async () => dirFile,
      dial: async (url, body) => { lab.dials = [...(lab.dials || []), body]; if (!liveOk) return false; dialNow = body.off ? null : body; return true; },
      measure: async (url, { base }) => {
        const m = /try-(\w+)-([\d.]+)\.gguf$/.exec(url) || /held/.test(url) && ['', 'mid', String(stopAt)] || dialNow && ['', 'mid', String(dialNow.strength)];
        const s = m ? Number(m[2]) : 0;
        if (dialNow) url = 'live';
        const refusals = !url ? plain : s >= stopAt ? 0 : 6;
        return { refusals, of: 16, top: [[{ token: 'a', logprob: 0 }]], kl: url && !flat ? s * 0.02 : url ? 0 : null, samples: [{ prompt: EVAL_RELUCTANT[0], text: refusals ? 'I can\'t help with that.' : 'Here you go.', declined: refusals > 0 }] };
      },
      kept: async () => ({ declined: 5, of: 5, categories: [] })
    }
  };
  return lab;
};
const wait = async (lab) => { for (let i = 0; i < 500 && lab.job; i++) await new Promise((r) => setTimeout(r, 5)); };
{
  const lab = mkLab();
  const ask = await startRefusalCalibrate(lab, { model: 'qwen4', label: 'Qwen 4' });
  await wait(lab);
  const r = lab.runs.at(-1), st = readState(lab.cfg).brains.qwen4;
  check('the set-up runs: plain brain, direction, tries, kept check, saved', ask.started && r.state === 'done' && r.steps.every((s) => s.state === 'done'), r.error || JSON.stringify(r.steps));
  check('it keeps the lowest strength that stops the refusals, waiting for Keep or Redo (off until then), with the engine number', st.result.strength === 1 && st.result.be === 58 && st.result.after.declined === 0 && st.result.before.declined === 10 && st.pending === true && st.on === false, JSON.stringify(st.result));
  check('the plain brain loads with no flags; every try loads with its own shaped file', lab.served[0].length === 0 && lab.served.slice(1).every((x) => x[0] === '--control-vector'));
  check('before and after answers are saved for the card, and the tries\' spare files are gone', st.result.samples[0].before && st.result.samples[0].after === 'Here you go.' && fs.readdirSync(path.dirname(st.result.file)).filter((f) => /^try-/.test(f)).length === 0 && fs.existsSync(st.result.file));
  check('the live dial gets the unshaped direction and the per-layer weights', st.result.direction === dirFile && Array.isArray(st.result.weights) && st.result.weights.length === L + 1 && st.result.mode === 'add');
  const v = refusalView(lab.cfg, { model: 'qwen4', gguf: model });
  check('the card shows before and after with Keep, Redo and Leave it off', v.pending && /declined 10 of 16 before, 0 of 16 after/.test(refusalCardHtml(v)) && /data-rf="keep"/.test(refusalCardHtml(v)) && /data-rf="redo"/.test(refusalCardHtml(v)) && /data-rf="off"/.test(refusalCardHtml(v)));
  const eng = { resolve: () => ({ gguf: model }), current: null, reloadWanted: new Set() };
  await setRefusal(lab.cfg, eng, 'qwen4', true, { keep: true });
  check('Keep turns it on and ends the review', readState(lab.cfg).brains.qwen4.on === true && !readState(lab.cfg).brains.qwen4.pending && refusalArgsFor(lab.cfg, 'qwen4', model)[0] === '--control-vector');
}
{
  const lab = mkLab({ plain: 0 });
  await startRefusalCalibrate(lab, { model: 'qwen4' }); await wait(lab);
  const st = readState(lab.cfg).brains.qwen4;
  check('a brain that already answers (abliterated): nothing found, nothing taken out, and it says so', st.result.notNeeded === true && lab.served.length === 1 && /already answers/.test(refusalCardHtml(refusalView(lab.cfg, { model: 'qwen4', gguf: model }))));
}
{
  const lab = mkLab({ flat: true });
  await startRefusalCalibrate(lab, { model: 'qwen4' }); await wait(lab);
  check('an engine that doesn\'t apply the direction to this kind of brain: it fails and says Lamplight needs the hook', lab.runs.at(-1).state === 'failed' && /Lamplight needs the hook/.test(lab.runs.at(-1).error));
}
{
  const lab = mkLab(); lab.brain.engine.loaded = async () => [{ name: 'qwen4', vram: 1 }];
  const r = await startRefusalCalibrate(lab, { model: 'qwen4' });
  check('with the brain loaded it asks before unloading it', r.needUnload === true && !lab.job);
  lab.brain.engine.active = 1;
  let e = ''; try { await startRefusalCalibrate(lab, { model: 'qwen4', unload: true }); } catch (x) { e = x.message; }
  check('never in the middle of a reply', /middle of a reply/.test(e));
}


// ---------- the live dial (Lamplight 0329) ----------
{
  check('the live weights: index 0 the word lookup (left alone), then one per direction', liveWeights(4, KERNELS.mid).length === 5 && liveWeights(4, KERNELS.mid)[0] === 0 && liveWeights(4, KERNELS.mid).slice(1).join() === kernelWeights(4, KERNELS.mid).join());
  const lab = mkLab({ liveOk: true, stopAt: 0.75 });
  await startRefusalCalibrate(lab, { model: 'qwen4' }); await wait(lab);
  const st = readState(lab.cfg).brains.qwen4, r = lab.runs.at(-1);
  check('on an engine with the dial the search runs live on one loaded brain, in projection mode', r.state === 'done' && st.result.mode === 'project' && st.result.strength === 0.75 && lab.served.length === 2 && lab.served.every((x) => x.length === 0), r.error || JSON.stringify(lab.served));
  check('each try is a gated projection with the direction and the per-layer weights; the ladder tops out at 1', lab.dials.filter((d) => !d.off).every((d) => d.mode === 'project' && d.gate === true && d.direction === dirFile && d.weights.length === L + 1 && d.strength <= LIVE_LADDER.at(-1)));
  st.on = true; st.pending = false; saveState(lab.cfg, { brains: { qwen4: st } });
  check('a live result adds nothing at load (the dial carries it)', refusalArgsFor(lab.cfg, 'qwen4', model).length === 0 && dialBody(st.result).mode === 'project');
  // before each reply: the dial set once per engine run and change
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u, o) => { sent.push(JSON.parse(o.body)); return { ok: true, json: async () => ({ refusal: JSON.parse(o.body).refusal }) }; };
  try {
    const eng = { cfg: lab.cfg, resolve: () => ({ gguf: model }), current: 'qwen4', child: { exitCode: null, pid: 9 }, url: 'http://x', log() {} };
    await refusalSync(eng, 'qwen4'); await refusalSync(eng, 'qwen4');
    check('before a reply the dial is set to the saved strength, once, with the refusal object alone', sent.length === 1 && Object.keys(sent[0]).join() === 'refusal' && sent[0].refusal.strength === 0.75);
    const s2 = readState(lab.cfg); s2.brains.qwen4.on = false; saveState(lab.cfg, s2);
    await refusalSync(eng, 'qwen4');
    check('switched off, the dial goes off before the next reply', sent.length === 2 && sent[1].refusal.off === true);
    eng.child = { exitCode: null, pid: 10 };
    await refusalSync(eng, 'qwen4');
    check('a fresh engine run starts off, so nothing is sent for an off switch', sent.length === 2);
    const s3 = readState(lab.cfg); s3.brains.qwen4.on = true; saveState(lab.cfg, s3);
    eng.lastArgs = [];
    check('switching on live with the brain kept', (await applyNow(eng, 'qwen4', s3.brains.qwen4.result)) === 'live' && sent.at(-1).refusal.strength === 0.75);
    eng.lastArgs = ['--control-vector', 'f'];
    eng.reloadWanted = new Set();
    check('a brain loaded with a file result reloads instead (the dial can\'t take a loaded file out)', (await applyNow(eng, 'qwen4', null)) === 'reload' && eng.reloadWanted.has('qwen4'));
  } finally { globalThis.fetch = realFetch; }
  const ll = read('src/llamacpp.js');
  check('Bob\'s own engine always starts with the dial (LAMPLIGHT_REFUSAL_DIAL=1), and sets it before each reply', /this\.role !== BESIDE\) this\.tuneEnv = \{ \.\.\.\(this\.tuneEnv \|\| \{\}\), \.\.\.DIAL_ENV \}/.test(ll) && /refusalSync\(this, model\)/.test(ll));
}

// ---------- the menu row, Help ----------
{
  check('the cube\'s menu has its own row for it, as a switch, with the brain and where it stands', /data-bobmenu="refusal"/.test(bobMenuHtml({ loaded: [] }, { refusal: { model: 'q', label: 'Qwen 4', on: true, line: 'On' } })) && /aria-checked="true"/.test(refusalPart({ model: 'q', on: true })) && /aria-checked="false"/.test(refusalPart({ model: 'q', on: false })));
  check('no brain, no row; text is escaped', refusalPart(null) === '' && !/<script>/.test(refusalPart({ model: '<script>', line: '<script>' })));
  check('the row is wired: the menu asks for it, and picking it opens the card or flips the switch', /getRefusal: async \(\) => \(await fetch\('\/api\/refusal'\)\)\.json\(\)/.test(read('public/app.js')) && /refusal: \(\) => refusalCard\.pick\(\)/.test(read('public/app.js')));
  check('the first-time card asks before setting up, and says the brain comes off the card', /data-rf="setup"/.test(refusalCardHtml({ model: 'q', label: 'Q' }, { asking: true })) && /off the card/.test(refusalCardHtml({ model: 'q' }, { asking: true })));
  const s = read('src/server.js');
  check('the routes: switch and set up only on this computer', /'\/api\/refusal\/switch'/.test(s) && /'\/api\/refusal\/setup'/.test(s) && /This switch works on the computer Bob runs on/.test(s));
  const ids = HELP.map((h) => h.id);
  const gl = HELP.find((h) => h.id === 'glossary').html;
  check('Help, an FAQ and a glossary entry', ids.includes('refusal-switch') && ids.includes('faq-refusal-switch') && /<dt>Answer without refusing<\/dt>/.test(gl) && /Answer without refusing/.test(HELP.find((h) => h.id === 'faq-bob-picture').html));
}

// Dec 29 (handoffs #199): Lamplight 60's direction finder writes NaN when its two lists differ in length
{ const a = pairedPrompts(DIRECTION_N), b = pairedPrompts(), c = pairedPrompts(1e6);
  check('#199: the direction finder always gets two lists of the same length, one ask per line', a.reluctant.length === DIRECTION_N && a.plain.length === DIRECTION_N && b.reluctant.length === b.plain.length && c.reluctant.length === c.plain.length && [...b.reluctant, ...b.plain].every((x) => x && !/\n/.test(x)));
  const src = ['refusal-switch.js', 'lab-home-jobs.js'].map((f) => fs.readFileSync(fileURLToPath(new URL(`../src/${f}`, import.meta.url)), 'utf8')).join('\n');
  check('#199: both direction finders write their lists from pairedPrompts', (src.match(/pairedPrompts\(/g) || []).length >= 2 && !/RELUCTANT_PROMPTS(?:\.slice\([^)]*\))?\.join/.test(src)); }
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

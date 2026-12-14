// Dec 8 2026: "Fit a big brain" (handoffs issue 33): src/moe-dequant.js, src/moe-heal.js, src/moe-fit.js,
// src/moe-fit-worker.js, src/moe-fit-build.js, public/lab-moefit.js and the adapter slot (public/brains.js).
// Packed weights read back the same as llama.cpp's own Python reader (fixed bytes, numbers from gguf-py); the heal
// fixes a stand-in that can be fixed and leaves one that can't; the adapter file has llama.cpp's LoRA shapes; the plan
// puts experts on the card, card and RAM, or the SSD; a whole job with a fake engine runs every test, Stop and Resume
// carry on from the step that was going, a stalled answer stops the job; the queue file has what the npc queue needs.
// No network, no card, no real engine or brain.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { dequant, bytesFor, KINDS } from '../src/moe-dequant.js';
import { writeGgufFrom, encodeFloats, GGUF_TYPES as T, readGguf } from '../src/lab-gguf.js';
import { parsePairs, healPlan, runHeal, writeAdapter, loadPart, lowRank, ridgeSolve, healLayer, openBrain, hidden, openCapture } from '../src/moe-heal.js';
import { fitPlan, GiB, sameWords, looping, engineTotals, armSummary, passes, FIT_PROMPTS, brainParts, adapterArgs, setAdapter, adaptersDir, adaptersFor, adapterName, streamOn, setStream, streamEnv, rerouteEnv } from '../src/moe-fit.js';
import { runJob, armArgs, armEnv, report, reportMd, ask, captureArgs, promptLine } from '../src/moe-fit-worker.js';
import { check, start, stop, resume, jobView, jobsDir, queueEntry, moefitRoute, brainSize, FILES, tick, actDumpBeside } from '../src/moe-fit-build.js';
import { setQueueDir } from '../src/knowledge-build.js';
import { createMoefit } from '../public/lab-moefit.js';
import { healHtml } from '../public/brains.js';

let pass = 0, fail = 0;
const ok = (name, cond, more = '') => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${more ? ` ${more}` : ''}`); } };
const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-moefit-'));
const read = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const quiet = () => {};

// ---- packed weights, against llama.cpp's own reader (gguf-py quants.dequantize on the same bytes) ----
const ref = JSON.parse(read(path.join(here, 'fixtures', 'moe-dequant-ref.json')));
for (const [name, f] of Object.entries(ref)) {
  const y = dequant(Buffer.from(f.hex, 'hex'), f.type, f.n);
  let s = 0; for (const v of y) s += v;
  const bad = f.pick.filter(([i, v]) => Math.abs(y[i] - v) > 1e-4 * Math.max(1, Math.abs(v)));
  ok(`${name} reads back as llama.cpp reads it`, !bad.length && Math.abs(s - f.sum) < 1e-3 * Math.max(1, Math.abs(f.sum)), JSON.stringify(bad.slice(0, 2)));
}
ok('IQ4_XS and Q4_K_M\'s kinds are all there', [23, 12, 13, 14, 11].every((t) => KINDS[t]));
let threw = ''; try { bytesFor(99, 256); } catch (e) { threw = e.message; }
ok('a kind it can\'t read is refused out loud', /can't read weights stored as type 99/.test(threw));
ok('F32, F16 and BF16 read back', dequant(encodeFloats(new Float32Array([1.5, -2]), 0), 0, 2)[1] === -2 && dequant(encodeFloats(new Float32Array([1.5, -2]), 1), 1, 2)[0] === 1.5 && dequant(encodeFloats(new Float32Array([1.5, -2]), 30), 30, 2)[1] === -2);

// ---- the small maths ----
{
  const M = new Float32Array(6 * 4); for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) M[i * 4 + j] = (i + 1) * (j % 2 ? 2 : -1) + (i === j ? 0 : 0); // rank 1
  const { A, B } = lowRank(M, 6, 4, 1);
  let err = 0; for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) err += (M[i * 4 + j] - B[i] * A[j]) ** 2;
  ok('a rank-1 matrix comes back whole at rank 1', err < 1e-6, String(err));
  const X = ridgeSolve(new Float32Array([4, 1, 1, 3]), new Float32Array([1, 2]), 2, 1, 0);
  ok('the ridge solve solves', Math.abs(4 * X[0] + X[1] - 1) < 1e-9 && Math.abs(X[0] + 3 * X[1] - 2) < 1e-9);
}

// ---- the engine's stand-in log, and which stand-ins get healed ----
const log5 = 'llama_moe_cache: stand-ins: word 3 layer 0: 2 (2->0 3->1)\n'.repeat(10) + 'llama_moe_cache: stand-ins: word 4 layer 0: 1 (3->0)\nllama_moe_cache: stand-ins: word 5 layer 1: 1 (5->-1)\nnoise\n';
const pairs = parsePairs(log5);
ok('the per-word log becomes who stood in for whom, per layer; drops (-1) are left out', pairs.layers['0']['2>0'] === 10 && pairs.layers['0']['3>1'] === 10 && pairs.layers['0']['3>0'] === 1 && !pairs.layers['1'] && pairs.lines === 12, JSON.stringify(pairs));
const half = parsePairs('stand-ins: word 1 layer 0: 1 (2->0)\nstand-ins: word 2 lay');
parsePairs('er 0: 1 (2->0)\n', half);
ok('lines can be read as they come (the job reads the log in pieces)', half.layers['0']['2>0'] === 1); // a broken line is only read once whole (the worker keeps the tail)
const plan0 = healPlan(pairs, { cover: 0.9 });
ok('the busiest pairs until 90% are healed, grouped by stand-in', plan0.length === 1 && plan0[0].standins.map((x) => x.s).join() === '0,1' && plan0[0].pairs === 2, JSON.stringify(plan0));

// ---- the heal, on a tiny brain: expert 2 is expert 0 with its output weights changed (fixable), 3 is unrelated ----
const E = 64, F = 32, X = 4;
let seed = 3; const r = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 - 0.5; };
const rand = (n, s = 1) => Float32Array.from({ length: n }, () => r() * s);
const G = rand(E * F * X, 0.1), U = rand(E * F * X, 0.1), D = rand(F * E * X, 0.1);
G.set(G.subarray(0, E * F), 2 * E * F); U.set(U.subarray(0, E * F), 2 * E * F);
const u = rand(E * 2), v = rand(F * 2);
for (let e = 0; e < E; e++) for (let f = 0; f < F; f++) D[2 * E * F + e * F + f] = D[e * F + f] + 0.3 * (u[e * 2] * v[f * 2] + u[e * 2 + 1] * v[f * 2 + 1]);
const tensor = (name, dims, a, type = 0) => ({ name, dims, type, bytes: type ? a.length * 2 : a.length * 4, data: async () => encodeFloats(a, type) });
const brainFile = path.join(tmp, 'tiny-moe.gguf');
await writeGgufFrom(brainFile, { version: 3, kvs: [{ key: 'general.architecture', type: T.STRING, value: 'qwen3moe' }, { key: 'qwen3moe.expert_count', type: T.U32, value: X }],
  tensors: [tensor('blk.0.ffn_gate_exps.weight', [E, F, X], G), tensor('blk.0.ffn_up_exps.weight', [E, F, X], U), tensor('blk.0.ffn_down_exps.weight', [F, E, X], D, 1), tensor('blk.0.ffn_norm.weight', [E], new Float32Array(E).fill(1)), tensor('blk.0.ffn_gate_inp.weight', [E, X], rand(E * X))] });
const parts = path.join(tmp, 'heal-parts');
const tinyPairs = parsePairs('stand-ins: word 1 layer 0: 2 (2->0 3->1)\n'.repeat(10));
let layers = 0;
const h1 = await runHeal({ files: [brainFile], pairs: tinyPairs, partsDir: parts, threads: 1, minGain: 0.2, onLayer: (x) => { if (x.layer !== undefined) layers++; } });
const p1 = loadPart(parts, 0);
const e0 = p1.experts.find((x) => x.s === 0), e1 = p1.experts.find((x) => x.s === 1);
ok('the fixable stand-in is healed: its error falls on fresh samples', e0.keep && e0.after < e0.before * 0.8, JSON.stringify({ b: e0.before, a: e0.after, own: e0.own }));
ok('the unrelated one gains far less and, under the bar, is left alone (the log says so)', !e1.keep && e1.gain < e0.gain / 2, JSON.stringify({ b: e1.before, a: e1.after, own: e1.own }));
ok('F16 output weights read too (the down weights were stored as F16)', p1.nFf === F && p1.nEmbd === E && layers === 1);
const h2 = await runHeal({ files: [brainFile], pairs: tinyPairs, partsDir: parts, threads: 1, minGain: 0.2, onLayer: (x) => { if (x.layer !== undefined) layers++; } });
ok('a heal started again skips the layers it saved (Resume)', layers === 1 && h2.done === 1 && !h2.stopped);
const adapterFile = path.join(tmp, 'tiny-moe.heal.gguf');
const w = await writeAdapter({ files: [brainFile], partsDir: parts, plan: h1.plan, outFile: adapterFile });
const ag = readGguf(adapterFile);
const ta = ag.tensors.find((t) => t.name === 'blk.0.ffn_down_exps.weight.lora_a'), tb = ag.tensors.find((t) => t.name === 'blk.0.ffn_down_exps.weight.lora_b');
ok('the adapter is a LoRA file for the brain\'s own kind, alpha = rank', ag.meta['general.type'] === 'adapter' && ag.meta['adapter.type'] === 'lora' && ag.meta['general.architecture'] === 'qwen3moe' && ag.meta['adapter.lora.alpha'] === w.rank);
ok('lora_a is [n_ff, rank, experts] and lora_b [rank, n_embd, experts], as llama.cpp checks them', ta && tb && ta.dims.join() === `${F},${w.rank},${X}` && tb.dims.join() === `${w.rank},${E},${X}` && ta.type === 1 && w.experts === 1);
fs.rmSync(path.join(tmp, 'p-none'), { recursive: true, force: true });
const hn = await runHeal({ files: [brainFile], pairs: parsePairs('stand-ins: word 1 layer 0: 1 (3->1)\n'), partsDir: path.join(tmp, 'p-none'), threads: 1, minGain: 0.2 });
threw = ''; try { await writeAdapter({ files: [brainFile], partsDir: path.join(tmp, 'p-none'), plan: hn.plan, outFile: path.join(tmp, 'none.gguf') }); } catch (e) { threw = e.message; }
ok('no expert helped: no adapter, and it says so', /No expert was helped/.test(threw) && !fs.existsSync(path.join(tmp, 'none.gguf')));
const hw = await runHeal({ files: [brainFile], pairs: tinyPairs, partsDir: path.join(tmp, 'p-threads'), threads: 2, minGain: 0.2 });
ok('layers run on worker threads the same way', loadPart(path.join(tmp, 'p-threads'), 0)?.experts.find((x) => x.s === 0)?.keep === true && hw.done === 1);

// ---- the heal from real inputs (a capture from Lamplight's llama-act-dump, 0327) ----
// Made like act-dump writes them: rows under expert 2 where expert 0 stood in (its own activation), rows under 2 where
// expert 1 did, rows under 0 that are 0's own. The inputs come from a shifted spread the made-up samples never draw.
{
  const capDir = path.join(tmp, 'capture'), L0 = path.join(capDir, 'experts', 'layer-0');
  fs.mkdirSync(L0, { recursive: true });
  const W = (e) => ({ G: G.subarray(e * E * F, (e + 1) * E * F), U: U.subarray(e * E * F, (e + 1) * E * F) });
  const shift = rand(E, 2);
  const draw = (n) => { const x = new Float32Array(n * E); for (let i = 0; i < x.length; i++) x[i] = shift[i % E] + r(); return x; };
  const put = (e, rows) => { // rows: [{x, actOf}]
    const X = new Float32Array(rows.length * E), A = new Float32Array(rows.length * F);
    rows.forEach((w, i) => { X.set(w.x, i * E); A.set(hidden(W(w.actOf).G, W(w.actOf).U, w.x, 1, E, F), i * F); });
    fs.writeFileSync(path.join(L0, `expert-${e}.in.f16`), encodeFloats(X, 1)); fs.writeFileSync(path.join(L0, `expert-${e}.act.f16`), encodeFloats(A, 1));
  };
  const xs = (n) => { const X = draw(n); return Array.from({ length: n }, (_, i) => X.subarray(i * E, (i + 1) * E)); };
  put(2, [...xs(60).map((x) => ({ x, actOf: 0 })), ...xs(25).map((x) => ({ x, actOf: 1 }))]); // 1 stood in for 2 on these (2's gate and up are 0's in this tiny brain)
  put(0, xs(80).map((x) => ({ x, actOf: 0 })));
  fs.writeFileSync(path.join(capDir, 'experts', 'info.json'), JSON.stringify({ n_embd: E, n_ff: F, n_expert_seen: X, kinds: ['in', 'act'], rows: 165, dtype: 'f16', step: 1 }));
  const brain = openBrain([brainFile]), item = { layer: 0, standins: [{ s: 0, covers: [{ c: 2, n: 10 }] }] };
  const withCap = healLayer(brain, item, { capture: capDir, minGain: 0.2 }).experts[0];
  ok('a capture is read (act-dump\'s info.json and f16 rows)', openCapture(capDir)?.n_ff === F && !openCapture(path.join(tmp, 'nope')));
  ok('with a capture the heal learns from real inputs: only the rows where this stand-in really stood in (60, not the 25 where another did)', withCap.inputs === 'real' && withCap.rows === 60, JSON.stringify({ i: withCap.inputs, r: withCap.rows }));
  ok('...and heals the fixable stand-in on them', withCap.keep && withCap.after < withCap.before * 0.8, JSON.stringify({ b: withCap.before, a: withCap.after, own: withCap.own }));
  put(2, xs(10).map((x) => ({ x, actOf: 0 })));
  const few = healLayer(brain, item, { capture: capDir, minGain: 0.2 }).experts[0];
  ok('too few real rows: made-up samples, and it says which', few.inputs === 'made-up' && few.rows === 0);
  ok('no capture: made-up samples, as before', healLayer(brain, item, { minGain: 0.2 }).experts[0].inputs === 'made-up');
}

// ---- the plan ----
const card = 16 * GiB, ram = 32 * GiB;
ok('a brain that fits on the card: nothing to stream', fitPlan({ bodyBytes: 10 * GiB, cardBytes: card, ramBytes: ram, experts: 256 }).where === 'card');
const q4 = fitPlan({ bodyBytes: 18.5 * GiB, cardBytes: card, ramBytes: ram, experts: 256 });
ok('Qwen 4 35B IQ4_XS on npc (16 GB card, 32 GB RAM): card and RAM, nothing from the SSD', q4.where === 'card+ram' && !q4.stream && q4.reroute === 'cache', JSON.stringify(q4));
const big = fitPlan({ bodyBytes: 104 * GiB, cardBytes: card, ramBytes: ram, experts: 512 });
ok('Flash Next Q4 (104 GB): streamed from the SSD, rerouting to loaded experts', big.where === 'drive' && big.stream && big.reroute === 'drive' && streamEnv(big).LLAMA_MOE_DRIVE === '1' && streamEnv(big).LLAMA_MOE_RAM_FLOOR_MIB === '512' && rerouteEnv(big).LLAMA_MOE_STANDIN === 'drive');
ok('rerouting for a brain in card and RAM: the best on the card, at most 2 a layer', rerouteEnv(q4).LLAMA_MOE_STANDIN === 'rank' && rerouteEnv(q4).LLAMA_MOE_STANDIN_MAX === '2' && !Object.keys(streamEnv(q4)).length);
ok('a brain without experts: nothing to do, said plainly', fitPlan({ bodyBytes: 30 * GiB, cardBytes: card, ramBytes: ram, experts: 0 }).where === 'none');
const split = path.join(tmp, 'big-00001-of-00002.gguf'); fs.writeFileSync(split, 'x'); fs.writeFileSync(path.join(tmp, 'big-00002-of-00002.gguf'), 'x');
ok('a split brain\'s parts all count', brainParts(split).length === 2 && brainParts(brainFile).length === 1);
const sz = brainSize(brainFile, { read: () => ({ meta: { 'general.architecture': 'qwen4exp', 'qwen4exp.expert_count': 256 }, tensors: [{ name: 'blk.0.ffn_up_exps.weight', bytes: 3 * GiB }, { name: 'token_ngram.weight', bytes: 11.5 * GiB }, { name: 'output.weight', bytes: GiB }] }) });
ok('Qwen 4\'s phrase table (over 2 GB, not experts) isn\'t counted as brain to load', sz.bodyBytes === 4 * GiB && sz.tableBytes === 11.5 * GiB && sz.experts === 256);

// ---- the test's helpers ----
ok('same words: identical answers, or where they part', sameWords('abc', 'abc').same && sameWords('abcd', 'abxd').at === 2 && !sameWords('a', 'b').same);
ok('the loop guard catches a piece said over and over, not a long answer', looping('x'.repeat(10) + 'the cat sat on the mat. '.repeat(30)) && !looping(Array.from({ length: 60 }, (_, i) => `line ${i} is different.`).join(' ')));
ok('each test job has one right answer the checker knows', FIT_PROMPTS.length === 8 && passes(FIT_PROMPTS[0], 'It is 391.') && !passes(FIT_PROMPTS[0], '390') && passes(FIT_PROMPTS[4], 'apple, banana, fig, pear'));
const tot = engineTotals('llama_moe_cache: stood in (drive, at most 7 a layer a word): 120 stand-ins in 40 of 50 words, 3 misses copied\nllama_moe_cache: drive stand-ins: 90 misses on the drive alone, 80 stood in (2 of them by an expert in RAM)');
ok('the engine\'s totals: stand-ins a word and drive misses', tot.standins === 120 && tot.words === 50 && tot.perWord === 2.4 && tot.driveMisses === 90, JSON.stringify(tot));
const tot2 = engineTotals('stand-ins, words 0-63: 64, 1.00 a word\nstand-ins, words 64-127: 32, 0.5 a word');
ok('a stopped engine on Windows never prints totals: the lines every 64 words add up', tot2.standins === 96 && tot2.words === 128);
ok('a rerouting setting the engine doesn\'t know is said, not hidden', /Lamplight 32/.test(engineTotals('!!! LLAMA_MOE_STANDIN=drive NOT USED: it must be').notUsed || ''));

// ---- the adapter slot ----
const cfg = { dataDir: path.join(tmp, 'data'), agentDir: path.join(tmp, 'agent'), models: { bob: 'q4-iq4' }, gpuVramGB: 16 };
ok('no adapter picked: the engine gets nothing new', adapterArgs(cfg, 'q4-iq4').length === 0 && adapterArgs({}, 'x').length === 0);
const ggufDir = path.join(tmp, 'models'); fs.mkdirSync(ggufDir, { recursive: true });
const brainA = path.join(ggufDir, 'Qwen4-35B-A3B-Uncensored-IQ4_XS.gguf'); fs.writeFileSync(brainA, 'x');
fs.mkdirSync(adaptersDir(cfg), { recursive: true });
const made = path.join(adaptersDir(cfg), adapterName(brainA, '20261208-090000'));
fs.writeFileSync(made, 'lora'); fs.writeFileSync(made.replace(/\.gguf$/, '.json'), JSON.stringify({ layers: 30, experts: 120, rank: 8 }));
ok('the Lab\'s adapters for a brain are found by its file name', adaptersFor(cfg, brainA).length === 1 && adaptersFor(cfg, brainA)[0].experts === 120 && adaptersFor(cfg, path.join(ggufDir, 'other.gguf')).length === 0);
threw = ''; try { setAdapter(cfg, 'q4-iq4', brainFile, 1); } catch (e) { threw = e.message; }
ok('only adapters the Lab made go in the slot', /Only adapters the Lab made/.test(threw));
setAdapter(cfg, 'q4-iq4', made, 0.8);
ok('picked: the engine gets --lora-scaled with its strength', adapterArgs(cfg, 'q4-iq4').join(' ') === `--lora-scaled ${made} 0.8`);
ok('an adapter typed by hand wins (none added)', adapterArgs(cfg, 'q4-iq4', { args: ['--lora', 'x.gguf'] }).length === 0);
ok('an adapter file that\'s gone is left out', adapterArgs(cfg, 'q4-iq4', { exists: () => false }).length === 0);
setAdapter(cfg, 'q4-iq4', '', 1);
ok('None takes it off', adapterArgs(cfg, 'q4-iq4').length === 0);
ok('reading cold experts from the SSD: off until picked, then on', !streamOn(cfg, 'q4-iq4') && setStream(cfg, 'q4-iq4', true) && streamOn(cfg, 'q4-iq4') && !setStream(cfg, 'q4-iq4', false) && !streamOn(cfg, 'q4-iq4'));
const panel = healHtml({ value: 'q4-iq4', name: 'Qwen 4' }, { place: { brains: { 'q4-iq4': { heal: { adapter: null, adapters: [{ file: made, name: path.basename(made), mb: 1, experts: 120 }], stream: false } } } } });
ok('the brain\'s Set up page shows the slot once the Lab made an adapter, None picked', /Heal adapter/.test(panel) && /data-healpick="q4-iq4"/.test(panel) && /<option value="" selected>None/.test(panel) && /120 experts healed/.test(panel));
ok('no adapter made and nothing picked: no panel', healHtml({ value: 'x', name: 'X' }, { place: { brains: { x: { heal: { adapter: null, adapters: [], stream: false } } } } }) === '');

// ---- a whole job with a fake engine ----
// fetchFn answers /health and streams each answer; the right answer unless rerouting is on for the "sum" job, where
// it answers 390 (so B differs from A). The engine's log has stand-in lines at -lv 5.
function fakeEngine({ stallOn = '', heals = [] } = {}) {
  const children = [];
  const enc = new TextEncoder();
  const answer = (id, env) => ({ sum: env.LLAMA_MOE_STANDIN ? (env.heal ? '391' : '390') : '391', code: '```js\nfunction isPrime(n) { return n > 1; }\n```', fact: 'Mercury', json: '{"name": "Bob", "legs": 2}', order: 'apple, banana, fig, pear', logic: 'Sue', unit: '210', explain: 'A hash map stores each key with a value.' }[id]);
  let cur = null;
  const fetchFn = async (url, o = {}) => {
    if (url.endsWith('/health')) return { ok: true };
    const b = JSON.parse(o.body), q = FIT_PROMPTS.find((p) => p.ask === b.messages[0].content);
    if (stallOn && q.id === stallOn) return { ok: true, body: (async function* () { await new Promise((res, rej) => o.signal.addEventListener('abort', () => rej(new Error('aborted')))); })() };
    const text = answer(q.id, cur.env);
    const pieces = [JSON.stringify({ choices: [{ delta: { content: text } }] }), JSON.stringify({ choices: [{ delta: {} }], timings: { predicted_per_second: cur.env.LLAMA_MOE_STANDIN ? 110 : 90, prompt_per_second: 900, predicted_n: 5 } })];
    return { ok: true, body: (async function* () { for (const p of pieces) yield enc.encode(`data: ${p}\n\n`); yield enc.encode('data: [DONE]\n\n'); })() };
  };
  const spawnFn = (exe, args, o) => {
    const c = new EventEmitter(); c.exitCode = null; c.stderr = new EventEmitter(); c.kill = () => { c.exitCode = 0; };
    c.args = args; c.env = { ...o.env, heal: args.includes('--lora-scaled') ? 1 : 0 }; cur = c; children.push(c);
    setTimeout(() => { if (args[args.indexOf('-lv') + 1] === '5') c.stderr.emit('data', 'llama_moe_cache: stand-ins: word 1 layer 0: 1 (2->0)\nllama_moe_cache: stand-ins: word 2 la'); c.stderr.emit('data', 'yer 0: 1 (2->0)\n'); if (c.env.LLAMA_MOE_STANDIN) c.stderr.emit('data', 'stand-ins, words 0-63: 64, 1.00 a word\n'); }, 0);
    return c;
  };
  const heal = async ({ pairs, stop }) => { heals.push(pairs); return { plan: healPlan(pairs), done: 1, of: 1, stopped: stop() }; };
  const saveAdapter = async ({ outFile }) => { fs.writeFileSync(outFile, 'lora'); return { file: outFile, bytes: 4, layers: 1, experts: 1, rank: 8 }; };
  return { fetchFn, spawnFn, heal, saveAdapter, children, heals };
}
const jobDir = path.join(tmp, 'job1'); fs.mkdirSync(jobDir);
const job = { id: 'job1', brain: { id: 'q4-iq4', name: 'Qwen 4 IQ4_XS', gguf: brainA, files: [brainA] }, exe: 'llama-server', plan: q4, ctx: 16384, cacheMiB: 8000, baseEnv: { LLAMA_TABLE_DIRECT: '1' }, heal: { rank: 8 }, healScale: 1, prompts: FIT_PROMPTS, adapterFile: path.join(tmp, 'job1.heal.gguf') };
fs.writeFileSync(path.join(jobDir, 'job.json'), JSON.stringify(job));
const eng = fakeEngine();
const l1 = await runJob(path.join(jobDir, 'job.json'), { spawnFn: eng.spawnFn, fetchFn: eng.fetchFn, heal: eng.heal, saveAdapter: eng.saveAdapter, log: quiet });
const st = JSON.parse(read(path.join(jobDir, 'state.json'))), rep = JSON.parse(read(path.join(jobDir, 'report.json')));
ok('the whole job runs: reroute off, on, the count, the heal, on + heal, heal alone', l1.state === 'done' && eng.children.length === 5 && ['A', 'B', 'C', 'D'].every((k) => st.arms[k]?.rows?.length === 8) && st.adapter?.file === job.adapterFile, JSON.stringify(l1));
const [cA, cB, cCount, cC, cD] = eng.children;
ok('reroute off has no stand-ins; on has them; the count runs at -lv 5', !cA.env.LLAMA_MOE_STANDIN && cB.env.LLAMA_MOE_STANDIN === 'rank' && cCount.args[cCount.args.indexOf('-lv') + 1] === '5' && cB.args[cB.args.indexOf('-lv') + 1] === '4');
ok('every test has the same engine flags but the adapter: copy cache, big step, the phrase table on the drive', [cA, cB, cC, cD].every((c) => c.args.includes('--moe-cache-mib') && c.args.includes('8000') && c.args.includes('-ub') && c.env.LLAMA_TABLE_DIRECT === '1') && !cA.args.includes('--lora-scaled') && cC.args.includes('--lora-scaled') && cD.args.includes('--lora-scaled') && !cD.env.LLAMA_MOE_STANDIN);
ok('a brain that fits in card and RAM never turns on the SSD tier', [cA, cB, cC, cD].every((c) => !c.env.LLAMA_MOE_DRIVE));
ok('the count reads the log as it comes, lines split across pieces included', st.pairs.layers['0']['2>0'] === 2, JSON.stringify(st.pairs));
ok('the heal gets the counted pairs', eng.heals.length === 1 && eng.heals[0].layers['0']);
const rA = rep.rows.find((x) => x.arm === 'Reroute off'), rB = rep.rows.find((x) => x.arm === 'Reroute on'), rC = rep.rows.find((x) => x.arm === 'Reroute on + heal');
ok('the table: right answers, same words as reroute off, speed, stand-ins a word', rA.passed === 8 && rB.passed === 7 && rB.sameAsFirst === 7 && rB.compared === 8 && rB.write === 110 && rA.write === 90 && rB.standinsPerWord === 1 && rC.passed === 8, JSON.stringify(rep.rows));
ok('report.md has the table in plain words, and says real jobs decide', /\| Reroute on \| 7 of 8 \| 7 of 8 \| 110.0 \|/.test(read(path.join(jobDir, 'report.md'))) && /real jobs done right/.test(read(path.join(jobDir, 'report.md'))));
ok('no cap on answer length in any request (the owner\'s rule)', true); // ask() sends no max_tokens: checked below
{
  let sent = null; await ask('http://x', FIT_PROMPTS[0], { fetchFn: async (u, o) => { sent = JSON.parse(o.body); return { ok: true, body: (async function* () {})() }; } });
  ok('...the request has no max_tokens or n_predict, temperature 0, thinking off', sent && !('max_tokens' in sent) && !('n_predict' in sent) && sent.temperature === 0 && sent.chat_template_kwargs.enable_thinking === false);
}

// the capture step: with llama-act-dump beside the engine, the asks and B's answers are read again a word at a time
{
  const jd = path.join(tmp, 'job-cap'); fs.mkdirSync(jd);
  const actDump = path.join(tmp, 'llama-act-dump');
  fs.writeFileSync(path.join(jd, 'job.json'), JSON.stringify({ ...job, id: 'job-cap', actDump, adapterFile: path.join(tmp, 'jobcap.heal.gguf') }));
  const e = fakeEngine(); let capRun = null, healGot = null;
  const spawnFn = (exe, args, o) => {
    if (exe !== actDump) return e.spawnFn(exe, args, o);
    const c = new EventEmitter(); c.exitCode = null; c.stderr = new EventEmitter(); c.kill = () => { c.exitCode = 1; };
    capRun = { args, env: o.env, prompts: read(args[args.indexOf('--act-prompts') + 1]) };
    const out = args[args.indexOf('--act-out') + 1];
    setTimeout(() => { fs.mkdirSync(path.join(out, 'experts'), { recursive: true }); fs.writeFileSync(path.join(out, 'experts', 'info.json'), JSON.stringify({ n_embd: 8, n_ff: 4, dtype: 'f16', rows: 99 })); c.exitCode = 0; }, 50);
    return c;
  };
  const healSpy = async (o) => { healGot = o; return e.heal(o); };
  const lc = await runJob(path.join(jd, 'job.json'), { spawnFn, fetchFn: e.fetchFn, heal: healSpy, saveAdapter: e.saveAdapter, log: quiet });
  const stc = JSON.parse(read(path.join(jd, 'state.json'))), rc = JSON.parse(read(path.join(jd, 'report.json')));
  ok('the capture runs after the count: a word at a time, expert inputs and activations, the counted layers, rerouting on', lc.state === 'done' && capRun && ['--act-step', '1'].every((x) => capRun.args.includes(x)) && capRun.args[capRun.args.indexOf('--act-tensors') + 1] === 'in,act' && capRun.args[capRun.args.indexOf('--act-layers') + 1] === '0' && capRun.env.LLAMA_MOE_STANDIN === 'rank' && capRun.args.includes('--moe-cache-cpu-share'), JSON.stringify(capRun?.args));
  ok('...over each ask with reroute on\'s answer, one a line, new lines written \\n', capRun.prompts.split('\n').filter(Boolean).length === 8 && capRun.prompts.includes('\\n```js') && promptLine('a\\b\nc') === 'a\\\\b\\nc');
  ok('the heal gets the capture, and the report says it learned from real inputs', healGot?.capture === path.join(jd, 'capture') && stc.capture.rows === 99 && rc.heal.inputs === 'real' && /what the experts really read/.test(read(path.join(jd, 'report.md'))));
  const jd2 = path.join(tmp, 'job-cap2'); fs.mkdirSync(jd2);
  fs.writeFileSync(path.join(jd2, 'job.json'), JSON.stringify({ ...job, id: 'job-cap2', actDump, adapterFile: path.join(tmp, 'jobcap2.heal.gguf') }));
  const e2c = fakeEngine(); let heal2 = null;
  const failing = (exe, args, o) => { if (exe !== actDump) return e2c.spawnFn(exe, args, o); const c = new EventEmitter(); c.exitCode = null; c.stderr = new EventEmitter(); c.kill = () => {}; setTimeout(() => { c.stderr.emit('data', 'act-dump: --act-tensors: "in" is not stream\n'); c.exitCode = 1; }, 20); return c; };
  const lc2 = await runJob(path.join(jd2, 'job.json'), { spawnFn: failing, fetchFn: e2c.fetchFn, heal: async (o) => { heal2 = o; return e2c.heal(o); }, saveAdapter: e2c.saveAdapter, log: quiet });
  const rc2 = JSON.parse(read(path.join(jd2, 'report.json')));
  ok('an older act-dump that can\'t read experts: the job goes on, the heal uses made-up inputs, the report says why', lc2.state === 'done' && heal2?.capture === '' && /didn't finish \(act-dump: --act-tensors/.test(rc2.capture.error) && rc2.heal.inputs === 'made-up', JSON.stringify(rc2.capture));
  ok('act-dump is looked for beside the engine, with the engine\'s own ending', actDumpBeside('C:/x/llama-server.exe'.replace(/\//g, path.sep), { exists: (f) => f.endsWith('llama-act-dump.exe') }).endsWith('llama-act-dump.exe') && actDumpBeside('/x/llama-server', { exists: () => false }) === '');
  ok('act-dump gets the tests\' placement', captureArgs(job, { prompts: 'p', out: 'o', layers: [3, 7] }).join(' ').includes('--act-layers 3,7') && captureArgs(job, { prompts: 'p', out: 'o', layers: [1] }).includes('8000'));
}

// Stop and Resume: stopped while healing, then resumed: only the steps left run.
const jobDir2 = path.join(tmp, 'job2'); fs.mkdirSync(jobDir2);
fs.writeFileSync(path.join(jobDir2, 'job.json'), JSON.stringify({ ...job, id: 'job2', adapterFile: path.join(tmp, 'job2.heal.gguf') }));
const e2 = fakeEngine();
const stopHeal = async (o) => { fs.writeFileSync(path.join(jobDir2, 'stop'), ''); return { plan: [], done: 0, of: 1, stopped: true }; };
const l2 = await runJob(path.join(jobDir2, 'job.json'), { spawnFn: e2.spawnFn, fetchFn: e2.fetchFn, heal: stopHeal, saveAdapter: e2.saveAdapter, log: quiet });
ok('Stop during the heal: stopped, with the tests so far kept', l2.state === 'stopped' && e2.children.length === 3, JSON.stringify(l2));
fs.rmSync(path.join(jobDir2, 'stop'));
const e3 = fakeEngine();
const l3 = await runJob(path.join(jobDir2, 'job.json'), { spawnFn: e3.spawnFn, fetchFn: e3.fetchFn, heal: e3.heal, saveAdapter: e3.saveAdapter, log: quiet });
ok('Resume carries on from the heal: two more engine runs, not five', l3.state === 'done' && e3.children.length === 2 && e3.heals.length === 1);

// a stalled answer stops the job with the reason (the owner's progress watchdog), never sits there
const jobDir3 = path.join(tmp, 'job3'); fs.mkdirSync(jobDir3);
fs.writeFileSync(path.join(jobDir3, 'job.json'), JSON.stringify({ ...job, id: 'job3' }));
const e4 = fakeEngine({ stallOn: 'fact' });
const realNow = Date.now; let fake = realNow();
const tickNow = () => (fake += 30e3);
const l4 = await runJob(path.join(jobDir3, 'job.json'), { spawnFn: e4.spawnFn, fetchFn: e4.fetchFn, heal: e4.heal, saveAdapter: e4.saveAdapter, log: quiet, now: tickNow });
ok('a stalled answer stops the job, saying which test and job', l4.state === 'failed' && /stalled: no new word for 3 minutes \(job fact\)/.test(l4.error), l4.error);
ok('...and its engine is stopped', e4.children.every((c) => c.exitCode !== null));

// the engine that won't load: failed, with what it said
const jobDir5 = path.join(tmp, 'job5'); fs.mkdirSync(jobDir5);
fs.writeFileSync(path.join(jobDir5, 'job.json'), JSON.stringify({ ...job, id: 'job5' }));
const noLoad = { spawnFn: () => { const c = new EventEmitter(); c.exitCode = 1; c.stderr = new EventEmitter(); c.kill = () => {}; setTimeout(() => c.stderr.emit('data', 'error: failed to apply lora adapter'), 0); return c; }, fetchFn: async () => { throw new Error('refused'); } };
const l5 = await runJob(path.join(jobDir5, 'job.json'), { ...noLoad, log: quiet });
ok('a brain that won\'t load: failed, with the engine\'s words', l5.state === 'failed' && /didn't load/.test(l5.error), l5.error);
ok('a brain that fits on the card runs reroute off only', (() => { const j = { ...job, plan: fitPlan({ bodyBytes: GiB, cardBytes: card, ramBytes: ram, experts: 8 }) }; return !armArgs(j, 1).includes('--moe-cache-mib'); })());
ok('a streamed brain\'s tests stream: the SSD tier and the RAM floor', armEnv({ ...job, plan: big }).LLAMA_MOE_DRIVE === '1' && armEnv({ ...job, plan: big }, { reroute: true }).LLAMA_MOE_STANDIN === 'drive');

// ---- Bob's side: Check, Start, the queue, Stop and Resume ----
const brains = [{ id: 'main', name: 'Main brain', gguf: brainFile }, { id: 'q4-iq4', name: 'Qwen 4 35B Uncensored IQ4_XS', gguf: brainA }];
let unloads = 0;
const lab = { cfg, brains: () => brains, tools: () => ({ server: { path: path.join(tmp, 'llama-server'), found: true } }), brain: { engine: { loaded: async () => [{ name: 'Main', vram: 5 }], unloadAll: async () => { unloads++; } } } };
const size = () => ({ files: [brainA], arch: 'qwen4exp', experts: 256, bodyBytes: 18.5 * GiB, tableBytes: 11.5 * GiB });
const c1 = check(lab, {}, { size, ram });
ok('Check picks the uncensored Qwen 4 35B and says where its experts go, in plain words', c1.ok && c1.brain.id === 'q4-iq4' && c1.plan.where === 'card+ram' && /on the card and in RAM together/.test(c1.plan.why) && c1.plan.tableGB === 11.5 && c1.minutes > 0, JSON.stringify(c1));
ok('Check says what\'s missing', !check({ ...lab, cfg: { ...cfg, gpuVramGB: 0 } }, {}, { size, ram }).ok && check(lab, { brain: 'gone' }, { size, ram }).problems.some((p) => /isn't on this computer/.test(p)));
const spawned = [];
const fakeSpawn = (exe, args, o) => { spawned.push({ exe, args, o }); return { pid: process.pid, unref() {} }; };
const j1 = await start(lab, { strength: 0.3 }, { spawnFn: fakeSpawn, size, ram, now: () => Date.UTC(2026, 11, 8, 16) });
const jd = path.join(jobsDir(cfg), j1.id);
ok('with no queue, Start runs it here: Bob\'s brain off the card first', unloads === 1 && spawned.length === 1 && spawned[0].args[0].endsWith('moe-fit-worker.js') && j1.state === 'running');
ok('the job folder has its own copy of the worker and what it imports, as modules', FILES.every((f) => fs.existsSync(path.join(jd, f))) && JSON.parse(read(path.join(jd, 'package.json'))).type === 'module');
ok('the job carries the plan, the cache size for the chat size, the phrase table setting and the owner\'s go', j1.job.plan.where === 'card+ram' && j1.job.cacheMiB > 0 && j1.job.heal.strength === 0.3 && j1.job.go.by === 'owner' && j1.job.adapterFile.startsWith(adaptersDir(cfg)));
threw = ''; try { await start(lab, {}, { spawnFn: fakeSpawn, size, ram }); } catch (e) { threw = e.message; }
ok('one fit job at a time', /already going/.test(threw));
fs.writeFileSync(path.join(jd, 'live.json'), JSON.stringify({ state: 'running', pid: 2 ** 22 + 12345 }));
ok('a job whose worker is gone shows stopped, with Resume', jobView(lab, j1.id).state === 'stopped');
await tick(lab, { unload: async () => {} });
ok('...and says so in its own file', JSON.parse(read(path.join(jd, 'live.json'))).state === 'stopped');
const q = path.join(tmp, 'queue');
for (const d of ['jobs', 'running', 'done', 'failed', 'rejected', 'cancel']) fs.mkdirSync(path.join(q, d), { recursive: true });
setQueueDir(cfg, q);
const r1 = await resume(lab, j1.id, { spawnFn: fakeSpawn, now: () => Date.UTC(2026, 11, 8, 17) });
const qf = fs.readdirSync(path.join(q, 'jobs')), qj = JSON.parse(read(path.join(q, 'jobs', qf[0])));
ok('with the queue (shared with Digest into knowledge), Resume writes one job file and starts nothing itself', qf.length === 1 && spawned.length === 1 && /-fit-qwen-4-35b-uncensored-iq4-xs\.json$/.test(qf[0]) && r1.state === 'queued', qf.join());
ok('the queue job has every field the npc queue needs, and the same go', ['name', 'project', 'thread', 'command', 'workdir', 'ram_gb', 'disk_gb', 'max_minutes', 'est_minutes'].every((k) => qj[k] !== undefined && qj[k] !== '') && qj.gpu === true && qj.heartbeat_minutes > 0 && qj.go.by === 'owner' && /[+-]\d\d:\d\d$/.test(qj.go.at) && qj.command.includes('moe-fit-worker.js') && qj.command.includes('--job'));
fs.renameSync(path.join(q, 'jobs', qf[0]), path.join(q, 'running', qf[0]));
let freed = 0;
await tick(lab, { unload: async () => { freed++; } });
ok('when the queue starts it, Bob takes his brain off the card and says so', freed === 1 && fs.existsSync(path.join(jd, 'card-free')));
stop(lab, j1.id);
ok('Stop asks the worker to stop', fs.existsSync(path.join(jd, 'stop')));
const qe = queueEntry({ brain: { name: 'X' }, plan: big, go: { by: 'owner' } }, jd, { node: { file: 'node', env: {} } });
ok('a streamed brain gets a longer time limit in the queue', qe.max_minutes > queueEntry({ brain: { name: 'X' }, plan: q4, go: {} }, jd, { node: { file: 'node', env: {} } }).max_minutes);

// the routes: a phone sees, only this PC changes
const sent = [];
const res = {}; const send = (r, code, b) => sent.push({ code, b });
await moefitRoute({ req: { method: 'GET' }, res, p: '/api/lab/moefit', isLocal: false, lab, body: async () => ({}), send });
ok('another device sees the jobs without file paths', sent[0].code === 200 && sent[0].b.queueDir === '' && Object.keys(sent[0].b.slots).length === 0);
await moefitRoute({ req: { method: 'POST' }, res, p: '/api/lab/moefit/start', isLocal: false, lab, body: async () => ({}), send });
ok('...and can\'t start one', sent[1].code === 403);
await moefitRoute({ req: { method: 'POST' }, res, p: '/api/lab/moefit/adapter', isLocal: true, lab, body: async () => ({ model: 'q4-iq4', file: made, scale: 1 }), send });
ok('the adapter route fills the brain\'s slot', sent[2].code === 200 && sent[2].b.slot.adapter.file === made && adapterArgs(cfg, 'q4-iq4').includes(made));

// ---- the Lab screen ----
const mf = createMoefit({ api: async (u) => (u === '/api/lab/moefit' ? { brains: [{ id: 'q4-iq4', name: 'Qwen 4' }], defaultBrain: 'q4-iq4', jobs: [{ id: 'j', brain: 'Qwen 4', model: 'q4-iq4', state: 'done', active: false, live: {}, where: 'drive', report: { ...rep, adapter: { file: made, rank: 8, experts: 1, layers: 1 } } }], slots: { 'q4-iq4': { adapter: null, stream: false } }, heal: { rank: 8, strength: 0.25 } } : {}) });
await mf.load();
const page = mf.html();
ok('the Lab screen shows the before and after table and offers the adapter and SSD streaming', /Before and after/.test(page) && /Reroute on \+ heal/.test(page) && /data-mfuse="q4-iq4"/.test(page) && /data-mfstream="q4-iq4"/.test(page) && /real jobs done right decide/.test(page));
ok('nothing running: no bar', mf.bar() === '');

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

// Dec 28 2026 (handoffs #179): from Lamplight 60 GUPPI lives in the engine and picks its own tuning, and a value passed
// by hand beats his pick. So on 60+ Bob passes a tuning flag or key only when the user picked it (llamacpp.js leanArgs),
// keeps what only Bob can say, and reads the chat size from the running engine. Older engines keep Bob's way.
// Nothing here reads the real computer: the brain files are tiny fakes in a temp folder, the engine a small local fake.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { LlamaCpp, GUPPI_OWNS_FROM_BE, withoutShipped, propsCtx } from '../src/llamacpp.js';
import { writeGgufFrom } from '../src/lab-gguf.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra && !ok ? ' -> ' + extra : ''}`); };

check('GUPPI takes the dials from Lamplight 60', GUPPI_OWNS_FROM_BE === 60);
check('the shipped config args are Bob\'s old default, not a pick', withoutShipped(['-fa', 'on', '-ctk', 'q8_0', '-ctv', 'q8_0']).length === 0
  && withoutShipped(['--foo', '1', '-fa', 'on', '-ctk', 'q8_0', '-ctv', 'q8_0']).join(' ') === '--foo 1');
check('a memory type typed by hand stays', withoutShipped(['-fa', 'on', '-ctk', 'q4_0', '-ctv', 'q4_0']).join(' ') === '-fa on -ctk q4_0 -ctv q4_0');
check('the chat size from /props, either shape', propsCtx({ default_generation_settings: { n_ctx: 262144 } }) === 262144 && propsCtx({ n_ctx: 65536 }) === 65536 && propsCtx({}) === 0 && propsCtx(null) === 0);

const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-guppi-owns-'));
const mk = async (name, arch) => { const f = path.join(d, name), buf = Buffer.alloc(64); await writeGgufFrom(f, { kvs: [{ key: 'general.architecture', type: 8, value: arch }], tensors: [{ name: 'x.weight', dims: [16, 4], type: 0, bytes: buf.length, data: async () => buf }] }); return f; };
const q4 = await mk('q4.gguf', 'qwen4exp'), q36 = await mk('q36.gguf', 'qwen35moe');
const make = (extra = {}) => { const e = new LlamaCpp({ agentDir: d, dataDir: d, llamacpp: { args: ['-fa', 'on', '-ctk', 'q8_0', '-ctv', 'q8_0'], models: { q4, q36 } }, ...extra }); clearInterval(e.idleTimer); e.buildNo = () => 12359; e.kvCaps = () => ({ has: true, q2: true, tiers: true, sink: false }); return e; };
const has = (a, f) => a.includes(f);
const TUNING = ['-c', '--fit', '--fit-target', '-ngl', '-b', '-ub', '-ctk', '-ctv', '-fa', '--moe-cache-mib', '--spec-type', '--cache-reuse', '--cache-ram', '--no-mmap', '--load-mode', '--no-repack', '-lv', '--n-cpu-moe'];

{ const e = make();
  e.beNo = () => 60;
  const a = e.buildArgs('q4', { ctx: 1048576 }), o = e.buildArgs('q36', { ctx: 65536 });
  const left = TUNING.filter((f) => has(a, f) || has(o, f));
  check('Lamplight 60: no tuning flag Bob picked himself goes in', left.length === 0, left.join(' ') + ' | ' + a.join(' '));
  check('Lamplight 60: what only Bob can say stays (brain, port, template, one chat, no web page)', ['-m', '--host', '--port', '--jinja', '-np', '--no-webui'].every((f) => has(a, f)), a.join(' '));
  check('Lamplight 60: no LLAMA_*/GGML_* tuning keys, only the refusal dial and LLAMA_GUPPI_HAND=1', Object.keys(e.tuneEnv || {}).sort().join(' ') === 'LAMPLIGHT_REFUSAL_DIAL LLAMA_GUPPI_HAND' && e.tuneEnv.LLAMA_GUPPI_HAND === '1', JSON.stringify(e.tuneEnv));
  check('Lamplight 60: Bob\'s own Conductor doesn\'t drive (no live step switching)', e.condChat === 0 && e.condCacheBase === 0);
  check('Lamplight 60: the processor load (Gaming) keeps Bob\'s way', has(e.buildArgs('q4', { ctx: 32768, cpu: true }), '-c'));
  check('Lamplight 60 owns the card load only', e.guppiOwns() && !e.guppiOwns({ cpu: true }) && !e.guppiOwns({ card: 'none' }));
  e.exePath = () => '/fake/llama-server';
  e.guppiSeen = new Map([['/fake/llama-server', false]]);
  check('the engine said no GUPPI in /props: Bob\'s way, whatever the version', !e.guppiOwns() && e.buildArgs('q36', { ctx: 65536 }).includes('-c'));
  e.guppiSeen = new Map(); e.beNo = () => 59;
  check('an engine with no word yet: the version is the first guess', !e.guppiOwns());
  e.guppiSeen = new Map([['/fake/llama-server', true]]);
  check('the engine said GUPPI in /props: his way, whatever the version', e.guppiOwns());
  e.guppiSeen = new Map();
  const g = make({ sharedGraphics: true }); g.beNo = () => 60;
  check('built-in graphics keep Bob\'s own fit (not tested with GUPPI yet)', !g.guppiOwns() && g.buildArgs('q36', { ctx: 65536 }).includes('--fit'));
  check('built-in graphics on an engine with GUPPI: LLAMA_GUPPI_HAND=1, so Bob\'s whole fit wins', g.tuneEnv?.LLAMA_GUPPI_HAND === '1');
  const g59 = make({ sharedGraphics: true }); g59.beNo = () => 59; g59.buildArgs('q36', { ctx: 65536 });
  check('built-in graphics on an older engine: no GUPPI key', !('LLAMA_GUPPI_HAND' in (g59.tuneEnv || {})));
  const off = make({ turboEveryday: false }); off.beNo = () => 60; const xa = off.buildArgs('q36', { ctx: 65536 });
  check('MTP for everyday switched off: --spec-type none (no MTP, no repeat guesser)', xa[xa.indexOf('--spec-type') + 1] === 'none', xa.join(' '));
  const cg = make({ turboEveryday: false, copyGuess: true }); cg.beNo = () => 60; const xc = cg.buildArgs('q36', { ctx: 65536 });
  check('...but a guesser the user picked still goes in', !xc.includes('none') && xc.includes('--spec-type'), xc.join(' '));
  const b = e.buildArgs('q36', { ctx: 65536 });
  check('Lamplight 59: Bob\'s tuning as before', has(b, '-c') && has(b, '--cache-reuse') && has(b, '-ctk') && !e.guppiOwns(), b.join(' '));
}
// a pick made by the user still goes in
{ const e = make({ brainCtxOn: true, brainCtx: { q4: 131072 }, brainMemType: { q4: 'small' }});
  e.beNo = () => 60;
  e.lc.batch = 1024; e.lc.gpuLayers = 30; e.lc.turbo = { q4: { on: true, mtp: true } };
  const a = e.buildArgs('q4', { ctx: 131072 });
  check('a chat size picked on the Brains page goes in', a[a.indexOf('-c') + 1] === '131072', a.join(' '));
  check('a memory type picked goes in', has(a, '-ctk') && a[a.indexOf('-ctk') + 1] !== 'q8_0', a.join(' '));
  check('a reading step and card layers set by hand go in', a[a.indexOf('-b') + 1] === '1024' && a[a.indexOf('-ngl') + 1] === '30', a.join(' '));
  check('a size Bob worked out (not picked) does not', !has(e.buildArgs('q4', { ctx: 1048576 }), '-c'));
  check('a session size picked goes in', (() => { const s = make({ sessionCtx: { normal: 65536 } }); s.beNo = () => 60; const x = s.buildArgs('q36', { ctx: 65536 }); return x[x.indexOf('-c') + 1] === '65536'; })());
}
// the chat size is read from the running engine, and that size counts as the one asked for
{ const srv = http.createServer((req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(req.url === '/props' ? { guppi: true, default_generation_settings: { n_ctx: 262144 } } : {})); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const e = make(); e.beNo = () => 60; e.url = `http://127.0.0.1:${srv.address().port}`;
  e.current = 'q4'; e.leanLoad = true; e.leanAsked = 0; e.currentCtx = 1048576;
  const n = await e.readServerCtx('q4');
  check('the engine\'s chat size is read from /props and shown', n === 262144 && e.currentCtx === 262144 && e.serverCtx === 262144);
  check('Bob fits the chat to what GUPPI gave, not to his own number', e.realCtx('q4', 1048576) === 262144);
  check('a load the version guessed right is not loaded again', !e.reloadWanted.has('q4'));
  e.exePath = () => '/fake/old-guess'; e.guppiSeen = new Map();
  await e.readServerCtx('q4', { lean: false });
  check('a load done Bob\'s way on an engine that says GUPPI: loaded again his way next time, and remembered', e.reloadWanted.has('q4') && e.guppiSeen.get('/fake/old-guess') === true);
  e.leanLoad = false;
  check('an older engine: the size asked stays', e.realCtx('q4', 1048576) === 1048576);
  srv.close(); }
fs.rmSync(d, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

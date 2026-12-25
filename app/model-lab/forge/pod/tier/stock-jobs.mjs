// Card size test (Dec 24 2026): the same tool jobs on STOCK llama.cpp (ggml-org's own Linux build of the tag Lamplight
// is made from), started with the settings Bob gave his own engine on that row, so a job that fails on Lamplight and
// passes here points at the engine, not the brain. Bob is stopped; only his engine's command line is reused.
//   node stock-jobs.mjs --row <Bob's row.json for this engine> --stock <unpacked stock folder> --arm stock-cuda|stock-vulkan
//        --rel <Bob app> --harness <harness app> --tool-jobs <jobs.jsonl> --tool-runs N --out <dir> [--libs <dir>] [--mock]
// Flags only Lamplight knows are taken out one at a time (stock says "invalid argument: --x"), and each one is named in
// the row, so the row says exactly how its start differed. No time or token limits (the owner's rule).
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runToolJobs } from './tool-jobs.mjs';

const argv = process.argv.slice(2);
const A = Object.fromEntries(argv.map((a, i) => a.startsWith('--') ? [a.slice(2), argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true] : null).filter(Boolean));
const OUT = path.resolve(A.out || 'stock-out'); fs.mkdirSync(OUT, { recursive: true });
const MOCK = A.mock === true;
const logf = path.join(OUT, 'drive.log');
const say = (...m) => { const l = `${new Date().toISOString().slice(11, 19)} ${m.join(' ')}`; console.log(l); fs.appendFileSync(logf, l + '\n'); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bobRow = JSON.parse(fs.readFileSync(path.resolve(A.row), 'utf8').replace(/\r\n/g, '\n'));
const row = { tier: bobRow.tier, arm: A.arm || 'stock-cuda', label: bobRow.label, simulated: bobRow.simulated, card_gb_sim: bobRow.card_gb_sim, card: bobRow.card, pod_ram_gb: bobRow.pod_ram_gb,
  brain: bobRow.brain, started: new Date().toISOString(), steps: {}, notes: [`stock llama.cpp, started with the settings Bob gave his engine on the ${bobRow.arm} row`] };
const save = () => fs.writeFileSync(path.join(OUT, 'row.json'), JSON.stringify(row, null, 1));
const done = (result, why) => { row.result = result; if (why) row.why = why; row.ended = new Date().toISOString(); save(); say(`row: ${result}${why ? `: ${why}` : ''}`); };

// Bob's own start, as drive.mjs recorded it (row.engine.args: one space between arguments; the pod's paths have none)
const PORT = 8191;
const exe = MOCK ? process.execPath : path.join(path.resolve(A.stock), 'llama-server');
let args = String(bobRow.engine?.args || '').split(' ').filter(Boolean);
if (!args.length) { done('fail', `the ${bobRow.arm} row has no engine command to copy`); process.exit(2); }
const setOpt = (k, v) => { const i = args.indexOf(k); if (i >= 0) args[i + 1] = v; else args.push(k, v); };
setOpt('--port', String(PORT)); setOpt('--host', '127.0.0.1');
if (MOCK) args = [path.join(path.dirname(fileURLToPath(import.meta.url)), 'fake-engine.py'), ...args];
const env = { ...process.env, LD_LIBRARY_PATH: [A.stock && path.resolve(A.stock), A.libs && A.libs !== true && path.resolve(A.libs), process.env.LD_LIBRARY_PATH].filter(Boolean).join(':') };
if (row.arm === 'stock-vulkan') env.CUDA_VISIBLE_DEVICES = '-1';
const dropped = [];
let child = null, tail = '';
function start() {
  tail = '';
  const log = fs.openSync(path.join(OUT, 'engine.log'), 'a');
  child = spawn(MOCK ? 'python3' : exe, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
  const keep = (b) => { fs.writeSync(log, b); tail = (tail + b.toString()).slice(-8000); };
  child.stdout.on('data', keep); child.stderr.on('data', keep);
  return child;
}
async function ready() {
  for (;;) { // no clock: it is ready, or it exited (kit-common's quiet stop catches a hang)
    if (child.exitCode !== null) return false;
    try { const r = await fetch(`http://127.0.0.1:${PORT}/health`); if (r.ok) return true; } catch {}
    await sleep(2000);
  }
}
for (;;) {
  say(`stock: ${path.basename(exe)} ${args.join(' ')}`);
  start();
  if (await ready()) break;
  const m = tail.match(/invalid argument: (\S+)/) || tail.match(/unknown argument: (\S+)/);
  if (!m || dropped.length > 20) { done('fail', `stock llama.cpp did not start: ${tail.trim().split('\n').slice(-3).join(' | ').slice(0, 300)}`); process.exit(2); }
  const i = args.indexOf(m[1]); if (i < 0) { done('fail', `stock refused ${m[1]}, which is not in Bob's command`); process.exit(2); }
  const n = args[i + 1] !== undefined && !args[i + 1].startsWith('-') ? 2 : 1;
  dropped.push(args.slice(i, i + n).join(' ')); args.splice(i, n);
  say(`stock: takes no ${m[1]} (Lamplight only), started again without it`);
}
row.engine = { exe, args: args.join(' '), port: PORT, dropped_from_bob: dropped };
try { const p = await (await fetch(`http://127.0.0.1:${PORT}/props`)).json(); row.engine.build_info = p.build_info || null; row.engine.ctx = p.default_generation_settings?.n_ctx || null; } catch {}
say(`stock: ready, build ${row.engine.build_info || '?'}, context ${row.engine.ctx || '?'}${dropped.length ? `; without ${dropped.join(', ')}` : ''}`);
save();
const pid = child.pid;
const lab = path.join(path.resolve(A.harness), 'model-lab');
const tj = await runToolJobs({ lab, bob: path.resolve(A.rel), url: `http://127.0.0.1:${PORT}`, jobs: path.resolve(A['tool-jobs']), out: OUT, dir: `tier-${row.tier}-${row.arm}`,
  count: Math.max(1, Number(A['tool-runs']) || 1), modelName: [row.brain?.name, row.brain?.file, path.basename(bobRow.engine?.model || '')].filter(Boolean).join(' '), say, post: (l) => { if (A.summary && A.summary !== true) fs.appendFileSync(String(A.summary), `${new Date().toISOString().slice(11, 19)} ${l}\n`); }, mock: MOCK }).catch((e) => { child.kill('SIGKILL'); done('fail', e.message); process.exit(2); });
row.steps.tool_job = tj;
if (child.exitCode !== null) { row.engine_crashes = 1; row.notes.push(`stock llama.cpp (pid ${pid}) exited during the tool jobs: ${tail.trim().split('\n').slice(-2).join(' | ').slice(0, 300)}`); }
say(`tool jobs on stock: ${tj.passed}/${tj.jobs} pass, ${tj.calls} calls, broken calls ${tj.bad_calls}, asked as ${tj.family || '?'} by Bob ${tj.bob_src?.version || '?'}`);
child.kill('SIGTERM'); await sleep(2000); try { child.kill('SIGKILL'); } catch {}
row.checks = { loads: true, no_crash: !row.engine_crashes, tool_calls_clean: tj.bad_calls === 0, tool_job_right: tj.pass };
done(Object.values(row.checks).every(Boolean) ? 'pass' : 'fail');

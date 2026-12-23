// Tier sweep (Forge build 23): one tier's run, through a fresh Bob on a rented pod, with Bob's DEFAULTS only.
// tier-run.sh starts Bob (an empty home, the newest published release) and the 1-second card log, then runs this:
//   1. Bob's own hardware check (/api/hardware) and the set he picks for it (suggestedPack).
//   2. Get Bob ready, the way the window builds it (public/equip.js readyList, from the release itself), cut to the
//      brain in the set's "bob" slot and the programs it runs on. Bob downloads them and fills the slots himself.
//   3. "hi" through Bob's chat (warm-up, loads the brain with Bob's own engine settings; not timed).
//   4. Bob's engine as he started it: its command line, /props, the build it reports.
//   5. One short held-out tool job (repo-jobs --held, the first job, Effort medium) through Bob's real turn loop
//      (do-jobs.mjs) against Bob's running engine.
//   6. One long read (the 32K cut of long-text.md plus one question; 16K when Bob's context is smaller).
//   7. One everyday turn, 3 rounds, for writing speed.
// Dec 20 (card size test, Bob main + Lamplight): no time or token limits anywhere (the owner's rules: a cap ruins the
// result). A stuck step is caught instead: a download under the floor (--dl-min-mbs, 20 MB/s over 5 minutes, from
// 3 minutes in) exits 3 and the pod script stops the whole run; everything else is caught by kit-common's quiet stop.
// --arm cuda|vulkan names which engine Bob runs (tier-sweep-pod.sh swaps it with Bob's own installer).
// Before each timed step the card cools under 50 C and idles 60 s (the owner's speed-test rule; max 5 min waiting).
// Bob's idle clock is kept running (/api/wake every 60 s, what typing does), so he doesn't let go of his brain mid-step.
// Writes <out>/row.json and <out>/row.md. Nothing here is uploaded or taught.
//   node drive.mjs --bob-url http://127.0.0.1:7811 --rel <release app> --harness <harness app> --out <dir> --tier <id>
//        --label <text> [--arm cuda|vulkan] [--card-gb N --simulated] [--ballast-file f] [--mock] [--dl-min-mbs 20]
//        [--skip-get-ready] (a later arm on the same home: the brain is already here)
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync, spawn } from 'node:child_process';

const argv = process.argv.slice(2);
const A = Object.fromEntries(argv.map((a, i) => a.startsWith('--') ? [a.slice(2), argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true] : null).filter(Boolean));
const BOB = A['bob-url'] || 'http://127.0.0.1:7811';
const OUT = path.resolve(A.out || 'tier-out'); fs.mkdirSync(OUT, { recursive: true });
const MOCK = A.mock === true;
const ARM = A.arm && A.arm !== true ? String(A.arm) : 'cuda';
const row = { tier: A.tier || '', arm: ARM, label: A.label || '', simulated: A.simulated === true, card_gb_sim: A['card-gb'] ? Number(A['card-gb']) : null, started: new Date().toISOString(), steps: {}, notes: [] };
// a labelled stand-in setting for this row only (the kit's CPU_STANDIN_ENV), never one of Bob's defaults
if (A.standin && A.standin !== true) { row.standin = String(A.standin); row.standin_why = A['standin-why'] && A['standin-why'] !== true ? String(A['standin-why']) : ''; row.notes.push(`STAND-IN, not a Bob default: the engine ran ${/^without /.test(row.standin) ? row.standin : `with ${row.standin}`}${row.standin_why ? ` (${row.standin_why})` : ''}`); }
const logf = path.join(OUT, 'drive.log');
const say = (...m) => { const l = `${new Date().toISOString().slice(11, 19)} ${m.join(' ')}`; console.log(l); fs.appendFileSync(logf, l + '\n'); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const save = () => fs.writeFileSync(path.join(OUT, 'row.json'), JSON.stringify(row, null, 1));
const H = { 'content-type': 'application/json', 'x-bob': '1' };
async function bob(p, body, ms = 30000) {
  const r = await fetch(BOB + p, { method: body ? 'POST' : 'GET', headers: H, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(ms) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  if (!r.ok) throw new Error(`${p}: ${r.status} ${t.slice(0, 200)}`);
  return j;
}
function smi(q) { // the REAL card (never the shim), or null
  try { return execFileSync(process.env.NVSMI_REAL || 'nvidia-smi', [`--query-gpu=${q}`, '--format=csv,noheader,nounits'], { encoding: 'utf8', timeout: 5000 }).split('\n')[0].split(',').map((s) => s.trim()); } catch { return null; }
}
// A failed check: the row says where and why, and the exit code tells the pod script to stop the whole run (rule: a
// failed check stops the run). 3 = a download under the floor (the progress watchdog), 2 = any other failed check.
function fail(step, why, code = 2) { row.result = 'fail'; row.failed_at = step; row.why = String(why).slice(0, 400); row.stop_run = true; say(`FAILED ${step}: ${row.why}`); finish(); process.exit(code); }

// The engine Bob started: the llama-server process, its command line and port
function engineProc() {
  const out = [];
  for (const d of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue;
    let cmd; try { cmd = fs.readFileSync(`/proc/${d}/cmdline`, 'utf8').split('\0').filter(Boolean); } catch { continue; }
    if (!cmd.length) continue;
    const exe = path.basename(cmd[0]), script = path.basename(cmd[1] || '');
    if (exe === 'llama-server' || (MOCK && script === 'fake-engine.py')) out.push({ pid: Number(d), args: MOCK && script === 'fake-engine.py' ? cmd.slice(1) : cmd });
  }
  // the chat brain: the one not started as an embedder (Bob's embedding server runs with --embedding)
  const main = out.filter((p) => !p.args.includes('--embedding') && !p.args.includes('--embeddings'));
  const p = main[0] || null;
  if (!p) return null;
  const opt = (...n) => { for (const k of n) { const i = p.args.indexOf(k); if (i >= 0) return p.args[i + 1]; } return null; };
  return { ...p, port: Number(opt('--port')) || 8091, ctx: Number(opt('-c', '--ctx-size')) || null, model: opt('-m', '--model'), all: out.length };
}
let keepAwake = null;
const awake = (on) => { clearInterval(keepAwake); if (on) keepAwake = setInterval(() => bob('/api/wake', {}).catch(() => {}), 60000); };

async function coolDown(what) {
  if (MOCK || !smi('temperature.gpu')) return;
  const t0 = Date.now(); let t = Number(smi('temperature.gpu')?.[0]);
  while (t >= 50 && Date.now() - t0 < 240000) { await sleep(5000); t = Number(smi('temperature.gpu')?.[0]); }
  await sleep(60000);
  const g = smi('temperature.gpu,clocks.sm,memory.used'), rs = reasonsNow();
  row.steps[what] = { ...(row.steps[what] || {}), start_temp_c: Number(g?.[0]), start_sm_mhz: Number(g?.[1]), start_throttle: rs, waited_s: Math.round((Date.now() - t0) / 1000) };
  say(`${what}: card ${g?.[0]} C, ${g?.[1]} MHz after ${Math.round((Date.now() - t0) / 1000)} s cool-down`);
}
async function engine(port, body) { // no time limit (see the top)
  const r = await fetch(`http://127.0.0.1:${port}${body.__path || '/v1/chat/completions'}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, __path: undefined }) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  if (!r.ok) throw new Error(`engine ${r.status} ${t.slice(0, 200)}`);
  return j;
}

// A streamed answer with a loop guard in place of a token cap: the answer runs until the brain ends it, unless its last
// part is one short piece repeated 4 times or more (then it is stopped and marked "looped", never counted as a speed).
export function looped(text) {
  const t = text.slice(-1600);
  for (let n = 8; n <= 400; n++) { if (t.length < n * 4) break; const u = t.slice(-n); if (t.slice(-n * 4) === u.repeat(4)) return true; }
  return false;
}
async function engineStream(port, body) {
  const ac = new AbortController();
  const r = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, stream: true, timings_per_token: false }), signal: ac.signal });
  if (!r.ok) throw new Error(`engine ${r.status} ${(await r.text()).slice(0, 200)}`);
  let text = '', timings = null, buf = '', loop = false, lastCheck = 0;
  try {
    for await (const c of r.body) {
      buf += Buffer.from(c).toString('utf8');
      let i; while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line.startsWith('data:') || line === 'data: [DONE]') continue;
        let j; try { j = JSON.parse(line.slice(5)); } catch { continue; }
        text += j.choices?.[0]?.delta?.content || j.choices?.[0]?.delta?.reasoning_content || '';
        if (j.timings) timings = j.timings;
      }
      if (text.length - lastCheck > 200) { lastCheck = text.length; if (looped(text)) { loop = true; ac.abort(); break; } }
    }
  } catch (e) { if (!loop) throw e; }
  return { text, timings, looped: loop };
}

function finish() {
  awake(false);
  row.ended = new Date().toISOString();
  try { row.card_log = cardSummary(); } catch (e) { row.notes.push(`card log: ${e.message}`); }
  row.pass_rule = 'loads, peak under card - 512 MiB, no crash, no reload during a job, no broken tool call, tool job right';
  if (!row.result) {
    const c = row.card_log || {};
    const checks = { loads: !!row.steps.warmup?.ok, peak_under_budget: c.peak_under_budget !== false, no_crash: !row.engine_crashes, no_reload: !row.engine_reloads, tool_calls_clean: (row.steps.tool_job?.bad_calls ?? 1) === 0, tool_job_right: row.steps.tool_job?.pass === true };
    row.checks = checks; row.result = Object.values(checks).every(Boolean) ? 'pass' : 'fail';
  }
  save(); fs.writeFileSync(path.join(OUT, 'row.md'), rowMd(row));
  say(`row: ${row.result}${row.failed_at ? ` (${row.failed_at})` : ''} -> ${path.join(OUT, 'row.json')}`);
}
// card.csv (tier-run.sh, every second, REAL card): time,used_mib,total_mib,temp_c,sm_mhz,mem_mhz,power_w,util_pct,ram_free_mib,throttle_mask
// The driver's clock event (throttle) reasons, nvidia-smi's bit mask: idle and app clocks are normal; the rest slow the card.
export const REASONS = [[0x1, 'idle'], [0x2, 'app clocks'], [0x4, 'power cap'], [0x8, 'hardware slowdown'], [0x10, 'sync boost'], [0x20, 'software thermal'], [0x40, 'hardware thermal'], [0x80, 'power brake'], [0x100, 'display clocks']];
const SLOWING = 0x4 | 0x8 | 0x20 | 0x40 | 0x80;
export function reasonNames(mask) { const m = Number(mask); return Number.isFinite(m) ? REASONS.filter(([b]) => m & b).map(([, n]) => n) : []; }
function reasonsNow() { const r = A['reasons-field'] && A['reasons-field'] !== true ? smi(A['reasons-field'])?.[0] : null; return r ? { mask: r, names: reasonNames(parseInt(r, 16)) } : null; }
function cardSummary() {
  const f = path.join(OUT, 'card.csv'); if (!fs.existsSync(f)) return null;
  const rows = fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n').split('\n').slice(1).filter(Boolean).map((l) => l.split(',').map((s) => s.trim()));
  const n = (i) => rows.map((r) => (r[i] === undefined || r[i] === '' ? NaN : Number(r[i]))).filter(Number.isFinite);
  const held = Number(ballastInfo()?.held_mib) || 0;
  const used = n(1).map((v) => v - held), ram = n(8), temp = n(3), sm = n(4), util = n(7);
  const total = row.simulated ? row.card_gb_sim * 1024 : A['no-card'] ? 0 : Math.max(0, ...n(2));
  if (!used.length && !ram.length) return null;
  const masks = rows.map((r) => r[9]).filter((x) => x && /^0x[0-9a-f]+$/i.test(x)).map((x) => parseInt(x, 16));
  const throttle = masks.length ? Object.fromEntries(REASONS.map(([b, nm]) => [nm, masks.filter((m) => m & b).length]).filter(([, k]) => k)) : null;
  const slowed = masks.filter((m) => m & SLOWING).length;
  const peak = used.length ? Math.max(...used) : null, budget = total ? total - 512 : null;
  return { samples: rows.length, card_mib: total || null, ballast_mib: held || 0, peak_mib: peak, budget_mib: budget, peak_under_budget: peak === null || budget === null ? null : peak < budget,
    temp_c: temp.length ? [Math.min(...temp), Math.max(...temp)] : null, sm_mhz: sm.length ? [Math.min(...sm), Math.max(...sm)] : null, ram_free_min_mib: ram.length ? Math.min(...ram) : null,
    busy_pct: util.length ? Math.round(100 * util.filter((u) => u >= 50).length / util.length) : null, throttle_field: A['reasons-field'] && A['reasons-field'] !== true ? A['reasons-field'] : null, throttle_seconds: throttle, slowed_seconds: masks.length ? slowed : null };
}
function ballastInfo() { try { return JSON.parse(fs.readFileSync(A['ballast-file'], 'utf8')); } catch { return null; } }
function rowMd(r) {
  const c = r.card_log || {}, s = r.steps, e = r.engine || {};
  const t = (x) => (x === undefined || x === null ? '-' : x);
  return `# ${r.label || r.tier} (${r.arm === 'vulkan' ? 'Vulkan' : r.card?.real_mib ? 'CUDA' : 'processor'}): ${String(r.result || '').toUpperCase()}${r.failed_at ? ` at ${r.failed_at}` : ''}\n\n` +
    `| | |\n|---|---|\n` +
    [['Card', `${t(r.card?.name)}${r.simulated ? ` (simulated ${r.card_gb_sim} GB on a ${Math.round((r.card?.real_mib || 0) / 1024)} GB card)` : ''}`],
      ['Pod RAM', `${t(r.pod_ram_gb)} GB`], ['Bob release', t(r.bob_release)], ['Engine', `${t(e.engine_id)} ${t(e.build)} (${t(e.build_info)}), backend ${t(e.backend)}`],
      ['Set Bob picked', `${t(r.hardware?.suggestedPack)} (Bob saw ${t(r.hardware?.vramGB)} GB card, ${t(r.hardware?.ramGB)} GB RAM)`],
      ['Brain', `${t(r.brain?.name)} (${t(r.brain?.file)})`], ['Context Bob set', t(e.ctx)],
      ['Reading t/s', `${t(s.long_read?.read_tps)} over ${t(s.long_read?.tokens)} tokens`], ['Writing t/s', t(s.everyday?.write_tps_median)],
      ['Card peak / budget', `${t(c.peak_mib)} / ${t(c.budget_mib)} MiB (${c.peak_under_budget === false ? 'OVER' : 'under'})`],
      ['Spill', t(e.spill)], ['Reloads / crashes', `${r.engine_reloads || 0} / ${r.engine_crashes || 0}`],
      ['Tool job', `${s.tool_job?.pass === true ? 'pass' : s.tool_job?.pass === false ? 'fail' : '-'} (${t(s.tool_job?.calls)} calls, ${t(s.tool_job?.bad_calls)} bad)`],
      ['Card C / MHz', `${(c.temp_c || []).join('-') || '-'} C, ${(c.sm_mhz || []).join('-') || '-'} MHz`],
      ['Throttle reasons (seconds)', c.throttle_seconds ? `${Object.entries(c.throttle_seconds).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}; slowed ${c.slowed_seconds} s of ${c.samples}` : 'not logged'],
      ['Minutes', t(r.minutes)], ['Dollars', r.dollars_per_hour ? (r.dollars_per_hour * (r.minutes || 0) / 60).toFixed(2) : '-']]
      .map(([a, b]) => `| ${a} | ${b} |`).join('\n') + '\n' + (r.simulated ? '\nSimulated card: fit, pick, spill and crashes are real; speed is the bigger card\'s, so it is not a result for this tier.\n' : '') +
    (r.why ? `\nWhy: ${r.why}\n` : '') + (r.notes.length ? `\nNotes:\n${r.notes.map((n) => `- ${n}`).join('\n')}\n` : '');
}

// ---------------------------------------------------------------------------------------------------------------
const t0 = Date.now();
row.dollars_per_hour = Number(process.env.RUNPOD_COST_PER_HR || 0) || null;
row.pod_ram_gb = Math.round(Number(fs.readFileSync('/proc/meminfo', 'utf8').match(/MemTotal:\s+(\d+)/)?.[1] || 0) / 1024 / 1024);
{ const g = smi('name,memory.total,driver_version'); row.card = A['no-card'] ? { name: 'none (processor only)', hidden: g ? `${g[0]} on the pod, hidden from Bob and his engine; its log shows it stayed unused` : null } : g ? { name: g[0], real_mib: Number(g[1]), driver: g[2] } : { name: 'none (processor only)' }; }
if (row.simulated) row.ballast = ballastInfo();

// 1. Bob up, his hardware check and pick
for (let i = 0; i < 60; i++) { try { await bob('/api/status'); break; } catch { await sleep(2000); } }
try { const v = (await bob('/api/status')).version; row.bob_release = typeof v === 'object' ? v.label || v.version || JSON.stringify(v) : v; } catch (e) { fail('bob-start', e.message); }
const hw = await bob('/api/hardware').catch((e) => fail('hardware', e.message));
row.hardware = hw; say(`Bob ${row.bob_release}: card ${hw.gpu?.name || 'none'} ${hw.vramGB ?? '-'} GB, RAM ${hw.ramGB} GB, set ${hw.suggestedPack}`);
if (row.simulated && hw.vramGB !== row.card_gb_sim) fail('simulation', `Bob saw a ${hw.vramGB} GB card, not the simulated ${row.card_gb_sim} GB (shim not on Bob's PATH?)`);

// 2b. An extra row (--own-brain <gguf>, --own-name): a brain that isn't in Bob's catalog, added the way a person adds one
// (Settings, Brains, a brain of your own) and set as Bob's brain. Bob then picks its settings and fit (GUPPI) himself.
// The engine is the one this tier's default rows already got ready; nothing else is downloaded.
let ownBrain = null;
if (A['own-brain'] && A['own-brain'] !== true) {
  const gguf = path.resolve(A['own-brain']);
  if (!fs.existsSync(gguf)) fail('own-brain', `no file ${gguf}`);
  // the second engine's row finds it already on Bob's list (same home): use that entry
  let add = await bob('/api/own-models', { gguf, name: A['own-name'] && A['own-name'] !== true ? A['own-name'] : '' }).catch((e) => /already on Bob's list/.test(e.message) ? null : fail('own-brain', `Bob would not add it: ${e.message}`));
  if (!add) { const known = (await bob('/api/models', null, 60000)).models.find((x) => String(x.id).startsWith('own-') && JSON.stringify(x).includes(JSON.stringify(gguf).slice(1, -1))); add = known ? { added: { id: known.id, name: known.name } } : null; }
  const id = add?.added?.id || fail('own-brain', `Bob did not add it: ${JSON.stringify(add).slice(0, 200)}`);
  const role = await bob('/api/models/role', { job: 'bob', value: id }).catch((e) => fail('own-brain', `Bob would not use it: ${e.message}`));
  const parts = fs.readdirSync(path.dirname(gguf)).filter((f) => f.endsWith('.gguf'));
  ownBrain = { id, name: add.added.name, file: path.basename(gguf), files: parts, sizeGB: +(parts.reduce((n, f) => n + fs.statSync(path.join(path.dirname(gguf), f)).size, 0) / 1e9).toFixed(1), slots: ['bob'], own: true, needsEngine: role?.needsEngine || null };
  say(`own brain: ${ownBrain.name} (${id}, ${ownBrain.sizeGB} GB, ${parts.join(' + ')})${ownBrain.needsEngine ? `; Bob says it needs the ${ownBrain.needsEngine} engine` : ''}`);
}

// 2. Get Bob ready, cut to the bob-slot brain and its programs
const eq = await import(pathToFileURL(path.join(path.resolve(A.rel), 'public', 'equip.js')).href);
let models = await bob('/api/models', null, 60000);
if (!ownBrain) {
const pack = models.packs.find((p) => p.id === hw.suggestedPack) || fail('pack', `no set ${hw.suggestedPack} in the catalog`);
const brainId = Object.entries(pack.slots || {}).find(([, s]) => s.includes('bob'))?.[0] || fail('pack', `set ${pack.id} has no bob slot`);
const rows = eq.readyList({ pack, models: models.models, engines: models.engines || [], hw: { ...hw, nvidia: Boolean(hw.gpu && !hw.gpu.integrated && !hw.gpu.unified) } });
const full = eq.readyOrder(rows, eq.readyDefaults(rows));
const br = rows.find((r) => r.id === brainId) || fail('ready-list', `${brainId} is not on Bob's Get Bob ready list`);
if (br.blocked) fail('ready-list', `${brainId}: ${br.blocked}`);
const ids = [...br.needs.filter((id) => rows.find((r) => r.id === id && !r.here)), ...(br.here ? [] : [brainId])];
const equip = { [brainId]: pack.slots[brainId] };
const m = models.models.find((x) => x.id === brainId);
row.brain = { id: brainId, name: m?.name, sizeGB: m?.sizeGB, slots: pack.slots[brainId] };
row.get_ready_full = { ids: full.ids, sizeGB: full.sizeGB, note: 'what the window ticks by default; the sweep downloads only the bob-slot brain and its programs' };
row.downloads = { ids, equip };
say(`set ${pack.id}: bob slot = ${brainId} (${m?.sizeGB} GB); downloading ${ids.join(', ') || 'nothing (all here)'}`);
save();
if (MOCK && !br.here) { // dry run: huggingface.co is not reachable from the cloud, so a stand-in file goes where Bob saves the brain
  const { saveNameOf } = await import(pathToFileURL(path.join(path.resolve(A.rel), 'src', 'models.js')).href);
  for (const f of (JSON.parse(fs.readFileSync(path.join(path.resolve(A.rel), 'catalog.json'), 'utf8')).models.find((x) => x.id === brainId)?.files || [])) {
    const p = path.join(path.resolve(A.data, '..'), 'models', 'bob', m.category, saveNameOf(f)); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, 'GGUF mock');
  }
  await bob('/api/models/scan', {}).catch(() => {}); ids.splice(ids.indexOf(brainId), 1);
  await bob('/api/models/role', { job: 'bob', value: brainId }).catch((e) => row.notes.push(`mock role: ${e.message}`));
  row.notes.push('MOCK: the brain is a stand-in file (no download)');
}
if (ids.length && A['skip-get-ready'] !== true) {
  await bob('/api/models/download', { ids, equip }).catch((e) => fail('download', e.message));
  // Progress watchdog, not a clock: Bob's own byte counts every 10 s; from 3 minutes in, the last 5 minutes must average
  // at least --dl-min-mbs MB/s (kit-common's KC_DL_MIN_MBS floor, 20 MB/s by default), or the run stops.
  const dl0 = Date.now(), floor = Number(A['dl-min-mbs'] || process.env.KC_DL_MIN_MBS || 20), seen = [];
  for (;;) {
    await sleep(MOCK ? 1000 : 10000);
    const list = await bob('/api/downloads').catch(() => null);
    const mine = (Array.isArray(list) ? list : list?.list || []).filter((d) => ids.includes(d.id));
    const bad = mine.find((d) => d.state === 'failed');
    if (bad) fail('download', `${bad.id}: ${bad.error || 'failed'}`);
    if (mine.length && mine.every((d) => d.state === 'done')) break;
    if (!mine.length) { models = await bob('/api/models', null, 60000); if (ids.every((id) => id.startsWith('engine:') ? (models.engines || []).find((e) => 'engine:' + e.id === id)?.installed : models.models.find((x) => x.id === id)?.status?.state === 'installed')) break; }
    const now = Date.now(), got = mine.reduce((n, d) => n + (Number(d.done) || 0), 0) + (seen.length ? 0 : 0);
    seen.push([now, got]); while (seen.length > 1 && now - seen[0][0] > 300000) seen.shift();
    const span = (now - seen[0][0]) / 1000, mbs = span > 0 ? (got - seen[0][1]) / span / 1048576 : 0;
    if (!MOCK && seen.length % 6 === 0) fs.appendFileSync(path.join(OUT, 'download-rate.log'), `${new Date().toISOString()} ${mbs.toFixed(1)} MB/s over ${Math.round(span)} s, ${(got / 1073741824).toFixed(2)} GB\n`);
    if (!MOCK && now - dl0 >= 180000 && span >= 60 && mbs < floor) {
      fs.writeFileSync(path.join(OUT, 'DOWNLOAD-SLOW.txt'), `${new Date().toISOString()} ${mbs.toFixed(1)} MB/s over ${Math.round(span)} s (floor ${floor} MB/s): ${JSON.stringify(mine.map((d) => [d.id, d.state, d.done, d.total]))}\n`);
      fail('download', `too slow: ${mbs.toFixed(1)} MB/s over the last ${Math.round(span)} s (floor ${floor} MB/s)`, 3);
    }
  }
  row.steps.download = { minutes: +((Date.now() - dl0) / 60000).toFixed(1) };
  say(`downloads done in ${row.steps.download.minutes} min`);
}
} else { row.brain = ownBrain; row.downloads = { ids: [], note: 'own brain: fetched by the pod script, checked by size' }; save(); }
const brainId = row.brain.id;
models = await bob('/api/models', null, 60000);
if (A['ready-only'] === true) { // the pod script swaps the engine next and runs again: this row only records the get-ready
  row.engines_here = (models.engines || []).filter((e) => e.installed).map((e) => `${e.id}${e.version ? ' ' + e.version : ''}`);
  row.result = 'ready'; save(); say(`ready: ${row.engines_here.join(', ')}`); process.exit(0);
}
row.active = models.active; if (!ownBrain) row.brain.file = path.basename(Object.values(models.models.find((x) => x.id === brainId)?.status?.located || {})[0] || '');
const be = (models.engines || []).find((e) => e.id === 'brainengine'), lc = (models.engines || []).find((e) => e.id === 'llamacpp');
row.engines_here = (models.engines || []).filter((e) => e.installed).map((e) => `${e.id}${e.version ? ' ' + e.version : ''}`);

// 3. warm-up through Bob's own chat: loads the brain with his own settings
awake(true);
async function chat(text) { // no time limit: a stuck load is caught by the pod's quiet stop
  const sid = `tier-${row.tier}`;
  const before = ((await bob(`/api/history?session=${sid}`).catch(() => [])) || []).length;
  await bob('/api/chat', { sessionId: sid, text, effort: 'low' });
  const c0 = Date.now();
  for (;;) {
    await sleep(MOCK ? 500 : 3000);
    const h = (await bob(`/api/history?session=${sid}`).catch(() => [])) || [];
    const last = h.slice(before).reverse().find((x) => x.role === 'assistant' || x.from === 'bob' || x.who === 'bob');
    // Dec 23 2026: a reply Bob could not give comes back empty with his reason in "correction" (c5: "Couldn't start
    // llama-server (spawn ... ENOENT)"); keep it, so a failed load says why
    if (last && (last.done !== false)) return { ms: Date.now() - c0, text: String(last.content ?? last.text ?? '').slice(0, 400), correction: last.correction ? String(last.correction).slice(0, 600) : '' };
  }
}
let eng = null;
try {
  const w = await chat('hi');
  eng = engineProc();
  row.steps.warmup = { ok: Boolean(eng), seconds: Math.round(w.ms / 1000), answer: w.text, ...(w.correction ? { bob_said: w.correction } : {}) };
  say(`warm-up: answered in ${row.steps.warmup.seconds} s: ${w.text.slice(0, 80)}${w.correction ? ` | Bob said: ${w.correction.replace(/\s+/g, ' ').slice(0, 300)}` : ''}`);
} catch (e) { row.steps.warmup = { ok: false, why: e.message }; }
eng = eng || engineProc();
if (!eng) {
  // the engine's own last words go in the summary line, so a failed pod says why without its files
  // Bob writes <inn>/bob/llama-server-load-failed.txt (time, model, why; the exact start command; the engine's output).
  // Dec 23 2026: it was looked for in <inn> only, so every failed pod said "no load-failed file".
  let fails = [], why = '';
  for (const d of [A.data, A.data && path.join(A.data, 'bob')].filter(Boolean)) { try { for (const f of fs.readdirSync(d)) if (/load-failed/.test(f)) fails.push(path.join(d, f)); } catch {} }
  for (const f of fails) { try { const t = fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'), L = t.split('\n'); fs.writeFileSync(path.join(OUT, path.basename(f)), t); fs.writeFileSync(path.join(OUT, 'engine-start-command.txt'), (L[1] || '') + '\n'); why = why || L[0].slice(0, 200) + ' | ' + L.filter((l) => /GGML_ASSERT|Aborted|error|fail|cannot|not found|No such|out of memory|killed|signal/i.test(l) && !/^#\d/.test(l)).slice(-3).join(' | ').slice(0, 400); } catch {} }
  const said = row.steps.warmup?.bob_said ? ` Bob said: ${row.steps.warmup.bob_said.replace(/\s+/g, ' ').slice(0, 300)}` : '';
  fail('load', `Bob's engine is not running after the warm-up${fails.length ? ` (failure saved: ${fails.map((f) => path.basename(f)).join(', ')}): ${why}` : ' (no load-failed file)'}${said}`);
}

// 4. the engine as Bob started it
const props = await fetch(`http://127.0.0.1:${eng.port}/props`).then((r) => r.json()).catch(() => ({}));
const has = (...k) => k.some((x) => eng.args.includes(x));
const cpuMoe = (() => { const i = eng.args.findIndex((a) => a === '--n-cpu-moe' || a === '-ncmoe'); return i >= 0 ? eng.args[i + 1] : null; })();
const ngl = (() => { const i = eng.args.findIndex((a) => a === '-ngl' || a === '--n-gpu-layers' || a === '--gpu-layers'); return i >= 0 ? eng.args[i + 1] : null; })();
row.engine = { pid: eng.pid, exe: eng.args[0], args: eng.args.slice(1).join(' '), port: eng.port, ctx: props.default_generation_settings?.n_ctx || eng.ctx, build_info: props.build_info || null,
  engine_id: /brain-engine/.test(eng.args[0]) ? 'brainengine' : 'llamacpp', build: (be?.installed ? be.version : lc?.version) || null, servers: eng.all,
  ngl, n_cpu_moe: cpuMoe, override_tensors: has('-ot', '--override-tensor') ? 'yes' : 'no',
  spill: row.card.real_mib ? (cpuMoe && cpuMoe !== '0' ? `yes (${cpuMoe} expert layers on the processor)` : has('-ot', '--override-tensor', '--cpu-moe', '-cmoe') ? 'yes (tensors on the processor)' : ngl !== null && ngl !== '99' && ngl !== '999' && ngl !== '-1' && ngl !== 'all' ? `yes (-ngl ${ngl})` : 'no') : 'n/a (processor only)' };
// which backend the engine folder carries: the Vulkan arm must run a Vulkan-only engine (the files an AMD or Intel PC
// gets), the CUDA arm Bob's own NVIDIA pick
{
  // Bob's engine folder (<home>/brain-engine; the dry run's stand-in runs from there too), else where the program is
  const edir = A.data && fs.existsSync(path.join(path.dirname(path.resolve(A.data)), 'brain-engine')) ? path.join(path.dirname(path.resolve(A.data)), 'brain-engine') : path.dirname(eng.args[0]);
  let files = []; try { files = fs.readdirSync(edir); } catch {}
  row.engine.dir = edir;
  if (path.basename(edir) === 'brain-engine') row.engine.engine_id = 'brainengine';
  const vk = files.some((f) => /^libggml-vulkan\.so/.test(f)), cu = files.some((f) => /^libggml-cuda\.so/.test(f));
  row.engine.backend = cu && vk ? 'cuda+vulkan' : cu ? 'cuda' : vk ? 'vulkan' : 'cpu';
  row.engine.lamplight_vulkan_json = files.includes('lamplight-vulkan.json');
  try { row.engine.marker = JSON.parse(fs.readFileSync(path.join(edir, 'bob-brainengine.json'), 'utf8')); } catch {}
  if (ARM === 'vulkan' && row.engine.backend !== 'vulkan') fail('arm', `the Vulkan arm's engine folder is ${row.engine.backend}, not Vulkan only`);
  if (ARM === 'cuda' && (row.card.real_mib || MOCK) && row.engine.backend !== 'cuda') fail('arm', `the CUDA arm's engine folder is ${row.engine.backend}`);
}
say(`engine: pid ${eng.pid} port ${eng.port} ctx ${row.engine.ctx} ${row.engine.build_info || ''} backend ${row.engine.backend} spill ${row.engine.spill}`);
save();
const pidNow = () => engineProc()?.pid || null;
const checkEngine = (what) => { const p = pidNow(); if (p !== eng.pid) { if (p) { row.engine_reloads = (row.engine_reloads || 0) + 1; row.notes.push(`${what}: the engine was started again (pid ${eng.pid} -> ${p})`); eng = engineProc(); } else { row.engine_crashes = (row.engine_crashes || 0) + 1; row.notes.push(`${what}: the engine was not running afterwards`); } } };

// 5. one short held-out tool job through Bob's real turn loop
await coolDown('tool_job');
{
  const lab = path.join(path.resolve(A.harness), 'model-lab');
  const jobs = A.jobs || path.join(OUT, '..', 'jobs', 'repo.jsonl');
  const dir = `tier-${row.tier}`;
  const j0 = Date.now();
  const r = await new Promise((res) => {
    // Dec 23 2026 (step 1): the tool job ran Bob's turn loop from the harness's own copy of Bob (1.5.244), not the Bob
    // under test, and the harness was never told the brain, so Gemma and Qwen 4 rows were asked the Qwen 3.6 way. It now
    // uses the tested Bob's own src (--bob <rel>) and names the brain (LAB_MODEL_NAME), so the harness picks its family.
    const c = spawn(process.execPath, ['do-jobs.mjs', '--url', `http://127.0.0.1:${eng.port}`, '--bob', A.rel && A.rel !== true ? path.resolve(A.rel) : '..', '--jobs', jobs, '--dir', dir, '--out', OUT, '--count', '1', '--effort', 'medium', '--solo-effort', '--parallel', '1', '--want-shapes', '4', '--max', 'bob', '--job-minutes', '0', '--hours', '0', '--world-stop', 'off', '--search-stop', 'off'], { cwd: lab, env: { ...process.env, LAB_MODEL_NAME: [row.brain?.name, row.brain?.file, path.basename(eng.model || '')].filter(Boolean).join(' ') }, stdio: ['ignore', fs.openSync(path.join(OUT, 'tool-job.log'), 'a'), fs.openSync(path.join(OUT, 'tool-job.log'), 'a')] });
    c.on('exit', (code) => res(code));
  });
  const runs = path.join(OUT, dir, 'runs.jsonl');
  const lines = fs.existsSync(runs) ? fs.readFileSync(runs, 'utf8').replace(/\r\n/g, '\n').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  const calls = lines.reduce((n, x) => n + (x.steps || []).reduce((k, s) => k + (s.calls || []).length, 0), 0);
  const tj = { exit: r, runs: lines.length, calls, seconds: Math.round((Date.now() - j0) / 1000), job: lines[0]?.id || null };
  try {
    execFileSync(process.execPath, ['repo-score.mjs', '--runs', runs, '--out', path.join(OUT, 'repo-score')], { cwd: lab, stdio: 'ignore' });
    const sc = JSON.parse(fs.readFileSync(path.join(OUT, 'repo-score', 'repo-score.json'), 'utf8'));
    const one = (sc[dir]?.scores || Object.values(sc)[0]?.scores || [])[0] || {};
    tj.pass = one.verdict === 'pass';
    tj.score = { verdict: one.verdict || null, work: one.work ?? null, why: (one.why || []).slice(0, 4) };
    if (one.verdict === 'world') row.notes.push('tool job: the test world decided the run (not the brain): rerun it');
  } catch (e) { tj.score_error = String(e.message).slice(0, 200); }
  try {
    execFileSync(process.execPath, ['tool-faults.mjs', '--runs', `tier=${runs}`, '--out', path.join(OUT, 'tool-faults')], { cwd: lab, stdio: 'ignore' });
    const tf = JSON.parse(fs.readFileSync(path.join(OUT, 'tool-faults', 'tool-faults.json'), 'utf8'));
    const k = tf.sets?.[0]?.kinds || {};
    // broken calls: a call the brain wrote wrong (form, JSON, name, inputs). A tool that answered "Error" to a sensible
    // call, a repeat or a wrong group are counted beside them, not as broken.
    const BROKEN = ['text_lost', 'in_thinking', 'call_cut', 'bad_json', 'double_encoded', 'args_not_object', 'unknown_tool', 'not_offered', 'bounced_inputs', 'missing_input', 'extra_input_name', 'input_problem'];
    tj.bad_calls = BROKEN.reduce((n, x) => n + (Number(k[x]) || 0), 0);
    tj.fault_kinds = Object.fromEntries(Object.entries(k).filter(([, v]) => v));
    tj.shape_mismatch = tf.sets?.[0]?.shape_mismatch ?? null;
  } catch (e) { tj.faults_error = String(e.message).slice(0, 200); }
  // which family the harness asked the brain as, and whose Bob ran the turn loop (must be the Bob under test)
  if (lines[0]) { tj.family = lines[0].family; tj.bob_src = lines[0].bob_src; tj.brain_named = lines[0].brain; }
  row.steps.tool_job = { ...(row.steps.tool_job || {}), ...tj };
  say(`tool job ${tj.job}: ${tj.runs} run, ${calls} calls, pass ${tj.pass}, bad calls ${tj.bad_calls}, asked as ${tj.family || "?"} by Bob ${tj.bob_src?.version || "?"}`);
  checkEngine('tool job'); save();
}

// 6. one long read
await coolDown('long_read');
try {
  const ctx = Number(row.engine.ctx) || 8192;
  const want = ctx >= 40000 ? 32768 : ctx >= 20000 ? 16384 : Math.floor(ctx * 0.6);
  const text = fs.readFileSync(A.long || path.join(path.resolve(A.harness), 'model-lab', 'speed-plans', 'long-text.md'), 'utf8').replace(/\r\n/g, '\n');
  const toks = (await engine(eng.port, { __path: '/tokenize', content: text })).tokens || [];
  const cut = toks.length > want ? (await engine(eng.port, { __path: '/detokenize', tokens: toks.slice(0, want) })).content : text;
  const q = '\n\nIn one sentence: what is the text above mostly about?';
  const r = await engineStream(eng.port, { messages: [{ role: 'user', content: cut + q }], cache_prompt: false, chat_template_kwargs: { enable_thinking: false } });
  row.steps.long_read = { ...(row.steps.long_read || {}), tokens: r.timings?.prompt_n ?? null, asked_tokens: want, read_tps: r.timings?.prompt_per_second ? +r.timings.prompt_per_second.toFixed(1) : null, seconds: r.timings?.prompt_ms ? +(r.timings.prompt_ms / 1000).toFixed(1) : null, answer: r.text.slice(0, 300), looped: r.looped || undefined };
  say(`long read: ${row.steps.long_read.tokens} tokens at ${row.steps.long_read.read_tps} t/s`);
} catch (e) { row.steps.long_read = { ...(row.steps.long_read || {}), error: e.message.slice(0, 200) }; say(`long read failed: ${e.message}`); }
checkEngine('long read'); save();

// 7. one everyday turn, 3 rounds
await coolDown('everyday');
try {
  const w = [], words = [];
  for (let i = 0; i < 3; i++) {
    const r = await engineStream(eng.port, { messages: [{ role: 'user', content: 'Write about 300 words on how a lighthouse lens works, in plain words.' }], cache_prompt: false, chat_template_kwargs: { enable_thinking: false } });
    if (r.looped) { row.notes.push(`everyday round ${i + 1}: the answer looped, stopped by the loop guard (not counted)`); continue; }
    w.push(+(r.timings?.predicted_per_second || 0).toFixed(1)); words.push(r.timings?.predicted_n ?? null);
  }
  const s = [...w].sort((a, b) => a - b);
  row.steps.everyday = { ...(row.steps.everyday || {}), rounds: w, tokens: words, write_tps_median: s.length ? s[Math.floor((s.length - 1) / 2)] : null };
  say(`everyday: ${w.join(', ')} t/s (median ${row.steps.everyday.write_tps_median})`);
} catch (e) { row.steps.everyday = { ...(row.steps.everyday || {}), error: e.message.slice(0, 200) }; say(`everyday failed: ${e.message}`); }
checkEngine('everyday');
row.minutes = Math.round((Date.now() - t0) / 60000);
finish();
process.exit(0);

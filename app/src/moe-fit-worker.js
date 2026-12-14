// Dec 8 2026: the "Fit a big brain" job itself (src/moe-fit-build.js starts it, here or through the npc job queue).
// In order, each step saved as it ends so Stop and Resume carry on from the step that was going:
//   A  reroute off           the brain placed by the plan (experts streamed from the SSD only when it doesn't fit)
//   B  reroute on            the same, with rerouting (stand-ins); speed, right answers, same words as A
//   count                    B again with the engine's per-word stand-in log, to learn who stood in for whom
//   capture                  with Lamplight's llama-act-dump beside the engine (0327): the asks and B's answers read
//                            again a word at a time with rerouting on, saving what each expert really read, so the
//                            heal learns from real inputs (skipped, and the heal uses made-up ones, without it)
//   heal                     on the processor (src/moe-heal.js); the adapter saved next to the Lab's other adapters
//   C  reroute on + heal     B with the adapter
//   D  heal, reroute off     A with the adapter (does the adapter change the brain when nothing is rerouted?)
// The before and after table is report.json (and report.md). Nothing goes online and nothing is deleted. No cap on
// answer length (the owner's rule): a loop guard and a stall watch (no new word for 3 minutes) stop a stuck answer,
// and a stuck engine stops the whole job with the reason. Built-ins only; the job folder holds a copy of this file
// and the ones it imports.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { FIT_PROMPTS, passes, looping, armSummary, engineTotals, streamEnv, rerouteEnv } from './moe-fit.js';
import { parsePairs, runHeal, writeAdapter } from './moe-heal.js';

export const ARMS = {
  A: { label: 'Reroute off', reroute: false, heal: false },
  B: { label: 'Reroute on', reroute: true, heal: false },
  C: { label: 'Reroute on + heal', reroute: true, heal: true },
  D: { label: 'Heal, reroute off', reroute: false, heal: true }
};
export const STEPS = ['A', 'B', 'count', 'capture', 'heal', 'C', 'D'];
export const STALL_MS = 180e3;
const LOAD_MS = 15 * 60e3, CARD_WAIT_MS = 10 * 60e3;
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return d; } };
const writeJson = (f, v) => { fs.writeFileSync(f + '.part', JSON.stringify(v, null, 1)); fs.renameSync(f + '.part', f); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((resolve, reject) => { const s = net.createServer(); s.unref(); s.on('error', reject); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

// The engine's flags for one test (the same for every test but the adapter and the log level).
export function armArgs(job, port, { heal = false, adapter = '', lv = 4 } = {}) {
  const a = ['-m', job.brain.gguf, '--host', '127.0.0.1', '--port', String(port), '-c', String(job.ctx || 16384), '-np', '1', '--jinja', '--no-webui', '--fit', 'on', '-b', '2048', '-ub', '2048', '-lv', String(lv)];
  if (job.plan.where !== 'card' && job.cacheMiB > 0) a.push('--moe-cache-mib', String(job.cacheMiB), '--moe-cache-cpu-share', '0');
  if (heal && adapter) a.push('--lora-scaled', adapter, String(job.healScale || 1));
  return a;
}
// llama-act-dump's flags: the same placement as the tests, a word at a time so stand-ins play, the expert files only.
export function captureArgs(job, { prompts, out, layers }) {
  const a = ['-m', job.brain.gguf, '--act-prompts', prompts, '--act-out', out, '--act-layers', layers.join(','), '--act-max', '2048', '--act-step', '1', '--act-tensors', 'in,act', '--act-dtype', 'f16', '-c', '4096', '--fit', 'on', '-lv', '3'];
  if (job.plan.where !== 'card' && job.cacheMiB > 0) a.push('--moe-cache-mib', String(job.cacheMiB), '--moe-cache-cpu-share', '0');
  return a;
}
// One prompt a line; a new line inside is written \n and a backslash \\ (act-dump's own rule).
export const promptLine = (t) => String(t).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n');
export function armEnv(job, { reroute = false } = {}) {
  return { ...(job.baseEnv || {}), ...streamEnv(job.plan), ...(reroute ? rerouteEnv(job.plan) : {}), LLAMA_MOE_CACHE_LOG_EVERY: '64' };
}

// One answer, streamed, with the stall watch and the loop guard.
export async function ask(url, prompt, { fetchFn = fetch, stallMs = STALL_MS, now = Date.now, beat = () => {} } = {}) {
  const ctl = new AbortController();
  let last = now(), text = '', timings = null, looped = false, stalled = false;
  const watch = setInterval(() => { if (now() - last > stallMs) { stalled = true; ctl.abort(); } }, 1000);
  const t0 = now();
  try {
    const r = await fetchFn(`${url}/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: ctl.signal,
      body: JSON.stringify({ messages: [{ role: 'user', content: prompt.ask }], temperature: 0, seed: 1, stream: true, reasoning_effort: 'off', chat_template_kwargs: { enable_thinking: false } }) });
    if (!r.ok) throw new Error(`the engine answered ${r.status}`);
    const dec = new TextDecoder(); let buf = '';
    for await (const chunk of r.body) {
      last = now(); beat();
      buf += dec.decode(chunk, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line.startsWith('data:') || line === 'data: [DONE]') continue;
        let j = null; try { j = JSON.parse(line.slice(5)); } catch { continue; }
        text += j.choices?.[0]?.delta?.content || '';
        if (j.timings) timings = j.timings;
      }
      if (looping(text)) { looped = true; ctl.abort(); break; }
    }
  } catch (e) {
    if (!looped) return { id: prompt.id, error: stalled ? 'no new word for 3 minutes' : String(e.message || e).slice(0, 200), text, seconds: (now() - t0) / 1000 };
  } finally { clearInterval(watch); }
  return { id: prompt.id, text, pass: !looped && passes(prompt, text), looped, write: timings?.predicted_per_second ?? null, read: timings?.prompt_per_second ?? null, words: timings?.predicted_n ?? null, seconds: (now() - t0) / 1000 };
}

export async function runJob(file, { spawnFn = spawn, fetchFn = fetch, env = process.env, now = Date.now, heal = runHeal, saveAdapter = writeAdapter, log: logTo = null } = {}) {
  const dir = path.dirname(path.resolve(file));
  const job = readJson(file, null);
  if (!job?.brain?.gguf || !job.plan) throw new Error('The job file is missing its brain or plan.');
  const log = logTo || ((t) => { try { fs.appendFileSync(path.join(dir, 'log.txt'), `${new Date(now()).toISOString()} ${t}\n`); } catch {} });
  const stateFile = path.join(dir, 'state.json');
  const state = readJson(stateFile, { arms: {} });
  let live = { ...readJson(path.join(dir, 'live.json'), {}), pid: process.pid, at: now(), state: 'running', error: '' };
  const say = (patch) => { live = { ...live, ...patch, at: now() }; try { writeJson(path.join(dir, 'live.json'), live); } catch {} };
  const save = () => writeJson(stateFile, state);
  const beat = () => { if (env.NPC_QUEUE_HEARTBEAT) { try { const t = new Date(); fs.utimesSync(env.NPC_QUEUE_HEARTBEAT, t, t); } catch { try { fs.writeFileSync(env.NPC_QUEUE_HEARTBEAT, ''); } catch {} } } };
  const stopAsked = () => fs.existsSync(path.join(dir, 'stop'));
  const prompts = job.prompts?.length ? job.prompts : FIT_PROMPTS;
  const steps = job.plan.where === 'card' ? ['A'] : STEPS;
  let child = null;
  const kill = () => { if (child && child.exitCode === null) { try { child.kill(); } catch {} } };
  process.on('exit', kill);

  // One engine run: load, answer every prompt, stop. onErr gets the engine's log as it comes.
  async function engine(stepName, args, envAdd, onErr = null) {
    const port = Number(args[args.indexOf('--port') + 1]);
    log(`${stepName}: ${path.basename(job.exe)} ${args.join(' ')} ${Object.entries(envAdd).map(([k, v]) => `${k}=${v}`).join(' ')}`);
    let tail = '', all = '';
    child = spawnFn(job.exe, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true, env: { ...env, ...envAdd } });
    child.stderr?.on('data', (d) => { const s = String(d); tail = (tail + s).slice(-6000); if (!onErr) all = (all + s).slice(-200000); else onErr(s); });
    child.on?.('error', (e) => { tail += `\n${e.message}`; });
    let url = '';
    const t0 = now();
    while (now() - t0 < LOAD_MS && !stopAsked()) {
      if (child.exitCode !== null && child.exitCode !== undefined) break;
      try { const r = await fetchFn(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(3000) }); if (r.ok) { url = `http://127.0.0.1:${port}`; break; } } catch {}
      beat(); await sleep(1000);
    }
    if (stopAsked()) { kill(); return null; }
    if (!url) { kill(); throw new Error(`The brain didn't load for "${stepName}". The engine said: ${tail.split('\n').filter(Boolean).slice(-3).join(' | ') || 'nothing, in 15 minutes'}`); }
    const rows = [];
    for (const p of prompts) {
      if (stopAsked()) break;
      say({ step: `${stepName}: job ${rows.length + 1} of ${prompts.length}` });
      const r = await ask(url, p, { fetchFn, now, beat });
      rows.push(r);
      if (r.error && child.exitCode !== null && child.exitCode !== undefined) { kill(); throw new Error(`The engine stopped during "${stepName}": ${tail.split('\n').filter(Boolean).slice(-2).join(' | ')}`); }
      if (r.error === 'no new word for 3 minutes') { kill(); throw new Error(`"${stepName}" stalled: no new word for 3 minutes (job ${p.id}). Stopped so it doesn't sit there.`); }
    }
    kill();
    await sleep(1500); // the card lets go
    return { rows, log: onErr ? tail : all, stopped: stopAsked() };
  }

  // llama-act-dump over the asks and B's answers, rerouting on. A failure here isn't the job's: the heal falls back to
  // made-up inputs. No new output and no growing files for 3 minutes stops it (the owner's progress watchdog).
  async function capture(layers) {
    const out = path.join(dir, 'capture'), pf = path.join(dir, 'capture-prompts.txt');
    fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
    const answers = state.arms.B?.rows || [];
    fs.writeFileSync(pf, prompts.map((p, i) => promptLine(`${p.ask}\n${answers[i]?.text || ''}`)).join('\n') + '\n');
    const args = captureArgs(job, { prompts: pf, out, layers }), envAdd = armEnv(job, { reroute: true });
    log(`capture: ${path.basename(job.actDump)} ${args.join(' ')} ${Object.entries(envAdd).map(([k, v]) => `${k}=${v}`).join(' ')}`);
    let tail = '', last = now(), size = 0;
    child = spawnFn(job.actDump, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true, env: { ...env, ...envAdd } });
    child.stderr?.on('data', (d) => { tail = (tail + String(d)).slice(-6000); last = now(); });
    child.on?.('error', (e) => { tail += `\n${e.message}`; });
    const grown = () => { let n = 0; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else n += fs.statSync(f).size; } }; try { walk(out); } catch {} return n; };
    say({ step: 'Reading what each expert sees (a word at a time)' });
    while (child.exitCode === null || child.exitCode === undefined) {
      if (stopAsked()) { kill(); return null; }
      const n = grown(); if (n !== size) { size = n; last = now(); }
      if (now() - last > STALL_MS) { kill(); return { error: 'stalled: nothing new for 3 minutes, so the heal uses made-up inputs' }; }
      beat(); await sleep(2000);
    }
    await sleep(1500);
    const info = (() => { try { return JSON.parse(fs.readFileSync(path.join(out, 'experts', 'info.json'), 'utf8')); } catch { return null; } })();
    if (child.exitCode !== 0 || !info) return { error: `llama-act-dump didn't finish (${tail.split('\n').filter(Boolean).slice(-2).join(' | ') || `exit ${child.exitCode}`}), so the heal uses made-up inputs` };
    return { dir: out, rows: info.rows, layers: layers.length };
  }

  try {
    if (job.waitCard) {
      say({ state: 'loading', step: 'Waiting for Bob to take his own brain off the card' });
      const t0 = now();
      while (now() - t0 < CARD_WAIT_MS && !fs.existsSync(path.join(dir, 'card-free')) && !stopAsked()) { beat(); await sleep(1000); }
    }
    for (const step of steps) {
      if (stopAsked()) break;
      const arm = ARMS[step];
      if (arm && state.arms[step]) continue;
      if (step === 'count' && state.pairs) continue;
      if (step === 'capture' && state.capture !== undefined) continue;
      if (step === 'heal' && state.adapter !== undefined) continue;
      if (arm?.heal && !state.adapter) { state.arms[step] = { skipped: 'No adapter: the heal found nothing worth changing.' }; save(); continue; }
      say({ state: 'running', step: arm ? `${arm.label}: loading` : step === 'count' ? 'Counting stand-ins: loading' : step === 'capture' ? 'Reading what each expert sees' : 'Healing on the processor' });
      if (arm) {
        const r = await engine(arm.label, armArgs(job, await freePort(), { heal: arm.heal, adapter: state.adapter?.file }), armEnv(job, { reroute: arm.reroute }));
        if (!r || r.stopped) break;
        const totals = engineTotals(r.log);
        if (arm.heal && totals.adapterError) throw new Error(`The engine wouldn't take the adapter: ${totals.adapterError}`);
        state.arms[step] = { rows: r.rows, summary: armSummary(arm.label, r.rows, state.arms.A?.rows || null), totals };
        save(); log(`${arm.label}: ${JSON.stringify(state.arms[step].summary)} ${JSON.stringify(totals)}`);
        if (step === 'B' && !totals.standins && !totals.notUsed) log('Reroute on: the engine stood in for nothing (every expert it needed was already loaded).');
      } else if (step === 'count') {
        const pairs = { layers: {}, lines: 0 }; let part = '';
        const r = await engine('Counting stand-ins', armArgs(job, await freePort(), { lv: 5 }), armEnv(job, { reroute: true }), (s) => { part += s; const i = part.lastIndexOf('\n'); if (i >= 0) { parsePairs(part.slice(0, i), pairs); part = part.slice(i + 1); } });
        if (!r || r.stopped) break;
        parsePairs(part, pairs);
        state.pairs = pairs; save();
        log(`counted: ${pairs.lines} lines, ${Object.keys(pairs.layers).length} layers with stand-ins`);
      } else if (step === 'capture') {
        const layers = Object.keys(state.pairs?.layers || {}).map(Number).sort((a, b) => a - b);
        if (!job.actDump || !layers.length) { state.capture = { skipped: !job.actDump ? 'no llama-act-dump beside the engine (Lamplight 0327)' : 'nothing was rerouted' }; save(); log(`capture: skipped, ${state.capture.skipped}`); continue; }
        const r = await capture(layers);
        if (r === null) break;
        state.capture = r; save(); log(`capture: ${JSON.stringify(r)}`);
      } else if (step === 'heal') {
        if (!Object.keys(state.pairs?.layers || {}).length) { state.adapter = null; state.heal = { note: 'Nothing was rerouted, so there was nothing to heal.' }; save(); continue; }
        const parts = path.join(dir, 'heal-parts');
        const h = await heal({ files: job.brain.files || [job.brain.gguf], pairs: state.pairs, partsDir: parts, stop: stopAsked, ...(job.heal || {}), capture: state.capture?.dir || '', onLayer: (x) => { beat(); say({ step: `Healing on the processor: layer ${x.done} of ${x.of}` }); } });
        if (h.stopped) break;
        try {
          const a = await saveAdapter({ files: job.brain.files || [job.brain.gguf], partsDir: parts, plan: h.plan, outFile: job.adapterFile, name: `Bob heal for ${job.brain.name}` });
          fs.writeFileSync(job.adapterFile.replace(/\.gguf$/, '.json'), JSON.stringify({ brain: job.brain.name, layers: a.layers, experts: a.experts, rank: a.rank, job: job.id }));
          state.adapter = a;
        } catch (e) { state.adapter = null; state.heal = { note: e.message }; }
        const tried = h.plan.reduce((n, it) => n + it.standins.length, 0);
        state.heal = { ...(state.heal || {}), layers: h.plan.length, tried, kept: state.adapter?.experts || 0, inputs: state.capture?.dir ? 'real' : 'made-up' };
        save(); log(`heal: ${JSON.stringify(state.heal)}`);
      }
    }
    const stopped = stopAsked() && steps.some((s) => (ARMS[s] ? !state.arms[s] : s === 'count' ? !state.pairs : s === 'capture' ? state.capture === undefined : state.adapter === undefined));
    const rep = report(job, state);
    writeJson(path.join(dir, 'report.json'), rep); fs.writeFileSync(path.join(dir, 'report.md'), reportMd(rep));
    say({ state: stopped ? 'stopped' : 'done', step: '', report: { rows: rep.rows.length } });
    return live;
  } catch (e) {
    kill();
    try { const rep = report(job, state); writeJson(path.join(dir, 'report.json'), rep); fs.writeFileSync(path.join(dir, 'report.md'), reportMd(rep)); } catch {}
    say({ state: 'failed', step: '', error: e.message });
    log(`failed: ${e.message}`);
    return live;
  } finally { kill(); process.removeListener('exit', kill); }
}

// The before and after table.
export function report(job, state) {
  const rows = ['A', 'B', 'C', 'D'].map((k) => {
    const a = state.arms[k]; if (!a) return null;
    if (a.skipped) return { arm: ARMS[k].label, skipped: a.skipped };
    return { ...a.summary, standinsPerWord: a.totals?.perWord ?? null, notUsed: a.totals?.notUsed || '' };
  }).filter(Boolean);
  return { brain: job.brain.name, plan: job.plan, cacheMiB: job.cacheMiB, rows, heal: state.heal || null, capture: state.capture ? { rows: state.capture.rows ?? null, error: state.capture.error || '', skipped: state.capture.skipped || '' } : null, adapter: state.adapter ? { file: state.adapter.file, layers: state.adapter.layers, experts: state.adapter.experts, rank: state.adapter.rank } : null, prompts: (job.prompts?.length ? job.prompts : FIT_PROMPTS).length };
}
export function reportMd(r) {
  const n = (v, d = 1) => (v == null ? '-' : Number(v).toFixed(d));
  const lines = [`# Fit a big brain: ${r.brain}`, '', r.plan?.why || '', '', '| Test | Right answers | Same words as reroute off | Writing (words/s) | Reading (words/s) | Stand-ins a word |', '|---|---|---|---|---|---|'];
  for (const x of r.rows) lines.push(x.skipped ? `| ${x.arm} | ${x.skipped} | | | | |` : `| ${x.arm} | ${x.passed} of ${x.of}${x.looped ? ` (${x.looped} looped)` : ''} | ${x.compared == null ? '-' : `${x.sameAsFirst} of ${x.compared}`} | ${n(x.write)} | ${n(x.read, 0)} | ${n(x.standinsPerWord, 2)} |`);
  if (r.heal) lines.push('', r.heal.note ? `Heal: ${r.heal.note}` : `Heal: ${r.heal.kept} of ${r.heal.tried} stand-ins helped, in ${r.heal.layers} layers, learned from ${r.heal.inputs === 'real' ? 'what the experts really read' : 'made-up inputs'}.`);
  if (r.capture?.error || r.capture?.skipped) lines.push(`Reading what each expert sees: ${r.capture.error || `skipped, ${r.capture.skipped}`}.`);
  if (r.adapter) lines.push(`Adapter: ${r.adapter.file} (rank ${r.adapter.rank}, ${r.adapter.experts} experts in ${r.adapter.layers} layers).`);
  lines.push('', 'These are short jobs with one right answer. Rerouting and the heal change the words, so the deciding test is real jobs done right.');
  return lines.join('\n') + '\n';
}

// Run on its own: node moe-fit-worker.js --job <folder>/job.json (the job folder has a package.json saying these are modules)
const self = (() => { try { return path.resolve(fileURLToPath(import.meta.url)); } catch { return ''; } })();
if (process.argv[1] && path.resolve(process.argv[1]) === self) {
  const i = process.argv.indexOf('--job');
  const file = i > 0 ? process.argv[i + 1] : '';
  if (!file) { console.error('Use: moe-fit-worker.js --job <job.json>'); process.exit(2); }
  const stop = () => { try { fs.writeFileSync(path.join(path.dirname(path.resolve(file)), 'stop'), ''); } catch {} };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
  runJob(file).then((l) => { console.log(`${l.state}${l.error ? `: ${l.error}` : ''}`); process.exit(l.state === 'failed' ? 1 : 0); }, (e) => { console.error(e.message); process.exit(1); });
}

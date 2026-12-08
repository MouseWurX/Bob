// Dec 8 2026: the reader for "Digest into knowledge" (the Lab's Workbench, src/knowledge-build.js). A brain reads each
// passage of the owner's files and writes down the facts in it (thing, property, value, unit), each pointing back at
// its passage and file. Facts about the same thing and property that disagree are kept side by side and flagged,
// never merged. Ported from Lightsmith's library_facts.rs (PR 116), with the same prompt, reply format and files, so a
// pack made here carries over to Lightsmith:
//
//   <knowledge>/<pack>/pack.json            {id, name, kind: "yours", licence, source, facts, built}
//   <knowledge>/<pack>/pieces.jsonl         the passages, one fact line each (id, title, text, topic, source, licence)
//   <knowledge>/<pack>-facts/pack.json      the facts pack
//   <knowledge>/<pack>-facts/pieces.jsonl   one line a fact ("Thing: property = value unit"), for lookup
//   <knowledge>/<pack>-facts/facts.jsonl    the facts as data (thing, property, value, unit, pack, piece, source)
//   <knowledge>/<pack>-facts/conflicts.jsonl  each group of facts that disagree
//
// Lightsmith's import (POST /api/knowledge/packs/import) builds its search index from a pieces.jsonl; its Lightwell
// database reads facts.jsonl as it is.
//
// One job is one folder (<lab>/knowledge-jobs/<id>/): job.json (what to read, with which brain and engine),
// passages.jsonl (made by Bob before the job starts), progress.jsonl (one line a passage read, written as it goes, so a
// stopped job picks up where it was), live.json (what the page shows) and log.txt. A file named "stop" in the folder
// stops it after the passages being read.
//
// This file runs on its own (node knowledge-worker.mjs --job <folder>/job.json), started by Bob or by a job queue
// runner, so it uses Node's own modules only and Bob copies it into the job folder. Bob imports the same file for the
// shared parts (the prompt, the reply reader, the pack writer). Nothing here goes online: it talks only to the engine
// it starts on 127.0.0.1.
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// The fixed part of every passage's prompt (Lightsmith's FORMAT, word for word): the reply's format, which parse depends on.
export const FORMAT = 'You extract facts from reference text for a lookup table. Read the passage and write one JSON object per line, nothing else:\n{"thing": "...", "property": "...", "value": "...", "unit": "..."}\nRules:\n';
// The rules (Lightsmith's built-in extract-facts skill).
export const RULES = [
  '- Only facts the passage itself states. Never add what you know from elsewhere, even when you are sure.',
  '- thing: the most specific name ("water at 25 C", not "it" or "the liquid"). Resolve "it" and "this" from the passage.',
  '- property: a short noun phrase ("density", "boiling point", "discovered by", "SI unit").',
  '- value: as the passage gives it, numbers without their unit; unit: the unit, or "" when there is none.',
  '- One fact per line. A table row with three numbers is three facts.',
  '- Keep conditions in the thing ("steel at 20 C", "RCC after 28 days") so two facts never look like they disagree when they don\'t.',
  '- Skip opinions, examples, exercises, history told as a story, and anything vague ("very large", "about the same").',
  '- If the passage states no such facts, write nothing.'
].join('\n');
export const MAX_PASSAGE = 6000; // characters sent from one passage
export const MAX_PER_PASSAGE = 40; // entries kept from one reply (a runaway reply can't flood the pack)
export const SLOTS = 4, MAX_SLOTS = 8; // passages read at once
export const SLOT_CTX = 4096; // context each slot gets: a passage (about 1,500 words), the rules and the reply
export const PASSAGE_TIMEOUT_MS = 10 * 60e3; // one passage that takes longer than this is counted as failed
export const FAILS_IN_A_ROW = 6; // this many failed passages in a row stops the job (the engine is gone or broken)
export const CARD_WAIT_MS = 60e3; // how long to wait for Bob to take his own brain off the card
export const LOAD_TIMEOUT_MS = 15 * 60e3;
export const FINAL = ['done', 'stopped', 'failed'];

const slice = (s, n) => Array.from(String(s ?? '')).slice(0, n).join('');
const squash = (s, n) => slice(String(s ?? '').split(/\s+/).filter(Boolean).join(' '), n);
export const validPackId = (id) => /^[a-z0-9-]{1,58}$/.test(String(id || '')); // 58, so "<id>-facts" fits Lightsmith's 64

export function promptFor(title, text, rules = RULES) {
  return `${FORMAT}${String(rules).trim()}\n\nPassage:\n${title}\n${slice(text, MAX_PASSAGE)}`;
}
// The request for one passage: a doing step, so no thinking (reasoning_effort "off" for Qwen 4, enable_thinking false
// for other families) and temperature 0 so the same passage gives the same facts. No cap on the reply's length (the
// owner's rule): the slot's context bounds it, and PASSAGE_TIMEOUT_MS catches a hang.
export function bodyFor(prompt) {
  return { messages: [{ role: 'user', content: prompt }], temperature: 0, stream: false, reasoning_effort: 'off', chat_template_kwargs: { enable_thinking: false } };
}

// The entries in a reply: one JSON object a line (a code fence or chatter around them is ignored); an object with no
// thing, property or value is dropped.
export function parse(reply, pack, piece, source) {
  const out = [];
  const text = String(reply || '').replace(/<think>[\s\S]*?<\/think>/g, '');
  for (const line of text.split(/\r?\n/)) {
    const l = line.trim().replace(/,+$/, '');
    if (!l.startsWith('{')) continue;
    let v; try { v = JSON.parse(l); } catch { continue; }
    if (!v || typeof v !== 'object') continue;
    const g = (k, max) => squash(typeof v[k] === 'string' ? v[k] : typeof v[k] === 'number' ? String(v[k]) : '', max);
    const e = { thing: g('thing', 160), property: g('property', 80), value: g('value', 200), unit: g('unit', 40), pack, piece, source };
    if (!e.thing || !e.property || !e.value) continue;
    out.push(e);
    if (out.length >= MAX_PER_PASSAGE) break;
  }
  return out;
}
export const lineOf = (e) => `${e.thing}: ${e.property} = ${e.unit ? `${e.value} ${e.unit}` : e.value}`;
export const keyOf = (e) => `${e.thing.toLowerCase()}\u0000${e.property.toLowerCase()}`;
// A value as compared: numbers as numbers (so 9.81 and 9.810 agree), else lower-case text, with its unit.
function norm(e) {
  const v = e.value.replace(/[, ]/g, '');
  const n = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(v) ? String(Number(v)) : e.value.toLowerCase();
  return `${n} ${e.unit.toLowerCase()}`;
}
// Entries that disagree: for each thing and property with more than one distinct value, all its entries.
export function conflicts(all) {
  const by = new Map();
  for (const e of all) { const k = keyOf(e); if (!by.has(k)) by.set(k, []); by.get(k).push(e); }
  return [...by.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, g]) => g).filter((g) => new Set(g.map(norm)).size > 1);
}

// ---- files ----
export const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return d; } };
export function readLines(f) {
  let t = ''; try { t = fs.readFileSync(f, 'utf8'); } catch { return []; }
  const out = [];
  for (const l of t.replace(/\r\n/g, '\n').split('\n')) { if (!l.trim()) continue; try { out.push(JSON.parse(l)); } catch {} }
  return out;
}
export function writeJsonSafe(f, v) {
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(v, null, 1));
  for (let i = 0; ; i++) { try { fs.renameSync(tmp, f); return; } catch (e) { if (i >= 10) { try { fs.writeFileSync(f, JSON.stringify(v, null, 1)); fs.rmSync(tmp, { force: true }); } catch {} return; } const t = Date.now() + 100; while (Date.now() < t) { /* Windows holds the file a moment */ } } }
}

// What a job has read so far: piece id -> its entries, and the ids that failed (read again on Resume).
export function progressOf(dir) {
  const got = new Map(), failed = new Set();
  for (const r of readLines(path.join(dir, 'progress.jsonl'))) {
    if (!r || typeof r.id !== 'string') continue;
    if (Array.isArray(r.entries)) { got.set(r.id, r.entries); failed.delete(r.id); } else if (!got.has(r.id)) failed.add(r.id);
  }
  return { got, failed };
}

// The file a passage came from (Bob writes `file`; older passages carry it in their id, "<file>-<n>").
export const fileKeyOf = (p) => String(p?.file || String(p?.id || '').replace(/-\d+$/, ''));
// Every job folder in `jobsDir` that reads into `pack`, oldest first.
export function packJobs(jobsDir, pack) {
  let dirs = [];
  try { dirs = fs.readdirSync(jobsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(jobsDir, d.name)); } catch {}
  return dirs.map((d) => ({ d, job: readJson(path.join(d, 'job.json'), null) })).filter((x) => x.job?.pack === pack).sort((a, b) => (a.job.createdAt || 0) - (b.job.createdAt || 0));
}
// What a pack holds, file by file: the latest job that read each file, its passages there, and whether all were read.
// A file read again (changed, or added again) belongs to its latest job only, so its old passages and facts drop out.
export function packFiles(jobsDir, pack) {
  const files = new Map();
  for (const { d, job } of packJobs(jobsDir, pack)) {
    const { got } = progressOf(d), mine = new Map();
    for (const p of readLines(path.join(d, 'passages.jsonl'))) {
      if (!p?.id) continue;
      const k = fileKeyOf(p);
      if (!mine.has(k)) mine.set(k, { key: k, d, job, stamp: p.stamp || '', passages: [], read: 0 });
      const f = mine.get(k); f.passages.push(p); if (got.has(p.id)) f.read++;
    }
    for (const [k, f] of mine) files.set(k, { ...f, got, done: f.read === f.passages.length });
  }
  return files;
}
// Writes the pack and its facts pack from every job folder that reads into `pack` (a file's latest job wins).
// Returns { passages, read, facts, conflicts, files }. Written line by line, so a pack of many thousand files fits.
export function writePack(knowledgeDir, jobsDir, pack, { today = new Date().toISOString().slice(0, 10) } = {}) {
  if (!validPackId(pack)) throw new Error('A pack name needs a letter or digit in it.');
  const jobs = packJobs(jobsDir, pack), files = packFiles(jobsDir, pack);
  let name = pack, licence = '', roots = [];
  for (const { job } of jobs) { name = job.packName || name; licence = job.licence || licence; roots = [...new Set([...roots, ...(job.roots || []).map((r) => path.basename(String(r).replace(/[\\/]+$/, '')))])]; }
  const passages = [...files.values()].flatMap((f) => f.passages.map((p) => ({ p, got: f.got })));
  const all = passages.flatMap(({ p, got }) => (got.get(p.id) || []).map((e) => ({ thing: e.thing, property: e.property, value: e.value, unit: e.unit || '', pack, piece: p.id, source: e.source || p.source || '' })));
  const bad = conflicts(all), disputed = new Set(bad.map((g) => keyOf(g[0])));
  const source = `folder: ${roots.join(', ') || 'my files'}`;
  const writeLines = (file, rows) => { const fd = fs.openSync(file, 'w'); try { for (const r of rows) fs.writeSync(fd, JSON.stringify(r) + '\n'); } finally { fs.closeSync(fd); } };
  const put = (id, meta, pieces, count, extra = {}) => {
    const dir = path.join(knowledgeDir, id);
    fs.mkdirSync(dir, { recursive: true });
    writeLines(path.join(dir, 'pieces.jsonl'), pieces);
    for (const [f, rows] of Object.entries(extra)) writeLines(path.join(dir, f), rows);
    writeJsonSafe(path.join(dir, 'pack.json'), { id, ...meta, facts: count, built: today });
  };
  put(pack, { name, kind: 'yours', licence, source }, (function* () { for (const { p } of passages) yield { id: p.id, topic: name, title: p.title, text: p.text, patch: '', source: p.source, licence }; })(), passages.length);
  put(`${pack}-facts`, { name: `${name}: facts`, kind: 'yours', licence, source: `Facts read from ${name} by a brain` },
    all.map((e, n) => ({ id: `f${n}`, topic: e.thing, title: e.thing, text: `${lineOf(e)}${disputed.has(keyOf(e)) ? ' (sources disagree on this; check the others)' : ''}`, patch: '', source: `${e.source} (${e.pack}, ${e.piece})`, licence })), all.length,
    { 'facts.jsonl': all, 'conflicts.jsonl': bad });
  return { passages: passages.length, read: passages.filter(({ p, got }) => got.has(p.id)).length, facts: all.length, conflicts: bad.length, files: files.size };
}

// ---- running a job ----
const freePort = () => new Promise((resolve, reject) => { const s = net.createServer(); s.unref(); s.on('error', reject); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The engine's flags for a job: one server, `slots` passages side by side, each with its own SLOT_CTX of context. The
// first try asks for the big batch (ubatch 2048 beat the default on Qwen 4, Dec 6) and lets the engine place the brain
// (--fit); the second, for an engine that refuses either, leaves both to the engine's defaults.
export function serverTries(job, port) {
  const slots = Math.max(1, Math.min(MAX_SLOTS, Number(job.slots) || SLOTS));
  const base = ['-m', job.brain.gguf, '--host', '127.0.0.1', '--port', String(port), '-c', String(SLOT_CTX * slots), '-np', String(slots), '--jinja', '--no-webui'];
  return [[...base, '--fit', 'on', '-b', '2048', '-ub', '2048'], base];
}

export async function runJob(file, { spawnFn = spawn, fetchFn = fetch, env = process.env, now = Date.now, log: logTo = null } = {}) {
  const dir = path.dirname(path.resolve(file));
  const job = readJson(file, null);
  if (!job?.brain?.gguf || !job.pack) throw new Error('The job file is missing its brain or pack.');
  const logFile = path.join(dir, 'log.txt');
  const log = logTo || ((t) => { try { fs.appendFileSync(logFile, `${new Date(now()).toISOString()} ${t}\n`); } catch {} });
  let live = { ...readJson(path.join(dir, 'live.json'), {}), pid: process.pid, at: now(), state: 'loading', step: 'Loading the brain', error: '' };
  const say = (patch) => { live = { ...live, ...patch, at: now() }; try { writeJsonSafe(path.join(dir, 'live.json'), live); } catch {} };
  const beat = () => { if (env.NPC_QUEUE_HEARTBEAT) { try { const t = new Date(); fs.utimesSync(env.NPC_QUEUE_HEARTBEAT, t, t); } catch { try { fs.writeFileSync(env.NPC_QUEUE_HEARTBEAT, ''); } catch {} } } };
  const stopAsked = () => fs.existsSync(path.join(dir, 'stop'));
  const passages = readLines(path.join(dir, 'passages.jsonl')).filter((p) => p?.id && p.text);
  const { got } = progressOf(dir);
  const todo = passages.filter((p) => !got.has(p.id));
  let facts = [...got.values()].reduce((a, l) => a + l.length, 0), done = passages.length - todo.length, failed = 0;
  say({ of: passages.length, done, facts, failed });
  log(`start: ${passages.length} passages, ${todo.length} to read, brain ${job.brain.name || job.brain.gguf}`);
  if (!todo.length) { const w = writePack(job.knowledgeDir, path.dirname(dir), job.pack); say({ state: 'done', step: '', pack: w }); return live; }

  // Bob takes his own brain off the card when he sees this job loading, and says so with a "card-free" file.
  if (job.waitCard) {
    say({ step: 'Waiting for Bob to take his own brain off the card' });
    const t0 = now();
    while (now() - t0 < CARD_WAIT_MS && !fs.existsSync(path.join(dir, 'card-free')) && !stopAsked()) { beat(); await sleep(1000); }
  }
  let child = null, url = '', lastErr = '';
  const kill = () => { if (child && child.exitCode === null) { try { child.kill(); } catch {} } };
  process.on('exit', kill);
  try {
    for (const args of serverTries(job, await freePort())) {
      if (stopAsked()) break;
      const port = Number(args[args.indexOf('--port') + 1]);
      log(`engine: ${path.basename(job.exe)} ${args.join(' ')}`);
      let err = '';
      try { child = spawnFn(job.exe, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true }); } catch (e) { lastErr = e.message; continue; }
      child.stderr?.on('data', (d) => { err = (err + d).slice(-4000); });
      child.on?.('error', (e) => { err += `\n${e.message}`; });
      const t0 = now();
      while (now() - t0 < LOAD_TIMEOUT_MS && !stopAsked()) {
        if (child.exitCode !== null && child.exitCode !== undefined) break;
        try { const r = await fetchFn(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(3000) }); if (r.ok) { url = `http://127.0.0.1:${port}`; break; } beat(); } catch {}
        await sleep(1000);
      }
      if (url) break;
      kill(); lastErr = err.split('\n').filter(Boolean).slice(-3).join(' | ') || 'it didn\'t answer in time';
      log(`engine didn't start: ${lastErr}`);
    }
    if (stopAsked()) { say({ state: 'stopped', step: '' }); return live; }
    if (!url) throw new Error(`The brain didn't load. The engine said: ${lastErr}`);
    say({ state: 'reading', step: 'Reading passages' });
    beat();
    const slots = Math.max(1, Math.min(MAX_SLOTS, Number(job.slots) || SLOTS));
    let next = 0, inARow = 0, broken = '';
    const out = fs.openSync(path.join(dir, 'progress.jsonl'), 'a');
    const one = async () => {
      for (;;) {
        if (stopAsked() || broken) return;
        const p = todo[next++]; if (!p) return;
        let row;
        try {
          const r = await fetchFn(`${url}/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(bodyFor(promptFor(p.title, p.text, job.rules || RULES))), signal: AbortSignal.timeout(PASSAGE_TIMEOUT_MS) });
          if (!r.ok) throw new Error(`the engine answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
          const j = await r.json();
          const entries = parse(j.choices?.[0]?.message?.content || '', job.pack, p.id, p.source).map(({ pack, piece, ...e }) => e);
          row = { id: p.id, entries }; facts += entries.length; inARow = 0;
        } catch (e) {
          row = { id: p.id, failed: String(e.message || e).slice(0, 300) }; failed++; inARow++;
          log(`passage ${p.id} failed: ${row.failed}`);
          if (child.exitCode !== null && child.exitCode !== undefined) broken = 'The engine stopped while reading.';
          else if (inARow >= FAILS_IN_A_ROW) broken = `${inARow} passages in a row got no answer (last: ${row.failed}).`;
        }
        fs.appendFileSync(out, JSON.stringify(row) + '\n');
        done++; beat();
        say({ done, facts, failed, step: `Reading passage ${done} of ${passages.length}` });
      }
    };
    await Promise.all(Array.from({ length: slots }, one));
    fs.closeSync(out);
    kill();
    if (broken) throw new Error(broken);
    say({ state: 'building', step: 'Writing the pack' });
    const w = writePack(job.knowledgeDir, path.dirname(dir), job.pack);
    const stopped = stopAsked();
    say({ state: stopped ? 'stopped' : 'done', step: '', pack: w });
    log(`${stopped ? 'stopped' : 'done'}: ${w.facts} facts from ${w.read} of ${w.passages} passages, ${w.conflicts} where sources disagree`);
    return live;
  } catch (e) {
    kill();
    let w = null; try { w = writePack(job.knowledgeDir, path.dirname(dir), job.pack); } catch {}
    say({ state: 'failed', step: '', error: e.message, ...(w ? { pack: w } : {}) });
    log(`failed: ${e.message}`);
    return live;
  } finally { kill(); process.removeListener('exit', kill); }
}

// Run on its own: node knowledge-worker.mjs --job <folder>/job.json
const self = (() => { try { return path.resolve(fileURLToPath(import.meta.url)); } catch { return ''; } })();
if (process.argv[1] && path.resolve(process.argv[1]) === self) {
  const i = process.argv.indexOf('--job');
  const file = i > 0 ? process.argv[i + 1] : '';
  if (!file) { console.error('Use: knowledge-worker.mjs --job <job.json>'); process.exit(2); }
  const stop = () => { try { fs.writeFileSync(path.join(path.dirname(path.resolve(file)), 'stop'), ''); } catch {} };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
  runJob(file).then((l) => { console.log(`${l.state}: ${l.facts || 0} facts, ${l.done || 0} of ${l.of || 0} passages${l.error ? `. ${l.error}` : ''}`); process.exit(l.state === 'failed' ? 1 : 0); }, (e) => { console.error(e.message); process.exit(1); });
}

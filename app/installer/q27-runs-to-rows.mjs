#!/usr/bin/env node
// Nov 30: turns the Qwen3.6 27B on 16 GB speed kit's results (runs.jsonl, mem.jsonl, fit.jsonl from matrix.py, one
// folder per rental) into rows of GUPPI's test-results table, so he knows how much of a 16 GB card each file used with
// every layer on it. A rented 4090 held down to a 16 GB card's room (24 GB with 8 GB held). Run in the app folder:
//   node installer/q27-runs-to-rows.mjs <results folder> [...] > docs/test-results/data/2026-11-29-q27-16gb/q27-measured.jsonl
// then node installer/make-measured-seed.mjs. Only measured numbers go in; each row names the kit run it came from.
import fs from 'node:fs';
import path from 'node:path';
import { cleanRow } from '../src/measured-db.js';

const FILES = { iq3xxs: 'Qwen3.6-27B-UD-IQ3_XXS.gguf', q3km: 'Qwen3.6-27B-Q3_K_M.gguf', q3kxl: 'Qwen3.6-27B-UD-Q3_K_XL.gguf', iq4xs: 'Qwen3.6-27B-IQ4_XS.gguf', q4km: 'Qwen3.6-27B-Q4_K_M.gguf' };
const KV = { f16: 'f16', q8: 'q8_0', q4: 'q4_0', q3: 'q3_0', p84: 'q4_0' };
const CARD_MIB = 16303; // a 16 GB card's room: the kit's budget was this less GUPPI's 512 MB
const lines = (f) => { try { return fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const median = (a) => { const s = a.filter((x) => x > 0).sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const r1 = (n) => (n == null ? null : Math.round(n * 10) / 10);
const out = [];
for (const dir of process.argv.slice(2)) {
  const pod = (() => { try { return fs.readFileSync(path.join(dir, 'pod.txt'), 'utf8'); } catch { return ''; } })();
  const ramMB = Number((/RAM: (\d+) GB/.exec(pod) || [])[1]) * 1024 || null;
  const driver = (/, ([\d.]+), 0x/.exec(pod) || [])[1] || null;
  const name = `${path.basename(path.dirname(path.resolve(dir)))}/${path.basename(dir)}`;
  const pc = { card: 'NVIDIA GeForce RTX 4090 (held to 16 GB)', cardMiB: CARD_MIB, ramMB, os: 'linux', hw: { cc: 8.9, driver, sim: 'held to 16 GB' } };
  const peaks = {};
  for (const m of lines(path.join(dir, 'mem.jsonl'))) if (m.peak_mib > 0) peaks[m.row] = Math.max(peaks[m.row] || 0, m.peak_mib);
  const groups = {};
  for (const r of lines(path.join(dir, 'runs.jsonl'))) { if (!r.ok || !FILES[r.model]) continue; (groups[`${r.row}|${r.job}`] ||= []).push(r); }
  for (const [key, rs] of Object.entries(groups)) {
    const r = rs[0], whole = /^X-/.test(r.row), peak = peaks[r.row] || null;
    const row = cleanRow({
      at: '2026-11-29', source: `q27-16gb ${name} ${r.row} ${r.job}`, avg: rs.length > 1 ? rs.length : undefined,
      brain: { file: FILES[r.model] }, pc, be: null,
      settings: { step: r.ub || 512, cacheMiB: 0, kv: KV[r.kv] || 'q8_0', ctx: r.ctx, ...(whole ? { place: 'whole' } : { fit: true }), ...(r.mm === 'card' ? { mmproj: true } : {}), ...(/^mtp/.test(r.guess) ? { mtp: true } : {}), ...(r.guess && r.guess !== 'none' ? { code: `guess ${r.guess}` } : {}), ...(r.turbo ? { env: [`turbo ${r.turbo}`] } : {}) },
      prompt: { kind: r.job, n: median(rs.map((x) => x.read_n)) },
      result: { readTps: r1(median(rs.map((x) => x.read_tps))), writeTps: r1(median(rs.map((x) => x.write_tps))), ...(whole && peak ? { cardPeakMiB: peak, minFreeMiB: CARD_MIB - peak } : {}) },
      fit: { ok: true }
    });
    if (row) out.push(row);
  }
  // the fit stage: every layer on the card, one 2K read, at each chat memory size until it no longer fit the budget
  for (const f of lines(path.join(dir, 'fit.jsonl'))) {
    if (!FILES[f.model]) continue;
    const row = cleanRow({
      at: '2026-11-29', source: `q27-16gb ${name} fit ${f.model} ${f.kv} ${f.ctx / 1024}K`, brain: { file: FILES[f.model] }, pc, be: null,
      settings: { step: 512, cacheMiB: 0, kv: KV[f.kv] || 'q8_0', ctx: f.ctx, place: 'whole' }, prompt: { kind: 'fit', n: 2000 },
      result: f.fits && f.peak_mib > 0 ? { cardPeakMiB: f.peak_mib, minFreeMiB: CARD_MIB - f.peak_mib } : {},
      fit: f.fits ? { ok: true } : { ok: false, why: f.started ? `over the 16 GB budget (${f.peak_mib} MiB)` : 'didn\'t start' }
    });
    if (row) out.push(row);
  }
}
process.stdout.write(out.map((r) => JSON.stringify(r)).join('\n') + '\n');

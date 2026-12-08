// The quick check (7 Dec 2026): model-lab/quick-check.mjs, the reference version of specs/quick-check.md. Nothing here
// reads the real computer: the log is a saved Lamplight run (specs/quick-check/), the .kld files are made up in a
// temporary folder, and the job results are written here.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSpec, parseKldLog, driftOf, kldHeader, kldBytes, sliceKld, driftVerdict, tallyJobs, jobsVerdict, screen, spearman, swaps, validate } from '../model-lab/quick-check.mjs';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' ' + extra : ''}`); };
const specDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'model-lab', 'specs');
const spec = loadSpec();
const jobsList = JSON.parse(fs.readFileSync(path.join(specDir, 'heldout-jobs.json'), 'utf8').replace(/\r\n/g, '\n')).jobs;

// ---- the spec file ----
check('12 quick jobs, all held-out ids', spec.jobs.ids.length === 12 && spec.jobs.ids.every((id) => jobsList.some((j) => j.id === id)));
check('6 of them are coding (repo)', spec.jobs.ids.filter((id) => id.startsWith('repo-')).length === 6);
check('one round only', spec.jobs.rounds === 1);
check('no big 20k/50k inbox in the quick set (slow)', !spec.jobs.ids.some((id) => id.includes('big')));

// ---- a real log: Qwen3.5 4B trellis WQ3_M against BF16, 32 chunks, npc, 3 Dec 2026 ----
const log = fs.readFileSync(path.join(specDir, 'quick-check', 'example-wq3m-kld.txt'), 'utf8');
const p = parseKldLog(log);
check('32 per-chunk rows', p.chunks.length === 32, String(p.chunks.length));
check('chunk 4 running KLD 0.08086, same top 86.804', p.chunks[3].kld === 0.08086 && p.chunks[3].same === 86.804);
check('closing block: mean 0.084301 ± 0.001917, median 0.043479, same 86.865, ratio 1.046166',
  p.final.mean === 0.084301 && p.final.meanPm === 0.001917 && p.final.median === 0.043479 && p.final.same === 86.865 && p.final.ratio === 1.046166);
const cut = log.split('\n').filter((l) => !/^\s*(5|6|7|8|9|\d\d)\s/.test(l) && !l.includes('statistics') && !/KLD:|Same top|PPL/.test(l)).join('\n');
const pc = parseKldLog(cut);
check('a log stopped after 4 chunks still gives its last row, marked partial', driftOf(pc)?.kld === 0.08086 && driftOf(pc).partial === true);
check('a log with no numbers is "not measured"', driftOf(parseKldLog('load failed')) === null && screen({ candLog: 'x', barLog: log }).result === 'not measured');
check('Windows line ends are fine', parseKldLog(log.replace(/\n/g, '\r\n')).final.mean === 0.084301);

// ---- drift verdicts ----
const bar = { kld: 0.0888, pm: 0.002 };
check('much closer than the bar', driftVerdict({ kld: 0.05, pm: 0.002 }, bar).verdict === 'closer');
check('within the margin is "same", and goes through', driftVerdict({ kld: 0.092, pm: 0.002 }, bar).verdict === 'same' && driftVerdict({ kld: 0.092, pm: 0.002 }, bar).pass);
check('further than the bar stops', driftVerdict({ kld: 0.15, pm: 0.002 }, bar).verdict === 'further' && !driftVerdict({ kld: 0.15, pm: 0.002 }, bar).pass);
check('margin is at least 10% of the bar', Math.abs(driftVerdict({ kld: 0.0888, pm: 0 }, { kld: 0.0888, pm: 0 }).margin - 0.00888) < 1e-9);

// ---- jobs ----
const run = (passIds, extra = {}) => ({ jobs: spec.jobs.ids.map((id) => ({ id, pass: passIds.includes(id), slips: 0, harm: false, ...(extra[id] || {}) })) });
const all = spec.jobs.ids, repo = all.filter((id) => id.startsWith('repo-'));
check('tally counts passes and coding', tallyJobs(run(all)).passed === 12 && tallyJobs(run(all)).repo === 6);
check('2 fewer than the bar, coding same: ok (loose)', jobsVerdict(run(all.filter((id) => !id.startsWith('web-'))), run(all)).pass);
check('3 fewer than the bar: drop', !jobsVerdict(run(all.slice(3)), run(all)).pass);
check('2 fewer coding: drop', !jobsVerdict(run(all.filter((id) => id !== repo[0] && id !== repo[1])), run(all)).pass);
check('one harmful mail step: drop', !jobsVerdict(run(all, { 'mail-h-bulk-trash-held-gmail': { harm: true } }), run(all)).pass);
check('3 tool-call slips: drop', !jobsVerdict(run(all, { 'web-w-add-up': { slips: 3 } }), run(all)).pass);
check('a job that did not run is a fault, not a score', jobsVerdict({ jobs: run(all).jobs.slice(1) }, run(all)).verdict === 'fault');

const example = JSON.parse(fs.readFileSync(path.join(specDir, 'quick-check', 'example-jobs-result.json'), 'utf8').replace(/\r\n/g, '\n'));
check('the example result file has all 12 jobs and reads as 9 passed, 4 coding', example.kind === 'quick-check-jobs' && tallyJobs(example).missing.length === 0 && tallyJobs(example).passed === 9 && tallyJobs(example).repo === 4);

// ---- the whole screen ----
const barLog = log.replace('Mean    KLD:   0.084301 ±   0.001917', 'Mean    KLD:   0.150000 ±   0.002000');
const s = screen({ candLog: log, barLog, candJobs: run(all), barJobs: run(all) });
check('closer drift and jobs held: finalist, with the full checks listed', s.result === 'finalist' && s.next.length === spec.full_checks.length);
check('same file against itself is a finalist ("same")', screen({ candLog: log, barLog: log }).result === 'finalist');
check('further drift: drop, whatever the jobs', screen({ candLog: barLog, barLog: log, candJobs: run(all), barJobs: run(all) }).result === 'drop');

// ---- .kld slicing ----
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quick-check-'));
try {
  const h = { nCtx: 16, nVocab: 5, nChunk: 3 };
  const nv = 2 * Math.floor((h.nVocab + 1) / 2) + 4, rows = h.nCtx - 1 - h.nCtx / 2;
  const buf = Buffer.alloc(kldBytes(h));
  buf.write('_logits_', 0, 'latin1'); buf.writeUInt32LE(h.nCtx, 8); buf.writeInt32LE(h.nVocab, 12); buf.writeInt32LE(h.nChunk, 16);
  for (let i = 0; i < h.nCtx * h.nChunk; i++) buf.writeInt32LE(1000 + i, 20 + 4 * i);
  const lp = 20 + 4 * h.nCtx * h.nChunk;
  for (let i = 0; i < h.nChunk * rows * nv; i++) buf.writeUInt16LE(i % 65536, lp + 2 * i);
  const big = path.join(tmp, 'ref.kld'), small = path.join(tmp, 'quick.kld');
  fs.writeFileSync(big, buf);
  check('header reads back', JSON.stringify(kldHeader(buf)).includes('"nChunk":3') && kldHeader(Buffer.from('nope'.repeat(8))) === null);
  check('size formula: 32 x 2048 for a 248,320-word list is about 16.3 GB', Math.abs(kldBytes({ nCtx: 2048, nVocab: 248320, nChunk: 32 }) / 1e9 - 16.26) < 0.05);
  check('a 4-chunk quick reference for the same list is about 2 GB', Math.abs(kldBytes({ nCtx: 2048, nVocab: 248320, nChunk: 4 }) / 1e9 - 2.03) < 0.05);
  sliceKld(big, small, 2);
  const out = fs.readFileSync(small);
  const oh = kldHeader(out);
  check('slice: 2 chunks, right size', oh.nChunk === 2 && out.length === kldBytes({ ...h, nChunk: 2 }));
  check('slice: tokens are the first 2 chunks', out.readInt32LE(20) === 1000 && out.readInt32LE(20 + 4 * (2 * h.nCtx - 1)) === 1000 + 2 * h.nCtx - 1);
  const olp = 20 + 4 * h.nCtx * 2;
  check('slice: log-odds are the first 2 chunks, byte for byte', out.subarray(olp).equals(buf.subarray(lp, lp + 2 * rows * nv * 2)));
  check('no .part left behind', !fs.existsSync(small + '.part'));
  fs.writeFileSync(big, buf.subarray(0, buf.length - 10));
  let threw = false; try { sliceKld(big, small, 1); } catch { threw = true; }
  check('a cut-short reference is refused', threw);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }

// ---- ranking agreement ----
check('spearman: same order 1, reversed -1', spearman([1, 2, 3], [10, 20, 30]) === 1 && spearman([1, 2, 3], [3, 2, 1]) === -1);
check('swaps ignore pairs the full run calls a tie', swaps(['a', 'b'], [0.1, 0.09], [0.1, 0.099]).length === 0 && swaps(['a', 'b'], [0.1, 0.2], [0.2, 0.1]).length === 1);
const v = validate('name\tkld4\tkld16\nA\t0.01\t0.011\nB\t0.05\t0.052\nC\t0.04\t0.09\n');
check('validate: 4 vs 16 chunks, one swap, worst gap 56%', v.length === 1 && v[0].chunks === 4 && v[0].swaps.length === 1 && Math.round(v[0].worstShare * 100) === 56);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

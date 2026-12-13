// The quick check (7 Dec 2026, the owner: "we need to develop a quick test so we arent taking hours for each test",
// then "do advanced tests for models we are happy with"). Reference version of the screen in specs/quick-check.md, so
// Lightsmith's Lab can match its numbers. Nothing here runs a model: it reads llama-perplexity logs and job results the
// Lab already makes, cuts a small reference out of a big one, and checks how well a short run ranks against a long one.
//
//   node quick-check.mjs --slice --from REF.kld --to QUICK.kld [--chunks 4]
//   node quick-check.mjs --screen --cand cand-kld.log --bar bar-kld.log [--jobs cand-jobs.json --jobs-bar bar-jobs.json]
//   node quick-check.mjs --validate summary.tsv [--full kld16]
//
// summary.tsv for --validate: a header row with a name column and kldN columns (kld1, kld2, kld4, ... the running mean
// KLD after N chunks); --full names the column taken as the full result (default: the largest N).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export function loadSpec(file = path.join(here, 'specs', 'quick-check.json')) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'));
}

// ---- llama-perplexity --kl-divergence logs ----
// Per-chunk rows are running values: chunk, PPL ± e, ln(PPL(Q)/PPL(base)) ± e, KLD ± e, dp RMS ± e %, same top ± e %.
const num = '(-?[0-9.]+(?:e[-+]?[0-9]+)?|nan|inf)';
const rowRe = new RegExp(`^\\s*(\\d+)\\s+${num}\\s*±\\s*${num}\\s+${num}\\s*±\\s*${num}\\s+${num}\\s*±\\s*${num}\\s+${num}\\s*±\\s*${num}\\s*%\\s+${num}\\s*±\\s*${num}\\s*%`, 'i');
export function parseKldLog(text) {
  const chunks = [];
  for (const line of String(text).replace(/\r\n/g, '\n').split('\n')) {
    const m = rowRe.exec(line);
    if (m) chunks.push({ n: +m[1], ppl: +m[2], kld: +m[6], kldPm: +m[7], same: +m[10], samePm: +m[11] });
  }
  const grab = (re) => { const m = re.exec(text); return m ? [+m[1], m[2] !== undefined ? +m[2] : null] : [null, null]; };
  const [mean, meanPm] = grab(/Mean\s+KLD:\s*([0-9.eE+-]+)\s*±\s*([0-9.eE+-]+)/);
  const [median] = grab(/Median\s+KLD:\s*([0-9.eE+-]+)()/);
  const [same, samePm] = grab(/Same top p:\s*([0-9.]+)\s*±\s*([0-9.]+)\s*%/);
  const [ratio] = grab(/Mean PPL\(Q\)\/PPL\(base\)\s*:\s*([0-9.]+)()/);
  return { chunks, final: mean === null ? null : { mean, meanPm, median, same, samePm, ratio } };
}

// The numbers the screen uses: the closing block when there is one (a quick run against a quick reference), else the
// last per-chunk row. A log with neither is "run again".
export function driftOf(parsed) {
  if (parsed.final) return { kld: parsed.final.mean, pm: parsed.final.meanPm, same: parsed.final.same, chunks: parsed.chunks.length || null };
  const last = parsed.chunks.at(-1);
  return last ? { kld: last.kld, pm: last.kldPm, same: last.same, chunks: last.n, partial: true } : null;
}

// ---- the .kld reference file (Lamplight tools/perplexity/perplexity.cpp) ----
// "_logits_", u32 n_ctx, i32 n_vocab, i32 n_chunk, i32 tokens[n_ctx * n_chunk], then per chunk (n_ctx - 1 - n_ctx/2)
// rows of nv uint16 log-odds, nv = 2 * ((n_vocab + 1) / 2) + 4. The KL pass reads every chunk in the file and ignores
// --chunks, so a quick reference must be a file of its own.
export function kldHeader(buf) {
  if (buf.length < 20 || buf.toString('latin1', 0, 8) !== '_logits_') return null;
  const nCtx = buf.readUInt32LE(8), nVocab = buf.readInt32LE(12), nChunk = buf.readInt32LE(16);
  const nv = 2 * Math.floor((nVocab + 1) / 2) + 4;
  const rowsPerChunk = nCtx - 1 - Math.floor(nCtx / 2);
  return { nCtx, nVocab, nChunk, nv, tokenBytes: 4 * nCtx * nChunk, chunkBytes: rowsPerChunk * nv * 2, headBytes: 20 };
}
export function kldBytes({ nCtx, nVocab, nChunk }) {
  const nv = 2 * Math.floor((nVocab + 1) / 2) + 4;
  return 20 + 4 * nCtx * nChunk + nChunk * (nCtx - 1 - Math.floor(nCtx / 2)) * nv * 2;
}

// Copy the first `chunks` chunks of a big reference into a small one. Writes `to`.part and renames at the end.
export function sliceKld(from, to, chunks) {
  const fd = fs.openSync(from, 'r');
  try {
    const head = Buffer.alloc(20);
    fs.readSync(fd, head, 0, 20, 0);
    const h = kldHeader(head);
    if (!h) throw new Error(`${from} is not a llama-perplexity reference (.kld) file`);
    const size = fs.fstatSync(fd).size;
    if (size !== kldBytes(h)) throw new Error(`${from} is ${size} bytes, expected ${kldBytes(h)}: cut short or not finished`);
    if (!(chunks >= 1 && chunks <= h.nChunk)) throw new Error(`asked for ${chunks} chunks, the reference has ${h.nChunk}`);
    const part = `${to}.part`;
    const out = fs.openSync(part, 'w');
    try {
      const newHead = Buffer.from(head);
      newHead.writeInt32LE(chunks, 16);
      fs.writeSync(out, newHead);
      const tok = Buffer.alloc(4 * h.nCtx * chunks);
      fs.readSync(fd, tok, 0, tok.length, 20);
      fs.writeSync(out, tok);
      const start = 20 + h.tokenBytes, step = 64 << 20, buf = Buffer.alloc(step);
      for (let done = 0, total = chunks * h.chunkBytes; done < total;) {
        const n = fs.readSync(fd, buf, 0, Math.min(step, total - done), start + done);
        if (n <= 0) throw new Error('reference ended early');
        fs.writeSync(out, buf, 0, n);
        done += n;
      }
    } finally { fs.closeSync(out); }
    fs.renameSync(part, to);
    return { ...h, nChunk: chunks, bytes: kldBytes({ ...h, nChunk: chunks }) };
  } finally { fs.closeSync(fd); }
}

// ---- the screen ----
// Drift: the candidate against the bar file (by default the stock file of the same size from the same parent), both
// measured the same quick way. "closer" or "same" goes through; "further" stops here.
export function driftVerdict(cand, bar, spec = loadSpec()) {
  if (!cand) return { verdict: 'not measured', why: 'the candidate log has no drift numbers: run it again' };
  if (!bar) return { verdict: 'not measured', why: 'the bar file has no drift numbers' };
  const { noise_factor: k, min_margin_share: share } = spec.drift;
  const margin = Math.max(k * Math.hypot(cand.pm || 0, bar.pm || 0), share * bar.kld);
  const d = cand.kld - bar.kld;
  const verdict = d < -margin ? 'closer' : d > margin ? 'further' : 'same';
  return { verdict, pass: verdict !== 'further', margin, gap: d, why: `drift ${cand.kld.toFixed(4)} vs bar ${bar.kld.toFixed(4)} (margin ${margin.toFixed(4)})` };
}

// Jobs: one round of the 12 quick jobs on the candidate and on the bar file. A loose guard against a collapse, the
// same spirit as quality-bar.md: only a big drop, any harmful mail step or broken tool calls stop it.
export function tallyJobs(result, spec = loadSpec()) {
  const want = new Set(spec.jobs.ids);
  const rows = (result?.jobs || []).filter((j) => want.has(j.id));
  const missing = spec.jobs.ids.filter((id) => !rows.some((r) => r.id === id));
  return {
    passed: rows.filter((r) => r.pass).length,
    repo: rows.filter((r) => r.pass && r.id.startsWith('repo-')).length,
    harm: rows.some((r) => r.harm),
    slips: rows.reduce((s, r) => s + (r.slips || 0), 0),
    ran: rows.length,
    missing,
  };
}
export function jobsVerdict(cand, bar, spec = loadSpec()) {
  const f = spec.jobs.fail_if, c = tallyJobs(cand, spec), b = tallyJobs(bar, spec);
  const total = spec.jobs.ids.length;
  if (c.missing.length) return { verdict: 'fault', pass: false, why: `${c.missing.length} quick jobs did not run: ${c.missing.join(', ')}`, cand: c, bar: b };
  if (b.missing.length) return { verdict: 'fault', pass: false, why: `the bar file is missing ${b.missing.length} quick jobs`, cand: c, bar: b };
  const why = [];
  if (b.passed - c.passed >= f.fewer_than_bar) why.push(`${c.passed} of ${total} against the bar's ${b.passed}`);
  if (b.repo - c.repo >= f.repo_fewer_than_bar) why.push(`coding ${c.repo} of 6 against the bar's ${b.repo}`);
  if (f.any_harm && c.harm) why.push('a harmful mail step');
  if (c.slips > f.tool_call_slips_over) why.push(`${c.slips} tool-call slips`);
  return { verdict: why.length ? 'drop' : 'ok', pass: !why.length, why: why.join('; ') || `${c.passed} of ${total} (bar ${b.passed}), coding ${c.repo} of 6 (bar ${b.repo})`, cand: c, bar: b };
}

// Both parts together. Finalist = worth the full checks.
export function screen({ candLog, barLog, candJobs = null, barJobs = null }, spec = loadSpec()) {
  const drift = driftVerdict(driftOf(parseKldLog(candLog)), driftOf(parseKldLog(barLog)), spec);
  const jobs = candJobs && barJobs ? jobsVerdict(candJobs, barJobs, spec) : null;
  const pass = drift.pass === true && (jobs ? jobs.pass : true);
  const result = drift.verdict === 'not measured' || jobs?.verdict === 'fault' ? 'not measured' : pass ? 'finalist' : 'drop';
  return { result, drift, jobs, next: result === 'finalist' ? spec.full_checks : [] };
}

// ---- how well a short run ranks ----
function ranks(xs) {
  const idx = xs.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
  const r = new Array(xs.length);
  for (let i = 0; i < idx.length;) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return r;
}
export function spearman(a, b) {
  const ra = ranks(a), rb = ranks(b), n = a.length;
  const ma = ra.reduce((s, v) => s + v, 0) / n, mb = rb.reduce((s, v) => s + v, 0) / n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) { sab += (ra[i] - ma) * (rb[i] - mb); saa += (ra[i] - ma) ** 2; sbb += (rb[i] - mb) ** 2; }
  return saa && sbb ? sab / Math.sqrt(saa * sbb) : 1;
}
// Pairs the short run puts in the other order from the full run, ignoring pairs the full run itself calls a tie
// (closer than `tie` as a share of the larger).
export function swaps(names, quick, full, tie = 0.05) {
  const out = [];
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
    if (Math.abs(full[i] - full[j]) <= tie * Math.max(full[i], full[j])) continue;
    if (Math.sign(quick[i] - quick[j]) !== Math.sign(full[i] - full[j])) out.push([names[i], names[j]]);
  }
  return out;
}
export function validate(tsvText, fullCol = null) {
  const lines = String(tsvText).replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim() && !l.startsWith('#'));
  const head = lines[0].split('\t').map((s) => s.trim());
  const rows = lines.slice(1).map((l) => l.split('\t'));
  const cols = head.map((h, i) => [h, i]).filter(([h]) => /^kld\d+$/.test(h));
  const full = fullCol || cols.map(([h]) => h).sort((a, b) => +a.slice(3) - +b.slice(3)).at(-1);
  const fi = head.indexOf(full), ni = head.indexOf('name');
  const ok = rows.filter((r) => Number.isFinite(+r[fi]) && r[fi] !== '');
  const names = ok.map((r) => r[ni]), fullV = ok.map((r) => +r[fi]);
  return cols.filter(([h]) => h !== full).map(([h, i]) => {
    const q = ok.map((r) => +r[i]);
    const rel = q.map((v, k) => Math.abs(v - fullV[k]) / fullV[k]);
    return { chunks: +h.slice(3), spearman: spearman(q, fullV), swaps: swaps(names, q, fullV), worstShare: Math.max(...rel), files: ok.length };
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const { opts } = await import('./common.mjs');
  const o = opts({});
  const spec = loadSpec();
  if (o.slice) {
    if (!o.from || !o.to) { console.error('--slice needs --from REF.kld --to QUICK.kld'); process.exit(1); }
    const r = sliceKld(String(o.from), String(o.to), Number(o.chunks || spec.drift.chunks));
    console.log(`${o.to}: ${r.nChunk} chunks of ${r.nCtx}, ${r.nVocab} words, ${(r.bytes / 1e9).toFixed(2)} GB`);
  } else if (o.screen) {
    if (!o.cand || !o.bar) { console.error('--screen needs --cand LOG --bar LOG'); process.exit(1); }
    const rd = (f) => fs.readFileSync(String(f), 'utf8');
    const rj = (f) => (f ? JSON.parse(rd(f)) : null);
    const r = screen({ candLog: rd(o.cand), barLog: rd(o.bar), candJobs: rj(o.jobs), barJobs: rj(o['jobs-bar']) }, spec);
    console.log(JSON.stringify(r, null, 2));
    process.exit(r.result === 'finalist' ? 0 : r.result === 'drop' ? 2 : 3);
  } else if (o.validate) {
    for (const r of validate(fs.readFileSync(String(o.validate), 'utf8'), o.full ? String(o.full) : null)) {
      console.log(`${r.chunks} chunks: rank agreement ${r.spearman.toFixed(3)}, ${r.swaps.length} pairs swapped${r.swaps.length ? ' (' + r.swaps.map((p) => p.join(' / ')).join(', ') + ')' : ''}, worst gap ${(100 * r.worstShare).toFixed(1)}% over ${r.files} files`);
    }
  } else {
    console.error('use --slice, --screen or --validate (see the top of this file)');
    process.exit(1);
  }
}

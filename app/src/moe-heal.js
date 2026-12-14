// Dec 8 2026: the expert heal for "Fit a big brain" (handoffs issue 33: run a brain made of experts that's too big for
// the PC, test rerouting off and on, heal the rerouted experts on the processor, test again). Rerouting (Lamplight's
// stand-ins, 0043/0053) lets an expert that's already on the card or in RAM do the work of one that would have to come
// off the drive. The heal nudges each stand-in towards the experts it stood in for, and saves the nudge as an adapter
// (a LoRA file), so the brain file is never changed and the adapter can be taken off again.
//
// How, per layer, for each expert s that stood in (and the experts c it stood in for, counted from the engine's log):
//   - inputs: what a layer's experts read is the normed stream, so samples are random numbers shaped by the layer's
//     own norm weights, each pushed towards the router's direction for the expert in question (so they look like
//     words the router would send it). No chats or files are read, and no card is needed.
//   - targets: for samples meant for c, what c itself would have written (D_c h_c(x)); for samples meant for s, what
//     s writes now (so its own work stays the same). "strength" is the share of the fit given to the stand-in work.
//   - fit: only s's output weights (D_s) move: ridge least squares on its hidden values, then cut to `rank`. That is
//     exactly a LoRA on ffn_down_exps, which llama.cpp applies per expert (build_lora_mm_id).
//   - kept only where it helps: fresh samples check it. A heal that doesn't cut the stand-in error by at least
//     MIN_GAIN, or moves s's own work more than it gains, is dropped and the log says so.
// Lossy by nature (rerouting changes the words; the heal only narrows the gap), so it's a Lab job, and in daily use
// rerouting stays behind Turbo. The deciding test is real jobs done right, not these numbers (the owner, Nov 21).
//
// Dec 14: real inputs. With a capture from Lamplight's llama-act-dump (0327, `--act-tensors in,act --act-step 1`, run
// with rerouting on), the inputs are what the experts really read: a row filed under expert c whose activation is
// stand-in s's own (s's gate and up on that input) is a word where s stood in for c; rows under s that are s's own are
// its own work. Targets stay what c (or s) would write on that input, from the brain's own weights. Half the rows fit,
// the other half check. A stand-in with too few real rows falls back to the made-up samples above, and says so.
//
// Built-ins only (the job folder gets a copy). Layers run side by side on worker threads; each finished layer is
// saved, so a stopped heal picks up where it was.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { readGguf, writeGgufFrom, encodeFloats, GGUF_TYPES } from './lab-gguf.js';
import { dequant, bytesFor, canRead, kindName } from './moe-dequant.js';

export const HEAL_DEFAULTS = { rank: 8, samples: 0, strength: 0.25, maxPairs: 24, cover: 0.95, tilt: 3, seed: 1 };
export const RIDGES = [0.01, 0.1, 1];
export const MIN_REAL_ROWS = 16; // fewer real stand-in rows than this (fit half) and the made-up samples are used
export const MIN_GAIN = 0.05; // the stand-in error must fall by at least 5% (relative) on fresh samples

// ---- the engine's stand-in log (Lamplight 0043, at -lv 5): "stand-ins: word W layer L: n (miss->standin ...)" ----
export function parsePairs(text, into = { layers: {}, lines: 0 }) {
  const re = /stand-ins: word \d+ layer (\d+): \d+ \(([^)]*)\)/g;
  let m;
  while ((m = re.exec(String(text)))) {
    for (const p of m[2].trim().split(/\s+/)) {
      const [c, s] = p.split('->').map(Number);
      if (!Number.isInteger(c) || !Number.isInteger(s) || s < 0 || c === s) continue; // -1 = dropped, nothing stood in
      const L = (into.layers[m[1]] ||= {});
      L[`${c}>${s}`] = (L[`${c}>${s}`] || 0) + 1;
    }
    into.lines++;
  }
  return into;
}
// Which stand-ins to heal: per layer, the busiest pairs until `cover` of that layer's stand-ins (at most maxPairs).
export function healPlan(pairs, { maxPairs = HEAL_DEFAULTS.maxPairs, cover = HEAL_DEFAULTS.cover } = {}) {
  const out = [];
  for (const [layer, m] of Object.entries(pairs.layers || {})) {
    const list = Object.entries(m).map(([k, n]) => { const [c, s] = k.split('>').map(Number); return { c, s, n }; }).sort((a, b) => b.n - a.n || a.s - b.s || a.c - b.c);
    const total = list.reduce((a, p) => a + p.n, 0);
    let got = 0; const keep = [];
    for (const p of list) { if (keep.length >= maxPairs || got >= cover * total) break; keep.push(p); got += p.n; }
    const by = {};
    for (const p of keep) (by[p.s] ||= []).push({ c: p.c, n: p.n });
    const standins = Object.entries(by).map(([s, covers]) => ({ s: Number(s), covers })).sort((a, b) => a.s - b.s);
    if (standins.length) out.push({ layer: Number(layer), standins, pairs: keep.length, share: total ? got / total : 0 });
  }
  return out.sort((a, b) => a.layer - b.layer);
}

// ---- the brain file(s): every tensor by name, across split parts ----
export function openBrain(files) {
  const index = {};
  for (const file of [].concat(files)) { const g = readGguf(file); for (const t of g.tensors) index[t.name] = { file, g, t }; }
  const first = readGguf([].concat(files)[0]);
  return { index, arch: first.meta['general.architecture'] || '', meta: first.meta };
}
function readAt(file, pos, len) {
  const fd = fs.openSync(file, 'r');
  try { const b = Buffer.alloc(len); const got = fs.readSync(fd, b, 0, len, pos); if (got !== len) throw new Error(`${path.basename(file)} ends early.`); return b; } finally { fs.closeSync(fd); }
}
// One expert's matrix (rows x cols, row-major) out of a [cols, rows, experts] tensor; `from`/`rows` pick a row range.
export function expertMatrix(entry, e, { from = 0, rows = null } = {}) {
  const { file, g, t } = entry;
  const cols = t.dims[0], all = t.dims[1], n = rows ?? all - from;
  if (!canRead(t.type)) throw new Error(`${t.name} is stored as ${kindName(t.type)}, which the heal can't read yet.`);
  const rowBytes = bytesFor(t.type, cols), slab = rowBytes * all;
  return dequant(readAt(file, g.dataStart + t.offset + e * slab + from * rowBytes, n * rowBytes), t.type, n * cols);
}
function wholeTensor(entry) {
  const { file, g, t } = entry, n = t.dims.reduce((a, b) => a * b, 1);
  return dequant(readAt(file, g.dataStart + t.offset, bytesFor(t.type, n)), t.type, n);
}
// The layer's expert weights: gate and up (n_ff x n_embd), down (n_embd x n_ff), its norm and router.
export function layerShape(brain, layer) {
  const I = brain.index, p = `blk.${layer}.`;
  const down = I[`${p}ffn_down_exps.weight`], gate = I[`${p}ffn_gate_exps.weight`], up = I[`${p}ffn_up_exps.weight`], gu = I[`${p}ffn_gate_up_exps.weight`];
  if (!down || !((gate && up) || gu)) return null;
  const nFf = down.t.dims[0], nEmbd = down.t.dims[1], nExp = down.t.dims[2];
  const norm = I[`${p}ffn_norm.weight`] || I[`${p}post_attention_norm.weight`] || null;
  return { layer, nFf, nEmbd, nExp, down, gate, up, gu, norm, router: I[`${p}ffn_gate_inp.weight`] || null };
}
function expertWeights(sh, e) {
  const G = sh.gu ? expertMatrix(sh.gu, e, { from: 0, rows: sh.nFf }) : expertMatrix(sh.gate, e);
  const U = sh.gu ? expertMatrix(sh.gu, e, { from: sh.nFf, rows: sh.nFf }) : expertMatrix(sh.up, e);
  return { G, U, D: expertMatrix(sh.down, e) };
}

// ---- small dense maths on Float32Arrays (row-major) ----
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function gauss(r) { let u = 0; while (!u) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); }
// N samples (N x nEmbd): gamma * (z + tilt * u), u the router's direction for the expert as seen through gamma.
export function samples(N, nEmbd, gamma, dir, tilt, seed) {
  const r = rng(seed), X = new Float32Array(N * nEmbd);
  for (let n = 0; n < N; n++) for (let i = 0; i < nEmbd; i++) X[n * nEmbd + i] = gamma[i] * (gauss(r) + (dir ? tilt * dir[i] : 0));
  return X;
}
const silu = (v) => v / (1 + Math.exp(-v));
// H (N x nFf) = silu(X G^T) * (X U^T)
export function hidden(G, U, X, N, nEmbd, nFf) {
  const H = new Float32Array(N * nFf);
  for (let n = 0; n < N; n++) {
    const xo = n * nEmbd;
    for (let f = 0; f < nFf; f++) {
      const wo = f * nEmbd; let g = 0, u = 0;
      for (let i = 0; i < nEmbd; i++) { const x = X[xo + i]; g += G[wo + i] * x; u += U[wo + i] * x; }
      H[n * nFf + f] = silu(g) * u;
    }
  }
  return H;
}
// Y (N x rows) = H W^T, W rows x cols
export function timesT(H, W, N, cols, rows) {
  const Y = new Float32Array(N * rows);
  for (let n = 0; n < N; n++) { const ho = n * cols; for (let e = 0; e < rows; e++) { const wo = e * cols; let s = 0; for (let f = 0; f < cols; f++) s += H[ho + f] * W[wo + f]; Y[n * rows + e] = s; } }
  return Y;
}
// acc (a x b) += w * A^T B, A N x a, B N x b
function addTN(acc, A, B, N, a, b, w) {
  for (let n = 0; n < N; n++) { const ao = n * a, bo = n * b; for (let i = 0; i < a; i++) { const v = w * A[ao + i]; if (!v) continue; const ro = i * b; for (let j = 0; j < b; j++) acc[ro + j] += v * B[bo + j]; } }
}
// Solve (S + lambda I) X = R for X, S n x n symmetric, R n x m (both row-major); Cholesky in Float64.
export function ridgeSolve(S, R, n, m, lambda) {
  const L = new Float64Array(n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let s = S[i * n + j] + (i === j ? lambda : 0);
    for (let k = 0; k < j; k++) s -= L[i * n + k] * L[j * n + k];
    L[i * n + j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j * n + j];
  }
  const X = new Float64Array(n * m);
  for (let c = 0; c < m; c++) {
    for (let i = 0; i < n; i++) { let s = R[i * m + c]; for (let k = 0; k < i; k++) s -= L[i * n + k] * X[k * m + c]; X[i * m + c] = s / L[i * n + i]; }
    for (let i = n - 1; i >= 0; i--) { let s = X[i * m + c]; for (let k = i + 1; k < n; k++) s -= L[k * n + i] * X[k * m + c]; X[i * m + c] = s / L[i * n + i]; }
  }
  return X;
}
// Best rank-r A (r x cols) and B (rows x r) with B A ~ M (rows x cols): randomized range finder + small eigen solve.
export function lowRank(M, rows, cols, r, seed = 1) {
  const k = Math.min(r + 8, cols, rows), rand = rng(seed);
  let Q = new Float64Array(rows * k);
  const Om = new Float64Array(cols * k); for (let i = 0; i < Om.length; i++) Om[i] = gauss(rand);
  const mul = (src, srcCols, out) => { for (let i = 0; i < rows; i++) for (let j = 0; j < k; j++) { let s = 0; for (let t = 0; t < cols; t++) s += M[i * cols + t] * src[t * k + j]; out[i * k + j] = s; } };
  const mulT = (src, out) => { out.fill(0); for (let i = 0; i < rows; i++) for (let t = 0; t < cols; t++) { const m = M[i * cols + t]; if (!m) continue; for (let j = 0; j < k; j++) out[t * k + j] += m * src[i * k + j]; } };
  const orth = (A, n) => { for (let j = 0; j < k; j++) { for (let p = 0; p < j; p++) { let d = 0; for (let i = 0; i < n; i++) d += A[i * k + j] * A[i * k + p]; for (let i = 0; i < n; i++) A[i * k + j] -= d * A[i * k + p]; } let s = 0; for (let i = 0; i < n; i++) s += A[i * k + j] ** 2; s = Math.sqrt(s) || 1; for (let i = 0; i < n; i++) A[i * k + j] /= s; } };
  mul(Om, cols, Q); orth(Q, rows);
  const Z = new Float64Array(cols * k);
  for (let it = 0; it < 2; it++) { mulT(Q, Z); orth(Z, cols); mul(Z, cols, Q); orth(Q, rows); }
  mulT(Q, Z); // Z = M^T Q (cols x k), so Q Z^T ~ M
  // eigen of Z^T Z (k x k) by Jacobi: Z = V' S W^T
  const C = new Float64Array(k * k); for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) { let s = 0; for (let t = 0; t < cols; t++) s += Z[t * k + a] * Z[t * k + b]; C[a * k + b] = s; }
  const W = new Float64Array(k * k); for (let i = 0; i < k; i++) W[i * k + i] = 1;
  for (let sweep = 0; sweep < 30; sweep++) {
    let off = 0; for (let p = 0; p < k; p++) for (let q = p + 1; q < k; q++) off += C[p * k + q] ** 2; if (off < 1e-20) break;
    for (let p = 0; p < k; p++) for (let q = p + 1; q < k; q++) {
      const apq = C[p * k + q]; if (Math.abs(apq) < 1e-30) continue;
      const th = (C[q * k + q] - C[p * k + p]) / (2 * apq), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let i = 0; i < k; i++) { const a = C[i * k + p], b = C[i * k + q]; C[i * k + p] = c * a - s * b; C[i * k + q] = s * a + c * b; }
      for (let i = 0; i < k; i++) { const a = C[p * k + i], b = C[q * k + i]; C[p * k + i] = c * a - s * b; C[q * k + i] = s * a + c * b; }
      for (let i = 0; i < k; i++) { const a = W[i * k + p], b = W[i * k + q]; W[i * k + p] = c * a - s * b; W[i * k + q] = s * a + c * b; }
    }
  }
  const order = [...Array(k).keys()].sort((a, b) => C[b * k + b] - C[a * k + a]).slice(0, r);
  // M ~ Q Z^T = (Q W)(Z W)^T; keep the top r columns: B = Q W_r (rows x r), A = (Z W_r)^T (r x cols)
  const A = new Float32Array(r * cols), B = new Float32Array(rows * r);
  order.forEach((col, j) => {
    for (let i = 0; i < rows; i++) { let s = 0; for (let a = 0; a < k; a++) s += Q[i * k + a] * W[a * k + col]; B[i * r + j] = s; }
    for (let t = 0; t < cols; t++) { let s = 0; for (let a = 0; a < k; a++) s += Z[t * k + a] * W[a * k + col]; A[j * cols + t] = s; }
  });
  return { A, B };
}
const sq = (a) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * a[i]; return s; };

// ---- a capture from llama-act-dump (Lamplight 0327) ----
// experts/info.json {n_embd, n_ff, dtype, kinds}; experts/layer-<il>/expert-<e>.<kind>.<dtype>, a row per (token, pick).
export function openCapture(dir) {
  if (!dir) return null;
  try {
    const info = JSON.parse(fs.readFileSync(path.join(dir, 'experts', 'info.json'), 'utf8').replace(/^\uFEFF/, ''));
    if (!info.n_embd || !info.n_ff || !['f16', 'f32'].includes(info.dtype)) return null;
    return { dir: path.join(dir, 'experts'), ...info };
  } catch { return null; }
}
function captureFile(cap, layer, e, kind, width) {
  const f = path.join(cap.dir, `layer-${layer}`, `expert-${e}.${kind}.${cap.dtype}`);
  if (!fs.existsSync(f)) return null;
  const b = fs.readFileSync(f), size = cap.dtype === 'f16' ? 2 : 4, n = Math.floor(b.length / (size * width));
  return { n, X: dequant(b.subarray(0, n * width * size), cap.dtype === 'f16' ? 1 : 0, n * width) };
}
// Rows (inputs) of `from`'s files where expert s's own gate and up give the logged activation, up to `max`, spread.
function rowsOf(cap, layer, from, Ws, nEmbd, nFf, max) {
  const inp = captureFile(cap, layer, from, 'in', nEmbd), act = captureFile(cap, layer, from, 'act', nFf);
  if (!inp || !act) return new Float32Array(0);
  const n = Math.min(inp.n, act.n), keep = [];
  for (let r = 0; r < n; r++) {
    const x = inp.X.subarray(r * nEmbd, (r + 1) * nEmbd), h = hidden(Ws.G, Ws.U, x, 1, nEmbd, nFf), a = act.X.subarray(r * nFf, (r + 1) * nFf);
    let d = 0, t = 0; for (let f = 0; f < nFf; f++) { d += (h[f] - a[f]) ** 2; t += a[f] * a[f]; }
    if (t > 0 && d <= 0.04 * t) keep.push(r); // within 20%: the f16 input's rounding moves it up to ~7%, another expert's is 100% and more
  }
  const pick = keep.length > max ? Array.from({ length: max }, (_, i) => keep[Math.floor((i * keep.length) / max)]) : keep;
  const X = new Float32Array(pick.length * nEmbd);
  pick.forEach((r, i) => X.set(inp.X.subarray(r * nEmbd, (r + 1) * nEmbd), i * nEmbd));
  return X;
}
const halves = (X, nEmbd) => {
  const n = X.length / nEmbd, a = [], b = [];
  for (let r = 0; r < n; r++) (r % 2 ? b : a).push(r);
  const take = (idx) => { const Y = new Float32Array(idx.length * nEmbd); idx.forEach((r, i) => Y.set(X.subarray(r * nEmbd, (r + 1) * nEmbd), i * nEmbd)); return { X: Y, N: idx.length }; };
  return { fit: take(a), check: take(b) };
};

// ---- one layer ----
export function healLayer(brain, item, opts = {}) {
  const o = { ...HEAL_DEFAULTS, ...opts };
  const sh = layerShape(brain, item.layer);
  if (!sh) return { layer: item.layer, experts: [], note: 'no expert weights in this layer' };
  // samples: twice the expert's hidden size unless set (fewer than that and the fit learns the noise)
  const { nFf, nEmbd, nExp } = sh, N = o.samples > 0 ? o.samples : 2 * nFf, r = Math.min(o.rank, nFf);
  const gamma = sh.norm ? wholeTensor(sh.norm) : new Float32Array(nEmbd).fill(1);
  const router = sh.router ? wholeTensor(sh.router) : null; // nExp rows of nEmbd
  const dirOf = (e) => { if (!router) return null; const d = new Float32Array(nEmbd); let s = 0; for (let i = 0; i < nEmbd; i++) { d[i] = router[e * nEmbd + i] * gamma[i]; s += d[i] * d[i]; } s = Math.sqrt(s) || 1; for (let i = 0; i < nEmbd; i++) d[i] /= s; return d; };
  const cap = openCapture(o.capture);
  const experts = [];
  for (const { s, covers } of item.standins) {
    if (s >= nExp || covers.some((x) => x.c >= nExp)) continue;
    const Ws = expertWeights(sh, s);
    const seedOf = (e, k) => (o.seed * 1000003 + item.layer * 9176 + e * 131 + k) >>> 0;
    // the inputs: real rows from the capture when there are enough, else made-up samples
    let real = null;
    if (cap) {
      const max = 2 * N;
      const own = halves(rowsOf(cap, item.layer, s, Ws, nEmbd, nFf, max), nEmbd);
      const per = covers.map((x) => ({ ...x, ...halves(rowsOf(cap, item.layer, x.c, Ws, nEmbd, nFf, max), nEmbd) })).filter((x) => x.fit.N && x.check.N);
      const got = per.reduce((a, x) => a + x.fit.N, 0);
      if (got >= MIN_REAL_ROWS && own.fit.N && own.check.N) real = { own, per, rows: got + per.reduce((a, x) => a + x.check.N, 0) };
    }
    const use = real ? real.per : covers;
    const total = use.reduce((a, x) => a + x.n, 0) || 1;
    const S = new Float32Array(nFf * nFf), Bt = new Float32Array(nFf * nEmbd); // H^T H and H^T R (so the solve gives dD^T)
    // its own work: targets are what it writes now, so they only add to S
    const ownFit = real ? real.own.fit : { X: samples(N, nEmbd, gamma, dirOf(s), o.tilt, seedOf(s, 1)), N };
    const Ho = hidden(Ws.G, Ws.U, ownFit.X, ownFit.N, nEmbd, nFf);
    addTN(S, Ho, Ho, ownFit.N, nFf, nFf, (1 - o.strength) / ownFit.N);
    const fits = [];
    for (const x of use) {
      const { c, n } = x, Wc = expertWeights(sh, c);
      const F = real ? x.fit : { X: samples(N, nEmbd, gamma, dirOf(c), o.tilt, seedOf(c, 2)), N };
      const w = (o.strength * n) / total / F.N;
      const Hs = hidden(Ws.G, Ws.U, F.X, F.N, nEmbd, nFf), Yc = timesT(hidden(Wc.G, Wc.U, F.X, F.N, nEmbd, nFf), Wc.D, F.N, nFf, nEmbd), Ys = timesT(Hs, Ws.D, F.N, nFf, nEmbd);
      const R = new Float32Array(F.N * nEmbd); for (let i = 0; i < R.length; i++) R[i] = Yc[i] - Ys[i];
      addTN(S, Hs, Hs, F.N, nFf, nFf, w); addTN(Bt, Hs, R, F.N, nFf, nEmbd, w);
      // fresh inputs for the check
      const V = real ? x.check : { X: samples(N, nEmbd, gamma, dirOf(c), o.tilt, seedOf(c, 3)), N };
      const Hv = hidden(Ws.G, Ws.U, V.X, V.N, nEmbd, nFf);
      const Yv = timesT(hidden(Wc.G, Wc.U, V.X, V.N, nEmbd, nFf), Wc.D, V.N, nFf, nEmbd), Rv = timesT(Hv, Ws.D, V.N, nFf, nEmbd);
      for (let i = 0; i < Rv.length; i++) Rv[i] = Yv[i] - Rv[i];
      fits.push({ c, n, Hv, Rv, N: V.N, ref: sq(Yv) });
    }
    let tr = 0; for (let i = 0; i < nFf; i++) tr += S[i * nFf + i];
    // three ridge strengths, the one that does best on the fresh samples is kept
    const tryRidge = (lam) => {
      const dT = ridgeSolve(S, Bt, nFf, nEmbd, lam * (tr / nFf || 1)); // nFf x nEmbd = dD^T
      const dD = new Float32Array(nEmbd * nFf); for (let f = 0; f < nFf; f++) for (let e = 0; e < nEmbd; e++) dD[e * nFf + f] = dT[f * nEmbd + e];
      const { A, B } = lowRank(dD, nEmbd, nFf, r, seedOf(s, 4));
      const low = new Float32Array(nEmbd * nFf); for (let e = 0; e < nEmbd; e++) for (let j = 0; j < r; j++) { const b = B[e * r + j]; for (let f = 0; f < nFf; f++) low[e * nFf + f] += b * A[j * nFf + f]; }
      // the check, on fresh samples: stand-in error before and after
      let before = 0, after = 0, ref = 0;
      for (const fv of fits) {
        const P = timesT(fv.Hv, low, fv.N, nFf, nEmbd);
        let a = 0; for (let i = 0; i < P.length; i++) a += (fv.Rv[i] - P[i]) ** 2;
        const share = fv.n / total; before += share * sq(fv.Rv) / (fv.ref || 1); after += share * a / (fv.ref || 1); ref += share;
      }
      // how much s's own work moves (fresh samples of its own), in the same units: share of the output's size
      const own = sq(timesT(Hov, low, OV.N, nFf, nEmbd)) / ownRef;
      return { A, B, low, before, after, ref, lam, own };
    };
    const OV = real ? real.own.check : { X: samples(N, nEmbd, gamma, dirOf(s), o.tilt, seedOf(s, 5)), N };
    const Hov = hidden(Ws.G, Ws.U, OV.X, OV.N, nEmbd, nFf);
    const ownRef = sq(timesT(Hov, Ws.D, OV.N, nFf, nEmbd)) || 1;
    // the ridge that gains most for the stand-in work after what it costs s's own work
    const { A, B, before, after, ref, lam, own } = RIDGES.map(tryRidge).sort((x, y) => (y.before - y.after - y.own) - (x.before - x.after - x.own))[0];
    const gain = before ? (before - after) / before : 0;
    const keep = gain >= (o.minGain ?? MIN_GAIN) && own < before - after;
    experts.push({ s, covers: covers.map((x) => ({ c: x.c, n: x.n })), inputs: real ? 'real' : 'made-up', rows: real ? real.rows : 0, before: before / (ref || 1), after: after / (ref || 1), gain, own, keep, ridge: lam, A: keep ? A : null, B: keep ? B : null });
  }
  return { layer: item.layer, nFf, nEmbd, nExp, rank: r, experts };
}

// ---- the whole heal: layers on worker threads, each finished layer saved in partsDir ----
const partFile = (dir, layer) => path.join(dir, `layer-${layer}.json`);
function savePart(dir, res) {
  const blob = [];
  const experts = res.experts.map((e) => { const x = { ...e, A: undefined, B: undefined }; if (e.keep) { x.at = blob.reduce((a, b) => a + b.length, 0); blob.push(e.A, e.B); } return x; });
  const bin = path.join(dir, `layer-${res.layer}.f32`);
  const all = new Float32Array(blob.reduce((a, b) => a + b.length, 0)); let o = 0; for (const b of blob) { all.set(b, o); o += b.length; }
  fs.writeFileSync(bin + '.part', Buffer.from(all.buffer)); fs.renameSync(bin + '.part', bin);
  const j = partFile(dir, res.layer); fs.writeFileSync(j + '.part', JSON.stringify({ ...res, experts })); fs.renameSync(j + '.part', j);
}
export function loadPart(dir, layer) {
  try {
    const j = JSON.parse(fs.readFileSync(partFile(dir, layer), 'utf8'));
    const raw = fs.readFileSync(path.join(dir, `layer-${layer}.f32`)), all = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
    for (const e of j.experts) if (e.keep) { e.A = all.slice(e.at, e.at + j.rank * j.nFf); e.B = all.slice(e.at + j.rank * j.nFf, e.at + j.rank * j.nFf + j.nEmbd * j.rank); }
    return j;
  } catch { return null; }
}

export async function runHeal({ files, pairs, partsDir, threads = Math.max(1, Math.min(8, os.cpus().length - 2)), stop = () => false, onLayer = () => {}, ...opts }) {
  const plan = healPlan(pairs, opts);
  fs.mkdirSync(partsDir, { recursive: true });
  const todo = plan.filter((it) => !loadPart(partsDir, it.layer));
  let done = plan.length - todo.length;
  onLayer({ done, of: plan.length });
  const one = (it) => new Promise((resolve, reject) => {
    if (threads <= 1) { try { resolve(healLayer(openBrain(files), it, opts)); } catch (e) { reject(e); } return; }
    const w = new Worker(new URL(import.meta.url), { workerData: { files, it, opts } });
    w.once('message', (m) => (m.error ? reject(new Error(m.error)) : resolve(m.res)));
    w.once('error', reject);
  });
  let next = 0;
  const lane = async () => {
    for (;;) {
      if (stop()) return;
      const it = todo[next++]; if (!it) return;
      const res = await one(it);
      savePart(partsDir, res); done++;
      onLayer({ done, of: plan.length, layer: it.layer, kept: res.experts.filter((e) => e.keep).length, tried: res.experts.length });
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, threads) }, lane));
  return { plan, done, of: plan.length, stopped: done < plan.length };
}

// The adapter file from the saved layers: one lora_a/lora_b pair per healed layer's ffn_down_exps, zeros for the
// experts not healed, stored as F16. alpha = rank, so the engine's scale is the scale it's given.
export async function writeAdapter({ files, partsDir, plan, outFile, name = 'Bob expert heal' }) {
  const brain = openBrain(files), parts = plan.map((it) => loadPart(partsDir, it.layer)).filter((p) => p && p.experts.some((e) => e.keep));
  if (!parts.length) throw new Error('No expert was helped by the heal, so there\'s no adapter to save.');
  const rank = parts[0].rank, F16 = 1, tensors = [];
  for (const p of parts) {
    const base = `blk.${p.layer}.ffn_down_exps.weight`;
    if (!brain.index[base]) throw new Error(`${base} isn't in the brain file.`);
    const a = new Float32Array(p.nFf * rank * p.nExp), b = new Float32Array(rank * p.nEmbd * p.nExp);
    for (const e of p.experts) if (e.keep) { a.set(e.A, e.s * rank * p.nFf); b.set(e.B, e.s * p.nEmbd * rank); }
    tensors.push({ name: `${base}.lora_a`, dims: [p.nFf, rank, p.nExp], type: F16, bytes: a.length * 2, data: async () => encodeFloats(a, F16) });
    tensors.push({ name: `${base}.lora_b`, dims: [rank, p.nEmbd, p.nExp], type: F16, bytes: b.length * 2, data: async () => encodeFloats(b, F16) });
  }
  const T = GGUF_TYPES;
  const kvs = [
    { key: 'general.architecture', type: T.STRING, value: brain.arch }, { key: 'general.type', type: T.STRING, value: 'adapter' },
    { key: 'general.name', type: T.STRING, value: name }, { key: 'adapter.type', type: T.STRING, value: 'lora' }, { key: 'adapter.lora.alpha', type: T.F32, value: rank }
  ];
  const w = await writeGgufFrom(outFile, { version: 3, kvs, tensors });
  const healed = parts.reduce((a, p) => a + p.experts.filter((e) => e.keep).length, 0);
  return { file: outFile, bytes: w.bytes, layers: parts.length, experts: healed, rank };
}

// A worker thread: one layer.
if (!isMainThread && workerData?.it) {
  try { parentPort.postMessage({ res: healLayer(openBrain(workerData.files), workerData.it, workerData.opts) }); } catch (e) { parentPort.postMessage({ error: e.message }); }
}

#!/usr/bin/env python3
"""WickBook step 0: a quality study of our own code (no trellis), written as a plain BF16 GGUF so Lamplight's own
llama-perplexity measures its KLD next to WICK-2 and stock on the same base.kld.

  wickbook_quant.py ladder --weights ref-bf16.gguf --hess hess-masked/ --match REGEX --out work/ [--expect 152]
  wickbook_quant.py plan   --out work/ --arm R|T|U2|S2 [--bpw 2.0625]
  wickbook_quant.py compact --hess hess-masked/ [--keep-full]   (add H_out's 128-row diagonal blocks; --keep-full keeps
                                                     the whole H_out too, for the true drift at write time)
  wickbook_quant.py write  --weights ref-bf16.gguf --hess hess-masked/ --out work/ --arm R --gguf arm-R.gguf [--seed 0]
  wickbook_quant.py paired --a kld-A.log --b kld-B.log   (chunk-by-chunk KLD difference of two llama-perplexity logs)

The code (design: /mnt/project-files/quant-format/wickbook-design.md):
  - each coded weight is turned by a block-128 Hadamard with random signs on its input side (in the engine this is folded
    into the weights; here it's applied and taken off again, which gives the same numbers);
  - every row gets one scale (its RMS); the row is then cut in vectors of DIM weights, and each vector is replaced by
    the nearest entry of a small book of int8 vectors learned for this tensor (k-means, then one refit on the
    LDLQ targets). Index width b bits for DIM weights = b / DIM bits a weight: 4-dim books with 6..12-bit indices give
    1.5..3.0 bits in 0.25 steps; 2-dim books 3.5 and 4.0;
  - rounding is LDLQ (GPTQ order, error fed forward through H_in) one vector at a time;
  - the planner picks a width per tile of 128 rows (arm R), per tensor (T), or none (U2 = all 2.0, S2 = scalar
    2-bit, the floor), from one exact byte budget, by the drift estimate 1/2 n tr(H_out dW H_in dW^T) (as trl_run.py),
    with bits_pick.pick (the same knapsack WickTrim uses). Books and row scales are counted in the bytes.
Not yet here (later steps): YAQA rounding on H_out, sorted rows, heal of books and indices. Measure only.
4 Dec 2026 (thread "Design our own quant storage format").

6 Dec 2026 (the owner asked for an outside review of this kit to be built in; review points kept here):
  - the rotation, the rotated H_in and its Cholesky factor are made once a tensor (they don't depend on the width), not
    once a width; the ladder was doing that K^3 work ten times a tensor (ffn_down: K = 9216);
  - --expect N: the ladder stops when the coded set isn't exactly N tensors with Hessians (a tensor hess_hf.py misses
    would otherwise stay at the frame's type: a flattering bug);
  - the fixed arms (U2, S2) spend the same bytes as T and R: after the uniform width, the left-over bytes go to whole
    tensors one width up (U2: 2.25-bit books, S2: 3-bit scalar), most drift saved a byte first, so no arm wins by bytes;
  - the tile drift (H_out's 128-row diagonal blocks only, so tiles add up by construction) is checked at write time
    against the true drift 1/2 n tr(H_out dW H_in dW^T) with the whole H_out (true-drift-<arm>.tsv: true / estimate);
  - --seed: the rotation signs and k-means start are fixed from the tensor name; another seed codes the same plan with
    other draws, so the winning arm's spread over seeds is measured (the KLD itself is deterministic);
  - the engine can't fold a per-tensor random-sign rotation into the weights alone: it must turn each coded matmul's
    input (R^T x) first, one more pass and one more fp16 rounding. This study's KLD is the best case; the kernel's cost
    is measured at step 2."""
import argparse, json, math, os, re, sys, time

import numpy as np
try: import torch
except ImportError: torch = None  # paired, frame-types and frame-check need no torch

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, os.path.join(HERE, "..", "..")]  # kit (flat) or repo
from bits_pick import clean_ladder, hull  # noqa: E402

TILE = 128
# (dim, index bits): bits a weight = bits / dim
OPTIONS = [(4, b) for b in range(6, 13)] + [(2, b) for b in range(7, 13)]  # 7 Dec: 2-weight books up to 12 bits (6 bits a weight), the owner asked for 4 and 6
ALIGNED = [(4, 8), (4, 12), (2, 8), (2, 12)]  # 7 Dec: byte-aligned widths only (2, 3, 4, 6 bits), arm A: what aligned-only costs
SCALAR2 = (1, 2)
SCALAR3 = (1, 3)  # S2's one step up, so S2 can spend the same bytes as the other arms
FIXED = {"U2": [(4, 8), (4, 9)], "S2": [SCALAR2, SCALAR3]}  # the arm's width, then the one its left-over bytes buy


def pick(parts, budget):
    """exact-budget pick for many parts (thousands of row tiles): every part's convex-hull steps sorted by drift saved
    per byte, taken in that order while they fit (each part's steps come in order, as their gains fall), then the
    single best upgrades that still fit. bits_pick.pick does the same plus swaps, which are too slow for 10k parts."""
    lads = {k: clean_ladder(v) for k, v in parts.items()}
    cur = {k: 0 for k in lads}; used = sum(l[0]["bytes"] for l in lads.values())
    steps = []
    for k, l in lads.items():
        h = hull(l)
        for i in range(len(h) - 1):
            a, b = l[h[i]], l[h[i + 1]]
            steps.append(((a["err"] - b["err"]) / max(b["bytes"] - a["bytes"], 1), k, h[i], h[i + 1]))
    steps.sort(key=lambda x: -x[0])
    for g, k, i, j in steps:
        if cur[k] != i: continue
        extra = lads[k][j]["bytes"] - lads[k][i]["bytes"]
        if used + extra <= budget: used += extra; cur[k] = j
    room = True
    while room:
        room = False; best = None
        for k, l in lads.items():
            for j in range(cur[k] + 1, len(l)):
                extra = l[j]["bytes"] - l[cur[k]]["bytes"]
                if used + extra > budget: break
                d = l[cur[k]]["err"] - l[j]["err"]
                if best is None or d > best[0]: best = (d, k, j, extra)
        if best and best[0] > 0: used += best[3]; cur[best[1]] = best[2]; room = True
    return {k: lads[k][cur[k]] for k in lads}


def opt_name(o): return f"d{o[0]}b{o[1]}"
def opt_bpw(o): return o[1] / o[0]


def hadamard(n, device):
    H = torch.ones(1, 1, device=device)
    while H.shape[0] < n: H = torch.cat([torch.cat([H, H], 1), torch.cat([H, -H], 1)], 0)
    return H / math.sqrt(n)


def rotation(K, seed, device):
    """block-128 Hadamard with random signs, K x K (dense here; the engine folds it)"""
    g = torch.Generator().manual_seed(seed)
    s = (torch.randint(0, 2, (K,), generator=g) * 2 - 1).float().to(device)
    b = TILE if K % TILE == 0 else 1 << int(math.log2(K & -K))
    Hb = hadamard(b, device)
    R = torch.block_diag(*([Hb] * (K // b)))
    return s[:, None] * R


def kmeans(X, k, iters, seed):
    g = torch.Generator().manual_seed(seed)
    n0 = X.shape[0]  # 7 Dec: a part with fewer vectors than book entries (tiny models) starts from repeats
    start = torch.randperm(n0, generator=g)[:k] if n0 >= k else torch.randint(0, n0, (k,), generator=g)
    C = X[start.to(X.device)].clone()
    for _ in range(iters):
        idx = nearest(X, C)
        S = torch.zeros_like(C).index_add_(0, idx, X); n = torch.bincount(idx, minlength=k).float()
        empty = n == 0
        C = torch.where(empty[:, None], X[torch.randint(0, X.shape[0], (k,), generator=g).to(X.device)], S / n.clamp(min=1)[:, None])
    return C


def nearest(X, C, chunk=1 << 14):
    cc = (C * C).sum(1)
    out = torch.empty(X.shape[0], dtype=torch.long, device=X.device)
    for s in range(0, X.shape[0], chunk):
        out[s:s + chunk] = (cc[None, :] - 2 * X[s:s + chunk] @ C.T).argmin(1)
    return out


def int8_book(C):
    sc = C.abs().max().clamp(min=1e-12) / 127
    return torch.round(C / sc) * sc


def damp_chol(H, rel=0.01):
    H = H.clone(); d = torch.diag(H); dead = d <= 0
    H[dead, dead] = 1
    H += torch.eye(H.shape[0], device=H.device, dtype=H.dtype) * rel * d.clamp(min=0).mean()
    L = torch.linalg.cholesky(H)
    return torch.linalg.cholesky(torch.cholesky_inverse(L), upper=True), dead


def ldlq_vq(W, U, C, dim, blk=128):
    """W n x K (row-normalized, rotated), U upper Cholesky of H^-1, C book (E x dim). Returns Q and the LDLQ targets."""
    W = W.clone(); N, K = W.shape
    Q = torch.zeros_like(W); T = torch.zeros_like(W)
    for b0 in range(0, K, blk):
        b1 = min(b0 + blk, K); W1 = W[:, b0:b1]; E1 = torch.zeros_like(W1); U1 = U[b0:b1, b0:b1]
        for j in range(0, b1 - b0, dim):
            w = W1[:, j:j + dim]
            q = C[nearest(w, C)]
            Q[:, b0 + j:b0 + j + dim] = q; T[:, b0 + j:b0 + j + dim] = w
            e = torch.linalg.solve_triangular(U1[j:j + dim, j:j + dim], w - q, upper=True, left=False)
            W1[:, j + dim:] -= e @ U1[j:j + dim, j + dim:]
            E1[:, j:j + dim] = e
        W[:, b1:] -= E1 @ U[b0:b1, b1:]
    return Q, T


def prep(W, Hin, seed):
    """what every width of one tensor shares: the rotation, rotated weights per row scale, and the Cholesky factor of
    the rotated H_in (made once a tensor, not once a width)"""
    N, K = W.shape; dev = W.device
    R = rotation(K, seed, dev)
    b = TILE if K % TILE == 0 else 1 << int(math.log2(K & -K))  # rotation() = diag(sign) @ blockdiag(H_b), and the
    first = (torch.arange(K, device=dev) // b) * b                 # first column of each Sylvester block is all positive
    sign = torch.where(R[torch.arange(K, device=dev), first] >= 0, 1, -1).to(torch.int8)
    Wr = W @ R; Hr = R.T @ Hin @ R
    s = Wr.pow(2).mean(1).sqrt().clamp(min=1e-12)
    Wn = Wr / s[:, None]
    U, dead = damp_chol(Hr)
    Wn[:, dead] = 0
    return {"R": R, "s": s, "Wn": Wn, "U": U, "seed": seed, "sign": sign}


def code_tensor(W, Hin, opt, seed, refine=1, sample=1 << 19, ctx=None):
    """W N x K float32. Returns W_hat (original space). ctx: prep(W, Hin, seed), shared by every width of a tensor."""
    dim, bits = opt; dev = W.device
    ctx = ctx or prep(W, Hin, seed)
    R, s, Wn, U = ctx["R"], ctx["s"], ctx["Wn"], ctx["U"]
    X = Wn.reshape(-1, dim)
    if X.shape[0] > sample: X = X[torch.randperm(X.shape[0], generator=torch.Generator().manual_seed(seed))[:sample].to(dev)]
    E = 1 << bits
    C = int8_book(kmeans(X, E, 12 if E <= 1024 else 6, seed))
    Q, T = ldlq_vq(Wn, U, C, dim)
    for _ in range(refine):  # GPTVQ-style: refit each entry to the mean of the LDLQ targets that chose it, code again
        Tf, Qf = T.reshape(-1, dim), Q.reshape(-1, dim)
        idx = nearest(Qf, C)
        S = torch.zeros_like(C).index_add_(0, idx, Tf); n = torch.bincount(idx, minlength=E).float()
        C = int8_book(torch.where((n > 0)[:, None], S / n.clamp(min=1)[:, None], C))
        Q, T = ldlq_vq(Wn, U, C, dim)
    W_hat = (Q * s[:, None]) @ R.T
    return W_hat


def code_tensor_parts(W, Hin, opt, seed, refine=1, sample=1 << 19, ctx=None):
    """as code_tensor, but returns what the packed WickBook file stores (7 Dec, specs/wickbook/FORMAT.md): the int8
    book and its scale, each vector's index into it, the row scales (fp16) and the input signs. The code search is
    the same; the row scales are rounded to fp16 before the last pass, so the file's numbers are the ones coded."""
    dim, bits = opt; dev = W.device
    ctx = ctx or prep(W, Hin, seed)
    s16 = ctx["s"].half().float()
    Wn = ctx["Wn"] * (ctx["s"] / s16)[:, None]
    U = ctx["U"]
    X = Wn.reshape(-1, dim)
    if X.shape[0] > sample: X = X[torch.randperm(X.shape[0], generator=torch.Generator().manual_seed(seed))[:sample].to(dev)]
    E = 1 << bits
    C = int8_book(kmeans(X, E, 12 if E <= 1024 else 6, seed))
    Q, T = ldlq_vq(Wn, U, C, dim)
    for _ in range(refine):
        Tf, Qf = T.reshape(-1, dim), Q.reshape(-1, dim)
        idx = nearest(Qf, C)
        S = torch.zeros_like(C).index_add_(0, idx, Tf); n = torch.bincount(idx, minlength=E).float()
        C = int8_book(torch.where((n > 0)[:, None], S / n.clamp(min=1)[:, None], C))
        Q, T = ldlq_vq(Wn, U, C, dim)
    sc = C.abs().max().clamp(min=1e-12) / 127
    Ci = torch.round(C / sc).clamp(-127, 127).to(torch.int8)
    idx = nearest(Q.reshape(-1, dim), C).reshape(W.shape[0], -1)  # Q's rows are book entries, so this is exact
    return {"dim": dim, "bits": bits, "book": Ci.cpu(), "book_scale": float(sc), "idx": idx.cpu(),
            "row_scale": s16.half().cpu(), "sign": ctx["sign"].cpu()}


def opt_bytes(rows, K, opt):
    """index bits + one fp16 scale a row (books are counted once a tensor, see book_bytes)"""
    return rows * K * opt[1] // opt[0] // 8 + rows * 2


def book_bytes(opt): return (1 << opt[1]) * opt[0] + 4


def tile_drift(D, Hin, Hout, n):
    """1/2 n tr(H_out dW H_in dW^T) per tile of rows (block-diagonal part of H_out)"""
    out = []
    P = D.float() @ Hin.float()  # fp32 on the card (fp64 is 1/64 speed on GeForce); sums per tile in fp64
    for r0 in range(0, D.shape[0], TILE):
        Dt = D[r0:r0 + TILE].float()
        M = P[r0:r0 + TILE] @ Dt.T
        Hb = out_block(Hout, r0 // TILE)[:Dt.shape[0], :Dt.shape[0]]
        out.append(0.5 * float(n) * float((Hb.double() * M.double()).sum()))
    return out


_R = {}
def reader(path):
    import gguf
    if path not in _R:
        r = gguf.GGUFReader(path); _R[path] = (r, {t.name: t for t in r.tensors})
    return _R[path]


def load_weight(path, name):
    from gguf.quants import dequantize
    t = reader(path)[1][name]; ne = [int(x) for x in t.shape]
    w = np.array(dequantize(t.data, t.tensor_type), dtype=np.float32)
    return torch.from_numpy(w.reshape(ne[1], ne[0]))


def load_hess(d, name, dev, full=False):
    """H_in, H_out (its 128-row diagonal blocks after `compact`, else whole; full=True: the whole H_out or None), n"""
    h = torch.load(os.path.join(d, name + ".pt"), map_location="cpu")
    Ho = h.get("H_out") if full else h.get("H_out_blocks", h.get("H_out"))
    return h["H_in"].float().to(dev), (Ho.float().to(dev) if Ho is not None else None), float(h.get("n", 1))


def true_drift(D, Hin, Hout, n):
    """1/2 n tr(H_out dW H_in dW^T) with the whole H_out (cross terms between row tiles included)"""
    P = D.float() @ Hin.float()
    return 0.5 * float(n) * float((Hout.double() * (P.double() @ D.double().T)).sum())


def out_block(Hout, t):
    """H_out's diagonal block for row tile t, from a full H_out or from compact blocks [tiles, 128, 128]"""
    if Hout.dim() == 3:
        b = Hout[t]; r = b.shape[0]
        return b
    return Hout[t * TILE:(t + 1) * TILE, t * TILE:(t + 1) * TILE]


def cmd_compact(a):
    """hess_hf.py's files keep the full H_out (N x N, ~340 MB for an FFN gate); WickBook reads only its 128-row
    diagonal blocks, so each file is rewritten in place with those (disk ~40% of the full set on the 4B)"""
    for f in sorted(os.listdir(a.hess)):
        if not f.endswith(".pt"): continue
        p = os.path.join(a.hess, f); h = torch.load(p, map_location="cpu")
        if "H_out_blocks" in h: continue  # already compact
        Ho = h.pop("H_out", None)
        if Ho is None: continue
        N = Ho.shape[0]
        blocks = [Ho[r:r + TILE, r:r + TILE].float().clone() for r in range(0, N, TILE)]
        if blocks[-1].shape[0] != TILE:  # a short last tile is padded with zeros (rows past N carry no weight)
            z = torch.zeros(TILE, TILE); n = blocks[-1].shape[0]; z[:n, :n] = blocks[-1]; blocks[-1] = z
        h["H_out_blocks"] = torch.stack(blocks); h["N"] = N
        if a.keep_full: h["H_out"] = Ho  # the true drift at write time needs the whole H_out (6 Dec review)
        torch.save(h, p + ".part"); os.replace(p + ".part", p)
        print(f"wickbook compact: {f} H_out {N}x{N} -> {len(blocks)} blocks", flush=True)


def coded_names(a):
    rx = re.compile(a.match)
    hit = [t.name for t in reader(a.weights)[0].tensors if rx.search(t.name) and len(t.shape) == 2]
    have = [n for n in hit if os.path.exists(os.path.join(a.hess, n + ".pt"))]
    if getattr(a, "expect", None) and len(have) != a.expect:
        miss = [n for n in hit if n not in have]
        sys.exit(f"wickbook: {len(have)} coded tensors have Hessians, the kit expects {a.expect}; "
                 f"{len(hit)} match the coded set; without a Hessian: {miss[:6]}")
    return have


def seed_of(name): return int.from_bytes(name.encode()[-4:].rjust(4, b"\0"), "little") & 0x7FFFFFFF


def cmd_ladder(a):
    dev = a.device; os.makedirs(a.out, exist_ok=True)
    lad = os.path.join(a.out, "ladder.jsonl"); done = set()
    want = {opt_name(o) for o in OPTIONS + [SCALAR2, SCALAR3]}
    if os.path.exists(lad):  # a tensor counts as done only with every width (a ladder from before 6 Dec lacks S2's step up)
        for line in open(lad):
            r_ = json.loads(line)
            if want <= set(r_["opts"]): done.add(r_["name"])
    names = coded_names(a)
    print(f"wickbook: {len(names)} coded tensors, {len(done)} already in the ladder", flush=True)
    for name in names:
        if name in done: continue
        t0 = time.time()
        W = load_weight(a.weights, name).to(dev); Hin, Hout, n = load_hess(a.hess, name, dev)
        if Hout is None: sys.exit(f"wickbook: {name} has no H_out (use the masked Hessians)")
        N, K = W.shape
        rec = {"name": name, "N": N, "K": K, "opts": {}}
        ctx = prep(W, Hin, seed_of(name))
        for opt in OPTIONS + [SCALAR2, SCALAR3]:
            W_hat = code_tensor(W, Hin, opt, seed_of(name), refine=a.refine, ctx=ctx)
            rec["opts"][opt_name(opt)] = tile_drift(W_hat - W, Hin, Hout, n)
        with open(lad, "a") as f: f.write(json.dumps(rec) + "\n")
        best = {k: sum(v) for k, v in rec["opts"].items()}
        print(f"wickbook: {name} {N}x{K} {time.time() - t0:.1f} s; drift 1.5/2.0/3.0 bits {best['d4b6']:.4g}/{best['d4b8']:.4g}/{best['d4b12']:.4g}", flush=True)


def parse_opt(s): d, b = s[1:].split("b"); return (int(d), int(b))


def cmd_plan(a):
    by = {}
    for l in open(os.path.join(a.out, "ladder.jsonl")): r_ = json.loads(l); by[r_["name"]] = r_  # a tensor coded again: the last line wins
    recs = list(by.values())
    total_w = sum(r["N"] * r["K"] for r in recs)
    budget = int(total_w * a.bpw / 8)
    fixed = FIXED.get(a.arm)
    plan = {}
    if fixed:
        # the uniform width, then the left-over bytes buy whole tensors one width up (most drift saved a byte first), so
        # the fixed arms spend the same bytes as T and R (6 Dec review: S2 at 2.0 bits vs R at 2.0625 mixed format
        # with a 3% bigger budget)
        lo, hi = (opt_name(o) for o in fixed)
        for r in recs:
            if hi not in r["opts"]: sys.exit(f"wickbook: the ladder has no {hi} for {r['name']} (made before 6 Dec: run the ladder again)")
            plan[r["name"]] = [lo] * len(r["opts"][lo])
        cost = lambda r, on: opt_bytes(r["N"], r["K"], parse_opt(on)) + book_bytes(parse_opt(on))
        used = sum(cost(r, lo) for r in recs)
        gains = [((sum(r["opts"][lo]) - sum(r["opts"][hi])) / max(1, cost(r, hi) - cost(r, lo)), r) for r in recs if sum(r["opts"][hi]) < sum(r["opts"][lo])]
        for g, r in sorted(gains, key=lambda x: -x[0]):
            extra = cost(r, hi) - cost(r, lo)
            if used + extra <= budget: used += extra; plan[r["name"]] = [hi] * len(plan[r["name"]])
    else:
        slack = 0
        for it in range(6):  # books are charged to a tensor's tiles by their share of its rows; the exact count after
            parts = {}       # the pick may differ a little (a book used by one tile is still a whole book), so the
            for r in recs:   # budget shrinks by the difference until the plan fits
                tiles = len(r["opts"]["d4b8"])
                units = range(tiles) if a.arm in ("R", "A") else [None]
                for t in units:
                    ladder = []
                    for o in (ALIGNED if a.arm == "A" else OPTIONS):
                        on = opt_name(o)
                        if t is None:
                            ladder.append({"type": on, "bytes": opt_bytes(r["N"], r["K"], o) + book_bytes(o), "err": sum(r["opts"][on])})
                        else:
                            rows = min(TILE, r["N"] - t * TILE)
                            ladder.append({"type": on, "bytes": opt_bytes(rows, r["K"], o) + -(-book_bytes(o) * rows // r["N"]), "err": r["opts"][on][t]})
                    parts[(r["name"], t)] = ladder
            chosen = pick(parts, budget - slack)
            plan = {}
            for r in recs:
                tiles = len(r["opts"]["d4b8"])
                plan[r["name"]] = [chosen[(r["name"], None if a.arm == "T" else t)]["type"] for t in range(tiles)]
            exact = sum(opt_bytes(min(TILE, r["N"] - t * TILE), r["K"], parse_opt(on)) for r in recs for t, on in enumerate(plan[r["name"]])) \
                + sum(book_bytes(parse_opt(o)) for p in plan.values() for o in set(p))
            if exact <= budget: break
            slack += exact - budget
    used = 0; err = 0.0; hist = {}
    for r in recs:
        for t, on in enumerate(plan[r["name"]]):
            rows = min(TILE, r["N"] - t * TILE); o = parse_opt(on)
            used += opt_bytes(rows, r["K"], o); err += r["opts"][on][t]; hist[on] = hist.get(on, 0) + rows * r["K"]
        used += sum(book_bytes(parse_opt(o)) for o in set(plan[r["name"]]))
    rep = {"arm": a.arm, "budget": budget, "bytes": used, "bpw": used * 8 / total_w, "drift_est": err,
           "share": {k: round(v / total_w, 4) for k, v in sorted(hist.items(), key=lambda kv: opt_bpw(parse_opt(kv[0])))}}
    json.dump({"report": rep, "plan": plan}, open(os.path.join(a.out, f"plan-{a.arm}.json"), "w"))
    print("wickbook plan:", json.dumps(rep), flush=True)
    if used > budget and not fixed: sys.exit("wickbook: over budget")
    if used > budget: print(f"wickbook: {a.arm} is {used - budget} bytes over the budget (fixed width; row scales and books)")


def write_bf16(dst, name, W):
    """in-place write into a copy of the BF16/F16/F32 reference"""
    import gguf
    t = reader(dst)[1][name]
    if t.tensor_type == gguf.GGMLQuantizationType.BF16:
        b = (W.float().contiguous().view(torch.int32) + 0x7FFF + ((W.float().contiguous().view(torch.int32) >> 16) & 1)) >> 16
        t.data.view(np.uint16).reshape(-1)[:] = b.to(torch.int32).numpy().astype(np.uint16).reshape(-1)
    elif t.tensor_type == gguf.GGMLQuantizationType.F16:
        t.data.view(np.float16).reshape(-1)[:] = W.half().numpy().reshape(-1)
    elif t.tensor_type == gguf.GGMLQuantizationType.F32:
        t.data.view(np.float32).reshape(-1)[:] = W.float().numpy().reshape(-1)
    else: sys.exit(f"wickbook: {name} is {t.tensor_type.name}; the reference must be BF16/F16/F32")


def cmd_write(a):
    import gguf, shutil
    plan = json.load(open(os.path.join(a.out, f"plan-{a.arm}.json")))["plan"]
    lad = {}
    if os.path.exists(os.path.join(a.out, "ladder.jsonl")):
        for line in open(os.path.join(a.out, "ladder.jsonl")): r_ = json.loads(line); lad[r_["name"]] = r_["opts"]
    tmp = a.gguf + ".part"; shutil.copyfile(a.weights, tmp)
    r = gguf.GGUFReader(tmp, "r+"); _R[tmp] = (r, {t.name: t for t in r.tensors})
    tag = a.arm + (f"-seed{a.seed}" if a.seed else "")
    td = open(os.path.join(a.out, f"true-drift-{tag}.tsv"), "w"); td.write("# tensor\testimate (tile blocks)\ttrue (whole H_out)\ttrue/estimate\n")
    sum_est = sum_true = 0.0
    for name, tiles in plan.items():
        t0 = time.time()
        W = load_weight(a.weights, name).to(a.device); Hin, Hfull, n = load_hess(a.hess, name, a.device, full=True)
        seed = seed_of(name) + 7919 * a.seed  # another seed: other rotation signs and k-means starts, same plan
        ctx = prep(W, Hin, seed); out = torch.empty_like(W)
        for on in sorted(set(tiles)):
            W_hat = code_tensor(W, Hin, parse_opt(on), seed, refine=a.refine, ctx=ctx)
            for t, o in enumerate(tiles):
                if o == on: out[t * TILE:(t + 1) * TILE] = W_hat[t * TILE:(t + 1) * TILE]
        if Hfull is not None and name in lad:  # the planner's estimate (seed 0's tile drift) vs this file's true drift
            est = sum(lad[name][o][t] for t, o in enumerate(tiles)); tru = true_drift(out - W, Hin, Hfull, n)
            sum_est += est; sum_true += tru; td.write(f"{name}\t{est:.6g}\t{tru:.6g}\t{tru / est if est else float('nan'):.4f}\n")
        write_bf16(tmp, name, out.cpu())
        print(f"wickbook write: {name} {sorted(set(tiles))} {time.time() - t0:.1f} s", flush=True)
    td.write(f"# all\t{sum_est:.6g}\t{sum_true:.6g}\t{sum_true / sum_est if sum_est else float('nan'):.4f}\n"); td.close()
    if sum_est: print(f"wickbook: true drift / estimate = {sum_true / sum_est:.4f} (above 1: cross-tile terms the planner can't see)", flush=True)
    else: print("wickbook: no whole H_out (compact without --keep-full): true drift not measured", flush=True)
    r.data.flush(); del r; _R.pop(tmp, None)
    os.replace(tmp, a.gguf)
    print("wickbook: wrote", a.gguf, flush=True)


def isnum(x):
    try: float(x); return True
    except ValueError: return False


def chunk_kld(path):
    """per-chunk KLD from a llama-perplexity --kl-divergence log (it prints the running mean after each chunk)"""
    run = []
    for line in open(path, encoding="utf-8", errors="replace"):
        f = line.split()
        # chunk, PPL, ±, err, ln-ratio, ±, err, KLD, ±, err, ...
        if len(f) >= 10 and f[0].isdigit() and isnum(f[1]) and not isnum(f[2]) and isnum(f[7]):  # f[2] is the ± sign (any encoding)
            run.append((int(f[0]), float(f[7])))
    out, prev = [], 0.0
    for c, m in run:  # mean of chunks 1..c -> chunk c alone
        out.append(c * m - (c - 1) * prev); prev = m
    return out


def cmd_paired(a):
    x, y = chunk_kld(a.a), chunk_kld(a.b)
    if not x or len(x) != len(y): sys.exit(f"wickbook paired: {len(x)} vs {len(y)} chunks (same text and chunks needed)")
    d = [p - q for p, q in zip(x, y)]; n = len(d); m = sum(d) / n
    sd = math.sqrt(sum((v - m) ** 2 for v in d) / max(1, n - 1)); se = sd / math.sqrt(n)
    wins = sum(v < 0 for v in d)
    rep = {"chunks": n, "mean_a": sum(x) / n, "mean_b": sum(y) / n, "diff": m, "se": se, "t": m / se if se else float("inf"),
           "a_lower_in": wins, "verdict": "A lower" if m + 2 * se < 0 else "B lower" if m - 2 * se > 0 else "tie (within 2 standard errors)"}
    print("wickbook paired: " + json.dumps(rep), flush=True)


# ---- the frame (6 Dec review: "the frame isn't the same file as WICK-2, and it favours BOOK") ----
# Every tensor outside the coded set gets WICK-2's own type (its token table q4_K, attn_qkv_gate q4_K, ssm_beta_alpha
# iq2_xxs, the next-word layer q8_0, ...), not a blanket Q8_0. WICK-2 holds trellis types plain gguf-py can't read, so
# the header is read here directly (names, shapes, type ids only).
GGML_TYPES = {0: "f32", 1: "f16", 2: "q4_0", 3: "q4_1", 6: "q5_0", 7: "q5_1", 8: "q8_0", 9: "q8_1", 10: "q2_K", 11: "q3_K",
              12: "q4_K", 13: "q5_K", 14: "q6_K", 15: "q8_K", 16: "iq2_xxs", 17: "iq2_xs", 18: "iq3_xxs", 19: "iq1_s",
              20: "iq4_nl", 21: "iq3_s", 22: "iq2_s", 23: "iq4_xs", 24: "i8", 25: "i16", 26: "i32", 27: "i64", 28: "f64",
              29: "iq1_m", 30: "bf16", 34: "tq1_0", 35: "tq2_0", 39: "mxfp4"}


def gguf_tensors(path):
    """[(name, shape, type id)] from a GGUF header, without gguf-py (any type id, ours included)"""
    import struct
    f = open(path, "rb")
    rd = lambda fmt: struct.unpack("<" + fmt, f.read(struct.calcsize("<" + fmt)))[0]
    if f.read(4) != b"GGUF": sys.exit(f"wickbook: {path} is not a GGUF file")
    ver = rd("I"); nt = rd("Q"); nkv = rd("Q")
    sizes = {0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8}
    def skip(t):
        if t == 8: f.seek(rd("Q"), 1)
        elif t == 9:
            et = rd("I"); n = rd("Q")
            if et in sizes: f.seek(sizes[et] * n, 1)
            else:
                for _ in range(n): skip(et)
        else: f.seek(sizes[t], 1)
    for _ in range(nkv):
        f.seek(rd("Q"), 1); skip(rd("I"))
    out = []
    for _ in range(nt):
        name = f.read(rd("Q")).decode(); nd = rd("I"); shape = [rd("Q") for _ in range(nd)]; ty = rd("I"); rd("Q")
        out.append((name, shape, ty))
    return out


def cmd_frame_types(a):
    """a llama-quantize --tensor-type-file that gives every tensor --like's own type, and the coded set bf16"""
    rx = re.compile(a.match); lines = []; unknown = []; n_coded = 0
    for name, shape, ty in gguf_tensors(a.like):
        if rx.search(name): lines.append(f"^{re.escape(name)}$=bf16"); n_coded += 1; continue
        if ty in (0, 1, 30): continue  # left as they are (norms, small vectors): llama-quantize keeps f32 as f32
        t = GGML_TYPES.get(ty)
        if t is None: unknown.append(f"{name} (type {ty})"); continue
        lines.append(f"^{re.escape(name)}$={t}")
    if unknown: sys.exit(f"wickbook frame-types: {len(unknown)} tensor(s) outside the coded set have a type llama-quantize can't make: {unknown[:4]}")
    if a.expect and n_coded != a.expect: sys.exit(f"wickbook frame-types: {n_coded} coded tensors in {a.like}, expected {a.expect}")
    open(a.out, "w", newline="\n").write("\n".join(lines) + "\n")
    print(f"wickbook frame-types: {n_coded} coded tensors at bf16, {len(lines) - n_coded} others at {os.path.basename(a.like)}'s own types -> {a.out}")


def cmd_frame_check(a):
    """every tensor outside the coded set has the same type in the arm's file as in --like (the frame is WICK-2's)"""
    rx = re.compile(a.match)
    like = {n: t for n, _, t in gguf_tensors(a.like)}; got = {n: t for n, _, t in gguf_tensors(a.gguf)}
    bad = [f"{n}: {GGML_TYPES.get(got.get(n), got.get(n))} vs {GGML_TYPES.get(t, t)}" for n, t in like.items() if not rx.search(n) and got.get(n) != t]
    if bad: sys.exit(f"wickbook frame-check: {len(bad)} tensor(s) outside the coded set differ from {os.path.basename(a.like)}: {bad[:4]}")
    print(f"wickbook frame-check: every tensor outside the coded set matches {os.path.basename(a.like)}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["ladder", "plan", "write", "compact", "paired", "frame-types", "frame-check"])
    ap.add_argument("--weights"); ap.add_argument("--hess"); ap.add_argument("--out")
    ap.add_argument("--match", default=r"^blk\.\d+\.(attn_(q|k|v|qkv|output|gate)|ssm_out|ffn_(gate|up|down))\.weight$")
    ap.add_argument("--arm", default="R", choices=["R", "T", "U2", "S2", "A"]); ap.add_argument("--bpw", type=float, default=2.0625)
    ap.add_argument("--gguf"); ap.add_argument("--refine", type=int, default=1)
    ap.add_argument("--expect", type=int, default=0, help="ladder: the coded tensors this brain must have (the 4B: 152)")
    ap.add_argument("--keep-full", action="store_true", help="compact: keep the whole H_out as well (true drift at write)")
    ap.add_argument("--seed", type=int, default=0, help="write: other rotation signs and k-means starts for the same plan")
    ap.add_argument("--a"); ap.add_argument("--b"); ap.add_argument("--like", help="frame-types/-check: the file whose types the frame copies (WICK-2.gguf)")
    ap.add_argument("--device", default="cuda" if torch is not None and torch.cuda.is_available() else "cpu")
    a = ap.parse_args()
    if torch is not None: torch.manual_seed(0)
    {"ladder": cmd_ladder, "plan": cmd_plan, "write": cmd_write, "compact": cmd_compact, "paired": cmd_paired,
     "frame-types": cmd_frame_types, "frame-check": cmd_frame_check}[a.cmd](a)


if __name__ == "__main__":
    main()

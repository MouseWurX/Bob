#!/usr/bin/env python3
"""WickBook step 0: a quality study of our own code (no trellis), written as a plain BF16 GGUF so Lamplight's own
llama-perplexity measures its KLD next to WICK-2 and stock on the same base.kld.

  wickbook_quant.py ladder --weights ref-bf16.gguf --hess hess-masked/ --match REGEX --out work/
  wickbook_quant.py plan   --out work/ --arm R|T|U2|S2 [--bpw 2.0625]
  wickbook_quant.py compact --hess hess-masked/      (keep only H_out's 128-row diagonal blocks; saves disk)
  wickbook_quant.py write  --weights ref-bf16.gguf --hess hess-masked/ --out work/ --arm R --gguf arm-R.gguf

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
4 Dec 2026 (thread "Design our own quant storage format")."""
import argparse, json, math, os, re, sys, time

import numpy as np
import torch

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, os.path.join(HERE, "..", "..")]  # kit (flat) or repo
from bits_pick import clean_ladder, hull  # noqa: E402

TILE = 128
# (dim, index bits): bits a weight = bits / dim
OPTIONS = [(4, b) for b in range(6, 13)] + [(2, 7), (2, 8)]
SCALAR2 = (1, 2)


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
    C = X[torch.randperm(X.shape[0], generator=g)[:k].to(X.device)].clone()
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


def code_tensor(W, Hin, opt, seed, refine=1, sample=1 << 19):
    """W N x K float32. Returns W_hat (original space) and the bytes of this option for the whole tensor."""
    dim, bits = opt; N, K = W.shape; dev = W.device
    R = rotation(K, seed, dev)
    Wr = W @ R; Hr = R.T @ Hin @ R
    s = Wr.pow(2).mean(1).sqrt().clamp(min=1e-12)
    Wn = Wr / s[:, None]
    U, dead = damp_chol(Hr)
    Wn[:, dead] = 0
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


def load_hess(d, name, dev):
    """H_in, H_out (full, or only its 128-row diagonal blocks after `compact`), n"""
    h = torch.load(os.path.join(d, name + ".pt"), map_location="cpu")
    Ho = h.get("H_out_blocks", h.get("H_out"))
    return h["H_in"].float().to(dev), (Ho.float().to(dev) if Ho is not None else None), float(h.get("n", 1))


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
        Ho = h.pop("H_out", None)
        if Ho is None: continue
        N = Ho.shape[0]
        blocks = [Ho[r:r + TILE, r:r + TILE].float().clone() for r in range(0, N, TILE)]
        if blocks[-1].shape[0] != TILE:  # a short last tile is padded with zeros (rows past N carry no weight)
            z = torch.zeros(TILE, TILE); n = blocks[-1].shape[0]; z[:n, :n] = blocks[-1]; blocks[-1] = z
        h["H_out_blocks"] = torch.stack(blocks); h["N"] = N
        torch.save(h, p + ".part"); os.replace(p + ".part", p)
        print(f"wickbook compact: {f} H_out {N}x{N} -> {len(blocks)} blocks", flush=True)


def coded_names(a):
    rx = re.compile(a.match)
    return [t.name for t in reader(a.weights)[0].tensors if rx.search(t.name) and len(t.shape) == 2
            and os.path.exists(os.path.join(a.hess, t.name + ".pt"))]


def seed_of(name): return int.from_bytes(name.encode()[-4:].rjust(4, b"\0"), "little") & 0x7FFFFFFF


def cmd_ladder(a):
    dev = a.device; os.makedirs(a.out, exist_ok=True)
    lad = os.path.join(a.out, "ladder.jsonl"); done = set()
    if os.path.exists(lad):
        for line in open(lad): done.add(json.loads(line)["name"])
    names = coded_names(a)
    print(f"wickbook: {len(names)} coded tensors, {len(done)} already in the ladder", flush=True)
    for name in names:
        if name in done: continue
        t0 = time.time()
        W = load_weight(a.weights, name).to(dev); Hin, Hout, n = load_hess(a.hess, name, dev)
        if Hout is None: sys.exit(f"wickbook: {name} has no H_out (use the masked Hessians)")
        N, K = W.shape
        rec = {"name": name, "N": N, "K": K, "opts": {}}
        for opt in OPTIONS + [SCALAR2]:
            W_hat = code_tensor(W, Hin, opt, seed_of(name), refine=a.refine)
            rec["opts"][opt_name(opt)] = tile_drift(W_hat - W, Hin, Hout, n)
        with open(lad, "a") as f: f.write(json.dumps(rec) + "\n")
        best = {k: sum(v) for k, v in rec["opts"].items()}
        print(f"wickbook: {name} {N}x{K} {time.time() - t0:.1f} s; drift 1.5/2.0/3.0 bits {best['d4b6']:.4g}/{best['d4b8']:.4g}/{best['d4b12']:.4g}", flush=True)


def parse_opt(s): d, b = s[1:].split("b"); return (int(d), int(b))


def cmd_plan(a):
    recs = [json.loads(l) for l in open(os.path.join(a.out, "ladder.jsonl"))]
    total_w = sum(r["N"] * r["K"] for r in recs)
    budget = int(total_w * a.bpw / 8)
    fixed = {"U2": (4, 8), "S2": SCALAR2}.get(a.arm)
    plan = {}
    if fixed:
        for r in recs: plan[r["name"]] = [opt_name(fixed)] * len(r["opts"][opt_name(fixed)])
    else:
        slack = 0
        for it in range(6):  # books are charged to a tensor's tiles by their share of its rows; the exact count after
            parts = {}       # the pick may differ a little (a book used by one tile is still a whole book), so the
            for r in recs:   # budget shrinks by the difference until the plan fits
                tiles = len(r["opts"]["d4b8"])
                units = range(tiles) if a.arm == "R" else [None]
                for t in units:
                    ladder = []
                    for o in OPTIONS:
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
    tmp = a.gguf + ".part"; shutil.copyfile(a.weights, tmp)
    r = gguf.GGUFReader(tmp, "r+"); _R[tmp] = (r, {t.name: t for t in r.tensors})
    for name, tiles in plan.items():
        t0 = time.time()
        W = load_weight(a.weights, name).to(a.device); Hin, _, _ = load_hess(a.hess, name, a.device)
        out = torch.empty_like(W)
        for on in sorted(set(tiles)):
            W_hat = code_tensor(W, Hin, parse_opt(on), seed_of(name), refine=a.refine)
            for t, o in enumerate(tiles):
                if o == on: out[t * TILE:(t + 1) * TILE] = W_hat[t * TILE:(t + 1) * TILE]
        write_bf16(tmp, name, out.cpu())
        print(f"wickbook write: {name} {sorted(set(tiles))} {time.time() - t0:.1f} s", flush=True)
    r.data.flush(); del r; _R.pop(tmp, None)
    os.replace(tmp, a.gguf)
    print("wickbook: wrote", a.gguf, flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["ladder", "plan", "write", "compact"])
    ap.add_argument("--weights"); ap.add_argument("--hess"); ap.add_argument("--out")
    ap.add_argument("--match", default=r"^blk\.\d+\.(attn_(q|k|v|qkv|output|gate)|ssm_out|ffn_(gate|up|down))\.weight$")
    ap.add_argument("--arm", default="R", choices=["R", "T", "U2", "S2"]); ap.add_argument("--bpw", type=float, default=2.0625)
    ap.add_argument("--gguf"); ap.add_argument("--refine", type=int, default=1)
    ap.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    a = ap.parse_args()
    torch.manual_seed(0)
    {"ladder": cmd_ladder, "plan": cmd_plan, "write": cmd_write, "compact": cmd_compact}[a.cmd](a)


if __name__ == "__main__":
    main()

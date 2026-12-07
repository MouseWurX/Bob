#!/usr/bin/env python3
"""The Lab's GPTQ program: better rounding into stock types, same size, loads on any llama.cpp (Lightsmith recipe
"gptq", spec ../gptq.json, contract in Lightsmith docs/lab-recipes.md).

  lab_gptq.py --model full.gguf|hf_dir --lessons lessons.jsonl --quantize llama-quantize [--llamacpp dir]
              --target q2_0|q4_0 --parts down|ffn|all --base Q8_0 --work dir --out file.gguf --report report.json

Steps: lesson text -> full-size GGUF -> base file (llama-quantize: the parts at the target type, the rest at --base)
-> each part's input Hessian on the lesson text -> GPTQ rounding of each part (scales searched per group, then GPTQ's
column sweep with error feedback) -> the new codes written over the base file's, in a copy. The output has exactly
the base file's size and header, so it loads wherever a stock file of that type loads (Lamplight, llama.cpp).

The grids are the stock types' own: q2_0 holds 64 weights as codes {-1,0,1,2} x one f16 scale (we round on
{-2,-1,0,1} x s and store d = -s, the same set), q4_0 holds 32 weights as codes 0..15 minus 8, times one f16 scale.
The rounding math is from our GSQ/GPTQ kit (Bob PR 365, pod/gsq/gsq_q2.py), which measured GPTQ q2_0 against stock
q2_0 on a tiny Qwen3 (KLD 0.069 against 1.67) and on Bill (51.93 GB matched what stock rounding needed 58.68 GB for).
GPTQ: Frantar et al. 2022, arXiv 2210.17323. MoE expert tensors (3D) stay at the base type in this version: they need
each expert's own Hessian (Bob PR 365's x_dump), which the Lab cannot record yet.
7 Dec 2026 (thread "Hand GPTQ and trellis to the Lab"). GPL-3.0-or-later."""
import argparse, os, shutil, sys

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import lab_common as L  # noqa: E402

PARTS = {
    "down": r"ffn_down\.weight$",
    "ffn": r"ffn_(gate|up|down)\.weight$",
    "all": r"(attn_(q|k|v|output)|ffn_(gate|up|down))\.weight$",
}
TYPES = {  # group size, lowest and highest level of v (value = v x s), bytes a group
    "q2_0": dict(qk=64, lo=-2, hi=1, nbytes=18),
    "q4_0": dict(qk=32, lo=-8, hi=7, nbytes=18),
}


def rnd(x):
    """C roundf (half away from zero), exact just below a half (gsq_q2.py, 26 Nov)"""
    import torch
    a = x.abs(); f = torch.floor(a)
    return torch.sign(x) * (f + (a - f >= 0.5).to(x.dtype))


def search_scales(W, hd, t):
    """per group the f16 scale (either sign) with the least diag(H)-weighted rounding error. W [rows, cols], hd [cols]"""
    import torch
    qk, lo, hi = t["qk"], t["lo"], t["hi"]
    G = W.reshape(W.shape[0], -1, qk); h = hd.reshape(1, -1, qk)
    amax = G.abs().amax(-1).clamp_min(1e-12)
    if qk == 64: cs, den = torch.linspace(0.35, 1.05, 15), 1.0        # q2_0: gsq_q2.py's search, levels up to 2|s|
    else: cs, den = torch.linspace(0.70, 1.15, 16), float(-lo)          # q4_0: around stock's amax / 8
    best, best_err = None, None
    for sign in (1.0, -1.0):
        for c in cs:
            s = (sign * float(c) * amax / den).half().float()
            s = torch.where(s == 0, torch.full_like(s, 1e-8), s)
            v = rnd(G / s[..., None]).clamp(lo, hi)
            err = ((v * s[..., None] - G) ** 2 * h).sum(-1)
            if best is None: best, best_err = s.clone(), err
            else:
                m = err < best_err; best = torch.where(m, s, best); best_err = torch.where(m, err, best_err)
    return best


def gptq(W, H, s, t, block=128):
    """GPTQ's column sweep with fixed group scales s [rows, groups]: each column rounded on {lo..hi} x s, its error
    spread over the columns not yet rounded through H's inverse Cholesky factor. -> codes v [rows, cols]"""
    import torch
    qk, lo, hi = t["qk"], t["lo"], t["hi"]
    W = W.clone(); rows, cols = W.shape; idx = torch.arange(cols, device=W.device) // qk
    H = H.clone(); dead = H.diagonal() == 0; H.diagonal()[dead] = 1; W[:, dead] = 0
    Lc, info = torch.linalg.cholesky_ex(H)
    rel = 1e-3
    while info.item() and rel <= 10:  # not positive definite: more damping, as GPTQ does
        Lc, info = torch.linalg.cholesky_ex(H + rel * H.diagonal().mean() * torch.eye(cols, device=H.device, dtype=H.dtype)); rel *= 10
    Hinv = torch.linalg.cholesky(torch.cholesky_inverse(Lc), upper=True)
    V = torch.zeros_like(W)
    for i1 in range(0, cols, block):
        i2 = min(i1 + block, cols); W1 = W[:, i1:i2].clone(); E1 = torch.zeros_like(W1); Hi = Hinv[i1:i2, i1:i2]
        for i in range(i2 - i1):
            w = W1[:, i]; sc = s[:, idx[i1 + i]]
            v = rnd(w / sc).clamp(lo, hi); V[:, i1 + i] = v
            err = (w - v * sc) / Hi[i, i]
            W1[:, i:] -= err[:, None] * Hi[i, i:][None, :]; E1[:, i] = err
        W[:, i2:] -= E1 @ Hinv[i1:i2, i2:]
    return V


def pack(v, s, kind):
    """codes v and scales s -> the stock type's blocks, rows in file order"""
    import numpy as np, torch
    rows, cols = v.shape
    if kind == "q2_0":  # d = -s (f16), q = 1 - v, 4 codes a byte, low bits first (ggml block_q2_0)
        q = (1 - v).to(torch.int64).reshape(rows, cols // 64, 16, 4)
        byte = (q[..., 0] | (q[..., 1] << 2) | (q[..., 2] << 4) | (q[..., 3] << 6)).to(torch.uint8).cpu().numpy()
        d = (-s).half().cpu().numpy().view(np.uint8).reshape(rows, cols // 64, 2)
    else:               # q4_0: d = s (f16), q = v + 8, byte j = q[j] | q[j + 16] << 4 (ggml block_q4_0)
        q = (v + 8).to(torch.int64).reshape(rows, cols // 32, 2, 16)
        byte = (q[:, :, 0] | (q[:, :, 1] << 4)).to(torch.uint8).cpu().numpy()
        d = s.half().cpu().numpy().view(np.uint8).reshape(rows, cols // 32, 2)
    return np.concatenate([d, byte], axis=-1).tobytes()


def layer_loss(Wq, W, H):
    """trace((Wq - W) H (Wq - W)^T) / trace(W H W^T): the share of the layer's output on the lesson text that is lost"""
    D = Wq - W
    return float(((D @ H) * D).sum()) / max(float(((W @ H) * W).sum()), 1e-30)


def main():
    ap = argparse.ArgumentParser(); L.common_args(ap)
    ap.add_argument("--target", default="q2_0", choices=sorted(TYPES)); ap.add_argument("--parts", default="down", choices=sorted(PARTS))
    ap.add_argument("--damp", type=float, default=0.01)
    a = ap.parse_args()
    L.setup_gguf(a.llamacpp)
    import numpy as np, torch, gguf
    from gguf.quants import dequantize
    os.makedirs(a.work, exist_ok=True); os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    dev = L.device_of(a); t = TYPES[a.target]; match = PARTS[a.parts]
    if not os.path.exists(a.quantize): L.fail(f"llama-quantize is missing: {a.quantize}")

    L.step("Read the model and the lesson text", 0.0, 0.05)
    m, tok = L.load_torch_model(a.model, dev)
    texts, why = L.lesson_texts(a.lessons, tok)
    if not texts: L.fail(f"The lesson set has no usable lessons ({', '.join(f'{k} {v}' for k, v in why.items())}).")
    chunks = L.chunks_of(texts, tok, a.chunks, a.ctx)
    L.log(f"lessons: {why}; {chunks.shape[0]} chunks of {a.ctx} tokens")

    L.step("Get the full-size GGUF", 0.05, 0.12)
    full = L.full_gguf(a.model, a.work, a.llamacpp)

    L.step(f"Make the base file ({a.target} parts, {a.base} for the rest)", 0.12, 0.22)
    base = os.path.join(a.work, f"base-{a.target}-{a.parts}-{a.base}.gguf")
    L.make_base(a.quantize, full, base, match, a.target, a.base)

    names, arch = L.gguf_names(m, full)
    rf = gguf.GGUFReader(full); rb = gguf.GGUFReader(base)
    tb = {x.name: x for x in rb.tensors}; tf = {x.name: x for x in rf.tensors}
    want = {hf: g for hf, g in names.items() if g in tb and len(tb[g].shape) == 2 and tb[g].tensor_type.name.lower() == a.target}
    import re
    skipped = sorted(g for g in tb if re.search(match, g) and g not in want.values())
    if not want: L.fail(f"No part of this model came out as {a.target} that PyTorch can name (architecture {arch}).")

    L.step("Measure each part on the lesson text", 0.22, 0.55)
    hdir = os.path.join(a.work, "hessians")
    L.hessians(m, want, chunks, hdir, dev, a.hess_gb)
    del m
    if dev.startswith("cuda"): torch.cuda.empty_cache()

    L.step(f"Round {len(want)} parts with GPTQ", 0.55, 0.95)
    codes, rows_out, tot = {}, [], [0.0, 0.0]
    for i, g in enumerate(sorted(want.values(), key=lambda n: tb[n].data_offset)):
        hp = os.path.join(hdir, g + ".pt")
        if not os.path.exists(hp): skipped.append(g); continue
        ne = [int(x) for x in tf[g].shape]; rows, cols = ne[1], ne[0]
        W = torch.from_numpy(np.array(dequantize(tf[g].data, tf[g].tensor_type), np.float32).reshape(rows, cols)).to(dev)
        Wst = torch.from_numpy(np.array(dequantize(tb[g].data, tb[g].tensor_type), np.float32).reshape(rows, cols)).to(dev)
        H = torch.load(hp)["H"].float().to(dev); H += a.damp * H.diagonal().mean() * torch.eye(cols, device=dev)
        s = search_scales(W, H.diagonal(), t); v = gptq(W, H, s, t)
        idx = torch.arange(cols, device=dev) // t["qk"]
        l_st, l_gp = layer_loss(Wst, W, H), layer_loss(v * s[:, idx], W, H)
        blob = pack(v, s, a.target)
        if len(blob) != int(tb[g].n_bytes): L.fail(f"{g}: {len(blob)} bytes of codes, the base file holds {int(tb[g].n_bytes)}")
        if l_gp < l_st: codes[g] = blob   # a part keeps stock rounding when GPTQ is not closer on the lesson text
        rows_out.append([g, f"{rows} x {cols}", f"{l_st:.4g}", f"{min(l_gp, l_st):.4g}", f"{l_st / max(min(l_gp, l_st), 1e-30):.2f}x",
                         "GPTQ" if l_gp < l_st else "stock (GPTQ was not closer)"])
        tot[0] += l_st; tot[1] += min(l_gp, l_st)
        L.log(f"gptq: {g} {rows}x{cols}: layer loss stock {l_st:.4g} -> GPTQ {l_gp:.4g}")
        L.progress((i + 1) / len(want))
        del W, Wst, H, v, s

    L.step("Write the GGUF", 0.95, 1.0)
    del rb, rf
    shutil.copyfile(base, a.out + ".part")
    rb = gguf.GGUFReader(base); off = {x.name: int(x.data_offset) for x in rb.tensors}; del rb
    with open(a.out + ".part", "r+b") as f:
        for g, blob in codes.items(): f.seek(off[g]); f.write(blob)
    os.replace(a.out + ".part", a.out)
    L.progress(1.0)
    size = os.path.getsize(a.out); n = max(len(rows_out), 1)
    L.write_report(a.report, {
        "method": "gptq", "target": a.target, "parts": a.parts, "base": a.base, "file": a.out, "bytes": size, "sizeGB": L.gb(size),
        "architecture": arch, "lessons": why, "chunks": int(chunks.shape[0]), "ctx": a.ctx,
        "summary": [
            f"{len(codes)} of {len(rows_out)} parts rounded with GPTQ into stock {a.target}; the file is {L.size_text(size)}, the same size as stock.",
            f"Average layer loss on the lesson text: stock {tot[0] / n:.4g}, GPTQ {tot[1] / n:.4g} ({tot[0] / max(tot[1], 1e-30):.2f} times closer).",
            "Loads on Lamplight and stock llama.cpp. Drift and jobs are measured next, not here.",
        ] + ([f"{len(skipped)} matching parts kept the stock type or rounding (odd widths, experts or no input seen)."] if skipped else []),
        "table": {"head": ["Part", "Shape", "Stock loss", "GPTQ loss", "Closer", "Kept"], "rows": rows_out},
        "skipped": skipped,
        "credits": ["GPTQ: Frantar et al. 2022, arXiv 2210.17323", "Bob PR 365 (GSQ/GPTQ q2_0 kit)"],
    })
    if not L.truthy(a.keep_work):
        for p in (base, os.path.join(a.work, "full-bf16.gguf")):
            if os.path.exists(p) and os.path.abspath(p) != os.path.abspath(a.model): os.remove(p)
        shutil.rmtree(hdir, ignore_errors=True)
    print(f"lab_gptq: {len(codes)} parts -> {a.out} ({size / 1e6:.1f} MB)", flush=True)


if __name__ == "__main__":
    main()

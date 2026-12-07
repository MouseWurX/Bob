#!/usr/bin/env python3
"""The Lab's trellis program: trellis-coded parts (NariQ's TRL format) rounded by LDLQ on the lesson text, in a GGUF
that Lamplight loads (Lightsmith recipe "trellis", spec ../trellis.json, contract in Lightsmith docs/lab-recipes.md).

  lab_trellis.py --model full.gguf|hf_dir --lessons lessons.jsonl --quantize llama-quantize [--llamacpp dir]
                 --bits 2|3|4 --parts all|ffn|down --base Q8_0 --work dir --out file.gguf --report report.json

Steps: lesson text -> full-size GGUF -> base file (llama-quantize: the parts at the stock K-quant of the same bits,
for the comparison in the report, the rest at --base) -> each part's input Hessian on the lesson text -> each part
trellis-coded (random signs and blockwise Hadamard on both sides, a tail-biting Viterbi on Nari's INT8 grid, LDLQ's
error feedback through H) -> a new GGUF: the coded parts as TRL<bits> tensors with their sides, everything else copied.

TRL files load only on Lamplight (patch 0139, NariQ's loader); stock llama.cpp, Ollama and LM Studio can't open them.
Coding runs on the card when there is one: the fast CUDA Viterbi (trl_cuda.py) needs nvcc; without it the same search
runs in PyTorch, slower. On the processor it is slow: fine for small models only.
The coder (trl_quant.py, trl_codec.py, trl_cuda.py) is our trellis kit's, unchanged (Bob PR 365, pod/trellis/), which
measured trellis 7 to 11 times closer than stock Q2_K on a 0.6B at about 2 bits. Built on QTIP (Tseng et al. 2024,
arXiv 2406.11235), QuIP's LDLQ (arXiv 2307.13304), QuIP#'s Hadamard incoherence (arXiv 2402.04396), exllamav3's tile
kernel layout (MIT, turboderp) and NariQ's format (Nari Labs, MIT). YAQA and MoE expert tensors are not in this
version: YAQA needs a backward pass over the lesson text and experts need each expert's own Hessian.
7 Dec 2026 (thread "Hand GPTQ and trellis to the Lab"). GPL-3.0-or-later."""
import argparse, os, re, shutil, sys

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import lab_common as L  # noqa: E402

PARTS = {
    "down": r"ffn_down\.weight$",
    "ffn": r"ffn_(gate|up|down)\.weight$",
    "all": r"(attn_(q|k|v|output)|ffn_(gate|up|down))\.weight$",
}
STOCK = {2: "Q2_K", 3: "Q3_K", 4: "Q4_K"}  # the stock type of the same bits, beside each part in the report
TRL_FILE_ID = 43                           # TRL<k> is type 43 + k in a file with trellis.version (Lamplight 0139)


def careful_quantize_tiles(Q):
    """the CUDA Viterbi when it builds, else PyTorch's (TRL_TORCH=1), decided once"""
    orig = Q.quantize_tiles
    state = {"ok": None}

    def qt(X, k, grid=Q.GRID):
        if X.is_cuda and state["ok"] is None:
            try:
                import trl_cuda
                trl_cuda.module(); state["ok"] = True
            except Exception as e:
                L.log(f"trellis: the CUDA Viterbi did not build ({type(e).__name__}: {str(e)[:200]}); using PyTorch's, slower")
                os.environ["TRL_TORCH"] = "1"; state["ok"] = False
        return orig(X, k, grid)
    Q.quantize_tiles = qt


def write_trl(base, coded, out):
    """copy of `base` with every coded part replaced by TRL<k> [K, N] plus .trellis_s16 / _pre / _post and
    trellis.desc.<part>; trellis.version = 1. Same layout as our kit's trl_write.py, with the type ids written as
    numbers so any gguf-py can write them (Lamplight's knows the TRL names, stock's does not)."""
    import numpy as np, gguf
    from gguf.gguf_writer import TensorInfo
    r = gguf.GGUFReader(base)
    arch = r.fields[gguf.Keys.General.ARCHITECTURE].contents()
    w = gguf.GGUFWriter(out, arch=arch, endianess=r.endianess)
    for f in r.fields.values():
        if f.name == gguf.Keys.General.ARCHITECTURE or f.name.startswith("GGUF.") or f.name.startswith("trellis."): continue
        vt = f.types[0]; st = f.types[-1] if vt == gguf.GGUFValueType.ARRAY else None
        if vt == gguf.GGUFValueType.ARRAY and len(f.data) == 0: continue  # gguf-py cannot write an empty array
        w.add_key_value(f.name, f.contents(), vt, sub_type=st)
    w.add_uint32("trellis.version", 1)
    plan = []
    for t in r.tensors:
        c = coded.get(t.name)
        if c is None:
            w.add_tensor_info(t.name, t.data.shape, t.data.dtype, t.data.nbytes, t.tensor_type); plan.append(t.data); continue
        k, K, N = c["k"], c["K"], c["N"]
        words = np.ascontiguousarray(c["words"].astype("<u4")).view(np.uint8)
        if words.size != K * N * k // 8: L.fail(f"{t.name}: {words.size} bytes of codes for {N} x {K} at {k} bits")
        w.add_tensor_info(t.name, (N, K), np.dtype(np.float32), words.nbytes)
        w.tensors[-1][t.name] = TensorInfo(shape=(N, K), dtype=TRL_FILE_ID + k, nbytes=words.nbytes)
        plan.append(words)
        base_name = t.name[:-len(".weight")]
        for suf, arr in ((".trellis_s16", c["s16"].astype(np.float16)), (".trellis_pre", c["pre"].astype(np.float32)),
                         (".trellis_post", c["post"].astype(np.float32))):
            w.add_tensor_info(base_name + suf, arr.shape, arr.dtype, arr.nbytes); plan.append(arr)
        w.add_array(f"trellis.desc.{base_name}", [int(x) for x in c["desc"]])
    w.write_header_to_file(); w.write_kv_data_to_file(); w.write_ti_data_to_file()
    for p in plan: w.write_tensor_data(p, tensor_endianess=r.endianess)
    w.close()


def main():
    ap = argparse.ArgumentParser(); L.common_args(ap)
    ap.add_argument("--bits", type=int, default=2, choices=[2, 3, 4]); ap.add_argument("--parts", default="all", choices=sorted(PARTS))
    ap.add_argument("--seed", type=int, default=0); ap.add_argument("--tiles", type=int, default=8192, help="tiles a coding call aims for")
    a = ap.parse_args()
    L.setup_gguf(a.llamacpp)
    import numpy as np, torch, gguf
    from gguf.quants import dequantize
    import trl_quant as Q, trl_codec as C
    careful_quantize_tiles(Q)
    os.makedirs(a.work, exist_ok=True); os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    dev = L.device_of(a); k = a.bits; match = PARTS[a.parts]; stock = STOCK[k]
    if not os.path.exists(a.quantize): L.fail(f"llama-quantize is missing: {a.quantize}")
    if dev == "cpu": torch.set_num_threads(max(1, os.cpu_count() or 1))

    L.step("Read the model and the lesson text", 0.0, 0.04)
    m, tok = L.load_torch_model(a.model, dev)
    texts, why = L.lesson_texts(a.lessons, tok)
    if not texts: L.fail(f"The lesson set has no usable lessons ({', '.join(f'{x} {v}' for x, v in why.items())}).")
    chunks = L.chunks_of(texts, tok, a.chunks, a.ctx)
    L.log(f"lessons: {why}; {chunks.shape[0]} chunks of {a.ctx} tokens")

    L.step("Get the full-size GGUF", 0.04, 0.10)
    full = L.full_gguf(a.model, a.work, a.llamacpp)

    L.step(f"Make the base file ({stock} parts for comparison, {a.base} for the rest)", 0.10, 0.16)
    base = os.path.join(a.work, f"base-{stock}-{a.parts}-{a.base}.gguf")
    L.make_base(a.quantize, full, base, match, stock, a.base)

    names, arch = L.gguf_names(m, full)
    rf = gguf.GGUFReader(full); rb = gguf.GGUFReader(base)
    tf = {x.name: x for x in rf.tensors}; tb = {x.name: x for x in rb.tensors}
    def fits(g):  # tiles of 16 x 16 on both sides
        ne = [int(x) for x in tf[g].shape]
        return len(ne) == 2 and ne[0] % 16 == 0 and ne[1] % 16 == 0
    want = {hf: g for hf, g in names.items() if re.search(match, g) and g in tb and fits(g)}
    skipped = sorted(g for g in tb if re.search(match, g) and g not in want.values())
    if not want: L.fail(f"No part of this model can be trellis-coded that PyTorch can name (architecture {arch}).")

    L.step("Measure each part on the lesson text", 0.16, 0.40)
    hdir = os.path.join(a.work, "hessians")
    L.hessians(m, want, chunks, hdir, dev, a.hess_gb)
    del m
    if dev.startswith("cuda"): torch.cuda.empty_cache()

    L.step(f"Trellis-code {len(want)} parts at {k} bits", 0.40, 0.95)
    todo = [g for g in sorted(want.values(), key=lambda n: tb[n].data_offset) if os.path.exists(os.path.join(hdir, g + ".pt"))]
    skipped += sorted(set(want.values()) - set(todo))
    coded, rows_out, tot, bytes_coded, weights_coded, done = {}, [], [0.0, 0.0], 0, 0, 0
    def load(g):
        ne = [int(x) for x in tf[g].shape]
        W = torch.from_numpy(np.array(dequantize(tf[g].data, tf[g].tensor_type), np.float32).reshape(ne[1], ne[0]))
        Ws = torch.from_numpy(np.array(dequantize(tb[g].data, tb[g].tensor_type), np.float32).reshape(ne[1], ne[0]))
        H = torch.load(os.path.join(hdir, g + ".pt"))["H"].float()
        return W, Ws, H
    def loss(Wq, W, H):
        D = (Wq - W).double(); Hd = H.double(); Wd = W.double()
        return float(torch.trace(D @ Hd @ D.T)) / max(float(torch.trace(Wd @ Hd @ Wd.T)), 1e-30)
    i = 0
    while i < len(todo):
        grp, tiles = [], 0
        while i < len(todo) and (not grp or tiles < a.tiles):
            ne = [int(x) for x in tf[todo[i]].shape]; grp.append(todo[i]); tiles += ne[1] // 16; i += 1
        data = {g: load(g) for g in grp}
        res = Q.quantize_many([Q._job(data[g][0].to(dev), k, data[g][2].to(dev), None, seed=a.seed) for g in grp], k)
        for g, r in zip(grp, res):
            W, Ws, H = data[g]; N, K = W.shape
            l_tr, l_st = loss(r["W_hat"].cpu().float(), W, H), loss(Ws, W, H)
            words = C.tiles_to_words(r["states"], k)
            coded[g] = dict(words=words, k=k, K=K, N=N, s16=r["s16"], pre=r["pre"], post=r["post"], desc=r["desc"])
            nb = N * K * k // 8 + K // 16 * 2 + K * 4 + N * 4; bytes_coded += nb; weights_coded += N * K
            rows_out.append([g, f"{N} x {K}", f"{nb * 8 / (N * K):.2f}", f"{l_st:.4g}", f"{l_tr:.4g}", f"{l_st / max(l_tr, 1e-30):.2f}x"])
            tot[0] += l_st; tot[1] += l_tr
            L.log(f"trellis: {g} {N}x{K} at {k} bits: layer loss {stock} {l_st:.4g} -> trellis {l_tr:.4g}")
            done += 1; L.progress(done / len(todo))
        del data, res
        if dev.startswith("cuda"): torch.cuda.empty_cache()

    L.step("Write the GGUF", 0.95, 1.0)
    del rb, rf
    write_trl(base, coded, a.out + ".part")
    os.replace(a.out + ".part", a.out)
    L.progress(1.0)
    size = os.path.getsize(a.out); n = max(len(rows_out), 1)
    L.write_report(a.report, {
        "method": "trellis", "bits": k, "rounding": "ldlq", "parts": a.parts, "base": a.base, "file": a.out, "bytes": size,
        "sizeGB": L.gb(size), "architecture": arch, "lessons": why, "chunks": int(chunks.shape[0]), "ctx": a.ctx,
        "bitsPerWeight": round(bytes_coded * 8 / max(weights_coded, 1), 3), "lamplightOnly": True,
        "summary": [
            f"{len(coded)} parts trellis-coded at {k} bits ({bytes_coded * 8 / max(weights_coded, 1):.2f} bits a weight with their scales); the file is {L.size_text(size)}.",
            f"Average layer loss on the lesson text: stock {stock} {tot[0] / n:.4g}, trellis {tot[1] / n:.4g} ({tot[0] / max(tot[1], 1e-30):.2f} times closer).",
            "Runs only on Lamplight; stock llama.cpp can't open trellis files. Drift and jobs are measured next, not here.",
        ] + ([f"{len(skipped)} matching parts kept the base type (experts, sizes not a multiple of 16, or no input seen)."] if skipped else []),
        "table": {"head": ["Part", "Shape", "Bits a weight", f"{stock} loss", "Trellis loss", "Closer"], "rows": rows_out},
        "skipped": skipped,
        "credits": ["QTIP (arXiv 2406.11235)", "QuIP LDLQ (arXiv 2307.13304)", "QuIP# (arXiv 2402.04396)",
                    "exllamav3 (MIT, turboderp)", "NariQ format (Nari Labs, MIT)", "Bob PR 365 (trellis kit)"],
    })
    if not L.truthy(a.keep_work):
        for p in (base, os.path.join(a.work, "full-bf16.gguf")):
            if os.path.exists(p) and os.path.abspath(p) != os.path.abspath(a.model): os.remove(p)
        shutil.rmtree(hdir, ignore_errors=True)
    print(f"lab_trellis: {len(coded)} parts -> {a.out} ({size / 1e6:.1f} MB)", flush=True)


if __name__ == "__main__":
    main()

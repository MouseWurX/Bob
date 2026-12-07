#!/usr/bin/env python3
"""The Lab's WickBook program (preview): our own code-book squeeze, measured as a fake-quant file (Lightsmith recipe
"wickbook", spec ../wickbook.json, contract in Lightsmith docs/lab-recipes.md).

  lab_wickbook.py --model full.gguf|hf_dir --lessons lessons.jsonl --quantize llama-quantize [--llamacpp dir]
                  --bits 2.0625 --plan tile|part --parts all|ffn|down --base Q8_0 --work dir --out file.gguf --report r.json

Steps: lesson text -> full-size GGUF -> base file (llama-quantize: the parts kept at BF16 for the coded weights, the
rest at --base) -> each part's input Hessian on the lesson text -> the ladder: each part coded at every width (4-weight
int8 books with 6 to 12-bit indices, 1.5 to 3.0 bits a weight in quarter steps, 2-weight books at 3.5 and 4.0), rotated
by a block-128 Hadamard with random signs, one scale a row, LDLQ rounding, one GPTVQ-style refit of the book -> the
planner spends one exact byte budget (indices, row scales and books all counted) on a width per 128-row tile ("tile",
WickBook's design) or per part ("part"), by the drift each width adds -> each coded part written back in BF16.

WHAT IT WRITES: two files. <out>.wb.gguf is the packed WickBook file (../wickbook/FORMAT.md); it runs only once
Lamplight has the WickBook kernel. <out> is its preview: the same codes decoded back to BF16 (wb_format.py's
reference decoder), full size, runs at BF16 speed on any llama.cpp, for the Lab's drift (KLD) and job tests.

Differences from our npc study kit (Bob PR 452, forge/pod/trellis/book/): the Lab records only each part's input
Hessian, so the planner weighs every output row the same (the kit also weighs rows by the output-side Hessian on the
model's own words, as WickTrim does). Books are not trained in a heal yet. Experts of a mixture of experts keep the type
for the rest. Measured: nothing yet; unproven in our lab, as we have yet to test.
Built on GPTVQ (van Baalen et al. 2024, arXiv 2402.15319), QuIP's LDLQ (arXiv 2307.13304), QuIP#'s Hadamard
incoherence and E8 books (arXiv 2402.04396), AQLM (arXiv 2401.06118), and our WickTrim planner.
7 Dec 2026 (thread "Get WickBook running"). GPL-3.0-or-later."""
import argparse, os, re, shutil, sys, time

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import lab_common as L  # noqa: E402

PARTS = {
    "down": r"ffn_down\.weight$",
    "ffn": r"ffn_(gate|up|down)\.weight$",
    "all": r"(attn_(q|k|v|output)|ffn_(gate|up|down))\.weight$",
}


def main():
    ap = argparse.ArgumentParser(); L.common_args(ap)
    ap.add_argument("--bits", type=float, default=2.0625, help="bits a weight for the coded parts, books and scales counted")
    ap.add_argument("--plan", default="tile", choices=["tile", "part"])
    ap.add_argument("--parts", default="all", choices=sorted(PARTS))
    ap.add_argument("--seed", type=int, default=0); ap.add_argument("--refine", type=int, default=1)
    a = ap.parse_args()
    if not 1.5 <= a.bits <= 4.0: L.fail("Bits a weight must be between 1.5 and 4.")
    L.setup_gguf(a.llamacpp)
    import numpy as np, torch, gguf
    from gguf.quants import dequantize
    import wickbook_quant as B
    os.makedirs(a.work, exist_ok=True); os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    dev = L.device_of(a); match = PARTS[a.parts]
    if not os.path.exists(a.quantize): L.fail(f"llama-quantize is missing: {a.quantize}")
    if dev == "cpu": torch.set_num_threads(max(1, os.cpu_count() or 1))

    L.step("Read the model and the lesson text", 0.0, 0.03)
    m, tok = L.load_torch_model(a.model, dev)
    texts, why = L.lesson_texts(a.lessons, tok)
    if not texts: L.fail(f"The lesson set has no usable lessons ({', '.join(f'{x} {v}' for x, v in why.items())}).")
    chunks = L.chunks_of(texts, tok, a.chunks, a.ctx)
    L.log(f"lessons: {why}; {chunks.shape[0]} chunks of {a.ctx} tokens")

    L.step("Get the full-size GGUF", 0.03, 0.08)
    full = L.full_gguf(a.model, a.work, a.llamacpp)

    L.step(f"Make the base file (coded parts at BF16, {a.base} for the rest)", 0.08, 0.12)
    base = os.path.join(a.work, f"base-bf16-{a.parts}-{a.base}.gguf")
    L.make_base(a.quantize, full, base, match, "bf16", a.base)

    names, arch = L.gguf_names(m, full)
    rf = gguf.GGUFReader(full); tf = {x.name: x for x in rf.tensors}
    rb = gguf.GGUFReader(base); tb = {x.name: x for x in rb.tensors}
    def fits(g):  # 4-weight vectors along the input, a Hadamard block that divides it
        ne = [int(x) for x in tf[g].shape]
        return len(ne) == 2 and ne[0] % 16 == 0 and tb[g].tensor_type == gguf.GGMLQuantizationType.BF16
    want = {hf: g for hf, g in names.items() if re.search(match, g) and g in tb and fits(g)}
    skipped = sorted(g for g in tb if re.search(match, g) and g not in want.values())
    if not want: L.fail(f"No part of this model can be coded that PyTorch can name (architecture {arch}).")
    del rb

    L.step("Measure each part on the lesson text", 0.12, 0.30)
    hdir = os.path.join(a.work, "hessians")
    L.hessians(m, want, chunks, hdir, dev, a.hess_gb)
    del m
    if dev.startswith("cuda"): torch.cuda.empty_cache()

    todo = [g for g in sorted(want.values()) if os.path.exists(os.path.join(hdir, g + ".pt"))]
    skipped += sorted(set(want.values()) - set(todo))
    opts = B.OPTIONS
    def load(g):
        ne = [int(x) for x in tf[g].shape]
        W = torch.from_numpy(np.array(dequantize(tf[g].data, tf[g].tensor_type), np.float32).reshape(ne[1], ne[0])).to(dev)
        h = torch.load(os.path.join(hdir, g + ".pt"), map_location="cpu")
        return W, h["H"].float().to(dev)
    def seed_of(g): return B.seed_of(g) + 7919 * a.seed
    def tile_err(D, H):  # drift per 128-row tile with every output row weighed the same: tr(D_t H D_t^T)
        P = D @ H
        return [float((P[r:r + B.TILE] * D[r:r + B.TILE]).sum()) for r in range(0, D.shape[0], B.TILE)]

    L.step(f"Code {len(todo)} parts at every width (1.5 to 6 bits)", 0.30, 0.80)
    lad = {}
    for i, g in enumerate(todo):
        t0 = time.time(); W, H = load(g); ctx = B.prep(W, H, seed_of(g))
        lad[g] = {"N": W.shape[0], "K": W.shape[1],
                  "opts": {B.opt_name(o): tile_err(B.code_tensor(W, H, o, seed_of(g), refine=a.refine, ctx=ctx) - W, H) for o in opts}}
        L.log(f"wickbook: {g} {W.shape[0]}x{W.shape[1]} {time.time() - t0:.1f} s")
        del W, H, ctx
        if dev.startswith("cuda"): torch.cuda.empty_cache()
        L.progress((i + 1) / len(todo))

    L.step(f"Plan a width per {'128-row tile' if a.plan == 'tile' else 'part'} at {a.bits:g} bits a weight", 0.80, 0.82)
    total_w = sum(r["N"] * r["K"] for r in lad.values()); slack = 0
    budget = int(total_w * a.bits / 8) - sum(r["K"] for r in lad.values())  # the input signs, one byte an input
    for _ in range(6):
        parts = {}
        for g, r in lad.items():
            tiles = len(r["opts"]["d4b8"])
            for t in (range(tiles) if a.plan == "tile" else [None]):
                ladder = []
                for o in opts:
                    on = B.opt_name(o)
                    if t is None: ladder.append({"type": on, "bytes": B.opt_bytes(r["N"], r["K"], o) + B.book_bytes(o), "err": sum(r["opts"][on])})
                    else:
                        rows = min(B.TILE, r["N"] - t * B.TILE)
                        ladder.append({"type": on, "bytes": B.opt_bytes(rows, r["K"], o) + -(-B.book_bytes(o) * rows // r["N"]), "err": r["opts"][on][t]})
                parts[(g, t)] = ladder
        chosen = B.pick(parts, budget - slack)
        plan = {g: [chosen[(g, None if a.plan == "part" else t)]["type"] for t in range(len(r["opts"]["d4b8"]))] for g, r in lad.items()}
        used = sum(B.opt_bytes(min(B.TILE, lad[g]["N"] - t * B.TILE), lad[g]["K"], B.parse_opt(on)) for g, p in plan.items() for t, on in enumerate(p)) \
            + sum(B.book_bytes(B.parse_opt(o)) for p in plan.values() for o in set(p))
        if used <= budget: break
        slack += used - budget
    if used > budget: L.fail("The plan does not fit the bits asked for; try more bits.")

    L.step("Write the WickBook file and its preview", 0.82, 1.0)
    import wb_format as F
    packed, rows_out = {}, []
    for i, g in enumerate(todo):
        W, H = load(g); ctx = B.prep(W, H, seed_of(g)); p = plan[g]; N, K = W.shape
        codes = {on: B.code_tensor_parts(W, H, B.parse_opt(on), seed_of(g), refine=a.refine, ctx=ctx) for on in sorted(set(p))}
        packed[g] = F.pack_part(N, K, p, codes)
        Wq = torch.from_numpy(F.dequant_part(N, K, packed[g])).to(dev).double(); Hd = H.double(); Wd = W.double()
        D = Wq - Wd
        loss = float(torch.trace(D @ Hd @ D.T)) / max(float(torch.trace(Wd @ Hd @ Wd.T)), 1e-30)
        nb = F.part_bytes(packed[g])
        widths = sorted({B.opt_bpw(B.parse_opt(o)) for o in p})
        rows_out.append([g, f"{N} x {K}", f"{nb * 8 / (N * K):.2f}", " ".join(f"{w:g}" for w in widths), f"{loss:.4g}"])
        L.log(f"wickbook: coded {g} at {nb * 8 / (N * K):.2f} bits a weight, layer loss {loss:.4g}")
        del W, H, ctx, codes, Wq, D
        if dev.startswith("cuda"): torch.cuda.empty_cache()
        L.progress(0.9 * (i + 1) / len(todo))
    del rf, tf
    wb = re.sub(r"(\.gguf)?$", ".wb.gguf", a.out, count=1)
    F.write_gguf(base, packed, wb + ".part"); os.replace(wb + ".part", wb)
    F.write_twin(wb, a.out + ".part", "bf16"); os.replace(a.out + ".part", a.out)
    size = os.path.getsize(a.out); real = os.path.getsize(wb)
    used = sum(F.part_bytes(x) for x in packed.values())
    hist = {}
    for g, p in plan.items():
        for t, on in enumerate(p): hist[on] = hist.get(on, 0) + min(B.TILE, lad[g]["N"] - t * B.TILE) * lad[g]["K"]
    share = ", ".join(f"{B.opt_bpw(B.parse_opt(k)):g} bits {100 * v / total_w:.0f}%" for k, v in sorted(hist.items(), key=lambda kv: B.opt_bpw(B.parse_opt(kv[0]))))
    L.write_report(a.report, {
        "method": "wickbook", "preview": True, "fakeQuant": True, "bits": a.bits, "plan": a.plan, "parts": a.parts, "base": a.base,
        "file": a.out, "bytes": size, "sizeGB": L.gb(size), "wickbookFile": wb, "realBytes": real, "realSizeGB": L.gb(real),
        "bitsPerWeight": round(used * 8 / max(total_w, 1), 4), "architecture": arch, "lessons": why,
        "chunks": int(chunks.shape[0]), "ctx": a.ctx, "widthShare": share,
        "summary": [
            f"{len(todo)} parts coded with WickBook at {used * 8 / max(total_w, 1):.3f} bits a weight (books and row scales counted), a width per {'128-row tile' if a.plan == 'tile' else 'part'}: {share}.",
            f"Preview file (coded parts decoded back to BF16, runs anywhere): {L.size_text(size)}. The real WickBook file is {L.size_text(real)}; it runs once Lamplight has the WickBook kernel.",
            "Run the Lab's drift test (KLD) on this file to see how close WickBook stays to the full model.",
        ] + ([f"{len(skipped)} matching parts kept the base type (experts, odd sizes, or no input seen)."] if skipped else []),
        "table": {"head": ["Part", "Shape", "Bits a weight", "Widths used", "Layer loss"], "rows": rows_out},
        "skipped": skipped,
        "credits": ["GPTVQ (arXiv 2402.15319)", "QuIP LDLQ (arXiv 2307.13304)", "QuIP# (arXiv 2402.04396)",
                    "AQLM (arXiv 2401.06118)", "WickTrim planner (Bob PR 413)"],
    })
    if not L.truthy(a.keep_work):
        for p in (base, os.path.join(a.work, "full-bf16.gguf")):
            if os.path.exists(p) and os.path.abspath(p) != os.path.abspath(a.model): os.remove(p)
        shutil.rmtree(hdir, ignore_errors=True)
    L.progress(1.0)
    print(f"lab_wickbook: {len(todo)} parts -> {a.out} ({size / 1e6:.1f} MB, real {real / 1e6:.1f} MB)", flush=True)


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""The Lab's WickBook program (preview): our own code-book squeeze, measured as a fake-quant file (Lightsmith recipe
"wickbook", spec ../wickbook.json, contract in Lightsmith docs/lab-recipes.md).

  lab_wickbook.py --model full.gguf|hf_dir --lessons lessons.jsonl --quantize llama-quantize [--llamacpp dir]
                  --bits 2.0625 --plan tile|part --parts all|wick|ffn|down --base Q8_0 --work dir --out file.gguf --report r.json

Several sizes from one ladder (7 Dec, the owner wants the whole ladder): --bits 1.6,2.0625,3 writes one file a size
(--out and --report may hold {b}; without it "-<b>b" goes before the extension). Big models split the work in stages,
each restartable: --stage hess (one card), --stage ladder --shard i/n (one process a card), --stage write (no card;
--base-file uses a ready base, such as the stock file of the same size: its coded parts are replaced, the rest kept).
--widths all|kernel|aligned|d4b8,... picks the widths the planner may use (aligned: byte-aligned widths only);
--d2-max-bits caps the 2-weight books at what the engine runs.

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
import argparse, json, os, re, shutil, sys, time

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import lab_common as L  # noqa: E402

PARTS = {
    "down": r"ffn_down\.weight$",
    "ffn": r"ffn_(gate|up|down)\.weight$",
    "all": r"(attn_(q|k|v|output)|ffn_(gate|up|down))\.weight$",
    # 7 Dec: WickTrim's coded set, linear attention included (qwen35: attn_qkv, attn_gate, ssm_out); the 4B has 152
    "wick": r"(attn_(q|k|v|qkv|output|gate)|ssm_out|ffn_(gate|up|down))\.weight$",
}


def col_order(config, n):
    """the input-column order Lamplight's converter gives a linear-attention out_proj (V heads from grouped by K head to
    tiled, _reorder_v_heads on dim -1), or None. From the WickTrim kit's hess_hf.py (1 Dec, canary 2)."""
    import torch
    cfg = getattr(config, "text_config", None) or config
    nk, nv = getattr(cfg, "linear_num_key_heads", None), getattr(cfg, "linear_num_value_heads", None)
    if not nk or not nv or nv == nk or nv % nk or n % nv: return None
    return torch.arange(n).reshape(nk, nv // nk, n // nv).permute(1, 0, 2).reshape(n)


def atomic_json(path, obj):
    with open(path + ".part", "w", encoding="utf-8") as f: json.dump(obj, f)
    os.replace(path + ".part", path)


def named(pattern, b):
    """the output path for size b: {b} in the pattern, or -<b>b before the extension"""
    t = f"{b:g}"
    if "{b}" in pattern: return pattern.replace("{b}", t)
    root, ext = os.path.splitext(pattern)
    return f"{root}-{t}b{ext}"


def main():
    ap = argparse.ArgumentParser(); L.common_args(ap)
    ap.add_argument("--bits", default="2.0625", help="bits a weight for the coded parts, books and scales counted; a comma list writes one file a size")
    ap.add_argument("--plan", default="tile", choices=["tile", "part"])
    ap.add_argument("--parts", default="all", choices=sorted(PARTS))
    ap.add_argument("--only", default="", help="also match this pattern on the part name (a canary: ^blk\\.(0|3)\\.)")
    ap.add_argument("--shared-signs", default="false", choices=["true", "false"],
                    help="parts that read the same input (q/k/v/qkv/gate, ffn gate/up) get the same rotation signs, so the "
                         "engine can rotate and quantize that input once and run those parts in one launch (speed, Dec 8)")
    ap.add_argument("--seed", type=int, default=0); ap.add_argument("--refine", type=int, default=1)
    ap.add_argument("--stage", default="all", choices=["all", "hess", "ladder", "write"])
    ap.add_argument("--shard", default="0/1", help="ladder stage: this process codes parts i, i+n, ... (i/n)")
    ap.add_argument("--widths", default="all", help="all, kernel, aligned, or a comma list such as d4b8,d4b12")
    ap.add_argument("--d2-max-bits", type=int, default=12, help="the widest 2-weight book the engine runs")
    ap.add_argument("--base-file", default="", help="write stage: this file's other tensors are kept (default: make one)")
    ap.add_argument("--imatrix", default="", help="importance matrix for the base file's low IQ types")
    ap.add_argument("--twin", default="true", help="also write the preview of each file: true (BF16), f32, or false")
    a = ap.parse_args()
    try: sizes = [float(x) for x in str(a.bits).split(",") if x.strip()]
    except ValueError: L.fail(f"Bits a weight must be numbers: {a.bits}")
    if not sizes or any(not 1.5 <= b <= 6.0 for b in sizes): L.fail("Bits a weight must be between 1.5 and 6.")
    L.setup_gguf(a.llamacpp)
    import numpy as np, torch, gguf
    from gguf.quants import dequantize
    import wickbook_quant as B
    os.makedirs(a.work, exist_ok=True); os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    dev = L.device_of(a); match = PARTS[a.parts]
    if a.stage in ("all", "write") and not a.base_file and not os.path.exists(a.quantize): L.fail(f"llama-quantize is missing: {a.quantize}")
    if dev == "cpu": torch.set_num_threads(max(1, os.cpu_count() or 1))
    hdir, ldir, cdir = (os.path.join(a.work, x) for x in ("hessians", "ladder", "codes"))
    wantf = os.path.join(a.work, "want.json")
    FLOAT = {gguf.GGMLQuantizationType.F32, gguf.GGMLQuantizationType.F16, gguf.GGMLQuantizationType.BF16}

    d2 = [o for o in B.OPTIONS if o[0] == 4 or o[1] <= a.d2_max_bits]
    if a.widths == "all": opts = list(B.OPTIONS)
    elif a.widths == "kernel": opts = d2
    elif a.widths == "aligned": opts = [o for o in B.ALIGNED if o in d2]
    else:
        try: opts = [B.parse_opt(x.strip()) for x in a.widths.split(",") if x.strip()]
        except ValueError: L.fail(f"Widths must be all, kernel, aligned or names like d4b8: {a.widths}")
        if not opts or any(o not in B.OPTIONS for o in opts): L.fail(f"Unknown width in {a.widths}.")
    opts = [o for o in opts if o in d2]
    if not opts: L.fail("No width is left after --d2-max-bits.")

    # ---------------------------------------------------------------- Hessians (one card)
    if a.stage in ("all", "hess") or not os.path.exists(wantf):
        if a.stage in ("ladder", "write"): L.fail(f"Run --stage hess first (no {wantf}).")
        L.step("Read the model and the lesson text", 0.0, 0.03)
        m, tok = L.load_torch_model(a.model, dev)
        texts, why = L.lesson_texts(a.lessons, tok)
        if not texts: L.fail(f"The lesson set has no usable lessons ({', '.join(f'{x} {v}' for x, v in why.items())}).")
        chunks = L.chunks_of(texts, tok, a.chunks, a.ctx)
        L.log(f"lessons: {why}; {chunks.shape[0]} chunks of {a.ctx} tokens")
        L.step("Get the full-size GGUF", 0.03, 0.08)
        full = L.full_gguf(a.model, a.work, a.llamacpp)
        names, arch = L.gguf_names(m, full)
        rf = gguf.GGUFReader(full); tf = {x.name: x for x in rf.tensors}
        def fits(g):  # whole 128-weight Hadamard blocks along the input, a full-precision source
            ne = [int(x) for x in tf[g].shape]
            return len(ne) == 2 and ne[0] % 128 == 0 and tf[g].tensor_type in FLOAT
        cand = {g for g in tf if re.search(match, g) and (not a.only or re.search(a.only, g))}
        want = {hf: g for hf, g in names.items() if g in cand and fits(g)}
        # 7 Dec (canary: median KLD 0.34 -> 4.9 with two layers coded): a converter may reorder a weight's input columns
        # (qwen35's linear-attention out_proj: V heads grouped by K head -> tiled), and a shape match can't see it, so
        # each part's Hessian would describe other inputs. Check the columns against the file; reorder H to match, or
        # leave the part at the base type.
        mods = dict(m.named_modules()); perm = {}
        for hf, g in list(want.items()):
            ne = [int(x) for x in tf[g].shape]
            Wg = torch.from_numpy(np.array(dequantize(tf[g].data, tf[g].tensor_type), np.float32).reshape(ne[1], ne[0]))
            Wh = mods[hf].weight.detach().float().cpu()
            cg, ch = Wg.norm(dim=0), Wh.norm(dim=0)
            ok = lambda c: bool(torch.allclose(c, cg, rtol=2e-2, atol=1e-6))
            if ok(ch): continue
            idx = col_order(m.config, Wh.shape[1])
            if idx is not None and ok(ch[idx]): perm[g] = idx; continue
            L.log(f"wickbook: {g}: its input columns don't match the model's {hf}; kept at the base type")
            del want[hf]
        if perm: L.log(f"wickbook: input columns reordered to the file's order for {len(perm)} parts ({', '.join(sorted(perm)[:3])}...)")
        skipped = sorted(cand - set(want.values()))
        if not want: L.fail(f"No part of this model can be coded that PyTorch can name (architecture {arch}).")
        del rf, tf
        L.step("Measure each part on the lesson text", 0.08, 0.30)
        L.hessians(m, want, chunks, hdir, dev, a.hess_gb)
        for g, idx in perm.items():  # H in the file's column order
            f = os.path.join(hdir, g + ".pt")
            if not os.path.exists(f): continue
            h = torch.load(f, map_location="cpu")
            if h.get("perm"): continue
            h["H"] = h["H"][idx][:, idx].contiguous(); h["perm"] = True
            torch.save(h, f + ".part"); os.replace(f + ".part", f)
        del m
        if dev.startswith("cuda"): torch.cuda.empty_cache()
        todo = [g for g in sorted(want.values()) if os.path.exists(os.path.join(hdir, g + ".pt"))]
        skipped += sorted(set(want.values()) - set(todo))
        atomic_json(wantf, {"full": full, "arch": arch, "todo": todo, "skipped": skipped, "lessons": why,
                            "chunks": int(chunks.shape[0]), "ctx": a.ctx})
        L.log(f"wickbook: {len(todo)} parts to code, {len(skipped)} kept at the base type")
        if a.stage == "hess": print(f"lab_wickbook: Hessians of {len(todo)} parts in {hdir}", flush=True); return
    W0 = json.load(open(wantf, encoding="utf-8"))
    full, arch, todo, skipped = W0["full"], W0["arch"], W0["todo"], W0["skipped"]
    rf = gguf.GGUFReader(full); tf = {x.name: x for x in rf.tensors}

    def load(g):
        ne = [int(x) for x in tf[g].shape]
        W = torch.from_numpy(np.array(dequantize(tf[g].data, tf[g].tensor_type), np.float32).reshape(ne[1], ne[0])).to(dev)
        h = torch.load(os.path.join(hdir, g + ".pt"), map_location="cpu")
        return W, h["H"].float().to(dev)
    def seed_of(g):  # with --shared-signs, one seed (so one sign vector) for every part that reads the same input
        if a.shared_signs == "true":
            g = re.sub(r"attn_(q|k|v|qkv|gate)(\.weight)?$", "attn_in", re.sub(r"ffn_(gate|up)(\.weight)?$", "ffn_in", g))
        return B.seed_of(g) + 7919 * a.seed
    def tile_err(D, H):  # drift per 128-row tile with every output row weighed the same: tr(D_t H D_t^T)
        P = D @ H
        return [float((P[r:r + B.TILE] * D[r:r + B.TILE]).sum()) for r in range(0, D.shape[0], B.TILE)]
    def decoded(c, ctx):  # W_hat from the stored codes (the numbers the file holds), in the original space
        E = c["book"].to(dev).float() * c["book_scale"]
        Wr = E[c["idx"].to(dev).long()].reshape(c["idx"].shape[0], -1) * c["row_scale"].to(dev).float()[:, None]
        return Wr @ ctx["R"].T

    # ---------------------------------------------------------------- the ladder (one process a card)
    if a.stage in ("all", "ladder"):
        os.makedirs(ldir, exist_ok=True)
        try: si, sn = (int(x) for x in a.shard.split("/")); assert 0 <= si < sn
        except Exception: L.fail(f"--shard must be i/n: {a.shard}")
        mine = todo[si::sn]
        L.step(f"Code {len(mine)} parts at every width (1.5 to 6 bits)", 0.30, 0.80)
        t_all = time.time()
        for i, g in enumerate(mine):
            lf = os.path.join(ldir, g + ".json")
            if os.path.exists(lf): continue
            t0 = time.time(); W, H = load(g); ctx = B.prep(W, H, seed_of(g)); N, K = W.shape
            os.makedirs(os.path.join(cdir, g), exist_ok=True)
            rec = {"N": N, "K": K, "norm": float(torch.trace(W.double() @ H.double() @ W.double().T)), "opts": {}}
            for o in (B.OPTIONS if a.widths == "all" else sorted(set(opts) | {(4, 8)}, key=B.OPTIONS.index)):  # d4b8 always
                if o[0] == 2 and o[1] > a.d2_max_bits: continue
                on = B.opt_name(o)
                c = B.code_tensor_parts(W, H, o, seed_of(g), refine=a.refine, ctx=ctx)
                rec["opts"][on] = tile_err(decoded(c, ctx) - W, H)
                c["idx"] = c["idx"].to(torch.int16)
                cf = os.path.join(cdir, g, on + ".pt"); torch.save(c, cf + ".part"); os.replace(cf + ".part", cf)
            atomic_json(lf, rec)
            L.log(f"wickbook: {g} {N}x{K} {time.time() - t0:.1f} s ({i + 1}/{len(mine)}, {(time.time() - t_all) / (i + 1):.1f} s a part)")
            del W, H, ctx
            if dev.startswith("cuda"): torch.cuda.empty_cache()
            L.progress((i + 1) / len(mine))
        if a.stage == "ladder": print(f"lab_wickbook: ladder of {len(mine)} parts (shard {a.shard})", flush=True); return

    # ---------------------------------------------------------------- plan and write, one file a size
    missing = [g for g in todo if not os.path.exists(os.path.join(ldir, g + ".json"))]
    if missing: L.fail(f"{len(missing)} parts have no ladder yet (first: {missing[0]}); run every --stage ladder shard.")
    lad = {g: json.load(open(os.path.join(ldir, g + ".json"), encoding="utf-8")) for g in todo}
    for g, r in lad.items():
        gone = [B.opt_name(o) for o in opts if B.opt_name(o) not in r["opts"]]
        if gone: L.fail(f"{g} has no ladder entry for {gone[0]}; run the ladder with a higher --d2-max-bits.")
    base = a.base_file
    if not base:
        L.step(f"Make the base file (coded parts at BF16, {a.base} for the rest)", 0.80, 0.81)
        base = os.path.join(a.work, f"base-bf16-{a.parts}-{a.base}.gguf")
        L.make_base(a.quantize, full, base, match, "bf16", a.base, a.imatrix)
    rb = gguf.GGUFReader(base); have = {x.name for x in rb.tensors}; del rb
    lost = [g for g in todo if g not in have]
    if lost: L.fail(f"The base file has no {lost[0]}.")
    import wb_format as F
    total_w = sum(r["N"] * r["K"] for r in lad.values())
    for si, bits in enumerate(sizes):
        out, report = named(a.out, bits) if len(sizes) > 1 else a.out, named(a.report, bits) if len(sizes) > 1 else a.report
        lo, hi = 0.81 + 0.19 * si / len(sizes), 0.81 + 0.19 * (si + 1) / len(sizes)
        L.step(f"Plan a width per {'128-row tile' if a.plan == 'tile' else 'part'} at {bits:g} bits a weight", lo, lo)
        slack = 0
        budget = int(total_w * bits / 8) - sum(r["K"] for r in lad.values())  # the input signs, one byte an input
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
        # 7 Dec (canary 2: "does not fit" at 4.4 bits and up): the planner charges each tile a share of its width's book,
        # but a width used by few tiles of a part still costs its whole book (up to 16 KB at d4b12), so a plan with many
        # widths a part can sit over the budget however much slack is taken off. Repair: retire the width whose tiles
        # move to the part's next narrower width for the least drift per byte saved (its book goes too), until it fits.
        names_by_bpw = sorted({B.opt_name(o) for o in opts}, key=lambda n: (B.parse_opt(n)[1] / B.parse_opt(n)[0], -B.parse_opt(n)[0]))
        cheapest = names_by_bpw[0]
        def cost(g, p):
            r = lad[g]
            return sum(B.opt_bytes(min(B.TILE, r["N"] - t * B.TILE), r["K"], B.parse_opt(on)) for t, on in enumerate(p)) \
                + sum(B.book_bytes(B.parse_opt(o)) for o in set(p))
        while used > budget:
            best = None
            for g, p in plan.items():
                widths = sorted(set(p), key=names_by_bpw.index)
                for i, o in enumerate(widths):
                    if o == cheapest: continue
                    to = widths[i - 1] if i > 0 else cheapest
                    q = [to if x == o else x for x in p]
                    saved = cost(g, p) - cost(g, q)
                    if saved <= 0: continue
                    d = sum(lad[g]["opts"][to][t] - lad[g]["opts"][o][t] for t, x in enumerate(p) if x == o)
                    if best is None or d / saved < best[0]: best = (d / saved, g, q, saved)
            if best is None: break
            plan[best[1]] = best[2]; used -= best[3]
        if used > budget: L.fail(f"The plan does not fit {bits:g} bits a weight with these widths; try more bits.")

        L.step(f"Write the {bits:g}-bit WickBook file" + (" and its preview" if L.truthy(a.twin) or str(a.twin).lower() == "f32" else ""), lo, hi)
        packed, rows_out = {}, []
        for i, g in enumerate(todo):
            p = plan[g]; N, K = lad[g]["N"], lad[g]["K"]
            codes = {}
            for on in sorted(set(p)):
                c = torch.load(os.path.join(cdir, g, on + ".pt"), map_location="cpu"); c["idx"] = c["idx"].numpy().astype(np.int64); codes[on] = c
            packed[g] = F.pack_part(N, K, p, codes)
            nb = F.part_bytes(packed[g])
            loss = sum(lad[g]["opts"][on][t] for t, on in enumerate(p)) / max(lad[g]["norm"], 1e-30)
            widths = sorted({B.opt_bpw(B.parse_opt(o)) for o in p})
            rows_out.append([g, f"{N} x {K}", f"{nb * 8 / (N * K):.2f}", " ".join(f"{w:g}" for w in widths), f"{loss:.4g}"])
            del codes
        wb = re.sub(r"(\.gguf)?$", ".wb.gguf", out, count=1)
        F.write_gguf(base, packed, wb + ".part"); os.replace(wb + ".part", wb)
        twin = "f32" if str(a.twin).lower() == "f32" else "bf16" if L.truthy(a.twin) else ""
        if twin: F.write_twin(wb, out + ".part", twin); os.replace(out + ".part", out)
        size = os.path.getsize(out) if twin else 0; real = os.path.getsize(wb)
        used = sum(F.part_bytes(x) for x in packed.values())
        hist = {}
        for g, p in plan.items():
            for t, on in enumerate(p): hist[on] = hist.get(on, 0) + min(B.TILE, lad[g]["N"] - t * B.TILE) * lad[g]["K"]
        share = ", ".join(f"{B.opt_bpw(B.parse_opt(k)):g} bits {100 * v / total_w:.0f}%" for k, v in sorted(hist.items(), key=lambda kv: B.opt_bpw(B.parse_opt(kv[0]))))
        L.write_report(report, {
            "method": "wickbook", "preview": bool(twin), "fakeQuant": False, "bits": bits, "plan": a.plan, "parts": a.parts,
            "widths": [B.opt_name(o) for o in opts], "base": a.base_file or a.base,
            "file": out if twin else wb, "bytes": size or real, "sizeGB": L.gb(size or real), "wickbookFile": wb, "realBytes": real, "realSizeGB": L.gb(real),
            "codedBytes": used, "codedWeights": total_w,
            "bitsPerWeight": round(used * 8 / max(total_w, 1), 4), "architecture": arch, "lessons": W0["lessons"],
            "chunks": W0["chunks"], "ctx": W0["ctx"], "widthShare": share,
            "summary": [
                f"{len(todo)} parts coded with WickBook at {used * 8 / max(total_w, 1):.3f} bits a weight (books and row scales counted), a width per {'128-row tile' if a.plan == 'tile' else 'part'}: {share}.",
                f"The WickBook file is {L.size_text(real)}; it runs on Lamplight with the WickBook kernel (patch 0304)."
                + (f" Preview file (coded parts decoded back to BF16, runs anywhere): {L.size_text(size)}." if size else ""),
                "Run the Lab's drift test (KLD) on the WickBook file to see how close WickBook stays to the full model.",
            ] + ([f"{len(skipped)} matching parts kept the base type (experts, odd sizes, or no input seen)."] if skipped else []),
            "table": {"head": ["Part", "Shape", "Bits a weight", "Widths used", "Layer loss"], "rows": rows_out},
            "skipped": skipped,
            "credits": ["GPTVQ (arXiv 2402.15319)", "QuIP LDLQ (arXiv 2307.13304)", "QuIP# (arXiv 2402.04396)",
                        "AQLM (arXiv 2401.06118)", "WickTrim planner (Bob PR 413)"],
        })
        print(f"lab_wickbook: {len(todo)} parts at {bits:g} bits -> {wb} ({real / 1e6:.1f} MB)", flush=True)
        del packed
    del rf, tf
    if not L.truthy(a.keep_work) and a.stage == "all":
        for p in ([] if a.base_file else [base]) + [os.path.join(a.work, "full-bf16.gguf")]:
            if os.path.exists(p) and os.path.abspath(p) != os.path.abspath(a.model): os.remove(p)
        for d in (hdir, ldir, cdir): shutil.rmtree(d, ignore_errors=True)
        try: os.remove(wantf)
        except OSError: pass
    L.progress(1.0)


if __name__ == "__main__":
    main()

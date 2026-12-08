#!/usr/bin/env python3
"""wb_floatbook.py: what do int8 code books cost? (8 Dec 2026, the owner: "do it", for the WickBook paper, section 8.1)

For one WickBook file already written (its plan: each 128-row tile's width, read from the file), every coded part is
coded twice with everything else the same (rotation, Hessian, LDLQ, the GPTVQ refit, seeds): once with the books
rounded to int8 (as the file stores them) and once with the books left in float32. Both are written as BF16 twins of the
file (every other tensor copied), for a KLD against the same base. Fake quant on purpose: it isolates the book rounding.

  wb_floatbook.py --work W/lab --wb W/f/WB-R-IQ2_XXS.wb.gguf --out DIR [--shard i/n] [--merge]
    --shard i/n   code parts i, i+n, ... on this process's card (saves DIR/parts/<name>.<kind>.npy)
    --merge       write DIR/int8-twin.gguf and DIR/float-twin.gguf from the saved parts
GPL-3.0-or-later. Unproven in our lab, as we have yet to test."""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
SQ = os.path.join(HERE, "..", "..", "..", "specs", "squeeze")
for p in (os.environ.get("WB_SQUEEZE", ""), SQ):
    if p and os.path.isdir(p): sys.path.insert(0, p)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--work", required=True); ap.add_argument("--wb", required=True); ap.add_argument("--out", required=True)
    ap.add_argument("--shard", default="0/1"); ap.add_argument("--merge", action="store_true")
    a = ap.parse_args()
    import numpy as np, torch, gguf
    from gguf.quants import dequantize
    import wickbook_quant as B, wb_format as F
    os.makedirs(os.path.join(a.out, "parts"), exist_ok=True)
    want = json.load(open(os.path.join(a.work, "want.json"), encoding="utf-8"))
    r, parts = F.read_parts(a.wb)
    plan = {}
    for stem, (N, K, p) in parts.items():
        books = p["books"].reshape(-1, 3); desc = p["desc"].reshape(-1, 2)
        plan[stem + ".weight"] = [B.opt_name((int(books[b][0]), int(books[b][1]))) for b, _ in desc]
    todo = sorted(plan)

    if a.merge:
        for kind in ("int8", "float"):
            out = os.path.join(a.out, f"{kind}-twin.gguf")
            arch = r.fields[gguf.Keys.General.ARCHITECTURE].contents()
            w = gguf.GGUFWriter(out + ".part", arch=arch, endianess=r.endianess)
            for f in r.fields.values():
                if f.name == gguf.Keys.General.ARCHITECTURE or f.name.startswith("GGUF.") or f.name.startswith("wickbook."): continue
                vt = f.types[0]; st = f.types[-1] if vt == gguf.GGUFValueType.ARRAY else None
                if vt == gguf.GGUFValueType.ARRAY and len(f.data) == 0: continue
                w.add_key_value(f.name, f.contents(), vt, sub_type=st)
            data = []
            for t in r.tensors:
                stem = next((t.name[:-len(s)] for s in F.SUFFIX if t.name.endswith(s)), None)
                if stem is None:
                    w.add_tensor_info(t.name, t.data.shape, t.data.dtype, t.data.nbytes, t.tensor_type); data.append(t.data); continue
                if not t.name.endswith(".wb_idx"): continue
                Wb = np.load(os.path.join(a.out, "parts", f"{stem}.weight.{kind}.npy"))  # uint16 BF16 bits
                w.add_tensor_info(stem + ".weight", Wb.shape, np.dtype(np.uint16), Wb.nbytes, gguf.GGMLQuantizationType.BF16); data.append(Wb)
            w.write_header_to_file(); w.write_kv_data_to_file(); w.write_ti_data_to_file()
            for d in data: w.write_tensor_data(d, tensor_endianess=r.endianess)
            w.close(); os.replace(out + ".part", out)
            print("wrote", out, flush=True)
        return

    dev = "cuda" if torch.cuda.is_available() else "cpu"
    si, sn = (int(x) for x in a.shard.split("/"))
    tf = {x.name: x for x in gguf.GGUFReader(want["full"]).tensors}
    hdir = os.path.join(a.work, "hessians")
    keep = B.int8_book
    def bf16(W):
        u = W.float().cpu().numpy().view(np.uint32)
        return ((u + 0x7FFF + ((u >> 16) & 1)) >> 16).astype(np.uint16)
    for g in todo[si::sn]:
        if all(os.path.exists(os.path.join(a.out, "parts", f"{g}.{k}.npy")) for k in ("int8", "float")): continue
        ne = [int(x) for x in tf[g].shape]
        W = torch.from_numpy(np.array(dequantize(tf[g].data, tf[g].tensor_type), np.float32).reshape(ne[1], ne[0])).to(dev)
        H = torch.load(os.path.join(hdir, g + ".pt"), map_location="cpu")["H"].float().to(dev)
        seed = B.seed_of(g)  # lab_wickbook's seed with --seed 0
        ctx = B.prep(W, H, seed)
        rel = {}
        for kind in ("int8", "float"):
            B.int8_book = keep if kind == "int8" else (lambda C: C)
            Wh = torch.empty_like(W)
            for on in sorted(set(plan[g])):
                Wo = B.code_tensor(W, H, B.parse_opt(on), seed, refine=1, ctx=ctx)
                for t, x in enumerate(plan[g]):
                    if x == on: Wh[t * B.TILE:(t + 1) * B.TILE] = Wo[t * B.TILE:(t + 1) * B.TILE]
            D = (Wh - W).double(); Hd = H.double(); Wd = W.double()
            rel[kind] = float(torch.trace(D @ Hd @ D.T) / torch.trace(Wd @ Hd @ Wd.T))
            np.save(os.path.join(a.out, "parts", f"{g}.{kind}.npy"), bf16(Wh))
        B.int8_book = keep
        with open(os.path.join(a.out, f"loss-{si}.tsv"), "a", encoding="utf-8") as f:
            f.write(f"{g}\t{rel['int8']:.6g}\t{rel['float']:.6g}\n")
        print(f"floatbook: {g} layer loss int8 {rel['int8']:.4g} float {rel['float']:.4g}", flush=True)
        del W, H, ctx
        if dev == "cuda": torch.cuda.empty_cache()


if __name__ == "__main__":
    main()

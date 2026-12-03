#!/usr/bin/env python3
"""Busy and rare experts for WickTrim's rule, in one byte budget (3 Dec 2026; the owner's rule: "Often routed and
sensitive on hard tokens: I-quant at higher bits. Often routed, not sensitive: K-quant, to keep generation fast. Rarely
routed: I-quant at low bits, down to 1-bit").

  split_plan.py --hess hess_dir | --counts counts.json   --gguf brain-bf16.gguf | --shapes shapes.json
                [--reports report-codes-*.tsv ...] --budget-bytes N --split-out split.json --types-out types.txt

Routing counts: hess_hf.py's per-expert token counts ("n" in each blk.N.ffn_*_exps.pt), or counts.json
{"<layer>": [tokens per expert]}. Shapes: each experts tensor's weights per expert, read from the GGUF, or shapes.json
{"blk.N.ffn_down_exps": weights_per_expert}. Busy experts are, per layer, the fewest that take --cover of the layer's
routed tokens; the rest are rare. Busy tensors (one per layer and projection) are ranked by drift at 2 bits from the
trl_run.py ladders (--reports; without them every busy tensor counts as insensitive); the most sensitive share gets
--busy-sensitive (an I-quant), the rest --busy-fast (a K-quant); rare tensors get --rare, or --rare-floor for the
least sensitive share when the budget needs it. Every cover and share on the grid is tried; the lowest estimated drift
that fits wins. The estimate weights each part's drift at the type's bits by the share of routed tokens it serves
(without a ladder: 4^-bits), so it only ranks plans; KLD and Bob's jobs decide.
Writes Lamplight's split.json (lamplight/split-experts.py --plan) and llama-quantize --tensor-type-file lines for both
parts. Experts tensors only: plan the rest with ik_plan.py and join the two type files. The zero expert each part
gets is counted. Unproven in our lab, as we have yet to test.
"""
import argparse, glob, json, os, re, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ik_plan  # noqa: E402

EXPS = re.compile(r'^blk\.(\d+)\.(ffn_(?:gate|up|down|gate_up)_exps)(?:\.weight)?$')
COVERS = [round(0.50 + 0.05 * i, 2) for i in range(10)]  # 0.50 .. 0.95
SHARES = [round(0.1 * i, 1) for i in range(11)]


def busy_for(counts, cover):
    """the fewest experts (busiest first) that take `cover` of the layer's tokens; at least 1, at most n - 1"""
    order = sorted(range(len(counts)), key=lambda e: (-counts[e], e))
    total = float(sum(counts)) or 1.0
    got, out = 0.0, []
    for e in order:
        if out and got >= cover * total: break
        out.append(e); got += counts[e]
    return out[:len(counts) - 1], min(got, total) / total


def drift(ladder, ty):
    b = ik_plan.bpw(ty)
    return ik_plan.drift_at(ladder, b) if ladder and len(ladder["d"]) >= 2 else 4.0 ** -b


def plan_split(counts, shapes, ladders, budget, busy_sensitive="iq3_xxs", busy_fast="q2_k", rare="iq2_xxs",
               rare_floor="iq1_m", covers=COVERS, shares=SHARES):
    """counts {layer: [tokens per expert]}, shapes {"blk.N.ffn_x_exps": weights per expert}, ladders {name: {"n","d"}}.
    Returns (est drift, bytes, {layer: busy ids}, {tensor name: type}, (cover, sensitive share, floor share)) or None."""
    names = sorted(shapes, key=lambda n: (int(EXPS.match(n).group(1)), n))
    layers = sorted({int(EXPS.match(n).group(1)) for n in names})
    for il in layers:
        if il not in counts: raise SystemExit(f"split_plan: no routing counts for layer {il}")
    sens = lambda n: ladders.get(n, {"d": {}})["d"].get(2, 0.0)
    best = None
    for cover in covers:
        busy, served = {}, {}
        for il in layers: busy[il], served[il] = busy_for(counts[il], cover)
        n_exp = {il: len(counts[il]) for il in layers}
        by_sens = sorted(names, key=lambda n: -sens(n))  # most sensitive first, for both parts
        for a in shares:          # busy tensors at --busy-sensitive
            i_sens = round(a * len(names))
            for c in shares:      # rare tensors at --rare-floor (the least sensitive end)
                i_floor = len(names) - round(c * len(names))
                ty, by, d = {}, 0, 0.0
                for i, n in enumerate(by_sens):
                    il = int(EXPS.match(n).group(1)); nb = len(busy[il]); nr = n_exp[il] - nb
                    tb = busy_sensitive if i < i_sens else busy_fast
                    tr = rare_floor if i >= i_floor else rare
                    ty[n] = tb; ty[n + "_rare"] = tr
                    by += ik_plan.nbytes(shapes[n] * (nb + 1), tb) + ik_plan.nbytes(shapes[n] * (nr + 1), tr)
                    L = ladders.get(n)
                    d += served[il] * drift(L, tb) + (1 - served[il]) * drift(L, tr)
                if by > budget: continue
                if best is None or d < best[0]: best = (d, by, busy, ty, (cover, a, c))
    return best


def counts_from_hess(d):
    import torch
    out = {}
    for p in sorted(glob.glob(os.path.join(d, "blk.*.ffn_*_exps.pt"))):
        m = EXPS.match(os.path.basename(p)[:-3])
        if not m: continue
        n = torch.load(p, map_location="cpu", weights_only=True)["n"]
        out.setdefault(int(m.group(1)), [float(x) for x in n])
    return out


def shapes_from_gguf(path):
    import gguf
    out = {}
    for t in gguf.GGUFReader(path).tensors:
        m = EXPS.match(t.name)
        if m:
            ne = [int(x) for x in t.shape]  # GGUF order: [cols, rows, experts]
            out[f"blk.{m.group(1)}.{m.group(2)}"] = ne[0] * ne[1]
    return out


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True); g.add_argument("--hess"); g.add_argument("--counts")
    g = ap.add_mutually_exclusive_group(required=True); g.add_argument("--gguf"); g.add_argument("--shapes")
    ap.add_argument("--reports", nargs="*", default=[]); ap.add_argument("--budget-bytes", type=int, required=True)
    ap.add_argument("--busy-sensitive", default="iq3_xxs"); ap.add_argument("--busy-fast", default="q2_k")
    ap.add_argument("--rare", default="iq2_xxs"); ap.add_argument("--rare-floor", default="iq1_m")
    ap.add_argument("--split-out", required=True); ap.add_argument("--types-out", required=True); ap.add_argument("--report", default="")
    a = ap.parse_args()
    for t in (a.busy_sensitive, a.busy_fast, a.rare, a.rare_floor):
        if t not in ik_plan.BYTES_256: sys.exit(f"split_plan: unknown type {t}")
    counts = counts_from_hess(a.hess) if a.hess else {int(k): v for k, v in json.load(open(a.counts)).items()}
    shapes = shapes_from_gguf(a.gguf) if a.gguf else json.load(open(a.shapes))
    if not shapes: sys.exit("split_plan: no experts tensors")
    bad = [n for n, w in shapes.items() if not EXPS.match(n) or w % 256]
    if bad: sys.exit(f"split_plan: {len(bad)} experts tensors are not blk.N.ffn_*_exps with 256-weight rows, e.g. {bad[0]}")
    ladders = {re.sub(r"\.weight$", "", n): t for n, t in ik_plan.ladders(a.reports).items()} if a.reports else {}
    best = plan_split(counts, shapes, ladders, a.budget_bytes, a.busy_sensitive, a.busy_fast, a.rare, a.rare_floor)
    if not best: sys.exit("split_plan: no plan fits the budget")
    d, by, busy, ty, (cover, a_s, c_f) = best
    json.dump({"busy": {str(il): ids for il, ids in busy.items()}, "cover": cover}, open(a.split_out, "w"), indent=1)
    with open(a.types_out, "w", encoding="utf-8", newline="\n") as f:
        for n in sorted(ty): f.write("^" + n.replace(".", "\\.") + "\\.weight$=" + ty[n] + "\n")
    count = {}
    for v in ty.values(): count[v] = count.get(v, 0) + 1
    r = {"budget": a.budget_bytes, "bytes": by, "est_drift": d, "cover": cover, "busy_sensitive_share": a_s,
         "rare_floor_share": c_f, "busy_experts": sum(len(v) for v in busy.values()), "tensors": count, "ladders": bool(ladders)}
    if a.report: json.dump(r, open(a.report, "w"), indent=1)
    print(f"split_plan: {by} of {a.budget_bytes} bytes, cover {cover}, est drift {d:.4g}, {r['busy_experts']} busy experts, {count}")


if __name__ == "__main__":
    main()

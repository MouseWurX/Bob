#!/usr/bin/env python3
"""I-quant or K-quant by sensitivity, in one byte budget (3 Dec 2026; the owner's rule for WickTrim: "Often routed and
sensitive on hard tokens: I-quant at higher bits. Often routed, not sensitive: K-quant, to keep generation fast. Rarely
routed: I-quant at low bits, down to 1-bit").

  ik_plan.py --reports report-codes-ldlq-1.tsv ... report-codes-ldlq-4.tsv --budget-bytes N --middle q2_k --out types.txt

A dense brain routes nothing, so on it the rule becomes three tiers by sensitivity alone (each tensor's drift from
trl_run.py's report, plain Hessians): the most sensitive at --top (iq3_xxs), the middle at --middle (q2_k for the owner's
rule, iq2_s for the all-I-quant control at almost the same size), the rest at --bottom (iq2_xxs), and the least
sensitive down to --floor (iq1_m) when the budget needs it. Every split of the tiers is tried; the one with the lowest
estimated drift that fits the budget wins. The estimate reads each tensor's drift at the type's bits per weight from its
trellis ladder (1-4 bits, interpolated in log drift): it only ranks splits; KLD and Bob's jobs decide.
Writes llama-quantize --tensor-type-file lines (^name$=type). Unproven in our lab, as we have yet to test.
"""
import argparse, json, math, sys

BYTES_256 = {"iq1_s": 50, "iq1_m": 56, "iq2_xxs": 66, "iq2_xs": 74, "iq2_s": 82, "q2_k": 84, "iq3_xxs": 98,
             "iq3_s": 110, "q3_k": 110, "iq4_xs": 136, "q4_k": 144, "q4_0": 144,
             "q5_k": 176, "q6_k": 210, "q8_0": 272}


def ladders(paths):
    """{tensor: {"n": weights, "d": {bits: drift}}} from trl_run.py report.tsv files (name, shape, method, bits, drift, ...)"""
    out = {}
    for p in paths:
        for line in open(p, encoding="utf-8").read().replace("\r\n", "\n").split("\n"):
            f = line.split("\t")
            if len(f) < 5 or "x" not in f[1]: continue
            r, c = (int(v) for v in f[1].split("x"))
            t = out.setdefault(f[0], {"n": r * c, "d": {}})
            t["d"][int(f[3])] = max(float(f[4]), 1e-12)
    return out


def drift_at(t, bpw):
    ks = sorted(t["d"])
    if bpw <= ks[0]: k0, k1 = ks[0], ks[1]
    elif bpw >= ks[-1]: k0, k1 = ks[-2], ks[-1]
    else: k0 = max(k for k in ks if k <= bpw); k1 = min(k for k in ks if k > bpw)
    l0, l1 = math.log(t["d"][k0]), math.log(t["d"][k1])
    return math.exp(l0 + (l1 - l0) * (bpw - k0) / (k1 - k0))


def nbytes(n, ty): return n // 256 * BYTES_256[ty]
def bpw(ty): return BYTES_256[ty] * 8 / 256


def plan(L, budget, top, middle, bottom, floor, min_top=0.0, step=0.02):
    names = sorted(L, key=lambda n: -L[n]["d"].get(2, 0))  # most sensitive first (drift at 2 bits)
    N = len(names); best = None
    steps = [round(i * step, 4) for i in range(int(1 / step) + 1)]
    for a in steps:          # share at --top
        if a < min_top: continue
        for b in steps:      # share at --middle
            if a + b > 1: break
            for c in steps:  # share at --floor (the least sensitive end)
                if a + b + c > 1: break
                i1, i2 = round(a * N), round((a + b) * N); i3 = N - round(c * N)
                if i3 < i2: continue
                ty = {n: (top if i < i1 else middle if i < i2 else bottom if i < i3 else floor) for i, n in enumerate(names)}
                by = sum(nbytes(L[n]["n"], ty[n]) for n in names)
                if by > budget: continue
                d = sum(drift_at(L[n], bpw(ty[n])) for n in names)
                if best is None or d < best[0]: best = (d, by, ty, (a, b, c))
    return best


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--reports", nargs="+", required=True); ap.add_argument("--budget-bytes", type=int, required=True)
    ap.add_argument("--top", default="iq3_xxs"); ap.add_argument("--middle", default="q2_k")
    ap.add_argument("--bottom", default="iq2_xxs"); ap.add_argument("--floor", default="iq1_m")
    ap.add_argument("--min-top", type=float, default=0.0, help="at least this share at --top (the owner's rule as stated: 0.1)")
    ap.add_argument("--out", required=True); ap.add_argument("--report", default="")
    a = ap.parse_args()
    for t in (a.top, a.middle, a.bottom, a.floor):
        if t not in BYTES_256: sys.exit(f"ik_plan: unknown type {t}")
    L = ladders(a.reports)
    if not L: sys.exit("ik_plan: no tensors in the reports")
    bad = [n for n, t in L.items() if len(t["d"]) < 2 or t["n"] % 256]
    if bad: sys.exit(f"ik_plan: {len(bad)} tensors lack two ladder steps or 256-weight rows, e.g. {bad[0]}")
    best = plan(L, a.budget_bytes, a.top, a.middle, a.bottom, a.floor, a.min_top)
    if not best: sys.exit("ik_plan: no split fits the budget")
    d, by, ty, shares = best
    with open(a.out, "w", encoding="utf-8", newline="\n") as f:
        for n in sorted(ty): f.write("^" + n.replace(".", "\\.") + "$=" + ty[n] + "\n")
    count = {}
    for v in ty.values(): count[v] = count.get(v, 0) + 1
    r = {"budget": a.budget_bytes, "bytes": by, "est_drift": d, "shares_top_middle_floor": shares, "tensors": count}
    if a.report: json.dump(r, open(a.report, "w"), indent=1)
    print(f"ik_plan: {by} of {a.budget_bytes} bytes, est drift {d:.4f}, {count}")


if __name__ == "__main__":
    main()

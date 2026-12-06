#!/usr/bin/env python3
"""Is the WickTrim plan signal or noise? (6 Dec 2026; the owner: "work the testing in while also building the actual
wicktrim/wickbook method".) The masked Hessians count only the brain's own words, so they rest on fewer words than the
plain ones; if that makes them noisy, the widths they pick are noise too.

The test: the same calibration text split into two disjoint halves (hess_hf.py --half A / --half B: even and odd
chunks), the same codes measured against each half's masked Hessians (trl_run.py --hess2 HA,HB --out2 a-k,b-k), one
plan from each half at the same bytes (wick_plan.plan), then:
  - how many tensors (and what share of the weights) the two plans give a different width;
  - regret: each plan's drift judged by the OTHER half, against that half's own best plan. A plan that only fits its
    own half's noise does badly on the other half. Regret near 0 = the signal is real; large = noise-dominated.
The result is written as a small JSON "confidence" block that goes with the file (WickBook: shipped beside every file).

  plan_stability.py --a a-1 a-2 a-3 a-4 --b b-1 b-2 b-3 b-4 --budget-bytes N --out stability.json [--codes codes-ldlq-1 ...]

--codes (optional) gives the bytes; else each half's own report's bytes (the same codes, so the same bytes) are used.
Dense brains only for now (no expert cuts: the halves would also need per-expert drift). Unproven in our lab, as we have
yet to test it."""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from wick_plan import plan, read_report


def drift_of(widths, runs):
    """summed drift of a plan {tensor: bits} under one signal's ladder (runs: report per width)"""
    by = {next(iter(r.values()))["bits"]: r for r in runs}
    return sum(by[b][n]["err"] for n, b in widths.items())


def stability(ra, rb, budget, floors=()):
    pa, _ = plan(ra, [{} for _ in ra], {}, budget, [1.0], 0, list(floors))
    pb, _ = plan(rb, [{} for _ in rb], {}, budget, [1.0], 0, list(floors))
    A, B = pa["plan"], pb["plan"]
    names = sorted(set(A) & set(B))
    w = {n: ra[0][n]["bytes"] / max(1, ra[0][n]["bits"]) for n in names}  # bytes per bit ~ weights (same for every width)
    diff = [n for n in names if A[n] != B[n]]
    tw = sum(w.values()) or 1
    a_on_b, b_on_b = drift_of(A, rb), drift_of(B, rb)
    b_on_a, a_on_a = drift_of(B, ra), drift_of(A, ra)
    regret_b = a_on_b / b_on_b - 1 if b_on_b > 0 else float("nan")  # plan A judged by half B, vs B's own best
    regret_a = b_on_a / a_on_a - 1 if a_on_a > 0 else float("nan")
    return {
        "tensors": len(names), "differ": len(diff), "differ_weight_share": round(sum(w[n] for n in diff) / tw, 4),
        "mean_abs_bits_where_differ": round(sum(abs(A[n] - B[n]) for n in diff) / max(1, len(diff)), 3),
        "regret_a_plan_on_b": round(regret_b, 4), "regret_b_plan_on_a": round(regret_a, 4),
        "regret": round(max(regret_a, regret_b), 4),
        "bytes": {"a": pa["bytes"], "b": pb["bytes"], "budget": budget},
        "differs": {n: [A[n], B[n]] for n in diff},
    }


def verdict(s, ok_regret=0.05, noise_regret=0.20):
    r = s["regret"]
    if r != r: return "unknown"
    return "signal" if r <= ok_regret else "noise" if r >= noise_regret else "mixed"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--a", nargs="+", required=True, help="half A's drift, one folder per width (trl_run.py --out2)")
    ap.add_argument("--b", nargs="+", required=True, help="half B's drift, the same widths in the same order")
    ap.add_argument("--codes", nargs="+", default=None, help="the codes' own reports (bytes); default: the halves' bytes")
    ap.add_argument("--budget-bytes", type=int, default=None); ap.add_argument("--same-as", default=None)
    ap.add_argument("--floor", action="append", default=[]); ap.add_argument("--out", required=True)
    ap.add_argument("--match", default=None, help="plan only the tensors matching this regex")
    ap.add_argument("--ok-regret", type=float, default=0.05); ap.add_argument("--noise-regret", type=float, default=0.20)
    a = ap.parse_args()
    if len(a.a) != len(a.b): raise SystemExit("plan_stability: --a and --b need the same widths")
    ra = [read_report(d) for d in a.a]; rb = [read_report(d) for d in a.b]
    if a.match:
        import re as _re; rx = _re.compile(a.match)
        ra = [{n: v for n, v in r.items() if rx.search(n)} for r in ra]; rb = [{n: v for n, v in r.items() if rx.search(n)} for r in rb]
    if a.codes:
        rc = [read_report(d) for d in a.codes]
        for rs in (ra, rb):
            for r, c in zip(rs, rc):
                for n in r:
                    if n in c: r[n]["bytes"] = c[n]["bytes"]
    budget = a.budget_bytes or (sum(v["bytes"] for v in read_report(a.same_as).values()) if a.same_as else None)
    if not budget: raise SystemExit("plan_stability: give --budget-bytes or --same-as")
    import re
    floors = [(re.compile(f.split("=")[0]), int(f.split("=")[1])) for f in a.floor]
    s = stability(ra, rb, budget, floors)
    s["verdict"] = verdict(s, a.ok_regret, a.noise_regret)
    s["how"] = ("two masked Hessians from disjoint halves of the calibration text; regret = a half's plan judged by the "
                "other half's drift, over that half's own best plan, minus 1 (0 = as good)")
    json.dump(s, open(a.out, "w"), indent=1)
    print(f"plan_stability: {s['differ']} of {s['tensors']} tensors differ ({s['differ_weight_share']:.1%} of the weights), "
          f"regret {s['regret']:.2%} (A on B {s['regret_a_plan_on_b']:.2%}, B on A {s['regret_b_plan_on_a']:.2%}): {s['verdict']}")


if __name__ == "__main__":
    main()

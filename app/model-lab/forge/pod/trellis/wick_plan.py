#!/usr/bin/env python3
"""WickTrim's joint plan: which experts to cut and how many bits each coded tensor gets, from ONE exact byte budget.

  wick_plan.py --codes codes-ldlq-1 codes-ldlq-2 codes-ldlq-3 codes-ldlq-4 --cuts cuts.tsv --same-as codes-ldlq-2 \
               --keep-fracs 1,0.9,0.8,0.7 --top-k 8 --out plan.tsv --keep-out keep.json [--report r.json] [--floor RX=BITS]

The idea (30 Nov 2026, thread "Design Bob-shaped brains our own way"; the owner named it WickTrim): a cut is a 0-bit
quant. Cutting an expert saves all its bytes and costs the drift of replacing its weights with zero; coding it at k bits
costs the smaller drift of its rounding. So cutting and squeezing are one choice, spent from one budget, in one unit
(the Kronecker estimate of the KL per word, as trl_run.py's drift column).

Limits of the file format shape the search. A GGUF tensor has one type, so every expert of a tensor shares its width, and
the engine reads one expert count for the whole brain, so every layer keeps the same number K. For each K in
--keep-fracs: each layer cuts the experts whose 0-bit drift (summed over the layer's expert tensors, from
wick_cut_cost.py) is lowest; the expert tensors' ladders shrink to the kept experts (bytes x K/E, drift summed over the
kept experts: per expert from trl_run.py's experts.tsv, or the tensor's drift shared by routed rows); then
bits_pick.pick (the exact-size pick bits by part uses) spends what is left. The K with the lowest total drift wins.

The 0-bit drift is pessimistic: when an expert is gone the router sends its words to the next one, which this estimate
does not count. That is why cuts only come in whole steps of --keep-fracs and why the plan is a screen, not a verdict:
the kept file is still judged on Bob's held-out jobs, 3 rounds (see the plan doc). Unproven in our lab, as we have yet
to test it on a real brain. Ideas credited, not ours: NariQ (Nari Labs) per-module widths by knapsack; REAP (Cerebras)
expert pruning by router-weighted saliency; YAQA (Tseng et al., arXiv 2505.22988) for the output-side factors.

Outputs: plan.tsv (tensor, bits, for trl_run.py --plan on the cut brain), keep.json ({"layers": [[kept ids]...]} for
prune.py --keep-file), report.json (every K tried: cut drift, coded drift, total, bytes)."""
import argparse, json, math, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, ".."))
from bits_pick import clean_ladder, pick

LAYER_RE = re.compile(r"^blk\.(\d+)\.")


def read_report(d):
    """{tensor: {bits, err, bytes, E, dir}} from trl_run.py's report.tsv; E = experts (0 for a dense tensor)"""
    out = {}
    for line in open(os.path.join(d, "report.tsv")):
        f = line.rstrip("\r\n").split("\t")
        if len(f) < 9: raise SystemExit(f"wick_plan: {d}/report.tsv has no bytes column (made by an older trl_run.py)")
        dims = f[1].split("x")
        out[f[0]] = {"bits": int(f[3]), "err": float(f[5]), "bytes": int(f[8]), "E": int(dims[0]) if len(dims) == 3 else 0, "dir": d}
    return out


def read_experts(d):
    """{tensor: {expert: drift}} from trl_run.py's experts.tsv (absent for older runs or --sample runs)"""
    p = os.path.join(d, "experts.tsv"); out = {}
    if not os.path.exists(p): return out
    for line in open(p):
        f = line.rstrip("\r\n").split("\t")
        if len(f) >= 4 and not line.startswith("#"): out.setdefault(f[0], {})[int(f[1])] = float(f[3])
    return out


def read_cuts(p):
    """{tensor: {expert: (rows, 0-bit drift)}} from wick_cut_cost.py"""
    out = {}
    for line in open(p):
        if line.startswith("#") or not line.strip(): continue
        f = line.rstrip("\r\n").split("\t")
        out.setdefault(f[0], {})[int(f[1])] = (float(f[2]), float(f[3]))
    return out


def combine(runs, others, how, ref=1):
    """Arm M (6 Dec): one drift per tensor and width from two signals (e.g. the masked Hessians' and the plain ones', both
    measured on the same codes: trl_run.py --hess2). The two have different totals (the mask counts fewer words), so each
    is first scaled to the first signal's units by its own total at run `ref` (the 2-bit run); then max (minimax: a tensor
    is as costly as the signal that fears it most) or mean. The bytes are the first signal's (same codes)."""
    if how == "first" or not others: return runs
    if len(others) != len(runs): raise SystemExit(f"wick_plan: --codes2 gives {len(others)} runs, --codes {len(runs)}")
    names = set.intersection(*[set(r) for r in runs + others])
    ref = min(ref, len(runs) - 1)
    ta = sum(runs[ref][n]["err"] for n in names); tb = sum(others[ref][n]["err"] for n in names)
    if not (ta > 0 and tb > 0): raise SystemExit("wick_plan: --combine needs drift above 0 in both signals")
    k = ta / tb; out = []
    for r, o in zip(runs, others):
        if {n: r[n]["bits"] for n in names} != {n: o[n]["bits"] for n in names}: raise SystemExit("wick_plan: --codes2 runs are not the same widths in the same order")
        m = {}
        for n, v in r.items():
            if n not in names: m[n] = v; continue
            a, b = v["err"], o[n]["err"] * k
            m[n] = dict(v, err=max(a, b) if how == "max" else (a + b) / 2)
        out.append(m)
    return out


def by_kinds(runs, experts, cuts, paths, keep):
    """Dec 21 (owner: "we can make the plan from it"): a plan for some job types only. Each expert's costs (its cut and
    its rounding drift at every width) are scaled by the share of its cost that comes from those types (hess_hf.py's
    per-type tally, (g . y)^2 summed by type). Coded tensors with no experts take the mean share of the experts, an
    approximation: there is no per-type tally for them. Unproven in our lab, as we have yet to test"""
    if not keep: raise SystemExit("wick_plan: --kinds needs --keep-kinds")
    rx = re.compile(keep); share = {}; names = None
    for p in paths:
        for line in open(p):
            f = line.rstrip("\r\n").split("\t")
            if line.startswith("#"): names = f[2:]; continue
            if not line.strip(): continue
            if names is None: raise SystemExit(f"wick_plan: {p} has no header")
            share.setdefault(f[0], {})[int(f[1])] = sum(float(v) for k, v in zip(names, f[2:]) if rx.search(k))
    if not names or not any(rx.search(k) for k in names): raise SystemExit(f"wick_plan: --keep-kinds {keep!r} matches none of {names}")
    allv = [v for d in share.values() for v in d.values()]; mean = sum(allv) / max(1, len(allv))
    print(f"wick_plan: plan for job types {[k for k in names if rx.search(k)]}: their mean share of the experts' cost {mean:.3f}", flush=True)
    miss = [n for n in cuts if n not in share]
    if miss: raise SystemExit(f"wick_plan: no job-type shares for {len(miss)} expert tensor(s), e.g. {miss[:2]}")
    cuts = {n: {e: (r, d * share[n][e]) for e, (r, d) in v.items()} for n, v in cuts.items()}
    experts = [{n: {e: d * share.get(n, {}).get(e, mean) for e, d in v.items()} for n, v in ex.items()} for ex in experts]
    runs = [{n: (dict(v, err=v["err"] * mean) if not v["E"] else v) for n, v in r.items()} for r in runs]
    return runs, experts, cuts


def plan(runs, experts, cuts, budget, keep_fracs, top_k, floors):
    """runs: [report per width]; experts: [experts.tsv per width]; cuts: read_cuts. Returns (best, every K tried)."""
    names = sorted(set.intersection(*[set(r) for r in runs]))
    left = sorted(set.union(*[set(r) for r in runs]) - set(names))
    if left: raise SystemExit(f"wick_plan: {len(left)} tensor(s) are not in every run, e.g. {left[:2]}")
    exp_t = [n for n in names if runs[0][n]["E"]]
    miss = [n for n in exp_t if n not in cuts]
    if miss: raise SystemExit(f"wick_plan: no 0-bit drift for {len(miss)} expert tensor(s) (wick_cut_cost.py), e.g. {miss[:2]}")
    E = {runs[0][n]["E"] for n in exp_t}
    if len(E) > 1: raise SystemExit(f"wick_plan: expert tensors disagree on the expert count: {sorted(E)}")
    E = E.pop() if E else 0
    layers = {}
    for n in exp_t:
        m = LAYER_RE.match(n)
        if not m: raise SystemExit(f"wick_plan: {n}: no blk.N. layer in the name")
        layers.setdefault(int(m.group(1)), []).append(n)
    tried = []
    for frac in keep_fracs:
        K = E if not E else max(top_k, int(round(E * frac)))
        if E and K > E: K = E
        keep, cut_drift = {}, 0.0
        for li, ts in sorted(layers.items()):
            cost = [sum(cuts[t][e][1] for t in ts) for e in range(E)]
            order = sorted(range(E), key=lambda e: (cost[e], e))
            gone = order[:E - K]; keep[li] = sorted(order[E - K:])
            cut_drift += sum(cost[e] for e in gone)
        parts = []
        for n in names:
            li = LAYER_RE.match(n); li = int(li.group(1)) if li else -1
            opts = []
            for r, ex in zip(runs, experts):
                o = dict(r[n], type=f"TRL{r[n]['bits']}")
                if r[n]["E"]:
                    kept = keep[li]
                    if n in ex and len(ex[n]) == E:
                        o["err"] = sum(ex[n][e] for e in kept)
                    else:  # the tensor's drift shared by the rows routed to each expert
                        rows = [cuts[n][e][0] for e in range(E)]; tot = sum(rows) or 1.0
                        o["err"] = r[n]["err"] * sum(rows[e] for e in kept) / tot
                    o["bytes"] = r[n]["bytes"] * K // E
                if not math.isfinite(o["err"]): raise SystemExit(f"wick_plan: {n} has no drift in {o['dir']} (hess_hf.py ran with --no-out?)")
                opts.append(o)
            lo = max([b for rx, b in floors if rx.search(n)], default=0)
            opts = [o for o in opts if o["bits"] >= lo] or opts
            parts.append({"name": n, "ladder": clean_ladder(opts), "fixed": None})
        used = pick(parts, budget)
        coded = sum(p["ladder"][p["pick"]]["err"] for p in parts)
        row = {"keep": K, "experts": E, "fits": used <= budget, "bytes": used, "cut_drift": cut_drift, "coded_drift": coded,
               "total_drift": cut_drift + coded, "widths": {}, "plan": {p["name"]: p["ladder"][p["pick"]]["bits"] for p in parts},
               "keep_lists": keep}
        for p in parts:
            b = f"TRL{p['ladder'][p['pick']]['bits']}"; row["widths"][b] = row["widths"].get(b, 0) + 1
        tried.append(row)
        if not E: break  # a dense brain: nothing to cut, one plan
    ok = [t for t in tried if t["fits"]]
    if not ok: raise SystemExit(f"wick_plan: no expert count fits {budget} bytes (smallest needs {min(t['bytes'] for t in tried)})")
    return min(ok, key=lambda t: (t["total_drift"], -t["keep"])), tried


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--codes", nargs="+", required=True); ap.add_argument("--cuts", default=None)
    ap.add_argument("--same-as", default=None); ap.add_argument("--budget-bytes", type=int, default=None)
    ap.add_argument("--keep-fracs", default="1,0.9,0.8,0.7"); ap.add_argument("--top-k", type=int, default=8)
    ap.add_argument("--floor", action="append", default=[]); ap.add_argument("--out", required=True)
    ap.add_argument("--keep-out", default=None); ap.add_argument("--report", default=None)
    ap.add_argument("--kinds", default=None, help="cuts-*.kinds.tsv (wick_cut_cost.py): each expert's cost share by job type; a comma list")
    ap.add_argument("--keep-kinds", default=None, help="with --kinds: a regex of the job types this plan serves (e.g. a Coder: '^goal_(code|hard_coding|repo|refactor|shell|cve)')")
    ap.add_argument("--codes2", nargs="+", default=None, help="the other signal's drift on the same codes (e.g. the plain Hessians' when --codes are the masked)")
    ap.add_argument("--match", default=None, help="plan only the tensors matching this regex (the runs may hold more, e.g. a wider coded set)")
    ap.add_argument("--combine", default="first", choices=("first", "max", "mean"), help="first: --codes alone; max: arm M (minimax of both signals); mean")
    a = ap.parse_args()
    if a.combine != "first" and not a.codes2: raise SystemExit("wick_plan: --combine max|mean needs --codes2")
    if a.same_as: budget = sum(v["bytes"] for v in read_report(a.same_as).values())
    elif a.budget_bytes: budget = a.budget_bytes
    else: raise SystemExit("wick_plan: give --same-as or --budget-bytes")
    runs = [read_report(d) for d in a.codes]; experts = [read_experts(d) for d in a.codes]
    if a.match: rx = re.compile(a.match); runs = [{n: v for n, v in r.items() if rx.search(n)} for r in runs]
    if a.codes2:
        others = [read_report(d) for d in a.codes2]
        if a.match: others = [{n: v for n, v in r.items() if rx.search(n)} for r in others]
        runs = combine(runs, others, a.combine)
        if a.combine != "first": experts = [{} for _ in runs]  # per-expert drift is one signal's only: shared by rows instead
    cuts = {}
    for p in (a.cuts.split(",") if a.cuts else []): cuts.update(read_cuts(p))  # one file per layer group (wick-moe.sh)
    if a.kinds: runs, experts, cuts = by_kinds(runs, experts, cuts, a.kinds.split(","), a.keep_kinds)
    fracs = sorted({float(x) for x in a.keep_fracs.split(",")}, reverse=True)
    if not a.cuts and fracs == [1.0]:  # nothing is cut, so no 0-bit drift is needed
        cuts = {n: {e: (1.0, 0.0) for e in range(v["E"])} for n, v in runs[0].items() if v["E"]}
    if any(not 0 < f <= 1 for f in fracs): raise SystemExit("wick_plan: --keep-fracs are shares of the experts, above 0 and at most 1")
    floors = [(re.compile(f.split("=")[0]), int(f.split("=")[1])) for f in a.floor]
    best, tried = plan(runs, experts, cuts, budget, fracs, a.top_k, floors)
    with open(a.out, "w") as f:
        f.write(f"# wick_plan.py: keep {best['keep']} of {best['experts']} experts, {best['bytes']} of {budget} bytes\n")
        for n, b in sorted(best["plan"].items()): f.write(f"{n}\t{b}\n")
    if a.keep_out and best["experts"]:
        n_layers = max(best["keep_lists"]) + 1
        json.dump({"method": "wicktrim", "experts": best["experts"], "keep": best["keep"],
                   "layers": [best["keep_lists"].get(i, []) for i in range(n_layers)]}, open(a.keep_out, "w"))
    rep = {"budget": budget, "combine": a.combine, "best_keep": best["keep"], "tried": [{k: v for k, v in t.items() if k not in ("plan", "keep_lists")} for t in tried]}
    if a.report: json.dump(rep, open(a.report, "w"), indent=1)
    for t in tried:
        print(f"wick_plan: keep {t['keep']}/{t['experts']}: {'fits' if t['fits'] else 'OVER'} {t['bytes']} of {budget} bytes, "
              f"cut drift {t['cut_drift']:.4g} + coded {t['coded_drift']:.4g} = {t['total_drift']:.4g}, widths {t['widths']}")
    print(f"wick_plan: best keeps {best['keep']} of {best['experts']} experts (total drift {best['total_drift']:.4g})")


if __name__ == "__main__":
    main()

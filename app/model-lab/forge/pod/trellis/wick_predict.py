#!/usr/bin/env python3
"""WickTrim's predictor, step one: what our results can and can't predict about Bob's held-out job scores.

  wick_predict.py [--csv app/docs/test-results/wicktrim-results.csv]

Reads one row per file tried (brain, recipe, GB, drift and which text it was read on, jobs of 65, rounds). Prints, for
each brain: how well drift ranks its files (Spearman, only where 3+ files have both), the size cliff (the biggest job
drop between neighbouring sizes) and the noise bar (the spread seen over repeat rounds). It predicts nothing it hasn't
seen: until about a dozen files have both a masked drift and job scores, drift stays a cheap screen and every pick is
made on jobs. 30 Nov 2026 (thread "Design Bob-shaped brains our own way")."""
import argparse, csv, os

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT = os.path.normpath(os.path.join(HERE, "..", "..", "..", "..", "docs", "test-results", "wicktrim-results.csv"))


def ranks(xs):
    order = sorted(range(len(xs)), key=lambda i: xs[i]); r = [0.0] * len(xs); i = 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and xs[order[j + 1]] == xs[order[i]]: j += 1
        for k in range(i, j + 1): r[order[k]] = (i + j) / 2
        i = j + 1
    return r


def spearman(xs, ys):
    rx, ry = ranks(xs), ranks(ys); n = len(xs)
    mx, my = sum(rx) / n, sum(ry) / n
    sx = sum((a - mx) ** 2 for a in rx) ** 0.5; sy = sum((b - my) ** 2 for b in ry) ** 0.5
    return sum((a - mx) * (b - my) for a, b in zip(rx, ry)) / (sx * sy) if sx and sy else float("nan")


def cliff(rows):
    """biggest job drop going one size step down: (from GB, to GB, jobs lost) or None"""
    s = sorted([r for r in rows if r["gb"] is not None], key=lambda r: r["gb"])
    best = None
    for lo, hi in zip(s, s[1:]):
        d = hi["jobs"] - lo["jobs"]
        if best is None or d > best[2]: best = (hi["gb"], lo["gb"], d)
    return best


def load(path):
    out = []
    for r in csv.DictReader(open(path, encoding="utf-8")):
        f = lambda k: float(r[k]) if r.get(k, "").strip() else None
        out.append({"brain": r["brain"], "recipe": r["recipe"], "gb": f("gb"), "drift": f("drift"), "text": r.get("drift_text", ""),
                    "jobs": f("jobs"), "rounds": int(r.get("rounds") or 1)})
    return out


def report(rows, noise=5.0):
    lines = []
    for b in sorted({r["brain"] for r in rows}):
        rs = [r for r in rows if r["brain"] == b and r["jobs"] is not None]
        both = [r for r in rs if r["drift"] is not None]
        line = f"{b}: {len(rs)} file(s) with jobs"
        if len(both) >= 3:
            rho = spearman([-r["drift"] for r in both], [r["jobs"] for r in both])
            line += f"; drift ({both[0]['text']}) ranks jobs at Spearman {rho:+.2f} over {len(both)} files"
            spread = max(r["jobs"] for r in both) - min(r["jobs"] for r in both)
            if spread <= noise: line += f" (but the whole spread, {spread:g} jobs, is within noise)"
        c = cliff([r for r in rs if r["gb"] is not None and "arm" not in r["recipe"]])
        if c and c[2] > noise: line += f"; cliff: {c[0]:g} GB -> {c[1]:g} GB loses {c[2]:g} jobs"
        lines.append(line)
    return lines


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--csv", default=DEFAULT); ap.add_argument("--noise", type=float, default=5.0)
    a = ap.parse_args()
    rows = load(a.csv)
    for l in report(rows, a.noise): print("wick_predict: " + l)
    n = sum(1 for r in rows if r["drift"] is not None and r["jobs"] is not None)
    print(f"wick_predict: {n} file(s) have both drift and jobs; the plan needs about 12 (step 3) before drift can pick files")


if __name__ == "__main__":
    main()

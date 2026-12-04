#!/usr/bin/env python3
"""WickTrim's small test, the verdict (30 Nov 2026; wick-small.sh): Bob's held-out job passes per file over every round,
and whether WickTrim beats its rivals at each size.

  wick_rounds.py --out OUT --rounds 3 --sizes "2 1.6"     (reads OUT/jobs-r<N>/<file>/..., writes markdown)

Pass = each set's own scorer (pick_summary.py's rules). Per size: the mean passes a round of every file, its lowest and
highest round, and each job family's mean. The gate: WickTrim's better file (WICK-<s> or HEAL-WICK-<s>) beats both the
stock file and NariQ YAQA by part by more than 5 jobs a round on average (one round can mislead by up to about 10), and
no job family is lower than that rival by more than one job a round. A size where every file is near the floor says
squeezing alone can't reach it. Drift and speed are in summary.txt beside this; they decide nothing."""
import argparse, os, sys

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, "pick"))
from pick_summary import SETS, one

WIN, FAMILY, FLOOR = 5.0, 1.0, 5.0


def scores(out, rounds, name):
    """[{set: passes}] one per round that scored this file"""
    got = []
    for r in range(1, rounds + 1):
        d = os.path.join(out, f"jobs-r{r}", name)
        done = {s: one(d, name, s)[0] for s in SETS if os.path.exists(os.path.join(d, f"{s}.done"))}
        if done: got.append({s: (p or 0) for s, p in done.items()})
    return got


def mean(xs): return sum(xs) / len(xs) if xs else 0.0


def verdict(rows, size):
    """rows: {name: [{set: passes}]}; returns (lines, result word)"""
    stock = next((n for n in rows if n.startswith("STOCK-")), None)
    rivals = [n for n in (stock, f"NARIQ-{size}") if n in rows]
    wick = [n for n in (f"WICK-{size}", f"HEAL-WICK-{size}") if n in rows]
    tot = {n: mean([sum(r.values()) for r in rs]) for n, rs in rows.items()}
    fam = {n: {s: mean([r.get(s, 0) for r in rs]) for s in SETS if any(s in r for r in rs)} for n, rs in rows.items()}
    lines = []
    if not wick or not rivals: return [f"Size {size}: not every file was scored, so no verdict."], "incomplete"
    if max(tot.values()) < FLOOR:
        return [f"Size {size}: every file is near the floor (best {max(tot.values()):.1f} a round). Squeezing alone can't reach this size; "
                "WickTrim needs training through the rounding here (the Bonsai lesson in the plan doc)."], "floor"
    best = max(wick, key=lambda n: tot[n])
    word = "win"
    for rv in rivals:
        gap = tot[best] - tot[rv]
        lower = [s for s in fam[rv] if fam[rv][s] - fam[best].get(s, 0) > FAMILY]
        if gap > WIN and not lower: lines.append(f"- {best} beats {rv} by {gap:+.1f} jobs a round, no family lower by more than one.")
        else:
            why = f"{gap:+.1f} jobs a round" + (f", lower in {', '.join(lower)}" if lower else "")
            lines.append(f"- {best} does not clearly beat {rv} ({why}; the bar is more than +{WIN:.0f} with no family lower by more than one).")
            word = "loss" if gap < -WIN else ("no clear difference" if word == "win" else word)
    return lines, word


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--out", required=True); ap.add_argument("--rounds", type=int, default=3)
    ap.add_argument("--sizes", default="2 1.6"); a = ap.parse_args()
    names = sorted({n for r in range(1, a.rounds + 1) if os.path.isdir(os.path.join(a.out, f"jobs-r{r}"))
                    for n in os.listdir(os.path.join(a.out, f"jobs-r{r}")) if os.path.isdir(os.path.join(a.out, f"jobs-r{r}", n)) and n != "jobs"})
    print("# WickTrim small test: Bob's held-out jobs\n")
    print(f"Passes a round (mean of {a.rounds}), lowest and highest round, and each family's mean. Held-out jobs only score here: "
          "never calibration, heal text or lessons.\n")
    results = {}
    for size in a.sizes.split():
        rows = {n: scores(a.out, a.rounds, n) for n in names if n.endswith(f"-{size}") or (n.startswith("STOCK-") and
                ((size == "2" and n == "STOCK-IQ2_XXS") or (size == "1.6" and n == "STOCK-IQ1_M")))}
        rows = {n: rs for n, rs in rows.items() if rs}
        sets = [s for s in SETS if any(s in r for rs in rows.values() for r in rs)]
        print(f"## Size {size}\n")
        print("| file | rounds | mean | low-high | " + " | ".join(sets) + " |"); print("|---|---|---|---|" + "---|" * len(sets))
        for n, rs in rows.items():
            t = [sum(r.values()) for r in rs]
            print(f"| {n} | {len(rs)} | {mean(t):.1f} | {min(t)}-{max(t)} | " + " | ".join(f"{mean([r.get(s, 0) for r in rs]):.1f}" for s in sets) + " |")
        lines, word = verdict(rows, size); results[size] = word
        print(); [print(l) for l in lines]; print(f"\n**Size {size}: {word}.**\n")
    fr = scores(a.out, 1, "FRAME")
    if fr: print(f"FRAME (nothing coded, Q8): {sum(fr[0].values())} passes in one round: the ceiling.\n")
    print("Verdict per size: " + "; ".join(f"{s} {w}" for s, w in results.items()) + ". Unproven beyond this one brain.")


if __name__ == "__main__":
    main()

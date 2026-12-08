#!/usr/bin/env python3
"""gsq_report.py OUT: results.tsv (one row per arm and setting) and verdict lines from asks.jsonl, kld-*.log and the
words files. Speed is the mean over the three answers; MTP rows also give the speedup over the same arm's plain run and
whether the words match plain. 8 Dec 2026. GPL-3.0-or-later."""
import json, os, re, sys
from collections import defaultdict

out = sys.argv[1]
rows = [json.loads(l) for l in open(os.path.join(out, "asks.jsonl")) if l.strip()] if os.path.exists(os.path.join(out, "asks.jsonl")) else []
by = defaultdict(list)
for r in rows:
    by[r["tag"]].append(r)


def mean(xs):
    xs = [x for x in xs if x is not None]
    return sum(xs) / len(xs) if xs else None


def kld(arm):
    p = os.path.join(out, f"kld-{arm}.log")
    if not os.path.exists(p):
        return {}
    t = open(p, errors="replace").read()
    g = lambda pat: (re.findall(pat, t) or [None])[-1]
    return {"mean_kld": g(r"Mean\s+KLD:\s+([0-9.]+)"), "median_kld": g(r"Median\s+KLD:\s+([0-9.]+)"),
            "same_top": g(r"Same top p:\s+([0-9.]+)"), "ppl": g(r"Mean\s+PPL\(Q\)\s*:\s+([0-9.]+)")}


def same_words(a, b):
    n = 0
    for i in (1, 2, 3):
        try:
            n += open(os.path.join(out, f"words-{a}-{i}.txt")).read() == open(os.path.join(out, f"words-{b}-{i}.txt")).read()
        except OSError:
            return "missing"
    return f"{n}/3"


lines = ["tag\tread_tps\twrite_tps\taccept\tvs_plain\tsame_words\tthink_leak"]
summary = {}
for tag in sorted(by):
    rs = by[tag]
    read = mean([r["prompt_tps"] for r in rs if r["kind"] == "read"])
    write = mean([r["write_tps"] for r in rs if r["kind"] == "write"])
    acc = mean([r["accept"] for r in rs if r["kind"] == "write"])
    leak = any(r["think_leak"] for r in rs)
    plain = re.sub(r"-mtp\d$", "-plain", tag)
    pw = mean([r["write_tps"] for r in by.get(plain, []) if r["kind"] == "write"])
    vs = (write / pw) if (write and pw and plain != tag) else None
    sw = same_words(plain, tag) if plain != tag else ""
    summary[tag] = (read, write)
    f = lambda x, d=1: "" if x is None else f"{x:.{d}f}"
    lines.append(f"{tag}\t{f(read)}\t{f(write)}\t{f(acc, 2)}\t{f(vs, 2)}\t{sw}\t{'YES' if leak else 'no'}")
open(os.path.join(out, "results.tsv"), "w").write("\n".join(lines) + "\n")
print("\n".join(lines))
for arm in ("DEF", "GSQ", "GSQT"):
    k = kld(arm)
    if k:
        print(f"quality {arm}: " + ", ".join(f"{a} {b}" for a, b in k.items()))
for mode in ("full", "hold16"):
    best = {}
    for arm in ("DEF", "GSQ"):
        cand = [(summary[t][1], t) for t in summary if t.startswith(f"{mode}-{arm}-") and summary[t][1]]
        if cand:
            best[arm] = max(cand)
    if len(best) == 2:
        (dw, dt), (gw, gt) = best["DEF"], best["GSQ"]
        print(f"verdict {mode}: best write GSQ {gw:.1f} t/s ({gt}) vs DEF {dw:.1f} t/s ({dt}) = {gw / dw:.2f}x")
    for arm in ("DEF", "GSQ"):
        p = summary.get(f"{mode}-{arm}-plain")
        if p and p[0]:
            print(f"read {mode} {arm}: {p[0]:.0f} t/s")
if any(r["think_leak"] for r in rows):
    print("FLAG: thinking text came back on some replies (thinking off did not take); speeds include it")

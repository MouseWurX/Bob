#!/usr/bin/env python3
"""wb_results.py OUT STOCK_BITS_TSV: wickbook-pod.sh's tables. Reads OUT/kld/<file>-<text>.log (llama-perplexity
--kl-divergence on Lamplight), OUT/reports/<file>.json (lab_wickbook.py) and OUT/bench-*.csv (llama-bench). Writes
OUT/results.tsv (one row a file) and OUT/verdict.txt (the gates), and prints both. GPL-3.0-or-later."""
import csv, glob, json, os, re, sys

out, sb = sys.argv[1], sys.argv[2]
stock = {}
for line in open(sb, encoding="utf-8"):
    p = line.split()
    if len(p) == 2: stock[p[0]] = float(p[1])
PAT = {"mean": r"Mean\s+KLD:\s+([-0-9.e]+)", "median": r"Median\s+KLD:\s+([-0-9.e]+)", "p99": r"99\.0%\s+KLD:\s+([-0-9.e]+)",
       "top": r"Same top p:\s+([0-9.]+)"}


def kld(name, text):
    try: t = open(os.path.join(out, "kld", f"{name}-{text}.log"), errors="replace").read()
    except OSError: return {}
    return {k: float(m.group(1)) for k, p in PAT.items() if (m := re.search(p, t))}


names = sorted({re.sub(r"-(wiki|tools)\.log$", "", os.path.basename(p)) for p in glob.glob(os.path.join(out, "kld", "*-wiki.log"))}
               - {"base", "cpu-wb-base", "cpu-stock-base"})
rows = []
for n in names:
    rep = {}
    try: rep = json.load(open(os.path.join(out, "reports", n + ".json"), encoding="utf-8"))
    except (OSError, ValueError): pass
    kind = "stock" if n.startswith("STOCK-") else "twin (fake-quant)" if n.endswith("-twin") else n.split("-")[1]
    bpw = stock.get(n[6:]) if n.startswith("STOCK-") else rep.get("bitsPerWeight")
    if n.endswith("-twin"):
        try: bpw = json.load(open(os.path.join(out, "reports", n[:-5] + ".json"), encoding="utf-8")).get("bitsPerWeight")
        except (OSError, ValueError): pass
    w, t = kld(n, "wiki"), kld(n, "tools")
    rows.append([n, kind, f"{bpw:.4f}" if bpw else "", f"{rep.get('realSizeGB', '')}",
                 *(f"{w.get(k, float('nan')):.4f}" for k in ("mean", "median", "p99")), f"{w.get('top', float('nan')):.2f}",
                 *(f"{t.get(k, float('nan')):.4f}" for k in ("mean", "median")), f"{t.get('top', float('nan')):.2f}",
                 rep.get("widthShare", "")])
rows.sort(key=lambda r: (float(r[2]) if r[2] else 99, r[1] != "stock", r[0]))
head = ["file", "kind", "coded bits a weight", "WickBook file GB", "wiki KLD mean", "wiki KLD median", "wiki KLD 99%",
        "wiki same top %", "tools KLD mean", "tools KLD median", "tools same top %", "widths used"]
with open(os.path.join(out, "results.tsv"), "w", encoding="utf-8") as f:
    f.write("\t".join(head) + "\n"); f.writelines("\t".join(str(x) for x in r) + "\n" for r in rows)

speed = {}
for p in glob.glob(os.path.join(out, "bench-*.csv")):
    n = os.path.basename(p)[6:-4]
    try:
        for r in csv.DictReader(open(p, encoding="utf-8")):
            k = "prompt" if int(r.get("n_prompt") or 0) > 0 else "write"
            speed.setdefault(n, {})[k] = float(r["avg_ts"])
    except (OSError, ValueError, KeyError): pass
v = []
get = {r[0]: r for r in rows}
wb, st = get.get("WB-R-IQ2_XXS"), get.get("STOCK-IQ2_XXS")
if wb:
    med = float(wb[5]); v.append(f"KLD gate (median wiki KLD at IQ2_XXS's size at most 0.172): {'PASS' if med <= 0.172 else 'FAIL'} ({med:.4f}; stock IQ2_XXS {st[5] if st else '?'})")
else: v.append("KLD gate: no WB-R-IQ2_XXS result")
cpu = open(os.path.join(out, "summary.txt"), errors="replace").read() if os.path.exists(os.path.join(out, "summary.txt")) else ""
m = re.search(r"kernel check: (.*)", cpu); v.append("kernel check: " + (m.group(1) if m else "none"))
a, b = speed.get("WB-R-IQ2_XXS.wb", {}), speed.get("STOCK-IQ2_XXS", {})
aq = speed.get("WB-R-IQ2_XXS.wb-q8", {})
if a and b and b.get("prompt"):
    best = max(a.get("prompt", 0), aq.get("prompt", 0)); r = best / b["prompt"]
    # 7 Dec, the owner: "reset gate to 0.95, >1.2 is a stretch goal"
    v.append(f"speed gate (prompt at least 0.95x IQ2_XXS; stretch 1.2x): {'PASS' if r >= 0.95 else 'FAIL'}{' (stretch met)' if r >= 1.2 else ''} ({r:.2f}x; prompt {best:.0f} vs {b['prompt']:.0f} t/s, "
             f"write {a.get('write', 0):.0f} vs {b.get('write', 0):.0f} t/s; q8 prompt path {aq.get('prompt', 0):.0f} t/s)")
else: v.append("speed gate: no bench numbers")
for k, x in sorted(speed.items()): v.append(f"speed {k}: prompt {x.get('prompt', 0):.0f} t/s, write {x.get('write', 0):.0f} t/s")
# 7 Dec (canary: two coded layers took the median KLD from 0.34 to 4.9): at Q4_K_M's size WickBook must land near the
# stock file; far worse means the coding is broken, and a full run must not start
wq, sq = get.get("WB-R-Q4_K_M"), get.get("STOCK-Q4_K_M")
if wq and sq:
    a_, b_ = float(wq[5]), float(sq[5])
    v.append(f"coding sanity (WB-R-Q4_K_M median wiki KLD at most 2x stock + 0.01): {'PASS' if a_ <= 2 * b_ + 0.01 else 'FAIL'} ({a_:.4f} vs {b_:.4f})")
v.append("heal gate (0.13 after heal): not run on this rental (no heal)")
open(os.path.join(out, "verdict.txt"), "w", encoding="utf-8").write("\n".join(v) + "\n")
print("\t".join(head)); [print("\t".join(str(x) for x in r)) for r in rows]; print("\n".join(v))

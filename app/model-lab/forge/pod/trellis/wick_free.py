#!/usr/bin/env python3
"""WickTrim's free checks (6 Dec 2026; the owner: "work the testing in while also building the actual wicktrim/wickbook
method"). Three reads of a finished run, no card, no rental:

  wick_free.py bytes  --quant-log quant-IQ2_XXS.log [--coded REGEX] [--report report-codes-wick-2.tsv]
      where a file's bytes go: inside the coded set (what the planner spends) and outside it, by tensor kind. The coded
      rows can come from a trl_run report (the WickTrim file's own bytes) instead of the stock log.
  wick_free.py widths --plan plan-nariq-2.tsv --plan plan-wick-2.tsv [--names NARIQ,WICK]
      where two plans disagree on a tensor's width: by kind and by layer, bytes-weighted.
  wick_free.py jobs   --jobs jobs-r1 [--frame FRAME] [--rows WICK-2,HEAL-WICK-2,...]
      each held-out job as a 2x2 against the Q8 frame: both pass, both fail, frame only (what the squeeze lost), file
      only (luck or a real gain). Only jobs both files ran count.

Unproven in our lab, as we have yet to test anything these reads suggest; they only say where to look."""
import argparse, json, os, re, sys
from collections import Counter, defaultdict

CODED_SMALL = r"attn_(q|k|v|qkv|output|gate)|ssm_out|ffn_(gate|up|down)"  # wick-small.sh before 6 Dec
MIB = 1 << 20
ENTRY = re.compile(r"^\[\s*\d+/\s*\d+\]\s+(\S+)\s+-\s+\[([^\]]*)\],\s+type\s+=\s+(\w+)")
TO = re.compile(r"converting to (\w+)")
SIZE = re.compile(r"size\s+=\s+([\d.]+)\s+MiB(?:\s+->\s+([\d.]+)\s+MiB)?")


def read_quant_log(p):
    """{tensor: (type in the file, MiB in the file)} from a llama-quantize log (an entry's size can be lines later)"""
    out, cur = {}, None
    for line in open(p, encoding="utf-8", errors="replace"):
        line = line.rstrip("\r\n")
        m = ENTRY.match(line)
        if m: cur = [m.group(1), m.group(3), None]; out[cur[0]] = (cur[1], None)
        if not cur: continue
        t = TO.search(line)
        if t: cur[1] = t.group(1)
        s = SIZE.search(line)
        if s:
            out[cur[0]] = (cur[1], float(s.group(2) or s.group(1))); cur = None
    miss = [n for n, (_, b) in out.items() if b is None]
    if miss: raise SystemExit(f"wick_free: no size for {len(miss)} tensor(s) in {p}, e.g. {miss[:3]}")
    return out


def kind(n): return re.sub(r"^blk\.\d+\.", "", n)


def cmd_bytes(a):
    t = read_quant_log(a.quant_log)
    m = re.compile(rf"^blk\.\d+\.({a.coded})\.weight$")
    if a.report:  # the WickTrim file: its coded rows from trl_run's report (bytes column), the rest is the stock file's
        for line in open(a.report):
            f = line.rstrip("\r\n").split("\t")
            if len(f) >= 9: t[f[0]] = (f"TRL{f[3]}", int(f[8]) / MIB)
    total = sum(b for _, b in t.values())
    inside, outside = defaultdict(lambda: [0, 0.0, Counter()]), defaultdict(lambda: [0, 0.0, Counter()])
    for n, (ty, b) in t.items():
        d = inside if m.match(n) else outside
        r = d[kind(n)]; r[0] += 1; r[1] += b; r[2][ty] += 1
    ci = sum(r[1] for r in inside.values())
    print(f"# where the bytes go: {a.quant_log}{' + ' + a.report if a.report else ''}")
    print(f"file (tensor data): {total:.2f} MiB; coded set: {ci:.2f} MiB ({ci / total:.1%}); outside it: {total - ci:.2f} MiB ({1 - ci / total:.1%})\n")
    print("| where | tensor kind | count | MiB | share of file | types |\n|---|---|---|---|---|---|")
    for lab, d in (("coded", inside), ("outside", outside)):
        for k, (c, b, ty) in sorted(d.items(), key=lambda x: -x[1][1]):
            if b < a.min_mib: continue
            print(f"| {lab} | {k} | {c} | {b:.2f} | {b / total:.1%} | {', '.join(f'{x} x{n}' for x, n in ty.most_common())} |")
    small = sum(b for d in (inside, outside) for (c, b, _) in d.values() if b < a.min_mib)
    if small: print(f"| either | {sum(1 for d in (inside, outside) for r in d.values() if r[1] < a.min_mib)} kinds under {a.min_mib} MiB | | {small:.2f} | {small / total:.1%} | |")
    big_out = [(k, r) for k, r in outside.items() if r[1] / total >= 0.05]
    if big_out: print("\nOutside the coded set and 5% or more of the file (planned by nothing): " + "; ".join(f"{k} {r[1]:.0f} MiB ({r[1] / total:.0%})" for k, r in big_out))
    if a.json: json.dump({"total_mib": total, "coded_mib": ci, "inside": {k: r[:2] for k, r in inside.items()}, "outside": {k: r[:2] for k, r in outside.items()}}, open(a.json, "w"), indent=1)


def read_plan(p):
    out = {}
    for line in open(p):
        if line.startswith("#") or not line.strip(): continue
        f = line.rstrip("\r\n").split("\t"); out[f[0]] = int(f[1])
    return out


def cmd_widths(a):
    if len(a.plan) != 2: raise SystemExit("wick_free widths: give two --plan files")
    names = (a.names or "A,B").split(","); p, q = (read_plan(x) for x in a.plan)
    sizes = {}
    if a.report:
        for line in open(a.report):
            f = line.rstrip("\r\n").split("\t")
            if len(f) >= 2: d = [int(x) for x in f[1].split("x")]; sizes[f[0]] = d[0] * d[1] * (d[2] if len(d) > 2 else 1)
    common = sorted(set(p) & set(q))
    if set(p) ^ set(q): print(f"note: {len(set(p) ^ set(q))} tensor(s) are in one plan only (left out)")
    w = lambda n: sizes.get(n, 1)
    diff = [n for n in common if p[n] != q[n]]
    wt = sum(w(n) for n in common); wd = sum(w(n) for n in diff)
    unit = "weights" if sizes else "tensors"
    print(f"# width disagreement: {names[0]} vs {names[1]}\n")
    print(f"{len(diff)} of {len(common)} tensors get a different width ({wd / wt:.1%} of the {unit}); "
          f"mean |difference| {sum(abs(p[n] - q[n]) for n in diff) / max(1, len(diff)):.2f} bits where they differ\n")
    mv = Counter((p[n], q[n]) for n in diff)
    print(f"| {names[0]} bits | {names[1]} bits | tensors |\n|---|---|---|")
    for (x, y), c in sorted(mv.items()): print(f"| {x} | {y} | {c} |")
    print(f"\n| kind | tensors | differ | {names[0]} mean bits | {names[1]} mean bits |\n|---|---|---|---|---|")
    by = defaultdict(list)
    for n in common: by[kind(n)].append(n)
    for k, ns in sorted(by.items()):
        print(f"| {k} | {len(ns)} | {sum(p[n] != q[n] for n in ns)} | {sum(p[n] for n in ns) / len(ns):.2f} | {sum(q[n] for n in ns) / len(ns):.2f} |")
    print(f"\n| layer | differ | {names[0]} mean bits | {names[1]} mean bits |\n|---|---|---|---|")
    byl = defaultdict(list)
    for n in common:
        m = re.match(r"^blk\.(\d+)\.", n); byl[int(m.group(1)) if m else -1].append(n)
    for l, ns in sorted(byl.items()):
        print(f"| {l} | {sum(p[n] != q[n] for n in ns)}/{len(ns)} | {sum(p[n] for n in ns) / len(ns):.2f} | {sum(q[n] for n in ns) / len(ns):.2f} |")


def mail_ok(x):  # as pick/pick_summary.py counts a mail pass
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "pick"))
    from pick_summary import mail_ok as ok
    return ok(x)


def job_passes(d, name):
    """{job id: passed} for one file's folder of a jobs round (only jobs it ran)"""
    out = {}
    for s in ("mail", "office", "repo", "web", "blender", "unreal"):
        j = os.path.join(d, name, f"{s}-score", f"{s}-score.json")
        if not os.path.exists(j): continue
        v = json.load(open(j))
        if s == "mail":
            for x in v: out[x["id"]] = mail_ok(x)
        else:
            v = next(iter(v.values())) if isinstance(v, dict) and "scores" not in v else v
            for x in v.get("scores", []): out[x["id"]] = x.get("verdict") == "pass"
    return out


def cmd_jobs(a):
    rnd = a.jobs
    rows = a.rows.split(",") if a.rows else sorted(x for x in os.listdir(rnd) if os.path.isdir(os.path.join(rnd, x)) and x not in (a.frame, "jobs"))
    fr = job_passes(rnd, a.frame)
    if not fr: raise SystemExit(f"wick_free: no scores for {a.frame} in {rnd}")
    print(f"# held-out jobs, each file against {a.frame} (same round, only jobs both ran)\n")
    print(f"| file | jobs both ran | both pass | both fail | {a.frame} only (lost) | file only | kept of {a.frame}'s passes |\n|---|---|---|---|---|---|---|")
    lost_by = {}
    for r in rows:
        f = job_passes(rnd, r)
        both = sorted(set(f) & set(fr))
        if not both: print(f"| {r} | 0 | | | | | |"); continue
        c = Counter((fr[j], f[j]) for j in both)
        fp = c[(True, True)] + c[(True, False)]
        print(f"| {r} | {len(both)} | {c[(True, True)]} | {c[(False, False)]} | {c[(True, False)]} | {c[(False, True)]} | {c[(True, True)] / fp:.0%} |" if fp else
              f"| {r} | {len(both)} | {c[(True, True)]} | {c[(False, False)]} | {c[(True, False)]} | {c[(False, True)]} | - |")
        lost_by[r] = [j for j in both if fr[j] and not f[j]]
        notrun = len(set(fr) - set(f))
        if notrun: lost_by[r + " (not run)"] = notrun
    print("\nThe frame-only jobs are what squeezing cost; a file-only pass on a job the frame fails is one draw of noise until "
          "another round repeats it. Files that ran fewer jobs than the frame (a crash or the round's clock) are only "
          "compared on the jobs they ran.")
    if a.lost:
        print("\n## jobs lost (frame passes, file fails)\n")
        for r, v in lost_by.items():
            if isinstance(v, int): print(f"- {r}: {v} of the frame's jobs never ran"); continue
            print(f"- {r}: {', '.join(v) or 'none'}")


def main():
    ap = argparse.ArgumentParser(); sub = ap.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("bytes"); b.add_argument("--quant-log", required=True); b.add_argument("--coded", default=CODED_SMALL)
    b.add_argument("--report", default=None); b.add_argument("--min-mib", type=float, default=1.0); b.add_argument("--json", default=None)
    w = sub.add_parser("widths"); w.add_argument("--plan", action="append", required=True); w.add_argument("--names", default=None)
    w.add_argument("--report", default=None, help="a trl_run report.tsv: weigh tensors by their size")
    j = sub.add_parser("jobs"); j.add_argument("--jobs", required=True); j.add_argument("--frame", default="FRAME")
    j.add_argument("--rows", default=None); j.add_argument("--lost", action="store_true")
    a = ap.parse_args()
    {"bytes": cmd_bytes, "widths": cmd_widths, "jobs": cmd_jobs}[a.cmd](a)


if __name__ == "__main__":
    main()

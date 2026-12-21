#!/usr/bin/env python3
"""WickTrim's byte budget for one size, the size check of the file it made, and the gate against the stock file.
Shared by wick-moe.sh and wick-nano.sh (Dec 21, laptop runner on Nemotron Cascade 3).

Why not just the stock file's bytes: llama-quantize needs rows that divide by 256 for IQ3_XXS and IQ4_XS. Where they
don't (Cascade's experts are 2688 x 1856), it falls back to IQ4_NL (4.5 bits) or Q5_0, so "STOCK-IQ3_XXS" really holds
4.5-bit experts, and a 3-bit budget taken from it is a 4.5-bit budget. And the trellis ladder tops out near 4.03 bits,
so a 4.25-bit budget can't be spent. So the budget is the smallest of:
  stock    the stock file's coded bytes (as before: same size, fair fight)
  nominal  the stock type's own bits on the coded weights (IQ2_XXS 2.0625, IQ3_XXS 3.0625, IQ4_XS 4.25)
  top      what the top ladder rung spends (every coded tensor at the highest bits we coded)
When the budget is under the stock bytes, the WickTrim file is smaller than its stock file, and the gate reads
"smaller than stock, and how close in KLD" instead of "same size, lower KLD".

  wick_budget.py budget --stock STOCK.gguf --ref REF.gguf --match RE --size 3 --top codes-dir   -> bytes on stdout, why on stderr
  wick_budget.py check  --file WICK.gguf --stock STOCK.gguf --match RE --budget B               -> one line; exit 1 if wrong size
  wick_budget.py gate   --kld kld.tsv --sizes "3 4" --keep KEEP                                 -> gate lines
"""
import argparse, os, re, sys

NOMINAL = {"2": 2.0625, "3": 3.0625, "4": 4.25}
STOCK = {"2": "IQ2_XXS", "3": "IQ3_XXS", "4": "IQ4_XS", "F": "Q2_0E", "M": "MXFP4E"}
# size F (Dec 21, Lamplight #98): a fixed byte budget for the coded linears (what a card holds), the yardstick Q2_0 experts
# with the rest Q8_0. Its file may be bigger than the yardstick: it fills the card, the yardstick doesn't


def coded_re(match):
    return re.compile(match.replace(r"\.weight$", r"\.(weight|trellis_s16|trellis_pre|trellis_post)$"))


def coded_bytes(path, match):
    import gguf
    m = coded_re(match)
    return sum(int(t.n_bytes) for t in gguf.GGUFReader(path).tensors if m.match(t.name))


def coded_weights(path, match):
    import gguf
    m = re.compile(match)
    return sum(int(t.n_elements) for t in gguf.GGUFReader(path).tensors if m.match(t.name))


def top_bytes(d, match):
    m = re.compile(match); b = 0; n = 0
    for line in open(os.path.join(d, "report.tsv")):
        f = line.rstrip("\r\n").split("\t")
        if len(f) >= 9 and m.match(f[0]): b += int(f[8]); n += 1
    return b, n


def budget(a):
    stock = coded_bytes(a.stock, a.match); w = coded_weights(a.ref, a.match)
    top, n = top_bytes(a.top, a.match) if a.top else (0, 0)
    if a.size == "F":
        if not a.fixed: raise SystemExit("wick_budget: size F needs --fixed BYTES")
        nominal = a.fixed; cands = {"fixed": a.fixed}
    elif a.plain or a.size not in NOMINAL:  # Dec 21, plain types: the stock file's coded bytes (same size, fair fight)
        nominal = stock; cands = {"stock": stock}
    else:
        nominal = int(w * NOMINAL[a.size] / 8); cands = {"stock": stock, "nominal": nominal}
    if top: cands["top"] = top
    why = min(cands, key=cands.get); b = cands[why]
    bits = lambda x: f"{8 * x / w:.3f} bits" if w else "?"
    print(f"size {a.size}: budget {b} bytes ({bits(b)}, the {why} limit); stock {STOCK[a.size]} coded {stock} ({bits(stock)}), "
          f"nominal {nominal} ({bits(nominal)}), top rung {top} ({bits(top)}, {n} tensors)"
          + ("" if abs(b / stock - 1) < 0.005 else f"; the WickTrim file's coded part will be {b / stock - 1:+.1%} of the stock file's"),
          file=sys.stderr)
    print(b)


def check(a):
    """coded bytes within the budget (over by >0.5% stops; under by >5% stops: the plan couldn't spend it), the rest of
    the file the stock file's own (within 0.5%), and the file never bigger than the stock file"""
    cb = coded_bytes(a.file, a.match); sb = coded_bytes(a.stock, a.match)
    fs, ss = os.path.getsize(a.file), os.path.getsize(a.stock)
    r = cb / a.budget - 1; rest = (fs - cb) / (ss - sb) - 1
    if r > 0.005: w = "over budget"
    elif r < -0.05: w = "far under budget"
    elif abs(rest) > 0.005: w = "rest differs"
    elif fs > ss * 1.005 and not a.bigger_ok: w = "bigger than stock"
    elif r < -0.01: w = "under budget (a handicap for this row)"
    else: w = "ok"
    print(f"{w}: coded {cb} bytes, {r:+.2%} of the budget {a.budget}; rest of the file {rest:+.2%} of the stock file's; "
          f"file {fs} bytes, {fs / ss - 1:+.2%} of the stock file's {ss}")
    sys.exit(1 if w.split(" (")[0] in ("over budget", "far under budget", "rest differs", "bigger than stock") else 0)


def gate(a):
    """pass: lower KLD (no bigger than stock, or size F, which fills the card on purpose). smaller: a smaller file with
    higher KLD (how close is the number). fail: the same size or bigger and higher KLD"""
    k = {l.split("\t")[0]: float(l.split("\t")[1]) for l in open(a.kld) if l.strip() and not l.startswith("#")}
    for s in a.sizes.split():
        n, st = f"WICK-{s}", f"STOCK-{STOCK[s]}"
        w, b = k.get(n), k.get(st)
        fw, fb = (os.path.getsize(os.path.join(a.keep, x + ".gguf")) if a.keep and os.path.exists(os.path.join(a.keep, x + ".gguf")) else None for x in (n, st))
        smaller = fw is not None and fb is not None and fw < fb * 0.98
        if w is None or b is None: v = "fail"
        elif w < b: v = "pass"
        elif smaller: v = "smaller"
        else: v = "fail"
        size = f"file {fw / fb:.1%} of stock's" if fw and fb else "sizes unknown"
        close = f"KLD {w / b:.2f}x stock's" if w is not None and b else "KLD unknown"
        print(f"{n}\t{v}\t{w}\t{b}\t{size}, {close}")


def main():
    ap = argparse.ArgumentParser(); sp = ap.add_subparsers(dest="cmd", required=True)
    p = sp.add_parser("budget"); p.add_argument("--stock", required=True); p.add_argument("--ref", required=True)
    p.add_argument("--match", required=True); p.add_argument("--size", required=True, choices=sorted(STOCK)); p.add_argument("--top", default=None)
    p.add_argument("--fixed", type=int, default=None, help="size F: the coded linears' byte budget")
    p.add_argument("--plain", action="store_true", help="WickTrim on plain types: the budget is the stock file's coded bytes")
    p = sp.add_parser("check"); p.add_argument("--file", required=True); p.add_argument("--stock", required=True)
    p.add_argument("--match", required=True); p.add_argument("--budget", type=int, required=True)
    p.add_argument("--bigger-ok", action="store_true", help="size F: the file may be bigger than its yardstick")
    p = sp.add_parser("gate"); p.add_argument("--kld", required=True); p.add_argument("--sizes", required=True); p.add_argument("--keep", default=None)
    a = ap.parse_args()
    {"budget": budget, "check": check, "gate": gate}[a.cmd](a)


if __name__ == "__main__":
    main()

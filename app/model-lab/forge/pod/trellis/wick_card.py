#!/usr/bin/env python3
"""Fill a WickTrim model card (Dec 21 2026, the owner: "I want the model cards to be done up with our research, our
information, in ways that relate to our decisions"). The card's text lives in cards/<name>.md; this puts the run's own
numbers into it, so every published card shows what was measured on the files it lists and nothing else.

    wick_card.py --template cards/qwen4-35b-a3b.md --kld kld.tsv --gate gate.txt --keep KEEP --sha keep-sha256.txt
                 --stem Qwen4-35B-A3B-Uncensored --repo MouseWurX/... --base ORG/NAME --base-rev SHA --engine SHA
                 [--tools-kld kld-tools/kld.tsv] [--video URL] [--publish "pass smaller"] --out README.md

Placeholders: {INCLUDE file.md} (from the template's folder), {BASE} {BASE_REV} {ENGINE} {VIDEO} {REPO} {TABLE} {FIRST_FILE} {DATE} {PAPER_LINE} {PAPER_ITEM}. Prints the files to publish
(one KEEP name a line, e.g. WICK-3) to stdout; the card goes to --out.
"""
import argparse, os, re, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from wick_offpod import hf_name  # noqa: E402
from wick_budget import STOCK  # noqa: E402

VERDICT = {"pass": "drifts less than the stock file", "smaller": "smaller than the stock file, drifts more",
           "fail": "not published"}


def read_kld(path):
    """{name: (mean_kld, same_top_pct, ppl_ratio)} from kld_check.sh's kld.tsv"""
    out = {}
    if not path or not os.path.exists(path):
        return out
    for line in open(path, encoding="utf-8"):
        line = line.rstrip("\r\n")
        if not line.strip() or line.startswith("#"):
            continue
        p = line.split("\t")
        num = lambda i: float(p[i]) if len(p) > i and p[i] not in ("", "nan", "?") else None
        out[p[0]] = (num(1), num(3), num(4))
    return out


def read_gate(path):
    """[(WICK-n, verdict)] in the gate's order"""
    return [tuple(l.rstrip("\r\n").split("\t")[:2]) for l in open(path, encoding="utf-8") if l.strip()]


def gb(n):
    return f"{n / 1e9:.2f} GB" if n else "?"


def f3(x):
    return "?" if x is None else f"{x:.3f}"


def pct(x):
    return "?" if x is None else f"{x:.1f}%"


def table(stem, gate, kld, tools, keep, sha, publish):
    rows = ["| file | size | KLD vs BF16 (wikitext-2) | same top word | KLD on tool work | stock file of that size | its size | its KLD | its KLD on tool work | verdict | sha256 |",
            "|---|---|---|---|---|---|---|---|---|---|---|"]
    for n, v in gate:
        if v not in publish:
            continue
        s = n.split("-", 1)[1]
        st = f"STOCK-{STOCK[s]}"
        size = lambda x: os.path.getsize(os.path.join(keep, x + ".gguf")) if keep and os.path.exists(os.path.join(keep, x + ".gguf")) else None
        w, b = kld.get(n, (None, None, None)), kld.get(st, (None, None, None))
        tw, tb = tools.get(n, (None,))[0], tools.get(st, (None,))[0]
        stock_name = "experts Q2_0, the rest Q8_0" if s == "F" else STOCK[s]
        rows.append(f"| `{hf_name(f'{stem}-{n}.gguf')}` | {gb(size(n))} | {f3(w[0])} | {pct(w[1])} | {f3(tw)} | {stock_name} | "
                    f"{gb(size(st))} | {f3(b[0])} | {f3(tb)} | {VERDICT.get(v, v)} | `{sha.get(n + '.gguf', '?')[:16]}` |")
    return "\n".join(rows)


def main():
    ap = argparse.ArgumentParser()
    for k in ("template", "kld", "gate", "stem", "repo", "base", "base-rev", "engine", "out"):
        ap.add_argument("--" + k, required=True)
    ap.add_argument("--keep", default="")
    ap.add_argument("--sha", default="")
    ap.add_argument("--tools-kld", default="")
    ap.add_argument("--video", default="https://www.youtube.com/watch?v=YjzOfGeNTpk")
    ap.add_argument("--publish", default="pass smaller")
    ap.add_argument("--paper", default="", help="the WickTrim paper's URL (empty: the paper line is left out)")
    a = ap.parse_args()
    publish = a.publish.split()
    gate = read_gate(a.gate)
    sha = {}
    if a.sha and os.path.exists(a.sha):
        for l in open(a.sha, encoding="utf-8"):
            p = l.split()
            if len(p) == 2:
                sha[p[1].lstrip("*")] = p[0]
    pub = [n for n, v in gate if v in publish]
    first = hf_name(f"{a.stem}-{pub[0]}.gguf") if pub else hf_name(f"{a.stem}-WICK-3.gguf")
    card = open(a.template, encoding="utf-8").read()
    # shared parts (how WickTrim works, live ablation, credits) live in cards/ beside the template: {INCLUDE name.md}
    card = re.sub(r"\{INCLUDE ([\w.-]+)\}", lambda m: open(os.path.join(os.path.dirname(a.template), m[1]), encoding="utf-8").read().rstrip("\n"), card)
    for k, v in {"{TABLE}": table(a.stem, gate, read_kld(a.kld), read_kld(a.tools_kld), a.keep, sha, publish),
                 "{BASE}": a.base, "{BASE_REV}": a.base_rev, "{ENGINE}": a.engine, "{VIDEO}": a.video,
                 "{REPO}": a.repo, "{FIRST_FILE}": first,
                 "{PAPER_LINE}": f"**[Read the WickTrim paper]({a.paper})**" if a.paper else "",
                 "{PAPER_ITEM}": f"- **[The WickTrim paper]({a.paper})**: the method in full, with its measurements." if a.paper else "", "{DATE}": time.strftime("%Y-%m-%d")}.items():
        card = card.replace(k, v)
    card = re.sub(r"\n{3,}", "\n\n", card)
    left = [p for p in ("{TABLE}", "{BASE}", "{ENGINE}", "{REPO}") if p in card]
    if left:
        sys.exit(f"card still has {left}")
    open(a.out, "w", encoding="utf-8").write(card)
    print("\n".join(pub))


if __name__ == "__main__":
    main()

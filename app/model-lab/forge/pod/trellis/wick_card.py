#!/usr/bin/env python3
"""Fill a WickTrim model card (Dec 21 2026, the owner: "I want the model cards to be done up with our research, our
information, in ways that relate to our decisions"). The card's text lives in cards/<name>.md; this puts the run's own
numbers into it, so every published card shows what was measured on the files it lists and nothing else.

    wick_card.py --template cards/qwen4-35b-a3b.md --kld kld.tsv --gate gate.txt --keep KEEP --sha keep-sha256.txt
                 --stem Qwen4-35B-A3B-Uncensored --repo MouseWurX/... --base ORG/NAME --base-rev SHA --engine SHA
                 [--answers-kld kld-answers/answers.tsv] [--video URL] [--publish "pass smaller"] --out README.md

Placeholders: {INCLUDE file.md} (from the template's folder), {BASE} {BASE_REV} {ENGINE} {VIDEO} {REPO} {TABLE} {FIRST_FILE} {DATE} {PAPER_LINE} {PAPER_ITEM}. Prints the files to publish
(one KEEP name a line, e.g. WICK-3) to stdout; the card goes to --out.
"""
import argparse, os, re, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from wick_offpod import hf_name  # noqa: E402
STOCK = {"2": "IQ2_XXS", "3": "IQ3_XXS", "4": "IQ4_XS", "F": "Q2_0E", "M": "MXFP4E"}  # the size a file stands beside

VERDICT = {"pass": "drifts less than the stock file", "smaller": "smaller than the stock file, drifts more",
           "tie": "not published (no proven gain over the stock file)",
           "unusable": "not published (fails the usability floor)", "fail": "not published"}


ANSWERS_NOTE = ("\"KLD on its own answers\" is measured on held-back tool work of the same kinds as the calibration, counting "
                "only the words the model itself wrote (its replies and tool calls), not the prompt, tool list or tool output it reads.")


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


def table(stem, gate, kld, answers, keep, sha, publish, ref="BF16"):
    """Dec 21: the old whole-chat "tool work" column is gone (it scored Bob's prompt, the tool list and pasted tool output,
    which the brain only reads). With --answers-kld the table gets KLD on the brain's own answers instead
    (wick_kld_answers.py); without it, no tool-work column at all."""
    a = bool(answers)
    head = ["file", "size", f"KLD vs {ref} (wikitext-2)", "same top word"] + (["KLD on its own answers (tool work)"] if a else []) + \
           ["stock file of that size", "its size", "its KLD"] + (["its KLD on answers"] if a else []) + ["verdict", "sha256"]
    rows = ["| " + " | ".join(head) + " |", "|" + "---|" * len(head)]
    for n, v in gate:
        if v not in publish:
            continue
        s = n.split("-", 1)[1]
        st = f"STOCK-{STOCK[s]}"
        size = lambda x: os.path.getsize(os.path.join(keep, x + ".gguf")) if keep and os.path.exists(os.path.join(keep, x + ".gguf")) else None
        w, b = kld.get(n, (None, None, None)), kld.get(st, (None, None, None))
        tw, tb = answers.get(n, (None,))[0], answers.get(st, (None,))[0]
        stock_name = {"F": "experts Q2_0, the rest Q8_0", "M": "experts MXFP4, the rest Q8_0"}.get(s, STOCK[s])
        cells = [f"`{hf_name(f'{stem}-{n}.gguf')}`", gb(size(n)), f3(w[0]), pct(w[1])] + ([f3(tw)] if a else []) + \
                [stock_name, gb(size(st)), f3(b[0])] + ([f3(tb)] if a else []) + [VERDICT.get(v, v), f"`{sha.get(n + '.gguf', '?')[:16]}`"]
        rows.append("| " + " | ".join(cells) + " |")
    return "\n".join(rows)


def main():
    ap = argparse.ArgumentParser()
    for k in ("template", "kld", "gate", "stem", "repo", "base", "base-rev", "engine", "out"):
        ap.add_argument("--" + k, required=True)
    ap.add_argument("--keep", default="")
    ap.add_argument("--sha", default="")
    ap.add_argument("--tools-kld", default="", help="ignored (Dec 21: whole-chat text scored words the brain only reads)")
    ap.add_argument("--answers-kld", default="", help="wick_kld_answers.py's answers.tsv: KLD on the brain's own answers")
    ap.add_argument("--video", default="https://www.youtube.com/watch?v=-PIdIcnToFA")
    ap.add_argument("--publish", default="pass smaller")
    ap.add_argument("--ref-label", default="BF16", help="what the KLD is measured against (Nano: the model as shipped)")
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
    for k, v in {"{TABLE}": table(a.stem, gate, read_kld(a.kld), read_kld(a.answers_kld), a.keep, sha, publish, a.ref_label),
                 "{BASE}": a.base, "{BASE_REV}": a.base_rev, "{ENGINE}": a.engine, "{VIDEO}": a.video,
                 "{REPO}": a.repo, "{FIRST_FILE}": first,
                 "{PAPER_LINE}": f"**[Read the WickTrim paper]({a.paper})**" if a.paper else "",
                 "{PAPER_ITEM}": f"- **[The WickTrim paper]({a.paper})**: the method in full, with its measurements." if a.paper else "", "{DATE}": time.strftime("%Y-%m-%d")}.items():
        card = card.replace(k, v)
    card = re.sub(r"\n{3,}", "\n\n", card)
    left = [p for p in ("{TABLE}", "{BASE}", "{ENGINE}", "{REPO}") if p in card]
    if left:
        sys.exit(f"card still has {left}")
    if not a.answers_kld:  # no tool-work column, so its explanation goes too
        card = re.sub(r" ?\{ANSWERS_NOTE\}", "", card)
    card = card.replace("{ANSWERS_NOTE}", ANSWERS_NOTE)
    open(a.out, "w", encoding="utf-8").write(card)
    print("\n".join(pub))


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""The calibration text with markers around the words the brain chose, for Lamplight's llama-grad-stats --grad-span
(Dec 21 2026, WickTrim on Mistral 5 Nano: the output side of the Fisher without a PyTorch brain, Lamplight 0397-0399).

    grad_text.py --text calib.txt --spans calib.spans.json --out marked.txt [--open OPEN --close CLOSE]

calib_text.py's spans (wick_mask.py) give each character a weight: 1 in the brain's own replies, 0 on Bob's prompt,
tool lists, tool answers and what the tool-call grammar forces. grad-stats counts only words between the markers, so
the output side sees the same words hess_hf.py --spans weighs (weights are 0 or 1 there; anything above 0 counts).
Without a spans file, or if it doesn't match the text, the text is copied unmarked and every word counts (said on
stdout). Prints the share of characters inside the markers."""
import argparse, json, os, sys

OPEN, CLOSE = "<<<WICK_SPAN_ON>>>", "<<<WICK_SPAN_OFF>>>"


def marked(text, spans, open_=OPEN, close=CLOSE):
    """text with open_/close around every run of characters whose span weight is above 0"""
    on = bytearray(len(text))
    for s, e, w in spans:
        if w > 0: on[max(0, s):min(len(text), e)] = b"\x01" * (min(len(text), e) - max(0, s))
    out, i, n = [], 0, len(text)
    while i < n:
        j = i
        while j < n and on[j] == on[i]: j += 1
        out.append(f"{open_}{text[i:j]}{close}" if on[i] else text[i:j]); i = j
    return "".join(out), sum(on) / max(1, n)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--text", required=True); ap.add_argument("--spans", default=""); ap.add_argument("--out", required=True)
    ap.add_argument("--open", default=OPEN); ap.add_argument("--close", default=CLOSE)
    a = ap.parse_args()
    text = open(a.text, encoding="utf-8").read()
    if a.open in text or a.close in text: sys.exit(f"grad_text: the text already holds a marker ({a.open} / {a.close})")
    sp = json.load(open(a.spans, encoding="utf-8")) if a.spans and os.path.exists(a.spans) else None
    if not sp or sp.get("chars") != len(text):
        open(a.out, "w", encoding="utf-8").write(text)
        why = "none" if not sp else f"{sp.get('chars')} characters in the spans, {len(text)} in the text"
        print(f"grad_text: no spans for this text ({why}); every word counts")
        return
    m, share = marked(text, sp["spans"], a.open, a.close)
    open(a.out, "w", encoding="utf-8").write(m)
    print(f"grad_text: {share:.1%} of the characters are the brain's own choices (inside the markers)")


if __name__ == "__main__":
    main()

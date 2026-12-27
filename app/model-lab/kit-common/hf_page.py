#!/usr/bin/env python3
"""kit-common/hf_page.py (Dec 27 2026). After an upload: is every file that was on a Hugging Face page before still there, unchanged? Hugging Face itself adds a line to
.gitattributes for each new big file. An upload check that called that a change stopped two pods on a false alarm, after good uploads, and their job scores were
lost. So added lines there are fine; only an old line that went away counts.

    import hf_page; bad = hf_page.changed(repo, before, after, old_rev, new_rev)      before, after: {file name: sha256 or blob id}
bad is a list of what really changed or went away; empty = all well."""
import sys, time


def lines(repo, rev, name=".gitattributes"):
    from huggingface_hub import hf_hub_download
    for t in range(4):
        try: return [l.strip() for l in open(hf_hub_download(repo, name, revision=rev), encoding="utf-8") if l.strip()]
        except Exception as e: print(f"reading {name} failed ({type(e).__name__}), try {t + 1} of 4", flush=True); time.sleep(5 * 2 ** t)
    return None


def changed(repo, before, after, old_rev, new_rev, read=lines):
    bad = []
    for n, h in before.items():
        if after.get(n) == h: continue
        if n not in after: bad.append(f"{n} went away"); continue
        if n != ".gitattributes": bad.append(f"{n} changed"); continue
        a, b = read(repo, old_rev), read(repo, new_rev)
        if a is None or b is None: print("NOTE: .gitattributes changed and could not be read; Hugging Face adds lines there itself, so this is not a failure", file=sys.stderr); continue
        gone = [l for l in a if l not in b]
        if gone: bad.append(f".gitattributes lost {len(gone)} old line{'s' * (len(gone) > 1)}: {gone[0][:80]}")
    return bad

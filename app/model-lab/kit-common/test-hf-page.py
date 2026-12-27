#!/usr/bin/env python3
"""python3 test-hf-page.py: hf_page.py and bare_check.py's rule about it, without the network."""
import os, subprocess, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bare_check, hf_page
R = dict(old=["*.gguf lfs", "*.zip lfs"], more=["*.gguf lfs", "*.zip lfs", "new.gguf lfs"], less=["*.gguf lfs", "new.gguf lfs"], none=None)
def go(before, after, old="old", new="more"): return hf_page.changed("r", before, after, old, new, read=lambda repo, rev: R[rev])
B = {"a.gguf": "1", "README.md": "2", ".gitattributes": "3"}
T = [("added lines in .gitattributes are fine", go(B, {**B, ".gitattributes": "4", "new.gguf": "5"}) == []),
     ("an old line that went away is not", "lost 1 old line" in go(B, {**B, ".gitattributes": "4"}, new="less")[0]),
     ("a changed model file is caught", go(B, {**B, "a.gguf": "9"}) == ["a.gguf changed"]),
     ("a file that went away is caught", go(B, {k: v for k, v in B.items() if k != "README.md"}) == ["README.md went away"]),
     ("a .gitattributes that went away is caught", go(B, {k: v for k, v in B.items() if k != ".gitattributes"}) == [".gitattributes went away"]),
     ("one that can't be read is no failure", go(B, {**B, ".gitattributes": "4"}, new="none") == [])]
def kit(s):
    d = tempfile.mkdtemp(); open(os.path.join(d, "up.py"), "w").write(s); return [b for b in bare_check.faults(d) if ".gitattributes" in b]
OLD = "import huggingface_hub\nc = api.create_commit(r, ops)\nfor n, h in before.items():\n    if after.get(n, 'gone') != h: raise SystemExit(n)\n"
T += [("a kit whose upload check counts .gitattributes as a change is refused", len(kit(OLD)) == 1), ("one that uses hf_page passes", kit("import hf_page\n" + OLD) == []), ("an upload without such a check passes", kit("api.create_commit(r, ops)\n") == [])]
for n, ok in T: print("ok  " if ok else "FAIL", n)
sys.exit(not all(ok for _, ok in T))

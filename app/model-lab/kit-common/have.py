#!/usr/bin/env python3
"""have.py DIR REPO PATH [REVISION]: PATH from a Hugging Face repo into DIR, only if its .sha256 is there and matches (budget.sh kc_have)."""
import hashlib, os, sys

from huggingface_hub import hf_hub_download

d, repo, path = sys.argv[1:4]; rev = sys.argv[4] if len(sys.argv) > 4 else None
want = open(hf_hub_download(repo, path + ".sha256", revision=rev, local_dir=d)).read().split()[0]
h = hashlib.sha256()
with open(hf_hub_download(repo, path, revision=rev, local_dir=d), "rb") as f:
    for b in iter(lambda: f.read(1 << 24), b""): h.update(b)
if h.hexdigest() != want: os.remove(os.path.join(d, path)); sys.exit(f"{path}: sha256 does not match")

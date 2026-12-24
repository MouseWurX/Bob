#!/usr/bin/env python3
"""fetch_nano.py DIR main|small: one of the files named in nanofix-model.json, pinned and checked. Run it through kc_download."""
import hashlib, json, os, sys
from huggingface_hub import hf_hub_download
M = json.load(open(os.environ.get('MODEL_JSON') or os.path.dirname(os.path.abspath(__file__)) + '/nanofix-model.json')); F = M[sys.argv[2]]
p = hf_hub_download(M['repo'], F['file'], revision=M['rev'], local_dir=sys.argv[1])
if os.path.getsize(p) != F['bytes']: sys.exit(f"fetch: {os.path.getsize(p)} bytes, not {F['bytes']}")
h = hashlib.sha256(); k = 0
with open(p, 'rb') as f:
    while b := f.read(1 << 26):
        h.update(b); k += len(b)
        if k % (1 << 33) < 1 << 26: print(f'checked {k >> 30} GB', flush=True)
if h.hexdigest() != F['sha256']: sys.exit('fetch: the sha256 is wrong')
print('sha256 ok', p)

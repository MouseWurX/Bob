#!/usr/bin/env python3
"""fetch.py DIR: NemoChonk's shipped GGUF, pinned and checked. Run it through kc_download."""
import hashlib, os, sys
from huggingface_hub import hf_hub_download
F, N, S = 'NemoChonk-Nano-95B-A7B-Preview-MXFP4.gguf', 53382640032, 'ddd9c24d20d8d7b0d7c0a0f20a57f547eb09296ad45817645e0c3a2baa1d6347'
p = hf_hub_download('ggml-org/NemoChonk-Nano-95B-A7B-Preview-GGUF', F, revision='f3fb9c7ea5b4f026692ac12c81666e7692a6ed2b', local_dir=sys.argv[1])
if os.path.getsize(p) != N: sys.exit(f'fetch: {os.path.getsize(p)} bytes, not {N}')
h = hashlib.sha256(); k = 0
with open(p, 'rb') as f:
    while b := f.read(1 << 26):
        h.update(b); k += len(b)
        if k % (1 << 33) < 1 << 26: print(f'checked {k >> 30} GB', flush=True)
if h.hexdigest() != S: sys.exit('fetch: the sha256 is wrong')
print('sha256 ok', p)

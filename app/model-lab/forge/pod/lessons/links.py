#!/usr/bin/env python3
"""links.py: asks for the first byte of every download the kit makes"""
import sys, urllib.request
bad = 0
for u in ('https://huggingface.co/ggml-org/NemoChonk-Nano-95B-A7B-Preview-GGUF/resolve/f3fb9c7ea5b4f026692ac12c81666e7692a6ed2b/NemoChonk-Nano-95B-A7B-Preview-MXFP4.gguf',
          'https://pypi.org/simple/reasoning-gym/', 'https://pypi.org/simple/uv/'):
    try:
        with urllib.request.urlopen(urllib.request.Request(u, headers={'Range': 'bytes=0-0', 'User-Agent': 'kit-check'}), timeout=30) as r: r.read(1); print('there:', u.split('/')[-1] or u)
    except Exception as e: bad = 1; print('NOT THERE:', u, e)
sys.exit(bad)

#!/usr/bin/env python3
# predict.py BOBERT_BF16 BOBERT_QUANT CUT_REPORT.json: the size a cut's quant should have (GB), from Bobert's quant of the
# same type: Bobert's size minus the BF16 bytes the cut took out, scaled by how much that quant shrinks expert tensors.
# (Flash-Next lesson, Nov 23: predict from the real tensors, never from a guess.)
import json, sys, os
import gguf
exp = lambda r: {t.name: int(t.n_bytes) for t in r.tensors if "_exps" in t.name or "ffn_gate_inp" in t.name}
b = exp(gguf.GGUFReader(sys.argv[1])); q = exp(gguf.GGUFReader(sys.argv[2]))
ratio = sum(q[n] for n in b if n in q) / sum(b[n] for n in b if n in q)
rep = json.load(open(sys.argv[3]))
gone = rep["bytes_before"] - rep["bytes_after"]
print(f"{(os.path.getsize(sys.argv[2]) - gone * ratio) / 1e9:.2f}")

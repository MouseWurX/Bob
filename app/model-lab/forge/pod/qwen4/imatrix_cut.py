#!/usr/bin/env python3
"""Cut an imatrix (GGUF form, as llama-imatrix and Unsloth write it) to the same keep list as gguf_cut_experts.py, so a
cut brain is quantized with the importance numbers of the experts it kept (Dec 4 2026, Qwen 4 Riker and Bill).

Expert tensors in an imatrix hold one row per expert (in_sum2 [n_per_row, n_expert], counts [1, n_expert]), so in the
reader's numpy view the expert is axis 0, as in the model file. Everything else is copied as it is. A block the keep
list doesn't cover (the MTP layer) keeps the experts kept most often, the same rule as gguf_cut_experts.py.
  imatrix_cut.py --src imatrix.gguf --keep-file keep.json --dst cut.imatrix.gguf --experts 256
"""
import argparse, os, re, sys
import numpy as np
import gguf
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gguf_cut_experts import load_keep

EXP = re.compile(r"^blk\.(\d+)\.ffn_(gate|up|down|gate_up)_exps\.weight\.(in_sum2|counts|in_sum)$")

ap = argparse.ArgumentParser()
ap.add_argument("--src", required=True); ap.add_argument("--dst", required=True); ap.add_argument("--keep-file", required=True)
ap.add_argument("--experts", type=int, required=True)
a = ap.parse_args()
r = gguf.GGUFReader(a.src)
blocks = [int(m.group(1)) for t in r.tensors if (m := EXP.match(t.name))]
if not blocks: sys.exit(f"{a.src}: no expert entries found (names like blk.N.ffn_up_exps.weight.in_sum2)")
keep, k, filled = load_keep(a.keep_file, max(blocks) + 1, a.experts, max(blocks) + 1)
arch = r.fields["general.architecture"].contents() if "general.architecture" in r.fields else "imatrix"
w = gguf.GGUFWriter(a.dst, arch, endianess=r.endianess)
for f in r.fields.values():
    if f.name == gguf.Keys.General.ARCHITECTURE or f.name.startswith(("GGUF.", "split.")): continue
    vt = f.types[0]; st = f.types[-1] if vt == gguf.GGUFValueType.ARRAY else None; v = f.contents()
    if vt == gguf.GGUFValueType.ARRAY and len(v) == 0: continue
    w.add_key_value(f.name, v, vt, sub_type=st)
cut = 0
for t in r.tensors:
    d = t.data
    m = EXP.match(t.name)
    if m:
        if d.shape[0] != a.experts: sys.exit(f"{t.name}: numpy shape {d.shape}, expected {a.experts} experts on axis 0")
        d = np.ascontiguousarray(d[np.asarray(keep[int(m.group(1))])]); cut += 1
    w.add_tensor(t.name, np.ascontiguousarray(d), raw_dtype=t.tensor_type)
w.write_header_to_file(); w.write_kv_data_to_file(); w.write_tensors_to_file(); w.close()
print(f"imatrix cut: {cut} expert entries to {k} experts" + (f"; blocks {filled} use the most-kept set" if filled else "") + f" -> {a.dst}")

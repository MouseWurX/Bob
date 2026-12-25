#!/usr/bin/env python3
"""hess_imatrix.py HESS_DIR OUT.gguf: llama-quantize's importance matrix for the tensors whose input sums (H_in, x_to_hess.py or hess_hf.py) are
already there. The importance matrix is the diagonal of those sums, so nothing has to be read again (Dec 22: on a brain with 512 experts
llama-imatrix took 27 s a chunk, 14 minutes for 32; the input sums of one layer had read 128 chunks in under 4)."""
import json, os, sys

import gguf, numpy as np, torch


def main():
    d, out = sys.argv[1:3]; info = {}
    if os.path.exists(os.path.join(d, "info.json")): info = json.load(open(os.path.join(d, "info.json")))
    fs = sorted(f for f in os.listdir(d) if f.endswith(".weight.pt"))
    if not fs: sys.exit(f"hess_imatrix: no input sums in {d}")
    w = gguf.GGUFWriter(out, "imatrix"); w.add_type("imatrix"); w.add_array("imatrix.datasets", ["input sums"])
    w.add_uint32("imatrix.chunk_count", int(info.get("chunks") or 1)); w.add_uint32("imatrix.chunk_size", int(info.get("ctx") or 512))
    for f in fs:
        h = torch.load(os.path.join(d, f), map_location="cpu", mmap=True); g = h["H_in"].diagonal(dim1=-2, dim2=-1).float().reshape(-1, h["H_in"].shape[-1]).numpy()
        n = torch.as_tensor(h["n"], dtype=torch.float32).reshape(-1, 1).numpy()
        w.add_tensor(f[:-3] + ".in_sum2", np.ascontiguousarray(g * n)); w.add_tensor(f[:-3] + ".counts", np.ascontiguousarray(n))
    w.write_header_to_file(); w.write_kv_data_to_file(); w.write_tensors_to_file(); w.close(); print(f"hess_imatrix: {len(fs)} tensors -> {out}")


if __name__ == "__main__":
    main()

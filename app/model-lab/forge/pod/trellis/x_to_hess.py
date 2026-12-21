#!/usr/bin/env python3
"""x_dump's expert inputs -> per-expert H_in files that trl_run.py reads with --hess (Dec 21 2026, WickTrim on Mistral 5
Nano, which has no PyTorch brain for hess_hf.py). Built once per group of layers on the card, not once per width.

  x_to_hess.py --x x_dump_dir --out hess_dir [--device cuda:0]

For each <name>.x (records of int32 expert + fp16 row, at most --x-rows rows an expert) it writes <name>.pt
{"H_in": float32 [E, K, K] = X^T X / rows for each expert, "n": the rows the router really sent each expert (x_dump's
"routed", counted past the row cap), "rows": the rows kept}. No H_out: trl_run.py --drift-in prices each code on the
input side only. An expert with no kept rows gets a zero H_in here; trl_run.py gives every expert under --min-rows the
pooled factors. info.json carries chunks and ctx (the tokens read) for trl_run.py."""
import argparse, json, os, sys
import numpy as np
import torch


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--x", required=True); ap.add_argument("--out", required=True); ap.add_argument("--device", default="cuda:0")
    ap.add_argument("--block", type=int, default=65536, help="rows a card step adds at once")
    a = ap.parse_args()
    dev = a.device if torch.cuda.is_available() or not a.device.startswith("cuda") else "cpu"
    info = json.load(open(os.path.join(a.x, "info.json"), encoding="utf-8"))
    os.makedirs(a.out, exist_ok=True)
    for name, t in sorted(info["tensors"].items()):
        K, E = int(t["ne0"]), int(t["experts"])
        rec = np.dtype([("e", "<i4"), ("x", "<f2", (K,))])
        data = np.memmap(os.path.join(a.x, name + ".x"), dtype=rec, mode="r")
        ex = np.asarray(data["e"]); order = np.argsort(ex, kind="stable"); cut = np.searchsorted(ex[order], np.arange(E + 1))
        H = torch.zeros(E, K, K, dtype=torch.float32); rows = [0] * E
        for e in range(E):
            idx = order[cut[e]:cut[e + 1]]
            if not len(idx): continue
            acc = torch.zeros(K, K, dtype=torch.float64, device=dev)
            for i in range(0, len(idx), a.block):
                X = torch.from_numpy(np.asarray(data["x"][np.sort(idx[i:i + a.block])], dtype=np.float32)).to(dev, torch.float64)
                acc += X.T @ X
            rows[e] = len(idx); H[e] = (acc / len(idx)).float().cpu()
        routed = t.get("routed") or rows
        torch.save({"H_in": H, "n": torch.tensor([float(r) for r in routed], dtype=torch.float64), "rows": torch.tensor(rows)},
                   os.path.join(a.out, name + ".pt"))
        print(f"x_to_hess: {name}: {E} experts x {K}, {sum(rows)} rows kept, {sum(routed)} routed, {sum(r == 0 for r in rows)} with none", flush=True)
        del H, data
    json.dump({"chunks": info["chunks"], "ctx": info["ctx"], "from": "x_dump", "max_rows": info.get("max_rows")},
              open(os.path.join(a.out, "info.json"), "w"))


if __name__ == "__main__":
    main()

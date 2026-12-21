#!/usr/bin/env python3
"""WickTrim: the 0-bit drift of every expert (what cutting it costs), in trl_run.py's drift unit, for wick_plan.py.

  wick_cut_cost.py --weights src.gguf --hess hess/ --out cuts.tsv [--match REGEX]

A cut is a 0-bit quant: the expert's weights become zero, so dW = -W and the Kronecker estimate is
1/2 n tr(H_out W H_in W^T) / words read, with the expert's own H_in, H_out and routed rows n from hess_hf.py (the same
formula trl_run.py uses for rounding error). It ignores the router sending the words elsewhere once the expert is gone,
so it overstates the cost; wick_plan.py only uses it to rank experts within a layer and to price whole steps of cuts.
cuts.tsv: tensor, expert, rows, 0-bit drift. 30 Nov 2026 (thread "Design Bob-shaped brains our own way")."""
import argparse, json, os, re, sys

import numpy as np
import torch

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)


def cut_drift(W, Hi, Ho, n, tokens):
    """W [N, K], Hi [K, K], Ho [N, N] (float64 tensors), n routed rows: the drift of replacing W with zero"""
    return 0.5 * float(n) * float(torch.trace(Ho @ W @ Hi @ W.T)) / tokens


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--weights", required=True); ap.add_argument("--hess", required=True); ap.add_argument("--out", required=True)
    ap.add_argument("--match", default=r"_exps\.weight$")
    a = ap.parse_args()
    import gguf
    from trl_run import load_weight
    info = os.path.join(a.hess, "info.json")
    tokens = (lambda d: d["chunks"] * d["ctx"])(json.load(open(info))) if os.path.exists(info) else 1
    names = [t.name for t in gguf.GGUFReader(a.weights).tensors if len(t.shape) == 3 and re.search(a.match, t.name)]
    if not names: raise SystemExit(f"wick_cut_cost: no expert tensors match {a.match!r}")
    kf = open(a.out.rsplit(".tsv", 1)[0] + ".kinds.tsv" + ".part", "w"); kinds_seen = [None]
    # Dec 21 (owner: HOPE + REAP later, "start counting now"): each layer's HOPE statistics (hess_hf.py "hope"), once a
    # layer, into <out>.hope.npz with keys layer_<n>.<stat>, HOPE's own names (its calibrate.py h5 layout)
    hope = {}
    with open(a.out + ".part", "w") as f:
        f.write("# tensor\texpert\trows\tzero_bit_drift\n")
        for name in names:
            p = os.path.join(a.hess, name + ".pt")
            if not os.path.exists(p): raise SystemExit(f"wick_cut_cost: {name}: no {p} (hess_hf.py)")
            h = torch.load(p)
            if h.get("H_out") is None: raise SystemExit(f"wick_cut_cost: {name}: no H_out (hess_hf.py ran with --no-out)")
            lay = name.split(".")[1]
            if h.get("hope") is not None and f"layer_{lay}.total_tokens" not in hope:
                for k, v in h["hope"].items(): hope[f"layer_{lay}.{k}"] = v.double().numpy() if torch.is_tensor(v) else np.float64(v)
            dev = "cuda" if torch.cuda.is_available() else "cpu"  # Dec 21: a 35B group's thousands of experts on the card
            W = load_weight(a.weights, name).double().to(dev)
            for e in range(W.shape[0]):
                d = cut_drift(W[e], h["H_in"][e].double().to(dev), h["H_out"][e].double().to(dev), h["n"][e], tokens)
                f.write(f"{name}\t{e}\t{float(h['n'][e]):.0f}\t{d:.6g}\n")
                if "kind_cost" in h:  # Dec 21: each expert's cost share by job type (hess_hf.py)
                    if kinds_seen[0] is None: kinds_seen[0] = h["kind_names"]; kf.write("# tensor\texpert\t" + "\t".join(h["kind_names"]) + "\n")
                    kc = h["kind_cost"][e].double(); tot = float(kc.sum()) or 1.0
                    kf.write(f"{name}\t{e}\t" + "\t".join(f"{float(x) / tot:.5g}" for x in kc) + "\n")
            print(f"wick_cut_cost: {name}: {W.shape[0]} experts", flush=True)
    if hope:
        hp = a.out.rsplit(".tsv", 1)[0] + ".hope.npz"; np.savez_compressed(hp + ".part.npz", **hope); os.replace(hp + ".part.npz", hp)
    kf.close(); kp = a.out.rsplit(".tsv", 1)[0] + ".kinds.tsv"
    if kinds_seen[0] is not None: os.replace(kp + ".part", kp)
    else: os.remove(kp + ".part")
    os.replace(a.out + ".part", a.out)


if __name__ == "__main__":
    main()

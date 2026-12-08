#!/usr/bin/env python3
"""Check dials_cache.py's manifest, stock pieces and index on a tiny made-up model, with a stand-in llama-quantize
that writes Q8_0. Needs numpy and gguf-py (give a llama.cpp tree's gguf-py as the first argument, or install gguf).

  python run_dials_cache_test.py [path/to/gguf-py]

Checks: every part is in the manifest (routers and norms are not), each stock piece is byte for byte the tensor in the
quantized file, an expert tensor gives one piece an expert and they join back to the whole, the index lists every
piece with the right size and sha256, and a second run skips the work."""
import hashlib, json, os, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
PROG = os.path.join(HERE, "..", "dials_cache.py")
if len(sys.argv) > 1: sys.path.insert(0, sys.argv[1])
import numpy as np, gguf  # noqa: E402
from gguf.quants import quantize  # noqa: E402

FAKE_QUANT = r'''
import sys
sys.path[:0] = [p for p in sys.argv[1].split(":") if p]
import numpy as np, gguf
from gguf.quants import quantize
src, dst, ty = sys.argv[-3:]
assert ty == "Q8_0", ty
r = gguf.GGUFReader(src); w = gguf.GGUFWriter(dst, "llama")
for t in r.tensors:
    a = np.array(t.data, dtype=np.float32).reshape([int(x) for x in reversed(t.shape)])
    if t.name.endswith(".weight") and len(t.shape) >= 2 and "ffn_gate_inp" not in t.name:
        w.add_tensor(t.name, quantize(a, gguf.GGMLQuantizationType.Q8_0), raw_dtype=gguf.GGMLQuantizationType.Q8_0)
    else:
        w.add_tensor(t.name, a)
w.write_header_to_file(); w.write_kv_data_to_file(); w.write_tensors_to_file(); w.close()
'''


def sha(p): return hashlib.sha256(open(p, "rb").read()).hexdigest()


def main():
    rng = np.random.default_rng(3); fails = []
    def check(ok, what):
        print(("PASS " if ok else "FAIL ") + what); (None if ok else fails.append(what))
    with tempfile.TemporaryDirectory() as d:
        model = os.path.join(d, "tiny.gguf")
        w = gguf.GGUFWriter(model, "llama")
        ts = {"token_embd.weight": (64, 32), "output.weight": (64, 32),
              "blk.0.attn_q.weight": (32, 32), "blk.0.ffn_down.weight": (32, 64), "blk.0.attn_norm.weight": (32,),
              "blk.1.ffn_gate_inp.weight": (4, 32), "blk.1.ffn_down_exps.weight": (4, 32, 64)}
        for n, s in ts.items(): w.add_tensor(n, rng.standard_normal(s).astype(np.float32))
        w.write_header_to_file(); w.write_kv_data_to_file(); w.write_tensors_to_file(); w.close()
        fq = os.path.join(d, "fake_quantize.py"); open(fq, "w").write(FAKE_QUANT)
        gp = ":".join(p for p in sys.path if os.path.isdir(os.path.join(p, "gguf")))
        qcmd = os.path.join(d, "llama-quantize")
        open(qcmd, "w").write(f"#!/bin/sh\nexec {sys.executable} {fq} '{gp}' \"$@\"\n"); os.chmod(qcmd, 0o755)
        cache, work, rep = os.path.join(d, "cache"), os.path.join(d, "work"), os.path.join(d, "r.json")
        env = dict(os.environ, PYTHONPATH=gp)
        cmd = [sys.executable, PROG, "--model", model, "--quantize", qcmd, "--methods", "stock", "--widths", "Q8_0",
               "--cache", cache, "--work", work, "--report", rep, "--keep-quants", "true"]
        r = subprocess.run(cmd, capture_output=True, text=True, env=env)
        check(r.returncode == 0, "runs (exit 0)" + ("" if r.returncode == 0 else ": " + r.stderr[-800:]))
        if r.returncode: sys.exit(1)
        root = os.path.join(cache, sha(model)[:16])
        man = json.load(open(os.path.join(root, "manifest.json")))
        names = sorted(p["name"] for p in man["parts"])
        check(names == sorted(["token_embd.weight", "output.weight", "blk.0.attn_q.weight", "blk.0.ffn_down.weight",
                               "blk.1.ffn_down_exps.weight"]), f"manifest parts (no router, no norm): {names}")
        kinds = {p["name"]: p["kind"] for p in man["parts"]}
        check(kinds["blk.1.ffn_down_exps.weight"] == "experts" and kinds["token_embd.weight"] == "token"
              and kinds["blk.0.attn_q.weight"] == "attn", "part kinds")
        q = gguf.GGUFReader(os.path.join(work, "stock-Q8_0.gguf")); tf = {t.name: bytes(t.data.tobytes()) for t in q.tensors}
        sd = os.path.join(root, "pieces", "stock", "Q8_0")
        same = all(open(os.path.join(sd, n + ".bin"), "rb").read() == tf[n] for n in names if "exps" not in n)
        check(same, "each dense piece is byte for byte the quantized tensor")
        ex = [open(os.path.join(sd, f"blk.1.ffn_down_exps.weight.{e}.bin"), "rb").read() for e in range(4)]
        check(b"".join(ex) == tf["blk.1.ffn_down_exps.weight"] and len(set(map(len, ex))) == 1,
              "4 expert pieces of equal size join back to the whole expert tensor")
        idx = json.load(open(os.path.join(root, "pieces.json")))["pieces"]
        check(len(idx) == 8, f"index lists 8 pieces (4 dense + 4 experts): {len(idx)}")
        check(all(p["sha256"] == sha(os.path.join(root, p["path"])) and p["bytes"] == os.path.getsize(os.path.join(root, p["path"]))
                  and p["ggml_type"] == "Q8_0" for p in idx), "index sizes, sha256 and types match the files")
        t1 = os.path.getmtime(os.path.join(sd, "blk.0.attn_q.weight.bin"))
        r2 = subprocess.run(cmd, capture_output=True, text=True, env=env)
        check(r2.returncode == 0 and "llama-quantize" not in r2.stderr and os.path.getmtime(os.path.join(sd, "blk.0.attn_q.weight.bin")) == t1,
              "a second run skips the work")
        rp = json.load(open(rep)); check(rp["pieces"] == 8 and rp["table"]["rows"] == [["stock", "Q8_0", "8"]], "report")
    print(f"{'all passed' if not fails else str(len(fails)) + ' failed'}")
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()

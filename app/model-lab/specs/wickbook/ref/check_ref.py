"""Checks wb_ref.c against the numpy reference (../../squeeze/wb_format.py) and ../test/golden.json on every part of
../test/tiny-wb.gguf.   python check_ref.py   (needs a C compiler, numpy, gguf)"""
import ctypes, json, os, subprocess, sys, tempfile
from pathlib import Path
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent.parent / "squeeze"))
import wb_format as F  # noqa: E402

so = Path(tempfile.mkdtemp()) / "wb_ref.so"
subprocess.run(["cc", "-O2", "-shared", "-fPIC", "-o", str(so), str(HERE / "wb_ref.c"), "-lm"], check=True)
L = ctypes.CDLL(str(so))
P = lambda a: a.ctypes.data_as(ctypes.c_void_p)  # noqa: E731
L.wb_matvec.argtypes = [ctypes.c_int64, ctypes.c_int64] + [ctypes.c_void_p] * 10
L.wb_dequant.argtypes = [ctypes.c_int64, ctypes.c_int64] + [ctypes.c_void_p] * 8

def arrays(p):
    return [np.ascontiguousarray(np.asarray(p[k]).view(t)) for k, t in
            (("idx", np.uint8), ("book", np.int8), ("book_scale", np.float32), ("row_scale", np.uint16),
             ("sign", np.int8), ("books", np.uint32), ("desc", np.uint32))]

_, parts = F.read_parts(str(HERE.parent / "test" / "tiny-wb.gguf"))
worst = 0.0
for stem, (N, K, p) in sorted(parts.items()):
    a = arrays(p); x = np.random.default_rng(7).standard_normal(K)
    y = np.zeros(N, np.float32); tmp = np.zeros(K, np.float32); xf = x.astype(np.float32)
    L.wb_matvec(N, K, *map(P, a), P(xf), P(y), P(tmp))
    W = np.zeros((N, K), np.float32); L.wb_dequant(N, K, *map(P, a), P(W))
    ref = F.matvec_part(N, K, p, x); Wref = F.dequant_part(N, K, p)
    e = max(np.abs(y - ref).max() / (np.abs(ref).max() + 1e-12), np.abs(W - Wref).max() / (np.abs(Wref).max() + 1e-12))
    worst = max(worst, e)
    if stem == "blk.0.ffn_gate":
        g = json.loads((HERE.parent / "test" / "golden.json").read_text())
        assert np.allclose(y[:8], g["y_first8"], rtol=1e-4, atol=1e-4), (y[:8], g["y_first8"])
        assert np.allclose(y[128:136], g["y_rows_128_to_135"], rtol=1e-4, atol=1e-4)
        assert np.allclose(W[0, :8], g["W_row0_first8"], atol=1e-5) and np.allclose(W[200, :8], g["W_row200_first8"], atol=1e-5)
print(f"wb_ref.c: {len(parts)} parts, worst relative error vs numpy {worst:.2e}, golden.json matches")
sys.exit(0 if worst < 1e-5 else 1)

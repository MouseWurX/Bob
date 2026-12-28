"""Read and change a LoRA file (GGUF): turn one expert's piece up or down, push an expert to be chosen less, join a fix to its parent.
Only numpy and gguf are needed. The file that is read is never written to."""
import os
import gc
import re
import shutil

import gguf
import numpy as np

EXPERT = re.compile(r"blk\.(\d+)\.ffn_\w*exps\.weight\.lora_([ab])$")


def _get(t):
    k = t.tensor_type.name
    if k in ("F32", "F16"):
        return np.array(t.data, dtype=np.float32)
    if k == "BF16":
        d = np.array(t.data)
        d = d.view(np.uint16) if d.dtype == np.uint8 else d
        return (d.astype(np.uint32) << 16).view(np.float32)
    raise SystemExit(f"{t.name}: a LoRA in {k} can't be changed here (F32, F16 or BF16 only)")


def _put(t, x):
    k = t.tensor_type.name
    if k == "BF16":
        y = (np.ascontiguousarray(x, np.float32).view(np.uint32) + 0x8000 >> 16).astype(np.uint16)
        t.data[...] = y.view(np.uint8).reshape(t.data.shape) if t.data.dtype == np.uint8 else y
    else:
        t.data[...] = x.astype(t.data.dtype)


def units(path):
    """What can be turned: ('expert', layer, expert) for every expert that has a piece, ('part', name) for every other piece."""
    out = []
    seen = set()
    for t in gguf.GGUFReader(path, "r").tensors:
        if not t.name.endswith(".lora_b"):
            continue
        m = EXPERT.match(t.name)
        if m and len(t.shape) == 3 and t.shape[2] > 1:
            x = np.abs(_get(t)).reshape(int(t.shape[2]), -1).max(1)   # a piece that is all zeros can't be the fault
            for e in np.flatnonzero(x):
                u = ("expert", int(m[1]), int(e))
                if u not in seen:
                    seen.add(u)
                    out.append(u)
        else:
            out.append(("part", t.name[:-7]))
    return sorted(out, key=str)


def scale(src, dst, change):
    """dst = src with some pieces turned: change = {unit: factor}. 0 = that piece off, 1 = as it was."""
    ex = {}
    parts = {}
    for u, f in change.items():
        if u[0] == "expert":
            ex.setdefault(u[1], {})[u[2]] = f
        else:
            parts[u[1]] = f
    shutil.copyfile(src, dst + ".part")
    r = gguf.GGUFReader(dst + ".part", "r+")
    done = set()
    for t in r.tensors:
        if not t.name.endswith(".lora_b"):
            continue
        m = EXPERT.match(t.name)
        if m and len(t.shape) == 3 and int(m[1]) in ex:
            x = _get(t)
            for e, f in ex[int(m[1])].items():
                x[e] *= f
                done.add(("expert", int(m[1]), e))
            _put(t, x)
        elif t.name[:-7] in parts:
            _put(t, _get(t) * parts[t.name[:-7]])
            done.add(("part", t.name[:-7]))
    r.data.flush()
    t = x = None
    del r
    gc.collect()   # Windows can't rename a file that is still open
    if done != set(change):
        os.remove(dst + ".part")
        raise SystemExit(f"these pieces are not in the LoRA: {sorted(set(change) - done, key=str)[:5]}")
    os.replace(dst + ".part", dst)


def read(path):
    """{tensor of the model: (A, B)} with the file's own strength (alpha / rank) already in B, and the architecture."""
    r = gguf.GGUFReader(path, "r")
    f = r.fields
    alpha = float(f["adapter.lora.alpha"].contents()) if "adapter.lora.alpha" in f else 0.0
    T = {t.name: _get(t) for t in r.tensors}
    out = {}
    for n in T:
        if n.endswith(".lora_a"):
            a, b = T[n], T[n[:-1] + "b"]
            out[n[:-7]] = (a, b * (alpha / b.shape[-1] if alpha else 1.0))
    return out, f["general.architecture"].contents()


def write(path, pieces, arch):
    w = gguf.GGUFWriter(path + ".part", arch)
    w.add_string("general.type", "adapter")
    w.add_string("adapter.type", "lora")
    w.add_float32("adapter.lora.alpha", 0.0)
    for n, (a, b) in sorted(pieces.items()):
        w.add_tensor(n + ".lora_a", np.ascontiguousarray(a, np.float32))
        w.add_tensor(n + ".lora_b", np.ascontiguousarray(b, np.float32))
    w.write_header_to_file()
    w.write_kv_data_to_file()
    w.write_tensors_to_file()
    w.close()
    os.replace(path + ".part", path)


def fold(a, b, rank):
    """The same change in a smaller rank: the closest one there is. a: (rank, in), b: (out, rank). Returns a, b and the share of the change that is lost."""
    qa, ra = np.linalg.qr(a.T.astype(np.float64))
    qb, rb = np.linalg.qr(b.astype(np.float64))
    u, s, v = np.linalg.svd(rb @ ra.T, full_matrices=False)
    k = min(rank, len(s))
    x, y = np.zeros((rank, a.shape[1]), np.float32), np.zeros((b.shape[0], rank), np.float32)
    h = np.sqrt(s[:k])
    x[:k], y[:, :k] = (v[:k] * h[:, None]) @ qa.T, qb @ (u[:, :k] * h)
    return x, y, float(np.sqrt((s[k:] ** 2).sum() / max((s ** 2).sum(), 1e-30)))


def join(parent, fix, dst, router=16):
    """One LoRA that does what parent and fix do together, so LoRAs never have to be stacked. It does not grow round after round: a piece's rank stays at
    the parent's biggest (a router's may reach `router`). Experts the fix doesn't touch stay exactly as they were. Returns the biggest share lost in any piece."""
    P, arch = read(parent)
    X, _ = read(fix)
    most = max((b.shape[-1] for _, b in P.values()), default=0)
    lost = 0.0
    for n, (a, b) in X.items():
        if n not in P:
            P[n] = (a, b)
            continue
        pa, pb = P[n]
        r = pa.shape[-2]
        a, b = np.concatenate([pa, a], -2), np.concatenate([pb, b], -1)
        cap = max(most, router if "exps" not in n else 0)
        if a.shape[-2] > cap:
            one = a.ndim == 2
            a, b = (a[None], b[None]) if one else (a, b)
            na, nb = np.zeros((len(a), cap, a.shape[-1]), np.float32), np.zeros((len(b), b.shape[1], cap), np.float32)
            for e in range(len(a)):
                if r <= cap and not (b[e][:, r:].any() and a[e][r:].any()):
                    na[e, :r], nb[e, :, :r] = a[e][:r], b[e][:, :r]
                else:
                    na[e], nb[e], x = fold(a[e], b[e], cap)
                    lost = max(lost, x)
            a, b = (na[0], nb[0]) if one else (na, nb)
        P[n] = (a, b)
    write(dst, P, arch)
    return lost


def choose_less(dst, router, mean, spread, experts, layer, amount, arch, n_expert):
    """A rank 1 change per expert on the router that lowers its score by `amount` spreads for the average word.
    Halving the router row is wrong: a score can be below zero, and then the expert is chosen MORE."""
    a = np.stack([-amount * spread * mean / float(mean @ mean) for _ in experts])
    b = np.zeros((n_expert, len(experts)), np.float32)
    b[list(experts), range(len(experts))] = 1
    write(dst, {router.format(layer): (a.astype(np.float32), b)}, arch)

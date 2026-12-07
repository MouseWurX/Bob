#!/usr/bin/env python3
"""WickBook's packed file format, version 1: pack, reference dequant, reference product, GGUF write and read.
numpy and gguf-py only (no torch), so Lamplight can use it as the reference. The format is in ../wickbook/FORMAT.md.

  wb_format.py dequant  --wb file.wb.gguf --out twin.gguf [--type f32|bf16]   (the twin: every coded part decoded, the
                                                                                rest copied; what a kernel must match)
  wb_format.py check    --wb file.wb.gguf                                      (packs, sizes and the product vs dequant)
7 Dec 2026 (thread "Get WickBook running"). GPL-3.0-or-later, like Bob."""
import argparse, math, os, sys

import numpy as np

VERSION = 1
TILE = 128          # rows a tile; every row of a tile uses the same book
HB = 128            # Hadamard block along the input (K must be a multiple of it)
SUFFIX = (".wb_idx", ".wb_book", ".wb_book_scale", ".wb_row_scale", ".wb_sign")


# ---------------------------------------------------------------- bits

def pack_bits(vals, bits):
    """unsigned ints < 2^bits -> bytes, little-endian bit stream: value i holds bits [i*bits, (i+1)*bits)"""
    v = np.asarray(vals, dtype=np.uint64).reshape(-1)
    pos = np.arange(v.size, dtype=np.uint64) * np.uint64(bits)
    nbits = int(v.size) * bits
    out = np.zeros((nbits + 7) // 8 + 8, dtype=np.uint8)
    for k in range(bits):  # bit k of every value
        b = ((v >> np.uint64(k)) & np.uint64(1)).astype(np.uint8)
        p = pos + np.uint64(k)
        np.bitwise_or.at(out, (p >> np.uint64(3)).astype(np.int64), (b << (p & np.uint64(7)).astype(np.uint8)).astype(np.uint8))
    return out[:(nbits + 7) // 8]


def unpack_bits(buf, bits, count):
    """the inverse of pack_bits: `count` values of `bits` bits from the start of buf"""
    buf = np.concatenate([np.asarray(buf, dtype=np.uint8), np.zeros(8, np.uint8)])
    pos = np.arange(count, dtype=np.int64) * bits
    out = np.zeros(count, dtype=np.uint32)
    for k in range(bits):
        p = pos + k
        out |= ((buf[p >> 3] >> (p & 7).astype(np.uint8)) & 1).astype(np.uint32) << np.uint32(k)
    return out


# ---------------------------------------------------------------- rotation

def fwht_blocks(x, block=HB):
    """x [..., K]: each block of `block` entries along the last axis times the normalized Sylvester Hadamard
    H[i, j] = (-1)^popcount(i & j) / sqrt(block). H is symmetric and its own inverse."""
    x = np.array(x, dtype=np.float64, copy=True)
    sh = x.shape; K = sh[-1]
    if K % block: raise ValueError(f"K={K} is not a multiple of {block}")
    y = x.reshape(-1, K // block, block)
    h = 1
    while h < block:
        y = y.reshape(y.shape[0], y.shape[1], block // (2 * h), 2, h)
        a, b = y[:, :, :, 0, :].copy(), y[:, :, :, 1, :].copy()
        y[:, :, :, 0, :], y[:, :, :, 1, :] = a + b, a - b
        y = y.reshape(-1, K // block, block); h *= 2
    return (y / math.sqrt(block)).reshape(sh)


# ---------------------------------------------------------------- one part

def pack_part(N, K, tiles, codes):
    """tiles: the code name of each 128-row tile ("d4b8"...). codes: name -> {dim, bits, book int8 [E, dim],
    book_scale, idx [N, K/dim] (every row coded at that width), row_scale fp16 [N], sign int8 [K]}.
    Returns the five arrays and the two key arrays of FORMAT.md."""
    if K % HB: raise ValueError(f"K={K} is not a multiple of {HB}")
    used = sorted(set(tiles), key=lambda n: (codes[n]["dim"], codes[n]["bits"]))
    books, entry_off, table, scales = [], 0, [], []
    for n in used:
        c = codes[n]; bk = np.asarray(c["book"], dtype=np.int8).reshape(-1)
        if bk.size != (1 << c["bits"]) * c["dim"]: raise ValueError(f"{n}: book has {bk.size} values")
        table += [c["dim"], c["bits"], entry_off]; books.append(bk); entry_off += bk.size; scales.append(c["book_scale"])
    bi = {n: i for i, n in enumerate(used)}
    blob, desc, off = [], [], 0
    for t, n in enumerate(tiles):
        c = codes[n]; r0, r1 = t * TILE, min(N, (t + 1) * TILE)
        ids = np.asarray(c["idx"])[r0:r1].reshape(-1)
        if ids.max(initial=0) >= (1 << c["bits"]): raise ValueError(f"{n}: index out of range")
        b = pack_bits(ids, c["bits"])
        if b.size != (r1 - r0) * (K // c["dim"]) * c["bits"] // 8: raise ValueError("tile bytes")
        desc += [bi[n], off]; blob.append(b); off += b.size
    first = next(iter(codes.values()))
    return {
        "idx": np.concatenate(blob).astype(np.int8 if False else np.uint8),
        "book": np.concatenate(books).astype(np.int8),
        "book_scale": np.asarray(scales, np.float32),
        "row_scale": np.asarray(first["row_scale"], np.float16).reshape(N),
        "sign": np.asarray(first["sign"], np.int8).reshape(K),
        "books": np.asarray(table, np.uint32), "desc": np.asarray(desc, np.uint32),
    }


def dequant_part(N, K, p):
    """the reference dequant: the part's weight W [N, K] (float32), from its packed arrays (FORMAT.md, "Decode")"""
    books = p["books"].reshape(-1, 3); desc = p["desc"].reshape(-1, 2)
    idx = np.asarray(p["idx"]).view(np.uint8); bk = np.asarray(p["book"]).view(np.int8)
    rs = np.asarray(p["row_scale"]).astype(np.float32); sign = np.asarray(p["sign"]).view(np.int8).astype(np.float32)
    Wr = np.zeros((N, K), np.float32)
    for t, (b, off) in enumerate(desc):
        dim, bits, eo = (int(x) for x in books[b]); r0, r1 = t * TILE, min(N, (t + 1) * TILE)
        n = (r1 - r0) * (K // dim)
        ids = unpack_bits(idx[off:off + n * bits // 8], bits, n)
        ent = bk[eo:eo + (1 << bits) * dim].reshape(-1, dim).astype(np.float32)
        Wr[r0:r1] = (ent[ids].reshape(r1 - r0, K) * np.float32(p["book_scale"][b])) * rs[r0:r1, None]
    return (fwht_blocks(Wr) * sign[None, :]).astype(np.float32)  # W = Wr @ H @ diag(sign)


def matvec_part(N, K, p, x):
    """the product the kernel computes, y = W x, the way it should: x' = H (sign * x), then each row's codes . x'"""
    books = p["books"].reshape(-1, 3); desc = p["desc"].reshape(-1, 2)
    idx = np.asarray(p["idx"]).view(np.uint8); bk = np.asarray(p["book"]).view(np.int8)
    rs = np.asarray(p["row_scale"]).astype(np.float64); sign = np.asarray(p["sign"]).view(np.int8).astype(np.float64)
    xr = fwht_blocks(np.asarray(x, np.float64) * sign)
    y = np.zeros(N)
    for t, (b, off) in enumerate(desc):
        dim, bits, eo = (int(v) for v in books[b]); r0, r1 = t * TILE, min(N, (t + 1) * TILE)
        n = (r1 - r0) * (K // dim)
        ids = unpack_bits(idx[off:off + n * bits // 8], bits, n)
        ent = bk[eo:eo + (1 << bits) * dim].reshape(-1, dim).astype(np.float64)
        Q = ent[ids].reshape(r1 - r0, K)  # whole numbers -127..127
        y[r0:r1] = (Q @ xr) * float(p["book_scale"][b]) * rs[r0:r1]
    return y


def part_bytes(p):
    return sum(np.asarray(p[k]).nbytes for k in ("idx", "book", "book_scale", "row_scale", "sign"))


# ---------------------------------------------------------------- GGUF

def write_gguf(base, parts, out):
    """copy of `base` (a GGUF) where every part in `parts` (gguf name of its .weight -> pack_part's dict) is replaced
    by its five WickBook tensors and its two key arrays, plus wickbook.version. Other tensors are copied as they are."""
    import gguf
    r = gguf.GGUFReader(base)
    arch = r.fields[gguf.Keys.General.ARCHITECTURE].contents()
    w = gguf.GGUFWriter(out, arch=arch, endianess=r.endianess)
    for f in r.fields.values():
        if f.name == gguf.Keys.General.ARCHITECTURE or f.name.startswith("GGUF.") or f.name.startswith("wickbook."): continue
        vt = f.types[0]; st = f.types[-1] if vt == gguf.GGUFValueType.ARRAY else None
        if vt == gguf.GGUFValueType.ARRAY and len(f.data) == 0: continue
        w.add_key_value(f.name, f.contents(), vt, sub_type=st)
    w.add_uint32("wickbook.version", VERSION)
    data = []
    for t in r.tensors:
        p = parts.get(t.name)
        if p is None:
            w.add_tensor_info(t.name, t.data.shape, t.data.dtype, t.data.nbytes, t.tensor_type); data.append(t.data); continue
        stem = t.name[:-len(".weight")]
        ne = [int(x) for x in t.shape]  # [K, N]
        w.add_array(f"wickbook.shape.{stem}", [ne[0], ne[1]])
        w.add_array(f"wickbook.books.{stem}", [int(v) for v in p["books"]])
        w.add_array(f"wickbook.desc.{stem}", [int(v) for v in p["desc"]])
        for suf, arr in ((".wb_idx", p["idx"].view(np.int8)), (".wb_book", p["book"]), (".wb_book_scale", p["book_scale"]),
                         (".wb_row_scale", p["row_scale"]), (".wb_sign", p["sign"])):
            arr = np.ascontiguousarray(arr)
            w.add_tensor_info(stem + suf, arr.shape, arr.dtype, arr.nbytes); data.append(arr)
    w.write_header_to_file(); w.write_kv_data_to_file(); w.write_ti_data_to_file()
    for d in data: w.write_tensor_data(d, tensor_endianess=r.endianess)
    w.close()


def read_parts(path):
    """the WickBook parts of a file: stem -> (N, K, arrays)"""
    import gguf
    r = gguf.GGUFReader(path)
    if "wickbook.version" not in r.fields: raise SystemExit(f"{path}: no wickbook.version (not a WickBook file)")
    T = {t.name: t for t in r.tensors}; out = {}
    for name, f in r.fields.items():
        if not name.startswith("wickbook.shape."): continue
        stem = name[len("wickbook.shape."):]
        K, N = (int(x) for x in f.contents())
        p = {"books": np.asarray(r.fields[f"wickbook.books.{stem}"].contents(), np.uint32),
             "desc": np.asarray(r.fields[f"wickbook.desc.{stem}"].contents(), np.uint32)}
        for suf in SUFFIX: p[suf[4:]] = np.asarray(T[stem + suf].data)
        p["idx"] = p["idx"].view(np.uint8)
        out[stem] = (N, K, p)
    return r, out


def write_twin(path, out, kind="f32"):
    """the twin: every WickBook part decoded to F32 (or BF16) as <stem>.weight, every other tensor copied. Runs on any
    llama.cpp; a WickBook kernel must give its answers."""
    import gguf
    r, parts = read_parts(path)
    arch = r.fields[gguf.Keys.General.ARCHITECTURE].contents()
    w = gguf.GGUFWriter(out, arch=arch, endianess=r.endianess)
    for f in r.fields.values():
        if f.name == gguf.Keys.General.ARCHITECTURE or f.name.startswith("GGUF.") or f.name.startswith("wickbook."): continue
        vt = f.types[0]; st = f.types[-1] if vt == gguf.GGUFValueType.ARRAY else None
        if vt == gguf.GGUFValueType.ARRAY and len(f.data) == 0: continue
        w.add_key_value(f.name, f.contents(), vt, sub_type=st)
    data = []
    for t in r.tensors:
        stem = next((t.name[:-len(s)] for s in SUFFIX if t.name.endswith(s)), None)
        if stem is None:
            w.add_tensor_info(t.name, t.data.shape, t.data.dtype, t.data.nbytes, t.tensor_type); data.append(t.data); continue
        if not t.name.endswith(".wb_idx"): continue
        N, K, p = parts[stem]
        W = dequant_part(N, K, p)
        if kind == "bf16":
            u = W.view(np.uint32); W = ((u + 0x7FFF + ((u >> 16) & 1)) >> 16).astype(np.uint16)
            w.add_tensor_info(stem + ".weight", (N, K), np.dtype(np.uint16), W.nbytes, gguf.GGMLQuantizationType.BF16)
        else:
            w.add_tensor_info(stem + ".weight", (N, K), np.dtype(np.float32), W.nbytes, gguf.GGMLQuantizationType.F32)
        data.append(W)
    w.write_header_to_file(); w.write_kv_data_to_file(); w.write_ti_data_to_file()
    for d in data: w.write_tensor_data(d, tensor_endianess=r.endianess)
    w.close()


def main():
    ap = argparse.ArgumentParser(); sub = ap.add_subparsers(dest="cmd", required=True)
    d = sub.add_parser("dequant"); d.add_argument("--wb", required=True); d.add_argument("--out", required=True); d.add_argument("--type", default="f32", choices=["f32", "bf16"])
    c = sub.add_parser("check"); c.add_argument("--wb", required=True)
    a = ap.parse_args()
    if a.cmd == "dequant":
        write_twin(a.wb, a.out, a.type); print("wb_format: wrote", a.out)
    else:
        _, parts = read_parts(a.wb); rng = np.random.default_rng(0); worst = 0.0; nb = nw = 0
        for stem, (N, K, p) in sorted(parts.items()):
            W = dequant_part(N, K, p).astype(np.float64); x = rng.standard_normal(K)
            y0 = W @ x; y1 = matvec_part(N, K, p, x)
            err = float(np.abs(y0 - y1).max() / max(np.abs(y0).max(), 1e-30)); worst = max(worst, err)
            nb += part_bytes(p); nw += N * K
            print(f"{stem}: {N} x {K}, {part_bytes(p) * 8 / (N * K):.3f} bits a weight, product vs dequant {err:.2e}")
        print(f"wb_format: {len(parts)} parts, {nb * 8 / max(nw, 1):.4f} bits a weight, worst product error {worst:.2e}")
        if worst > 1e-5: sys.exit("wb_format: the product does not match the dequant")


if __name__ == "__main__":
    main()

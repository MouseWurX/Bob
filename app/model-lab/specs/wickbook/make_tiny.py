#!/usr/bin/env python3
"""Makes WickBook's tiny test files for Lamplight (FORMAT.md, "Test files"):
  tiny-f32.gguf      a 2-layer llama-architecture model with random weights and the llama SPM vocabulary (from a
                     llama.cpp tree's models/ggml-vocab-llama-spm.gguf), every linear F32, word table Q8_0 (tied output)
  tiny-wb.gguf       the same model with every linear (attn q/k/v/output, ffn gate/up/down) WickBook-coded; each part
                     uses three widths across its 128-row tiles where it has three tiles (d4b6, d4b8, d2b7)
  tiny-wb-twin.gguf  tiny-wb.gguf with every coded part decoded to F32 (wb_format.py dequant): the reference
  golden.json        for one part: its packed arrays' sizes, a fixed input x and y = W x from the reference

  make_tiny.py --vocab <llama.cpp>/models/ggml-vocab-llama-spm.gguf --out DIR
Needs numpy, torch and gguf-py. Deterministic for a given torch and numpy (seeds fixed); the committed files are the
reference, so a kernel test only needs tiny-wb.gguf and the expected outputs in expected.txt.
7 Dec 2026 (thread "Get WickBook running"). GPL-3.0-or-later."""
import argparse, json, os, sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, "..", "squeeze"))
import wb_format as F  # noqa: E402

E, FF, L, NH, NKV, CTX = 128, 384, 2, 4, 2, 256


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--vocab", required=True); ap.add_argument("--out", required=True)
    a = ap.parse_args()
    import torch, gguf
    import wickbook_quant as B
    torch.manual_seed(0); rng = np.random.default_rng(0)
    os.makedirs(a.out, exist_ok=True)
    rv = gguf.GGUFReader(a.vocab)
    V = len(rv.fields["tokenizer.ggml.tokens"].data)
    hd = E // NH
    w = {"token_embd.weight": rng.standard_normal((V, E)).astype(np.float32),
         "output_norm.weight": np.ones(E, np.float32)}
    shapes = {"attn_q": (E, E), "attn_k": (NKV * hd, E), "attn_v": (NKV * hd, E), "attn_output": (E, E),
              "ffn_gate": (FF, E), "ffn_up": (FF, E), "ffn_down": (E, FF)}
    for l in range(L):
        w[f"blk.{l}.attn_norm.weight"] = np.ones(E, np.float32); w[f"blk.{l}.ffn_norm.weight"] = np.ones(E, np.float32)
        for k, (N, K) in shapes.items(): w[f"blk.{l}.{k}.weight"] = (rng.standard_normal((N, K)) * 2.5 / np.sqrt(K)).astype(np.float32)

    def model(path, tensors):
        g = gguf.GGUFWriter(path, arch="llama")
        g.add_name("wickbook-tiny"); g.add_block_count(L); g.add_context_length(CTX); g.add_embedding_length(E)
        g.add_feed_forward_length(FF); g.add_head_count(NH); g.add_head_count_kv(NKV); g.add_layer_norm_rms_eps(1e-5)
        g.add_rope_dimension_count(hd); g.add_vocab_size(V); g.add_file_type(0)
        for f in rv.fields.values():
            if not f.name.startswith("tokenizer."): continue
            vt = f.types[0]; st = f.types[-1] if vt == gguf.GGUFValueType.ARRAY else None
            g.add_key_value(f.name, f.contents(), vt, sub_type=st)
        for n, t in tensors.items():
            if n == "token_embd.weight":
                q = gguf.quants.quantize(t, gguf.GGMLQuantizationType.Q8_0)
                g.add_tensor(n, q, raw_shape=q.shape, raw_dtype=gguf.GGMLQuantizationType.Q8_0)
            else: g.add_tensor(n, t)
        g.write_header_to_file(); g.write_kv_data_to_file(); g.write_tensors_to_file(); g.close()

    f32 = os.path.join(a.out, "tiny-f32.gguf"); model(f32, w)
    cycle = ["d4b6", "d4b8", "d2b7"]; packed = {}; gold = None
    for n, W in w.items():
        if W.ndim != 2 or n == "token_embd.weight": continue
        N, K = W.shape; Wt = torch.from_numpy(W); H = torch.eye(K)
        seed = B.seed_of(n); ctx = B.prep(Wt, H, seed)
        tiles = [cycle[t % 3] for t in range(-(-N // F.TILE))]
        codes = {on: B.code_tensor_parts(Wt, H, B.parse_opt(on), seed, ctx=ctx) for on in sorted(set(tiles))}
        packed[n] = F.pack_part(N, K, tiles, codes)
        Wd = F.dequant_part(N, K, packed[n])
        print(f"{n}: {N}x{K} tiles {tiles} {F.part_bytes(packed[n]) * 8 / (N * K):.3f} bits, rel err {np.linalg.norm(Wd - W) / np.linalg.norm(W):.3f}")
        if n == "blk.0.ffn_gate.weight":
            x = np.random.default_rng(7).standard_normal(K)
            gold = {"part": "blk.0.ffn_gate", "N": N, "K": K, "tiles": tiles, "x_seed": "numpy default_rng(7).standard_normal(K)",
                    "y_first8": [float(v) for v in (Wd.astype(np.float64) @ x)[:8]],
                    "y_rows_128_to_135": [float(v) for v in (Wd.astype(np.float64) @ x)[128:136]],
                    "W_row0_first8": [float(v) for v in Wd[0, :8]], "W_row200_first8": [float(v) for v in Wd[200, :8]],
                    "bytes": {k: int(np.asarray(packed[n][k]).nbytes) for k in ("idx", "book", "book_scale", "row_scale", "sign")},
                    "books": [int(v) for v in packed[n]["books"]], "desc": [int(v) for v in packed[n]["desc"]]}
    wb = os.path.join(a.out, "tiny-wb.gguf"); F.write_gguf(f32, packed, wb)
    F.write_twin(wb, os.path.join(a.out, "tiny-wb-twin.gguf"), "f32")
    json.dump(gold, open(os.path.join(a.out, "golden.json"), "w"), indent=1)
    print("make_tiny: wrote", a.out)


if __name__ == "__main__":
    main()

# WickBook file format, version 1 (handoff to Lamplight)

WickBook is the Models project's own 2-bit-class squeeze: small learned code books per part, a width per 128-row tile
picked under one exact size budget. This page is what Lamplight needs to load and run it. Everything here is
reproduced by [`../squeeze/wb_format.py`](../squeeze/wb_format.py) (numpy only), which is the reference.

Status, 7 Dec 2026: the format and the reference are written and checked on the tiny test file below. Quality on a real
model (the 4B KLD test on npc) is running now; nothing on a real model is measured yet: unproven in our lab, as we have
yet to test.

## Answers to Lamplight's five questions

**1. Format.** Per coded part (a 2-D linear weight, ggml shape `[K, N]`: K inputs, N outputs; K a multiple of 128):

| Piece | Stored as | Meaning |
|---|---|---|
| Input signs | `<stem>.wb_sign`, I8 `[K]`, each +1 or -1 | random signs on the input |
| Rotation | not stored | block-128 Hadamard along the input, normalized Sylvester order: `H[i][j] = (-1)^popcount(i & j) / sqrt(128)`, the same for every part |
| Row scales | `<stem>.wb_row_scale`, F16 `[N]` | one scale a row |
| Books | `<stem>.wb_book`, I8, all the part's books one after another | each book is `2^bits` entries of `dim` int8 values (-127..127) |
| Book scales | `<stem>.wb_book_scale`, F32 `[n_books]` | one float a book |
| Book table | key `wickbook.books.<stem>`, uint32 array, 3 a book | `dim`, `bits`, offset of the book's first int8 value in `wb_book` |
| Tile table | key `wickbook.desc.<stem>`, uint32 array, 2 a tile | book number, byte offset of the tile's indices in `wb_idx` |
| Shape | key `wickbook.shape.<stem>`, uint32 `[K, N]` | |
| Indices | `<stem>.wb_idx`, I8 (raw bytes) | per tile, see below |

A tile is 128 rows (the last tile may be shorter). Every row of a tile uses that tile's book. Book shapes in use:
`dim` 4 with `bits` 6 to 12 (1.5 to 3.0 bits a weight, quarter steps) and `dim` 2 with `bits` 7 to 12 (3.5 to 6.0, half steps).
A tile's indices: rows in order, each row `K / dim` indices in order, each index `bits` bits, packed as one
little-endian bit stream (index `i` of the tile holds bits `i*bits .. i*bits + bits - 1`, bit 0 = lowest bit of byte 0).
With K a multiple of 128, every row is a whole number of bytes. Tiles start where the tile table says (in order, no gaps).

The file has `wickbook.version` = 1 (uint32). A coded part has **no** `<stem>.weight` tensor: stock llama.cpp refuses
the file ("tensor not found"), which is what we want.

Size: indices + 2 bytes a row + books (`2^bits * dim + 4` bytes each). At 2.0625 bits a weight on a real model, books
and row scales are under 1% of the bytes.

**Decode (reference dequant).** For row `n` in tile `t` with book `b` (`dim`, `bits`, entries `E`, scale `c`):

    Wr[n, j*dim .. j*dim+dim-1] = E[index(n, j)] * c * row_scale[n]          (Wr is the rotated row)
    W = Wr @ Hblk @ diag(sign)                                               (Hblk = block-diagonal of H, 128 x 128 blocks)

**The product a kernel should compute** (no decode to floats needed):

    x' = Hblk (sign * x)                       once per input vector, a fast Walsh-Hadamard transform of each 128 block
    y[n] = c_b * row_scale[n] * sum_j dot(E_b[index(n, j)], x'[j*dim ..])     int8 entries, so int8 x int8 dot products work

`wb_format.py matvec_part` does exactly this and matches the dequant to 1e-7 on every part of the test file.

**2. Reference dequant code.** `wb_format.py`: `unpack_bits`, `fwht_blocks`, `dequant_part` (one part to floats),
`matvec_part` (the product), `read_parts` (a part's arrays from a GGUF). Command lines:

    python wb_format.py check   --wb tiny-wb.gguf                  # every part: bits a weight, product vs dequant
    python wb_format.py dequant --wb tiny-wb.gguf --out twin.gguf   # the twin: coded parts decoded to F32

**3. Type name and id.** No new ggml type in the file: the indices are a plain I8 tensor of bytes, and the tables are
GGUF keys, so gguf-py and llama.cpp's reader open it as is. How Lamplight runs it (a new `GGML_TYPE_WB`, a custom op on
the five tensors, or decoding at load) is Lamplight's choice. If Lamplight wants a ggml type id, 52 is the first free
one after TRL6 (51). The writer is `wb_format.py write_gguf`; the quantizer is `../squeeze/lab_wickbook.py` (the Lab
program: lesson text, statistics, every width, the planner, then the packed file and a BF16 preview).

**4. Test file.** In [`test/`](test/):
- `tiny-wb.gguf` (5.2 MB, sha256 `c7339b73...a33dcb`): a 2-layer llama-architecture model, random weights, the llama
  SPM vocabulary, word table Q8_0 (tied output), all 14 linears WickBook-coded. The 384-row FFN gate and up parts use
  three books across their three tiles (`d4b6`, `d4b8`, `d2b7`), so the per-tile switch is exercised.
- `expected.txt`: greedy output of its twin (`wb_format.py dequant`, F32) on Lamplight's CPU build, prompt "The
  capital of France is", 24 words. A correct kernel gives the same words.
- The stronger check, `kld-text.txt` (12 KB of text) with the twin as base:

      llama-perplexity -m twin.gguf    -f kld-text.txt -c 128 --kl-divergence-base twin.kld
      llama-perplexity -m tiny-wb.gguf -f kld-text.txt -c 128 --kl-divergence-base twin.kld --kl-divergence
      # pass: mean KLD under 1e-4 and same top word at least 99.9% against the twin on the same backend
      # (random tiny weights give near-ties, so 100% is too strict; Lamplight 0304 on CPU: 0.000015 and 99.91%)

- `golden.json`: for `blk.0.ffn_gate`: its book and tile tables, byte sizes, a few decoded weights, and `y = W x`
  rows for a fixed `x` (numpy `default_rng(7).standard_normal(128)`).
- `make_tiny.py` remakes all of it from a llama.cpp tree's `models/ggml-vocab-llama-spm.gguf`.

**5. New, or trellis 0139 with a new recipe?** New. No trellis, no Viterbi: each group of 4 (or 2) weights is one
index into a small int8 table, so a decode is a table lookup. What it shares with 0139 is the framing (a version key,
side tensors per part, a per-part key array) and a Hadamard on the input. The row-tile width switch is new: one part
holds tiles of different widths.

## What the gates ask of the kernel

From the owner's gates: a WickBook file must read (prompt speed) at least 0.95 times as fast as the same model at
IQ2_XXS on the owner's PC (RTX 5070 Ti, Windows, CUDA), with over 1.2 times as a stretch goal (owner, 8 December), and the KLD gate is checked on our side with the preview file.
Order of work we suggest: CPU reference product first (exact against `matvec_part`), then CUDA one-token GEMV, then a
prompt-length product. Experts of a mixture of experts (Qwen 4 35B) come later: each expert is one part, the same
layout `[K, N, n_expert]` as 0139's coded experts.

## Not in version 1

- Folding the rotation into the previous layer (so no live Hadamard): later, model-wide, if the live one costs too much.
- Books trained in the heal: the format already stores them per part, so a heal changes only the book values.

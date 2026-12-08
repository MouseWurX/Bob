# Porting WickBook to another engine

WickBook files (`.wb.gguf`) need a small engine change to run, because their coded weights are not a stock ggml type.
This page is for anyone who wants their engine (a llama.cpp fork, or anything that reads GGUF) to run them. The block
below is written so you can paste it straight into your coding agent. It is self-contained; the links are there to check
against.

Ships with WickBook's public release (with the model card, see [MODEL-CARD.md](MODEL-CARD.md)). Until then it stays in
the repository only.

## Copy this into your coding agent

````text
Task: add support for WickBook (.wb.gguf) model files to this engine. Keep it off the hot path for every other type.

WHAT A WICKBOOK FILE IS
A normal GGUF where some 2-D linear weights ("parts") are replaced by a code-book encoding. The file has the key
wickbook.version = 1 (uint32). A coded part named <stem> (for example "blk.0.ffn_gate"; no ".weight" suffix) has
NO <stem>.weight tensor. Instead it has five tensors and three keys:

  <stem>.wb_idx         I8 tensor, raw bytes          packed code indices (see layout)
  <stem>.wb_book        I8 tensor                     all the part's code books, one after another (int8 -127..127)
  <stem>.wb_book_scale  F32 [n_books]                 one float per book
  <stem>.wb_row_scale   F16 [N]                       one scale per output row
  <stem>.wb_sign        I8  [K], each +1 or -1        random signs on the input
  key wickbook.shape.<stem>  uint32 [K, N]            K inputs (always a multiple of 128), N outputs
  key wickbook.books.<stem>  uint32, 3 per book       dim, bits, offset of the book's first int8 in wb_book
  key wickbook.desc.<stem>   uint32, 2 per tile       book number, byte offset of the tile's indices in wb_idx

Every other tensor (token table, norms, uncoded parts) is a stock GGUF tensor: load it as usual.

LAYOUT
- Rows are grouped in tiles of 128 output rows (the last tile may be shorter). Tile t covers rows 128t .. 128t+127.
  Every row of a tile uses that tile's book. Different tiles of one part may use different books (widths).
- A book with (dim, bits) has 2^bits entries of dim int8 values. In use: dim 4 with bits 6..12, dim 2 with bits 7..12.
  The fast set is d4b8 (2 bits a weight) and d2b8 (4 bits a weight): one index per byte.
- A tile's indices: its rows in order; each row has K/dim indices in order; each index is `bits` bits wide, packed as one
  little-endian bit stream starting at the tile's byte offset (index i holds bits i*bits .. i*bits+bits-1; bit 0 is the
  lowest bit of byte 0). Every row is a whole number of bytes, because K is a multiple of 128.
- H is the 128x128 normalized Sylvester Hadamard matrix: H[i][j] = (-1)^popcount(i & j) / sqrt(128). Hblk applies H
  to each consecutive 128 block of a K-vector (a fast Walsh-Hadamard transform). H is symmetric and its own inverse.

THE PRODUCT (what the kernel computes; no float weights needed)
  x'   = Hblk(sign * x)                                    once per input vector per part
  y[n] = book_scale[b] * row_scale[n] * sum_j dot(E_b[index(n, j)], x'[j*dim .. j*dim+dim-1])
where b is the book of n's tile and E_b[i] is entry i of book b (dim int8 values). The entries are int8, so you can
quantize x' to int8 (q8_1-style) and use int8 dot products (dp4a / mma).

THE DECODE (for a load-time decode, a test twin, or a slow first version)
  Wr[n, j*dim + d] = E_b[index(n, j)][d] * book_scale[b] * row_scale[n]      (rotated row)
  W[n, :]          = Hblk(Wr[n, :]) * sign                                   (elementwise by sign)
So W = Wr * Hblk * diag(sign), and y = W x equals the product above.

REFERENCE CODE (check your port against these)
- C99, no dependencies, about 100 lines: https://github.com/MouseWurX/Bob/blob/main/app/model-lab/specs/wickbook/ref/wb_ref.c
  (wb_matvec = the product, wb_dequant = the decode, wb_fwht = the transform)
- numpy: https://github.com/MouseWurX/Bob/blob/main/app/model-lab/specs/squeeze/wb_format.py
  (read_parts, matvec_part, dequant_part; "python wb_format.py dequant --wb X.wb.gguf --out twin.gguf" writes the
  F32 twin: the same model with every coded part decoded to F32, which any engine can run)
- Full spec: https://github.com/MouseWurX/Bob/blob/main/app/model-lab/specs/wickbook/FORMAT.md
- A working engine port (llama.cpp fork, MIT): Lamplight, https://github.com/MouseWurX/lamplight/pull/79 (patch 0304).
  Look at ggml/src/ggml-wickbook.c (format), ggml/src/ggml-cpu/wickbook.cpp (CPU), ggml/src/ggml-cuda/wickbook.cu
  (CUDA), ggml/src/ggml-vulkan/vulkan-shaders/wickbook_*.comp (Vulkan), src/llama-model.cpp (load_wickbook_meta:
  the five tensors in place of .weight), src/llama-model-loader.cpp (device placement) and src/llama-graph.cpp
  (build_lora_mm: routing the matmul to ggml_wickbook_mul_mat).

HOW TO WIRE IT IN (llama.cpp-style engines)
1. Loader: when wickbook.version is present and a weight <stem>.weight is missing but <stem>.wb_idx exists, load the
   five tensors and three keys for that part instead. Keep them on the same device as the weight would have been.
   Pitfall seen in Lamplight: a device-support probe that tried a plain matmul on the I8 index tensor failed, so every
   part landed in host memory and writing was about 25 times slower. Probe with the WickBook op itself.
2. Matmul: wherever the graph multiplies by that weight, call a WickBook op instead: rotate the input (sign, then
   Hblk), then the per-tile book product, then the scales. Batched input (prompt) is the same per column.
3. Start with the CPU reference, then a one-token GPU kernel, then a prompt-length kernel. Leave the other types alone.

TESTS (all must pass)
Test files: https://github.com/MouseWurX/Bob/tree/main/app/model-lab/specs/wickbook/test
- tiny-wb.gguf (sha256 c7339b733ec257892e2dc5d0316f55b891f50a2486f6b08520bbe9a298a33dcb): a 2-layer llama-architecture
  model with random weights, all 14 linears coded. Its 384-row blk.0.ffn_gate uses three books across its three tiles
  (d4b6, d4b8, d2b7), so the per-tile switch is exercised.
- golden.json: for blk.0.ffn_gate with x = numpy.random.default_rng(7).standard_normal(128): y[0..7], y[128..135] and
  decoded weights W[0, 0..7], W[200, 0..7]. Match them to 1e-4.
- expected.txt: greedy output (24 words) of the F32 twin for the prompt "The capital of France is". Same words.
- KLD against the twin, same backend:
    python wb_format.py dequant --wb tiny-wb.gguf --out twin.gguf
    llama-perplexity -m twin.gguf    -f kld-text.txt -c 128 --kl-divergence-base twin.kld
    llama-perplexity -m tiny-wb.gguf -f kld-text.txt -c 128 --kl-divergence-base twin.kld --kl-divergence
  Pass: mean KLD under 1e-4 and same top word at least 99.9%. (Lamplight CPU: 0.000015 and 99.91%.)
- A real model: the same KLD check on wikitext with a real .wb.gguf and its F32 twin. Lamplight CUDA on a Qwen3.5 4B
  WickBook file: mean KLD 0.000080, same top word 99.4%, same greedy words.

SPEED NOTES (the format is built for this)
- For d4b8, one index byte gives 4 weights through one lookup of an int32 book entry (4 int8) and one dp4a. Signs and
  the rotation sit on the input, not the weights. A good one-token kernel is bandwidth-bound: aim for the bytes per
  second your engine gets on q4_0.
- Rows are contiguous bytes inside a tile, so give each warp whole rows and load 16 index bytes per lane. Keep the
  tile's book (1 KB for d4b8) in shared memory, loaded once per block; a few copies help against bank conflicts.
- Apply book_scale and row_scale once per row, not per weight.
- Parts that read the same input (q/k/v, ffn gate/up) may carry identical wb_sign bytes. When they do, rotate and
  quantize that input once and reuse it.
- More: https://github.com/MouseWurX/Bob/blob/main/app/model-lab/specs/wickbook/SPEED.md
````

## Checking the reference code here

`python ref/check_ref.py` builds `ref/wb_ref.c` and checks it against `wb_format.py` and `golden.json` on every part of
the tiny file (worst relative error 8.7e-07 on 8 Dec 2026).

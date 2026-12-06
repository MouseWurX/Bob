---
license: apache-2.0
base_model: {BASE}
tags: [qwen4, qwen4_moe, moe, gguf, wicktrim, trellis, uncensored]
---
# Qwen4-35B-A3B Heretic WickTrim GGUF

WickTrim quants of [{BASE}](https://huggingface.co/{BASE}) (the uncensored Qwen 4 35B-A3B; credit to its makers). Every
expert is kept (no pruning). WickTrim is MouseWurX's method: each part of the brain gets 1, 2, 3 or 4 bits, chosen by how
much it changes the brain's own answers on real tool work (agent chats, mail, office, code, Blender), and is rounded with
both sides of its Hessian (YAQA, Tseng et al., arXiv 2505.22988) into Nari Labs' trellis format (NariQ). Ideas credited:
NariQ (Nari Labs), YAQA, QTIP. Each file has the same size as the stock llama.cpp file named beside it, and only went up
here if it drifted less from the full brain than that stock file (KLD on wikitext-2). Job-level testing: unproven in our
lab, as we have yet to test it.

| file | same size as | notes |
|---|---|---|
| Qwen4-35B-A3B-Heretic-WICK-2.gguf | IQ2_XXS | |
| Qwen4-35B-A3B-Heretic-WICK-3.gguf | IQ3_XXS | |
| Qwen4-35B-A3B-Heretic-WICK-4.gguf | IQ4_XS | |

## How to run

These files use trellis tensor types (TRL1-TRL4). **Stock llama.cpp cannot load them.** Use Lamplight
(https://github.com/MouseWurX/lamplight, commit {ENGINE}, or newer `lamplight-next`), which is llama.cpp plus the
`qwen4exp` model and the trellis types:

    git clone https://github.com/MouseWurX/lamplight && cd lamplight && git checkout {ENGINE}
    cmake -B build -DGGML_CUDA=ON && cmake --build build -j --target llama-server
    ./build/bin/llama-server -m Qwen4-35B-A3B-Heretic-WICK-3.gguf --jinja -ngl 99 -c 32768 -ot per_layer_token_embd=CPU

Keep the n-gram table on the processor (`-ot per_layer_token_embd=CPU`): it is read a few rows at a time. Don't use
`--mlock`. Backends: CUDA (fastest on RTX 30 and newer), Vulkan and the processor work; Metal is written but untested.

### Another llama.cpp-based engine

It needs two things from Lamplight, both in `lamplight/patches/` with notes in `lamplight/PATCHES.md`:
1. Qwen 4 model support (`qwen4exp`: gated delta-net + sparse attention, hyper-connections, the n-gram table), until
   upstream llama.cpp has it.
2. `0139-nariq-trellis.patch`: the TRL1-TRL6 types and their kernels, including coded MoE experts
   (`ggml_trellis_mul_mat_id`). It comes from Nari Labs' fork (MIT; libtrellis Apache-2.0) plus our processor, Vulkan
   and CUDA kernels. Type ids here are 46-51; files carry `trellis.version` so the ids map back.

Recommended settings (Qwen's): thinking on: temperature 1.0, top-p 0.95, top-k 20; thinking off: temperature 0.7,
top-p 0.8, top-k 20, presence penalty 1.5.

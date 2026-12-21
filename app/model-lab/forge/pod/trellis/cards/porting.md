## Running WickTrim files on other engines

Today only [Lamplight](https://github.com/MouseWurX/lamplight) runs these files as they are. This section is for anyone
who wants them on another engine: what is in the file, what any engine has to add, and where each engine we know of
would need the change. The per-engine notes come from reading each engine's public source on 2026-12-21. They are not
tested ports, so treat them as a map, not a promise.

### What is in the file

- **Plain GGUF** for everything we didn't code (token table, head, norms, routers and so on), in standard ggml types
  (Q8_0, Q6_K, Q4_0, IQ3_XXS, IQ4_XS, IQ4_NL, Q2_0, BF16). Any GGUF engine already reads those.
- **Trellis tensors** (types TRL1-TRL6, 1-6 bits a weight) for the coded parts. They are stored under GGUF type ids
  44-49, and the file carries `trellis.version` (uint32) so a reader knows those ids mean trellis. A matrix of N outputs
  by K inputs is cut into 16x16 tiles. Each tile is a short circular ("tail-biting") bit stream of 256 k bits for k bits
  a weight, and each weight is rebuilt from a 16-bit window of that stream: multiply the window by `0x83DCD12D`, add
  the top 6 bits of each of the four bytes, and subtract 126. That is the same multiplier and tile order as
  ExLlamaV3's EXL3 "mul1" code, but a different value map (EXL3 sums whole bytes into an fp16 value; this sums the top
  6 bits into an integer).
- **Side tensors** beside each coded tensor: `.trellis_s16` (F16, one scale per 16 inputs), `.trellis_pre` (F32, per
  input) and `.trellis_post` (F32, per output), with an extra expert dimension for coded MoE experts. The layer applies
  `y = post * R_out( W^ * R_in(pre * x) )`, where R_in and R_out are blocked Hadamard rotations (block 128, or 64 where
  a width isn't a multiple of 128, as on Cascade's 1856-wide experts), with optional input and output orders, all
  described by the per-tensor `trellis.desc`.
- **Coded MoE experts** are ordinary 3D tensors `[K, N, n_expert]` with one trellis type per tensor, and every expert is
  a plain coded slice of it.

Reference code, all open: Lamplight's `ggml/src/ggml-trellis.cpp` (side transforms and descriptor checks),
`ggml/src/ggml-cpu/trellis.cpp` (processor kernels), `ggml/src/ggml-cuda/trellis*.cu` with libtrellis (CUDA),
`ggml/src/ggml-vulkan/vulkan-shaders/trellis_*.comp` (Vulkan), `ggml/src/ggml-metal/kernels/trellis.metal` (Metal,
written but unproven in our lab, as we have yet to test), and `conversion/trellis.py`. Lamplight patch notes:
`lamplight/PATCHES.md`, entries 0139, 0396 and 0410. A short numpy decoder that matches the C code bit for bit is
`app/model-lab/forge/pod/trellis/trl_codec.py` in [Bob](https://github.com/MouseWurX/Bob). The format comes from Nari
Labs' NariQ ([nari-labs/nari-llama.cpp](https://github.com/nari-labs/nari-llama.cpp), MIT; libtrellis Apache-2.0).

### What any engine needs

1. **Read the types.** Accept type ids 44-49 as TRL1-TRL6 when `trellis.version` is present (bytes per 16x16 tile:
   32 k), and load the three side tensors and `trellis.desc` with each coded tensor.
2. **Decode and multiply.** Add a decode-and-multiply kernel per backend: a one-token GEMV for writing, and a batched
   product for reading prompts. Decoding to f16 and then using a normal matrix multiply works too, but it is slower.
3. **Apply the rotations.** Apply pre, the input rotation, the product, the output rotation and post, in that order,
   including the 64-wide blocks.
4. **Route coded experts.** Send each picked expert's rows through the same kernel, with its own slice of the side
   tensors. Any expert cache or streaming tier has to move the side tensors with the expert and count their bytes.
5. **Support the model.** Qwen 4 (`qwen4exp`) or Nemotron-H MoE (`nemotron_h_moe`, gateless ReLU² experts).

### Engine by engine

- **llama.cpp (ggml-org), and engines that use its ggml type table.** No trellis types yet. A port means:
  - add TRL1-TRL6 to the `ggml_type` enum and `type_traits`;
  - add processor dequant and dot products, and CUDA/HIP, Vulkan and Metal kernels;
  - accept type ids 44-49 in `gguf.cpp` (map them through `trellis.version` if upstream has given those numbers to
    other types by then);
  - load the side tensors in `llama-model-loader`;
  - call the trellis product in the graph builder (the dense matmul and `build_moe_ffn` for experts);
  - add the types to gguf-py.

  Lamplight's patch 0139 is exactly this change and is written to be replayed onto newer llama.cpp. Qwen 4 also needs
  Lamplight's `qwen4exp` model until upstream has it. Cascade's `nemotron_h_moe` is already upstream. Apps built on
  llama.cpp (Ollama, LM Studio, koboldcpp and others) get the types when their llama.cpp copy does.

- **Lamplight.** Works now: commit `{ENGINE}` or newer.

- **[Strata](https://github.com/Niko1221/Strata) (Niko1221, MIT).** It reads GGUF itself and has its own kernels (no
  ggml at run time) for CUDA, HIP, Metal, SYCL and the processor. It already has trellis types of its own (TQ2_T, TQK6,
  TQK7, TQP5-7, ids 144-149), but those are a different code: 1-D blocks of 128, a 15-bit state, a codebook table, and
  rotations on the activations only. So ours can't be relabelled as them. To port:
  - add TRL to `engine/include/strata/quant/types.hpp` and `engine/src/quant/types.cpp`;
  - add TRL to `block_geometry()` and the type names in `engine/include/strata/artifact/gguf_reader.hpp` (ids 44-49 are
    free there);
  - read `trellis.version` and `trellis.desc`, and bind the side tensors per layer and per expert;
  - add `iq_row_bytes` cases and decode/GEMV kernels in `engine/src/kernels/cuda/iq_kernels.cu` (and the HIP, Metal and
    SYCL copies), plus processor rows in `src/kernels/cpu/native_expert.cpp`;
  - apply the input and output rotations with their scales, block 128 with the 64 fallback;
  - count bytes for the side tensors in `src/core/expert_source.cpp`;
  - Qwen 4 is supported. Nemotron-H is not, so Cascade needs a new model path.

- **[Strata-HotRod](https://github.com/AAO-IS2/HotRod) (MIT, built on Strata).** Everything listed for Strata, plus its
  own expert tiers. It keeps experts on the card, in RAM or on the SSD, with stand-in experts, look-ahead prefetch and
  layer-by-layer prompt reads, and all of these size and move experts by their weight bytes alone. The side tensors
  have to travel with every expert through those paths (`FileExpertSource::expert_bytes()` in
  `src/core/expert_source.cpp`, `expert_cache.cpp`, `peer_experts.cpp`), and its grouped CUDA expert kernel
  (`src/kernels/cuda/s2_expert_grouped.cu`) needs a trellis case. Its port is Qwen 4 only.

- **[Basalt](https://github.com/jesdga95/basalt) (MIT, NVIDIA Blackwell, CUDA and processor).** It reads its own
  `.basalt` files and converts GGUF with `tools/convert/convert.py`. It is the closest relative. Its EXL3 and STQ-Trellis
  PAIR1 expert types already use 16x16 tail-biting tiles, a 16-bit window, the same `0x83DCD12D` multiplier and
  128-blocked Hadamard rotations with per-tensor input and output vectors. What differs:
  - our value map (the top 6 bits of each byte, as an integer);
  - the per-16-input `s16` scales, and F32 rather than fp16 side vectors;
  - 64-wide rotation blocks: Basalt needs widths that are multiples of 128, and Cascade's 1856 is not.

  Basalt's vendored ggml table already uses ids 44-46 for its own types (F8_E4M3, NVFP4_PLANES, MXFP8), so TRL needs
  a new id range. Then:
  - add a TRL decode next to `exl3_cpu.hpp` and in the CUDA `exl3_*` kernels;
  - add an `experts.layout` record and blob packing in the converter (`tools/convert/convert.py`, `stq_pack.py`-style);
  - add the type map in `tools/gguf_reader.py`;
  - for Qwen 4's dense attention, which Basalt repacks to int8 rows, either decode TRL and repack, or add a trellis
    dense section;
  - Basalt has Qwen 4. It has no Nemotron-H, and its expert pool assumes gate+up (SwiGLU) experts, so Cascade's gateless
    ReLU² experts need a new path.

- **[ExLlamaV3](https://github.com/turboderp-org/exllamav3) (turboderp, MIT).** Its EXL3 format is where this tile
  order and multiplier come from. It reads its own safetensors format, not GGUF. A port is a converter (GGUF trellis
  tensors to EXL3 tensors) plus a decode variant for our value map, `s16` scales and 64-wide rotations.

- **Engines without GGUF trellis support at all (vLLM, SGLang, MLX and others).** The simple path is to decode every
  TRL tensor to BF16 and quantize it again to that engine's own type. That runs, but it throws away what WickTrim chose,
  and how much quality survives is unproven in our lab, as we have yet to test. A real port is the same five steps
  above, in that engine's kernels.

If you port these types, tell us at [Lamplight's issues](https://github.com/MouseWurX/lamplight/issues) and we will
link your engine here.
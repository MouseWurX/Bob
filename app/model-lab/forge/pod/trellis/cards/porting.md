## Running these files on other engines

These are plain GGUF files. Every tensor uses a standard llama.cpp type, and WickTrim only chose which type each tensor
gets. A file that mixes types per tensor is nothing new: every stock llama.cpp quant already does it. So there are no
new kernels and no engine patch. The notes below come from reading each engine's public source on 2026-12-21. They are
not tested runs, so treat them as a map, not a promise.

### What an engine needs

1. **Know every type in the file.** The table above and the file's metadata list them. IQ2, IQ3, IQ4, K-types and Q8_0
   have been in llama.cpp for a long time. Q2_0 and MXFP4 are newer, so an engine whose copy of llama.cpp is old
   may not know them (that matters for files whose experts are 1856 or 2688 wide, like Nemotron Cascade 3).
2. **Allow a different type per tensor.** Any GGUF reader that follows each tensor's own type does this already.
3. **Support the model itself.** That part is the same as for any quant of this model.

### Engine by engine

- **llama.cpp (ggml-org) and the apps built on it** (LM Studio, Ollama, koboldcpp, Jan and others): runs as is, once
  their llama.cpp copy knows the model and every type in the file.
- **Lamplight:** runs as is, commit `{ENGINE}` or newer. These files were measured on it.
- **[Strata](https://github.com/Niko1221/Strata) and [Strata-HotRod](https://github.com/AAO-IS2/HotRod):** they read GGUF
  with their own kernels, so the file runs if they have a kernel for each type in it. A missing type needs a decode and
  GEMV kernel for it (`engine/src/kernels/`), as for any stock quant that uses it. HotRod's expert tiers size experts by
  their bytes, which works unchanged.
- **[Basalt](https://github.com/jesdga95/basalt):** it converts GGUF to its own `.basalt` format
  (`tools/convert/convert.py`). That works for the types its converter maps. Other types need a mapping or a repack, as
  for any GGUF.
- **[ExLlamaV3](https://github.com/turboderp-org/exllamav3) and engines without GGUF** (vLLM, SGLang, MLX and others):
  quantize from the original BF16 with the engine's own tool. You can still borrow WickTrim's choices. Our plan file
  (`types-wick-<size>.txt` in the work repo) lists the type for every tensor, which you can turn into per-tensor or
  per-layer bit rates in that engine. How much of the gain carries over is unproven in our lab, as we have yet to test.

The planner is open source: `plain_drift.py` and `plain_plan.py` in
[Bob's `app/model-lab/forge/pod/trellis/`](https://github.com/MouseWurX/Bob). Questions or results:
[Lamplight's issues](https://github.com/MouseWurX/lamplight/issues).

## Our projects

- **[Lamplight](https://github.com/MouseWurX/lamplight)**: our engine, llama.cpp plus our own patches (the refusal dial,
  live expert switching, memory planning and more). These files were measured on it, and run on stock llama.cpp too.
- **[Bob](https://github.com/MouseWurX/Bob)**: a local AI agent for PC, Mac, Linux and phone, with tools, long context,
  code, research, pictures and voice, and a Lab for cutting and testing models. The scripts that made these files are in
  Bob (`app/model-lab/forge/pod/trellis/`).
- **[Lightsmith](https://github.com/MouseWurX/Lightsmith)**: the Rust rewrite of Bob, a simple but powerful local agent
  harness, with a Lab for cutting, quantizing and testing models.
- **[WickTrim explained (video)]({VIDEO})**.
{PAPER_ITEM}
- **[WickTrim](https://github.com/MouseWurX/WickTrim)**: WickTrim as a program of its own, to use on your own models.

## What we stand on, and who made it

Nothing here would exist without these people and their open work. Thank you.

- **The model's makers**: see the top of this card. All credit for what the model knows and can do is theirs; we only
  changed how it is stored.
- **llama.cpp and ggml** ([ggml-org/llama.cpp](https://github.com/ggml-org/llama.cpp)): Georgi Gerganov and the
  hundreds of contributors who built the engine Lamplight is made from, the GGUF format, the quantization types we
  measure against, `llama-quantize`, `llama-imatrix`, `llama-perplexity` and `llama-cvector-generator`.
- **YAQA**, Model-Preserving Adaptive Rounding (Albert Tseng, Zhaofeng Sun, Christopher De Sa;
  [arXiv 2505.22988](https://arxiv.org/abs/2505.22988)): rounding with both sides of the Hessian, toward the full
  model's own output. Our two-sided statistics and the drift estimate we choose types by follow it.
- **QTIP, QuIP# and QuIP** (Albert Tseng, Jerry Chee, Qingyao Sun, David Hou, Yaohui Cai, Volodymyr Kuleshov,
  Christopher De Sa; [arXiv 2406.11235](https://arxiv.org/abs/2406.11235), [2402.04396](https://arxiv.org/abs/2402.04396),
  [2307.13304](https://arxiv.org/abs/2307.13304)): the trellis and incoherence work behind WickTrim's earlier
  trellis form, where our first results came from.
- **NariQ** (Nari Labs; [arXiv 2611.26157](https://arxiv.org/abs/2611.26157),
  [nari-labs/nari-llama.cpp](https://github.com/nari-labs/nari-llama.cpp)): types chosen per part with a knapsack on
  agent work, the idea our planner grew from.
- **ISTA-DASLab** (Institute of Science and Technology Austria, Dan Alistarh's group): **GPTQ** (Elias Frantar, Saleh
  Ashkboos, Torsten Hoefler, Dan Alistarh; [arXiv 2210.17323](https://arxiv.org/abs/2210.17323)), column-by-column
  rounding with error feedback; **GSQ** (Dadgarnia et al.; [arXiv 2604.18556](https://arxiv.org/abs/2604.18556),
  [IST-DASLab/GSQ](https://github.com/IST-DASLab/GSQ)), learned rounding; **RCO**, Model Compression with Exact Budget
  Constraints (Helcig and Alistarh; [arXiv 2605.00649](https://arxiv.org/abs/2605.00649)), choosing a type per tensor
  under an exact byte budget, which is the shape of our planner; and their GSQ-RCO GGUF files, which are our bar to
  beat and our live-ablation test model. Files with -R in their name use
  our own learned rounding, not GSQ's code; the others use standard llama.cpp rounding.
- **REAP** (Mike Lasby, Ivan Lazarevich, Nish Sinnadurai, Sean Lie, Yani Ioannou, Vithursan Thangarasa; Cerebras and
  the University of Calgary; [arXiv 2510.13999](https://arxiv.org/abs/2510.13999)): router-weighted expert pruning. These
  files cut no experts, but our saved cut costs follow its lesson that pruning beats merging.
- **HOPE** (Alex M. Tseng, Prannay Kaul, Luca Zancato, Wei Xia, Stefano Soatto; Amazon;
  [arXiv 2609.18916](https://arxiv.org/abs/2609.18916), [awslabs/HOPE](https://github.com/awslabs/HOPE), Apache-2.0):
  higher-order pruning of experts, choosing a layer's cuts together from how pairs of experts work together. Our MoE
  runs record HOPE's own calibration statistics for a later trimmed build. No expert in these files was cut with it.
- **Refusal direction** (Andy Arditi, Oscar Obeso, Aaquib Syed, Daniel Paleka, Nina Panickssery, Wes Gurnee, Neel Nanda;
  [arXiv 2406.11717](https://arxiv.org/abs/2406.11717)): the idea behind live ablation.
- **UltraTerminal** ([harness-hub/UltraTerminal](https://huggingface.co/datasets/harness-hub/UltraTerminal)): terminal,
  cyber and knowledge-work tasks in our calibration (permissively licensed rows only).
- **WikiText-2** (Stephen Merity, Caiming Xiong, James Bradbury, Richard Socher; [arXiv 1609.07843](https://arxiv.org/abs/1609.07843)):
  the text our drift numbers are measured on.
- **Hugging Face** (`transformers`, `huggingface_hub`, the Hub) and **PyTorch**: the statistics pass runs on them.
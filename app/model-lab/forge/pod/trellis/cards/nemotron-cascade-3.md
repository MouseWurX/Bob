---
license: other
license_name: openmdw-1.1
license_link: https://openmdw.ai/license/1-1/
base_model: {BASE}
base_model_relation: quantized
tags: [nemotron, nemotron_h, nemotron-labs-cascade-3, moe, gguf, wicktrim, trellis, yaqa, lamplight, agentic-coding]
---
# Nemotron-Labs Cascade-3 30B-A3B, WickTrim GGUF

WickTrim quants of [{BASE}](https://huggingface.co/{BASE}) (revision `{BASE_REV}`), made by MouseWurX.

**[Watch how WickTrim works (video)]({VIDEO})**

- **The model is NVIDIA's.** Nemotron-Labs Cascade-3 is NVIDIA's open 30B mixture of experts (3B active), post-trained
  from Nemotron-3-Nano-30B-A3B-Base with Cascade RL and multi-domain on-policy distillation over nearly a million
  agentic coding environments. All credit for what it knows and does is theirs. See
  [their card](https://huggingface.co/{BASE}) and [blog](https://research.nvidia.com/labs/nemotron/nemotron-cascade-3/).
- **We only changed how its experts are stored.** Every expert is kept. Text model only.

## The files

{TABLE}

KLD is the mean KL divergence of the next-word odds from the full BF16 model (lower is better; 0 is identical).
"Same top word" is how often both pick the same most likely next word. "Tool work" is held-back text of the same kinds
as the calibration. Speed on home cards and job scores: unproven in our lab, as we have yet to test.

## Why these choices

- **Experts only.** Cascade's 23 MoE layers (128 experts each, 6 used a word) hold almost all of its weight. The Mamba
  layers, attention, shared parts, token table and head stay at Q8_0, because they are small and every word reads them.
- **Its odd widths.** Cascade's experts are 2688 by 1856. Neither divides by 256, so stock llama.cpp can't use IQ3_XXS
  or IQ4_XS on them and falls back to IQ4_NL (about 4.5 bits). Trellis tiles are 16 wide, so both widths fit. The
  rotations are 128 wide on the 2688 side and 64 wide on the 1856 side (1856 = 29 x 64), and Lamplight patch 0410 runs
  the 64-wide ones fused on the card. That is why these files are budgeted at the bits their names say (about 3.06 and
  4.25 bits) and come out smaller than the "stock" file of the same name, which is really IQ4_NL. The table shows both
  sizes and both drifts.
- **A file that fits a 16 GB card whole** (the `WICK-F` file): about 9.6 GB of experts plus the Q8_0 rest, so the whole
  model and 256K of chat fit on one 16 GB card (Lamplight's estimate). Its yardstick is the same model with Q2_0 experts.
  Lamplight measured that on a 16 GB card: KLD 1.19 and looping tool calls, so Q2_0 alone is not usable. With IQ4_NL
  experts (about 18 GB) it drifts little (KLD 0.032) but no longer fits, and wrote 107 words a second against 212 for a
  file that fits whole. Size F is meant to close that gap.
- **No experts cut.** A cut model needs healing with checked lessons first. The cost of cutting each expert, per kind
  of job, was measured and kept for a later build.

{INCLUDE wicktrim-method.md}

## How to run

These files use trellis tensor types (TRL1-TRL6) and need Lamplight. Until Lamplight PR 166 merges, use its commit
`{ENGINE}`:

    git clone https://github.com/MouseWurX/lamplight && cd lamplight && git fetch origin {ENGINE} && git checkout {ENGINE}
    cmake -B build -DGGML_CUDA=ON && cmake --build build -j --target llama-server llama-cvector-generator
    ./build/bin/llama-server -m {FIRST_FILE} --jinja -ngl 99 -c 262144

NVIDIA's recommended settings: temperature 1.0, top-p 0.95, top-k off. Thinking is on by default in the chat template.
CUDA and Vulkan run the coded experts; the CUDA path for the 64-wide rotations is new, and its speed on home cards is
unproven in our lab, as we have yet to test.

**Another llama.cpp-based engine** needs, from Lamplight (`lamplight/patches/`, described in `lamplight/PATCHES.md`):
`0139-nariq-trellis` (TRL1-TRL6 types and coded MoE experts), `0396` (Nemotron-H experts as trellis types) and `0410`
(64-wide rotation sides).

{INCLUDE live-ablation.md}

NVIDIA asks users not to get around the model's safety guardrails without an equally good guardrail for their use. The
dial works on Cascade's layers (it shares Nemotron-H's graph, which has the control-vector hook), but its effect on this
model is unproven in our lab, as we have yet to test.

{INCLUDE credits.md}

Made {DATE}. Licence: [OpenMDW-1.1](https://openmdw.ai/license/1-1/), as NVIDIA's model.
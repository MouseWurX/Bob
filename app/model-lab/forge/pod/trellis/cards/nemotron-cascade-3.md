---
license: other
license_name: openmdw-1.1
license_link: https://openmdw.ai/license/1-1/
base_model: {BASE}
base_model_relation: quantized
tags: [nemotron, nemotron_h, nemotron-labs-cascade-3, moe, gguf, wicktrim, imatrix, mxfp4, mixed-precision, llama.cpp, agentic-coding]
---
# Nemotron-Labs Cascade-3 30B-A3B, WickTrim GGUF

## Trimming the wick lets it burn brighter with less

WickTrim quants of [{BASE}](https://huggingface.co/{BASE}) (revision `{BASE_REV}`), made by MouseWurX.

**[Watch how WickTrim works (video)]({VIDEO})**

{PAPER_LINE}

**[Get WickTrim on GitHub](https://github.com/MouseWurX/WickTrim)**

- **The model is NVIDIA's.** Nemotron-Labs Cascade-3 is NVIDIA's open 30B mixture of experts (3B active), post-trained
  from Nemotron-3-Nano-30B-A3B-Base with Cascade RL and multi-domain on-policy distillation over nearly a million
  agentic coding environments. All credit for what it knows and does is theirs. See
  [their card](https://huggingface.co/{BASE}) and [blog](https://research.nvidia.com/labs/nemotron/nemotron-cascade-3/).
- **We only changed how its experts are stored.** Every expert is kept. Text model only.

## The files

{TABLE}

KLD is the mean KL divergence of the next-word odds from the full BF16 model (lower is better; 0 is identical).
"Same top word" is how often both pick the same most likely next word. {ANSWERS_NOTE} Speed on home cards and job scores: unproven in our lab, as we have yet to test.

## Why these choices

- **Experts only.** Cascade's 23 MoE layers (128 experts each, 6 used a word) hold almost all of its weight. The Mamba
  layers, attention, shared parts, token table and head stay at Q8_0, because they are small and every word reads them.
- **Its odd widths.** Cascade's experts are 2688 by 1856. Neither divides by 256, so no 3-bit llama.cpp type fits
  them: every IQ3, IQ4_XS and K type needs 256-wide blocks. The types that do fit are Q2_0 (2.25 bits), MXFP4 (4.25),
  IQ4_NL and Q4_0 (4.5), Q5_0 (5.5) and Q8_0. So WickTrim starts from MXFP4 and moves each expert tensor down to Q2_0 or
  up to IQ4_NL, Q5_0 or Q8_0, whichever costs the least drift for its bytes. GGUF gives one type to all of a layer's
  experts, so the steps are per layer (up and down projections apart), not per expert.
- **Two sizes.** `WICK-M` spends the bytes of all-MXFP4 experts (about 16.6 GB in all), with the planner's mix in place
  of plain MXFP4. `WICK-F` is about 9.6 GB of experts plus the Q8_0 rest, so the whole model and a long chat fit on one
  16 GB card. Its yardstick is the same model with Q2_0 experts, which Lamplight measured on a 16 GB card at KLD 1.19
  with looping tool calls, so Q2_0 alone is not usable. Experts at IQ4_NL (about 18 GB) drift little (KLD 0.032) but
  don't fit whole, and wrote 107 words a second against 212 for a file that fits. Size F is meant to close that gap.
- **No experts cut.** A cut model needs healing with checked lessons first. The cost of cutting each expert, per kind
  of job, was measured and kept for a later build.
- **Next: a trimmed build with HOPE and REAP.** This run also kept HOPE's statistics for every MoE layer: how often each
  pair of experts is picked for the same word, weighted by their gates and output sizes. HOPE picks which experts to cut
  as a set, so two experts that do their work together aren't cut apart. A later trimmed build can choose its cuts from
  these numbers and our cut costs with no new pass over the text. No expert in these files was cut with HOPE or REAP.

{INCLUDE wicktrim-method.md}

## How to run

These files are plain GGUF with standard llama.cpp types only (Q2_0, MXFP4, IQ4_NL, Q5_0, Q8_0), no new kernels. So
llama.cpp and the apps built on it should load them once their copy knows Q2_0, MXFP4 and Nemotron-H MoE (unproven in
our lab, as we have yet to test outside Lamplight). We measured them in
[Lamplight](https://github.com/MouseWurX/lamplight) at commit `{ENGINE}`:

    ./build/bin/llama-server -m {FIRST_FILE} --jinja -ngl 99 -c 262144

NVIDIA's recommended settings: temperature 1.0, top-p 0.95, top-k off. Thinking is on by default in the chat template.

{INCLUDE porting.md}

{INCLUDE live-ablation.md}

NVIDIA asks users not to get around the model's safety guardrails without an equally good guardrail for their use. The
dial works on Cascade's layers (it shares Nemotron-H's graph, which has the control-vector hook), but its effect on this
model is unproven in our lab, as we have yet to test.

{INCLUDE credits.md}

Made {DATE}. Licence: [OpenMDW-1.1](https://openmdw.ai/license/1-1/), as NVIDIA's model.
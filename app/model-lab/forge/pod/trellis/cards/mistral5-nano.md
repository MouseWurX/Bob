---
license: other
license_name: mistral-5-ecosystem-open-weight-license
license_link: LICENSE.md
base_model: {BASE}
base_model_relation: quantized
tags: [mistral, nemochonk, moe, gguf, wicktrim, imatrix, mixed-precision, llama.cpp]
---
# Mistral 5 Nano (NemoChonk 95B-A7B Preview), WickTrim GGUF

## Trimming the wick lets it burn brighter with less

WickTrim quants of [{BASE}](https://huggingface.co/{BASE}) (revision `{BASE_REV}`), made by MouseWurX.

**[Watch how WickTrim works (video)]({VIDEO})**

{PAPER_LINE}

**[Get WickTrim on GitHub](https://github.com/MouseWurX/WickTrim)**

- **The model is Mistral's.** Mistral 5 Nano Preview, of the NemoChonk family, was pretrained by Mistral with NVIDIA
  through the Nemotron Coalition: a mixture of experts with 95.2B weights in all and 6.7B used for each word, a 1M
  context, and text and pictures in. All credit for what it knows and does is theirs. See
  [their card](https://huggingface.co/{BASE}).
- **Its licence comes with it.** Mistral's Mistral 5 Ecosystem Open-Weight License is in this repository as
  `LICENSE.md` and applies to these files. Read it before you use them, above all its rule for large companies and for
  serving the model to others as a service.
- **We only changed how it is stored.** These files hold the text model. For pictures, use a projector (mmproj) file
  made from the same base.

## The files

{TABLE}

Mistral ships Nano's experts in MXFP4, so the yardstick here is the model as shipped (MXFP4 experts, the rest at full
precision), not a BF16 copy: KLD is the mean KL divergence of the next-word odds from that model (lower is better; 0 is
identical). "Same top word" is how often both pick the same most likely next word. Each WickTrim file spends the same
bytes on the routed experts as the stock llama.cpp file on its row (both made from the shipped weights with the same
importance matrix), and every other tensor is identical to that stock file. Speed on home cards and job scores:
unproven in our lab, as we have yet to test.

## Why these choices

- **One size, about 3 bits.** Nano ships at about 4.25 bits a weight (MXFP4), so a 4-bit file would gain little. The
  file is the size of stock IQ3_XXS.
- **For home machines, with the experts in RAM.** At about 3 bits the file is still larger than a 16 GB card, so the
  routed experts sit in system memory while attention and the shared parts run on the card (llama.cpp's `--cpu-moe`).
  Only 6.7B weights are read for each word, which is what makes that workable. Speed: unproven in our lab, as we have
  yet to test.
- **What we plan.** The routed experts (`ffn_up_exps`, `ffn_down_exps`): almost all of the file. Attention, the
  linear attention, the shared expert, the router and the multi-word (MTP) layer stay as in the stock file.
- **Both sides of the Fisher with no PyTorch model.** There is no transformers class for Nano, so both statistics come
  from Lamplight running the GGUF itself: each expert's inputs from the rows the router really sent it, and the output
  side from Lamplight's `llama-grad-stats` (the model run forward and backward, weights frozen), counted only on the
  words of the model's own answers. The shipped MXFP4 is one of the planner's choices, at no drift, so a tensor can stay
  exactly as Mistral shipped it.
- **No experts cut.** A cut model needs healing with checked lessons first. The cost of cutting each expert was kept
  for a later build.
- **Next: a trimmed build with HOPE and REAP.** HOPE picks which experts to cut as a set from how pairs of experts work
  together. Gathering HOPE's statistics on Nano needs one more Lamplight tool (each word's chosen experts and their
  output sizes), so it is not in this run. No expert in these files was cut with HOPE or REAP.

{INCLUDE wicktrim-method.md}

## How to run

These files are plain GGUF: every tensor is a standard llama.cpp type, with no new kernels. So llama.cpp and the apps
built on it should load them once they support Mistral 5 Nano (NemoChonk) (unproven in our lab, as we have yet to
test outside Lamplight). We measured them in [Lamplight](https://github.com/MouseWurX/lamplight) at commit `{ENGINE}`:

    ./build/bin/llama-server -m {FIRST_FILE} --jinja -ngl 99 --cpu-moe -c 65536

Mistral's recommended settings: temperature 1.0, top-p 1.0, min-p 0.005. Reasoning effort is set per request (low,
high or max; high by default).

{INCLUDE porting.md}

{INCLUDE live-ablation.md}

The dial has not been tried on Nano yet: its effect on this model is unproven in our lab, as we have yet to test.

{INCLUDE credits.md}

Made {DATE}. Licence: the Mistral 5 Ecosystem Open-Weight License, as Mistral's model (see `LICENSE.md`).

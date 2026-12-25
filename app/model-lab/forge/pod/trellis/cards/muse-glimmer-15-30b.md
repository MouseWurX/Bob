---
license: apache-2.0
base_model: {BASE}
base_model_relation: quantized
tags: [muse-glimmer, gguf, wicktrim, imatrix, mixed-precision, llama.cpp, 16gb]
---
# Muse Glimmer 1.5 30B, WickTrim GGUF

## Trimming the wick lets it burn brighter with less

WickTrim quants of [{BASE}](https://huggingface.co/{BASE}) (revision `{BASE_REV}`), made by MouseWurX.

**[Watch how WickTrim works (video)]({VIDEO})**

{PAPER_LINE}

**[Get WickTrim on GitHub](https://github.com/MouseWurX/WickTrim)**

- **The model is Meta's.** Muse Glimmer 1.5 30B is a dense model from Meta (about 27.9B text weights plus a 1.8B
  vision tower). It has 52 layers (three sliding-window layers to each global one), grouped-query attention (32 query
  heads, 2 key-value heads) and a 1M context, and reads pictures and video. Apache-2.0. All credit for what it knows
  and does is theirs. See [their card](https://huggingface.co/{BASE}).
- **We only changed how it is stored.** These files hold the text model. For pictures and video, use a projector
  (mmproj) file made from the same base, for example with Lamplight's converter (`convert_hf_to_gguf.py --mmproj`).

## The files

{TABLE}

KLD is the mean KL divergence of the next-word odds from the full BF16 model (lower is better; 0 is identical).
"Same top word" is how often both pick the same most likely next word. {ANSWERS_NOTE} Each WickTrim file spends the
same bytes on the planned tensors as the stock llama.cpp file on its row (both made from the same BF16 weights with the
same importance matrix), and every other tensor is identical to that stock file. Speed on home cards and job scores:
unproven in our lab, as we have yet to test.

## Why these choices

- **For 16 GB cards.** The 3-bit file is the size of stock IQ3_XXS (about 12 GB), which Lamplight ran whole on a
  16 GB card at about 47 words a second with a 150K to 180K chat. The 4-bit file (the size of IQ4_XS) is for 20 GB
  cards and up, or 16 GB with a short chat.
- **What we plan.** Every attention projection (including the output gate) and every feed-forward projection of all
  52 layers: almost all of the model's weight. The token table and the head stay as in the stock file.
- **Its widths fit every type.** Glimmer's widths (6656, 19968, 4096, 256) all divide by 256, so the planner can use
  every llama.cpp type from IQ2_XXS up to Q8_0.

{INCLUDE wicktrim-method.md}

## How to run

These files are plain GGUF: every tensor is a standard llama.cpp type, with no new kernels. So llama.cpp and the apps
built on it should load them once they support Muse Glimmer 1.5 (unproven in our lab, as we have yet to test outside
Lamplight). We measured them in [Lamplight](https://github.com/MouseWurX/lamplight) at commit `{ENGINE}`:

    ./build/bin/llama-server -m {FIRST_FILE} --jinja -ngl 99 -c 131072

{INCLUDE porting.md}

{INCLUDE live-ablation.md}

The dial has not been tried on Glimmer yet: its effect on this model is unproven in our lab, as we have yet to test.

{INCLUDE credits.md}

Made {DATE}. Licence: Apache-2.0, as Meta's model.

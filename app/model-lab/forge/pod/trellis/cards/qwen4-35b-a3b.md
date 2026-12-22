---
license: apache-2.0
license_link: https://huggingface.co/Qwen/Qwen4-35B-A3B/blob/main/LICENSE
base_model: {BASE}
base_model_relation: quantized
tags: [qwen4, qwen4_moe, moe, gguf, wicktrim, imatrix, mixed-precision, llama.cpp]
---
# Qwen4 35B-A3B, WickTrim GGUF

## Trimming the wick lets it burn brighter with less

Qwen's own [Qwen4-35B-A3B](https://huggingface.co/{BASE}) (revision `{BASE_REV}`), just quantized, by MouseWurX. Every file here
is the size of a stock llama.cpp file and stays closer to the full model. Text model only.

**[Watch how WickTrim works (video)]({VIDEO})**

{PAPER_LINE}

**[Get WickTrim on GitHub](https://github.com/MouseWurX/WickTrim)**

{GRAPH}

## Results ({DATE})

{TABLE}

KLD is the mean KL divergence of the next-word odds from the full BF16 model (lower is better; 0 is identical), over 32
pieces of 2,048 tokens. "Same top word" is how often both pick the same most likely next word. The code test is
llama.cpp's C and C++ source. The rounding and the importance matrix read other Wikipedia text and our own app's source,
not the test texts. Speeds are from the rented {CARD} the test ran on.
{SLOW}
Speed on home cards, how much context fits, and job scores: unproven in our lab, as we have yet to test.
{IST}
## The previous version: Uncensored

{PREV}

This page now starts from Qwen's own model. If you want fewer refusals, Lamplight can turn them down while the model runs, and back up
again, without changing the file: see live ablation below.

## How it was made

1. **The plan.** Each big weight matrix gets the standard llama.cpp type that keeps the total drift lowest, at exactly the bytes the
   stock file spends on them. We measured what each matrix costs at each type on the Uncensored version of this model, on work the
   model did itself. That version differs from Qwen's in 78 matrices, by about 5% each in the ones we sampled, so we kept its plan and then
   measured the finished files against Qwen's own model: those are the numbers above. Choosing types under an exact budget comes
   from ISTA DASLab's RCO.
2. **Written from Qwen's weights.** llama-quantize wrote every file from Qwen's BF16 weights, the stock files too, all with one
   importance matrix. The parts we don't plan (word tables, head, routers) are as in the stock file.
3. {ROUNDED}

No experts were cut and nothing was retrained.

## How to run it

Every tensor is a standard llama.cpp type, so llama.cpp and the apps built on it (LM Studio, Ollama, koboldcpp and others) should
load these files once they support Qwen 4. We measured them in [Lamplight](https://github.com/MouseWurX/lamplight) at commit
`{ENGINE}`; other engines are unproven in our lab, as we have yet to test.

    ./build/bin/llama-server -m {FIRST_FILE} --jinja -ngl 99 -c 32768 -ot per_layer_token_embd=CPU

Keep the n-gram table on the processor (`-ot per_layer_token_embd=CPU`): it is read a few rows at a time. Don't use
`--mlock`.

Qwen's recommended settings: thinking on: temperature 1.0, top-p 0.95, top-k 20; thinking off: temperature 0.7, top-p
0.8, top-k 20, presence penalty 1.5.

{INCLUDE porting.md}

{INCLUDE live-ablation.md}

{INCLUDE credits.md}

Made {DATE}. The model is Qwen's, and all credit for what it knows and does is theirs. Licence: Apache-2.0, as Qwen's model.

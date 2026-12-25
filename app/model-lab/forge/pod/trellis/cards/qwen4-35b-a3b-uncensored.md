---
license: apache-2.0
license_link: https://huggingface.co/Qwen/Qwen4-35B-A3B/blob/main/LICENSE
base_model: {BASE}
base_model_relation: quantized
tags: [qwen4, qwen4_moe, moe, gguf, wicktrim, imatrix, mixed-precision, uncensored, llama.cpp]
---
# Qwen4 35B-A3B Uncensored, WickTrim GGUF

## Trimming the wick lets it burn brighter with less

WickTrim quants of [{BASE}](https://huggingface.co/{BASE}) (revision `{BASE_REV}`), made by MouseWurX.

**[Watch how WickTrim works (video)]({VIDEO})**

{PAPER_LINE}

**[Get WickTrim on GitHub](https://github.com/MouseWurX/WickTrim)**

- **The model is Qwen's.** [Qwen4-35B-A3B](https://huggingface.co/Qwen/Qwen4-35B-A3B) is by the Qwen team at
  Alibaba: a 35B mixture of experts (256 experts, 8 used a word, about 3B active), 40 layers mixing gated delta-net and
  sparse attention, a large n-gram word table, and a 1M context. Apache-2.0.
- **The refusals were removed by [OpenUncensored](https://huggingface.co/{BASE})** with directional ablation: 78
  tensors changed (the residual writers of layers 8 to 33), everything else byte-identical to Qwen's files. All credit
  for that edit and its measurements is theirs.
- **We only changed how it is stored.** Every expert is kept. Text model only.

## The files

{TABLE}

KLD is the mean KL divergence of the next-word odds from the full BF16 model (lower is better; 0 is identical).
"Same top word" is how often both pick the same most likely next word. {ANSWERS_NOTE} Each WickTrim file spends the
same bytes on the planned tensors as the stock llama.cpp file on its row (both made from the same BF16 weights with the
same importance matrix), and every other tensor is identical to that stock file. Speed on
home cards and job scores: unproven in our lab, as we have yet to test.

## Why these choices

- **This base.** The owner wanted an uncensored Qwen 4 for a local agent, and OpenUncensored's edit touched the fewest
  tensors with published before-and-after numbers. If you'd rather keep Qwen's own model and turn refusals down only
  when you need to, see live ablation below.
- **About 3 and 4 bits.** The 3-bit file is for 16 GB cards, the 4-bit for 24 GB and up.
- **What we plan.** Attention, the linear-attention outputs, the routed experts and the shared experts: the parts where
  bits buy the most. The n-gram word table, the token table and the head stay as in the stock file: the table is read
  a few rows a word and lives in RAM, so squeezing it saves card memory only on paper.
- **No experts cut.** Cutting experts saves more space, but a cut model has to be healed with lessons, and we haven't
  checked those yet. The cost of cutting each expert, per kind of job, was measured and kept for a later build.
- **Next: a trimmed build with HOPE and REAP.** This run also kept HOPE's statistics for every MoE layer: how often each
  pair of experts is picked for the same word, weighted by their gates and output sizes. HOPE picks which experts to cut
  as a set, so two experts that do their work together aren't cut apart. A later trimmed build can choose its cuts from
  these numbers and our cut costs with no new pass over the text. No expert in these files was cut with HOPE or REAP.

{INCLUDE wicktrim-method.md}

## How to run

These files are plain GGUF: every tensor is a standard llama.cpp type, with no new kernels. So llama.cpp and the apps
built on it (LM Studio, Ollama, koboldcpp and others) should load them once they support Qwen 4 (unproven in our lab, as
we have yet to test outside Lamplight). We measured them in [Lamplight](https://github.com/MouseWurX/lamplight) at
commit `{ENGINE}`:

    ./build/bin/llama-server -m {FIRST_FILE} --jinja -ngl 99 -c 32768 -ot per_layer_token_embd=CPU

Keep the n-gram table on the processor (`-ot per_layer_token_embd=CPU`): it is read a few rows at a time. Don't use
`--mlock`.

Qwen's recommended settings: thinking on: temperature 1.0, top-p 0.95, top-k 20; thinking off: temperature 0.7, top-p
0.8, top-k 20, presence penalty 1.5.

{INCLUDE porting.md}

{INCLUDE live-ablation.md}

{INCLUDE credits.md}

Made {DATE}. Licence: Apache-2.0, as Qwen's model and OpenUncensored's edit.
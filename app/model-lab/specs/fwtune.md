# Spec: forward tune (forward-only weight edits, no training)

A spec for a Lab job that moves a squeezed or cut file back toward the full model it came from using only forward
passes: no training, no gradients, no lessons, minutes on the processor. Lightsmith builds the screen and the job; this
folder has the method, the recipe ([fwtune.json](fwtune.json)) and the reference program
([../fwtune/lab_fwtune.py](../fwtune/lab_fwtune.py)).

Idea credited: Lin Yao, "Do We Really Need an LLM for Weight-Space Programming? A Unified Forward-Only Optimization
Framework and Its Capability Boundaries" (FWSP, [arXiv 2611.34612](https://arxiv.org/abs/2611.34612)). FWSP is a fixed
recipe: probe the model with forward passes, find the layers at fault, apply one of four closed-form edits (O1 clip,
O2 project or add, O3 moment align, O4 ridge), and keep an edit only if a paired check on held-out data says it helped.
The paper reports that this fixed recipe chose the right edit 83% of the time against 33% for a 27B model driving the
same tools. There is no public code, the spread between runs is wide (about 9 points), and the paper itself says the
edits work best for narrow repairs. Our code is our own.

## Where it sits in our pipeline

| When | Arm | What it does | Cost at run time |
|---|---|---|---|
| Right after a squeeze (WickBook, WickTrim, stock) | **POST** (O3 moment align) | Per-channel gains that bring each matrix input's size back to the full model's, folded into the norm weights and the block scales | None: same bytes, same types |
| Right after a WickTrim cut | **POST** on the cut file | The same, with the cut model's full-precision parent as the reference | None |
| Before a cut or squeeze | **PRE** (O1 clip) | Clips the worst outliers in the full model so the squeeze loses less | None |
| Later | O4 ridge, O2 add | Need per-matrix inputs (Lamplight `llama-act-dump`, A14, Lamplight PR 89) and a refit of tensors kept at high precision; or a control vector | Control vector: one add a layer; to be measured |

It runs on the same machine as the squeeze, in minutes, after the squeeze step: on a rental, before the pod stops.

### Knowledge and behaviour are split

The paper proves an edit of this kind can't add something the model never learned ("frozen representation span"). We
don't ask it to. Facts the model never had come from the knowledge lookup ([knowledge-lookup/](knowledge-lookup/)):
keyword plus meaning search over our knowledge files, with lessons on using what was looked up. Forward tune only
restores what the squeeze took away. A file that tunes well and still misses facts is a lookup problem, not a tune
problem.

## POST, step by step

1. **Probe the full model** (forward only): Lamplight's `llama-imatrix` on the probe text gives every matrix input's
   per-channel mean square. The probe text is our tool-work calibration text, never the check or the neutral text.
2. **Probe the squeezed file** on the same text, same settings.
3. **Gains.** For each channel, `g = (full / squeezed) ^ (damp / 2)`, clamped to 0.8..1.25. `damp` 0.5 takes half the
   step a round, so the layers' effects on each other settle over rounds.
4. **Fold the gains where they cost nothing:**
   - `attn_norm` (feeds attention or the delta-net's inputs), `post_attention_norm` / `ffn_norm` (feeds the FFN),
     `ssm_norm` (the delta-net's gated norm, one weight per head size, so the gain is the geometric mean over heads),
     `output_norm`: F32 vectors, multiplied in place.
   - `ffn_down`'s inputs are `ffn_up`'s rows, so its gains multiply the scale fields of each block in that row (`d`, and
     `dmin` where the type has one). That is exact for Q4_0 to Q8_0, the K types and the I types with a block scale
     (IQ2_XXS, IQ2_XS, IQ2_S, IQ3_XXS, IQ3_S, IQ1_S, IQ4_NL, IQ4_XS). Other types (IQ1_M, TRL, WickBook) are left
     alone and logged. WickBook and WickTrim support is a next step: their row scales can take the gains the same way.
5. **Paired check:** drift (KLD) of the edited file against the full model on held-out tool text (`calib-test.txt`),
   32 chunks of 2048. A round is kept only if drift falls by at least 0.5%. The first round that doesn't stops the run.
6. **Final measure** on neutral text (wikitext-2 test), which was never used to choose: mean drift, paired per chunk
   against the untuned file (a gain counts only beyond 2 standard errors), same-top share, and `llama-bench` prompt and
   write speed (5 repeats).

## PRE, step by step

1. In the full BF16 model, rank the block matrices by `max|W| / median|W|`; take the top 10%.
2. Clip their weights to half that range (`0.5 * max|W|`).
3. Drift of the clipped full model on neutral text must stay under 0.005; else PRE is dropped.
4. Squeeze the clipped model with the same type, imatrix and type file as the stock squeeze, and compare it with the
   stock squeeze on the check text and on neutral text (paired).

## Gates (hard, no override)

- **Kept only if** check drift falls and neutral drift does not rise beyond noise. Otherwise the untuned file stands, and
  the report says why. That is a result, not a failure.
- **Speed:** the tuned file must be within noise of the untuned file's prompt and write speed on the same card
  (`llama-bench`, 5 repeats). POST and PRE change no type or size, so a speed change would mean a bug.
- **Real kernel:** every drift and speed number comes from Lamplight (`llama-perplexity`, `llama-bench`), never from a
  Python copy of the model.
- **Judged by jobs at the end:** drift picks; the 65 held-out jobs ([heldout-jobs-pack.md](heldout-jobs-pack.md)) decide
  whether a tuned file is better. Until then: unproven in our lab, as we have yet to test.

## What it needs

- The full model as GGUF (BF16 or F16), the squeezed file made from it, Lamplight's bin folder (`llama-imatrix`,
  `llama-perplexity`, `llama-bench`, `llama-quantize` for PRE), Python with numpy and Lamplight's `gguf-py`.
- Memory: one model at a time. A 4B full model probes in about 9 GB of RAM on the processor.
- Disk: one copy of the squeezed file per kept round (deleted as it goes); PRE adds one copy of the full model.

## Outputs

- The tuned GGUF (`<squeezed>-FT.gguf`), same size and types as its parent.
- `report.json`: summary lines, a table (file, check drift, neutral drift, same-top share, prompt and write speed),
  and the verdict with every round's gains, timings and paired numbers.
- Lineage on the result card: parent file, full model, probe text and its sha256, settings.

## First proof (npc, processor)

Qwen3.5 4B Heretic, stock IQ2_XXS (the Dec 3 npc file, wiki drift 0.559, tools 1.121), the Dec 3 references
(`base-wiki.kld`, `base-tools.kld`, 32 chunks of 2048), probe on `calib.txt` with the card off (`-ngl 0`) to show it
runs on the processor; drift and speed on the 5070 Ti. Both arms. Through the npc job queue. Results go in
[fwtune/](fwtune/) when they come back.

WICK-2 (TRL types) and WickBook files need step 4 taught their row scales first; the gains themselves don't change.

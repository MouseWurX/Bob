# Spec: GSQ-RCO, our default quant path

A spec for the Lab (Lightsmith builds the screen and the job runner; no Lab code here). Decided 8 Dec 2026: GSQ-RCO
becomes the default way we squeeze a model, because its files are plain GGUF types that run at full stock speed on
Lamplight and every other llama.cpp engine. WickBook stays research: it becomes a choice again only if a WickBook file
beats a GSQ-RCO file of the same size on both speed and quality, on a real card.

Credit: GSQ (Gumbel-softmax scalar quantization, IST Austria DAS Lab, arXiv 2604.18556, code github.com/IST-DASLab/GSQ,
Apache-2.0) and RCO (Riemannian constrained optimization for exact-budget bit allocation, Helcig and Alistarh, arXiv
2605.00649, code github.com/IST-DASLab/RCO, Apache-2.0). Their published files: the ISTA-DASLab GSQ-RCO GGUF collection
on Hugging Face (weights Apache-2.0, as the base model). Evaluation guide: github.com/IST-DASLab/GSQ-RCO-eval.

## What it is

Two parts, each one we had a weaker form of (Bob draft PR #365, Nov 26-27):

1. **RCO picks a type for every tensor under an exact byte budget**, by the end-to-end loss of the whole model, not by
   each tensor's own error. Our Nov 27 additive picker (sum of per-tensor errors) lost badly on Bill because those
   errors are on different scales (hyper-connection tensors looked 57% of the error and took the bytes from attention);
   RCO's learned, whole-model search is exactly the fix that run's notes asked for.
2. **GSQ rounds each tensor better inside its type**: GPTQ start, then the codes and scales are refined with a
   Gumbel-softmax relaxation. Our Qwen3-1.7B pilot (Nov 27) measured GSQ 16-24% lower KLD than GPTQ at the same size;
   on Bill it tied GPTQ (only 33 of 48 tensors done, inputs recorded on the processor by a bug).

What IST's Qwen 4 35B-A3B files use (their model card, 8 Dec): dense tensors (attention, output head) IQ4_XS, Q4_K,
Q5_K, Q6_K or Q8_0; routed experts Q1_0, IQ1_S, IQ1_M, IQ2_XXS, IQ2_XS, IQ2_S, IQ3_XXS or IQ3_S; shared experts and
hyper-connection mixers Q8_0; token embedding BF16; the n-gram table in a separate file (BF16 41 GB, or Q8_0 22 GB
"untested" by IST); the MTP layer Q4_K outside the search. Their per-tensor plan is in the repo's
`tensor-allocation/` folder. Builds and sizes: IQ2_S 2.75 bpw 13.4 GB, Q2_K_XL 3.00 bpw 14.5 GB, IQ3_XXS 3.25 bpw
15.5 GB (14.0 GB on the card), IQ3_S 3.50 bpw 16.6 GB. IST's task scores at IQ3_XXS: 100.2% of BF16 on their average
(AIME25, GPQA-D, LCB v6, TB 2.1, DeepSWE 1.1; reasoning xhigh; two of those single-seed).

All of those are stock llama.cpp types. Lamplight release 50 has every one of them (Q1_0 included), the Qwen 4
architecture, `--ple` for the n-gram table and draft-mtp. No engine change is needed.

## Is the code public? (checked 8 Dec 2026)

- **RCO bit planner: yes.** github.com/IST-DASLab/RCO, Apache-2.0: `scripts/run_quantize.sh` (a GPTQ database of each
  tensor at each width), `run_search_quant.sh <model> <db> <bits>` (the search; writes `assignment.json`, a width per
  tensor), `run_build_checkpoint.sh quant ...`, and an expert-pruning search (`run_search_prune.sh`). Its outputs are
  fake-quant BF16 or vLLM compressed-tensors checkpoints, widths 2 to 8, not GGUF types. It was shown on Qwen3-8B and
  OLMoE; Qwen 4 is not named.
- **GSQ rounding: yes**, github.com/IST-DASLab/GSQ, Apache-2.0. It can refine a public GGUF K-quant file (their example:
  unsloth Qwen3-8B Q2_K) and write it back in the same K-quant type. I-quant write-back is not described. Big MoE runs
  need big cards (their notes: Qwen3-30B-A3B on 4 x H200).
- **GGUF glue: partly.** github.com/IST-DASLab/gptq-gguf-toolkit packs GPTQ results into GGUF and stitches a file from a
  per-tensor plan (`--bit_width_configuration` JSON, or an EvoPress search through `config_converter.py` and
  `gguf_stitcher.py --config`). It writes K-quants only (Q2_K to Q6_K, plus Q4_0), and lists MoE experts as future work.
  No licence named on the page we read; check before copying code.
- **GPTQ-2D** (MIT, from the Lightwell scan of IST's repos): a small, cheap rounding method worth a Lab recipe of its
  own. Unproven in our lab, as we have yet to test.
- **Not public as far as we can see:** the step that turned RCO's plan into the GGUF types of IST's Qwen 4 files
  (I-quants, Q1_0 experts). We have their resulting per-tensor plan, which is enough to rebuild a file of the same types.

## The Lab: three jobs, in the order to build them

### 1. Get a GSQ-RCO file (default for any model IST has published)

The common case and the cheapest: no compute, a download.

| Field | What | Default |
|---|---|---|
| Model | A model family in the catalog | the selected model |
| Size | One of the published builds, shown with GB on the card and GB total | the biggest that fits the card with 2 GB spare |
| Word table | For Qwen 4: IST's BF16 table, or the small table from the model's current file | see below |

Steps: list the builds of the ISTA-DASLab repo (or a community GSQ-RCO repo the owner has added), pin the repo commit,
download, check each file's sha256 against the repo's record, run the quick check ([quick-check.md](quick-check.md)),
then offer it as the model's file. Qwen 4's n-gram table is passed with `--ple`; it lives on the drive and is read as
needed, so it does not need RAM to match its size, but the BF16 table needs 41 GB of drive. The first rental showed
unsloth's 11.5 GB table gives the same quality as IST's BF16 one, so the small table is the default.

Community uploads of GSQ-RCO files of uncensored models exist (Abiray, tanarchy, alesha-pro on Hugging Face). The Lab
treats them like any third-party file: pinned commit, sha256, quick check, and our weight-diff check against the
official base before use. Unproven in our lab, as we have yet to test any of them.

### 2. Make a GSQ-RCO file from IST's plan (models IST has published, but our own weights)

For our own builds of a model IST has done (a healed or LoRA-tuned Qwen 4, an uncensored one): same architecture, same
tensor names, so IST's per-tensor plan applies as it is.

Steps: read IST's `tensor-allocation` file for the chosen build, make an importance matrix on our own lesson text
(Lamplight `llama-imatrix`, the heal two-thirds lessons plus 25% wiki, never held-out jobs), then `llama-quantize` with
one `--tensor-type` per tensor from the plan. Then GSQ's K-quant refine on the K-quant tensors (dense parts) where it
fits the card; the I-quant and Q1_0 experts keep imatrix rounding until GSQ writes those types. Quick check against the
model's Q8_0, then the full checks for a file that will be the default.

This loses GSQ's learned rounding on the experts, so the file will drift more than IST's own file of the same plan.
How much: unproven in our lab, as we have yet to test. The quick check shows it; if the loss is big, job 3 is the path.

### 3. Make a GSQ-RCO file from scratch (models IST has not done: our cuts, other families)

The full path: RCO's search for the plan, then GSQ rounding.

Steps: (a) RCO `run_quantize.sh` builds the per-tensor database on the BF16 model; (b) `run_search_quant.sh` at the
target bits writes `assignment.json`; (c) map each tensor's width to a GGUF type (the table below; this mapping is ours,
since IST's is not public); (d) `llama-quantize` with those types and an imatrix (for dense models whose plan is all
K-quants, gptq-gguf-toolkit's stitcher can do (d) with GPTQ rounding instead); (e) GSQ refine where the type allows;
(f) quick check, then full checks.

Width to type (ours, to be checked against IST's plans): 1 -> Q1_0 or IQ1_S, 1.5 -> IQ1_M, 2 -> IQ2_XXS, 2.3 -> IQ2_XS,
2.5 -> IQ2_S, 3 -> IQ3_XXS, 3.5 -> IQ3_S, 4 -> IQ4_XS or Q4_K, 5 -> Q5_K, 6 -> Q6_K, 8 -> Q8_0. Keep IST's floors as
hard limits the search cannot go under: shared experts and hyper-connection mixers Q8_0, token embedding BF16,
attention at least IQ4_XS (our Nov 27 Bill run is the warning of what happens without floors).

Where it runs: a rented card through the Forge and kit-common's safety (dollar cap only, live pack, stall watchdog).
RCO's database and GSQ on a 35B MoE are multi-card jobs by IST's own notes; the Lab shows a measured price before
asking. Nothing here fits a 16 GB home card.

## What every job writes

The report JSON per Lightsmith's recipe contract (`step` and `progress` lines; `summary` lines and a `table`): one row
per file with name, GB on the card, GB total (with the word table), bits a weight, mean and median KLD and same top word
against Q8_0 (kld.md settings), perplexity, prompt and write speed on the target card, MTP speedup at the best draft
length, and the file's source (repo and commit, or plan and imatrix). The current default file of the same model is
always in the table beside it.

## Steps that can follow

- **Forward tune** ([fwtune.md](fwtune.md), Bob PR 482): a no-training step on the processor that folds per-channel gains
  into the norm weights and block scales of the squeezed file. Same bytes, same speed, and it already edits every stock
  type GSQ-RCO files use. Offered after jobs 1 to 3 as "Forward tune it", off by default, kept only if the quick check
  shows less drift than the file it started from. On a stock IQ2_XXS (Qwen3.5 4B Heretic, owner's PC, 3 rounds, 8 Dec)
  it cut tool-text drift 1.121 -> 1.031 (-8%) and wiki drift 0.5585 -> 0.5346 (-4.3%, paired -0.024 +- 0.003) at the
  same speed (prompt 11,498 vs 11,577, write 268.7 vs 269.0 t/s); the full-model probe took 74 s on the processor
  (Bob PR 482, specs/fwtune/README.md). Probe on calibration text by default: probing on job text gave the same job-topic
  drift (within 1.5%) but lost the wiki gain (0.558 vs 0.535). Its gain on a GSQ-RCO file: unproven in our lab, as we have yet to test (next:
  IST's Qwen3.5-4B-GGUF-GSQ).
- **Heal** ([heal.md](heal.md)) does not apply: stock types have no scale vectors for it to tune.

## When it becomes the default for a model

All four, on the owner's card class (16 GB) or the held-to-16 GB rental:
1. Write speed at least the current default's (plain and with MTP at its best draft length).
2. Prompt speed at least 0.95 times the current default's.
3. Quality no worse than the bar in [quality-bar.md](quality-bar.md) against the next bigger file, and the 65 held-out
   jobs for the final pick.
4. The file loads and answers the publish gate questions.

The first check (8 Dec, L40S, $0.65; [results](../forge/pod/gsq/results-2026-12-08.md)): on a card held to 16 GB, IST's
Qwen 4 35B IQ3_XXS writes 121 t/s and reads 2,600-3,300 t/s where UD-Q4_K_XL spills (6.9 / 557 on that pod's CPU).
Quality at 15.5 GB vs 24.7 GB: mean KLD 0.123 vs 0.036 against Q8_0, PPL +1.4% vs +0.2% (inside the 3% bar). Unsloth's
11.5 GB word table matches IST's 41 GB one, so the Lab defaults to the small table. MTP does not fit beside IQ3_XXS at
16 GB (plain is faster). Still to do before it is the default: the same-size test against UD-IQ3_XXS, the owner's PC,
and the held-out jobs.

## WickBook against it

WickBook is compared only at the same bytes as a GSQ-RCO file (same GB on the card, same word table), on the same card,
by the same report. It is offered as a choice again only if it wins on both speed and quality. Until then the Lab's
quant screens default to GSQ-RCO and show WickBook under research.

## Planned: the deciding test against WickBook (held, 8 Dec)

Question: does a GSQ-RCO-style file of Qwen3.5 4B Heretic at the stock IQ2_XXS bytes (2.10 bits) reach WickBook's median
wiki KLD against BF16 (WB-A 0.166; stock IQ2_XXS 0.349, IQ2_S 0.188) at stock speed? If yes, WickBook stays research.

No public tool writes a true GSQ-RCO file at 2.10 bits: GSQ refines only K-quant GGUFs (IST's Qwen3.5-4B file is GSQ on
unsloth's Q2_K_XL, stock Qwen3.5-4B), and IST's I-quant writer is not public. RCO's planner is (IST-DASLab/RCO, commit
9a1e09c0, Apache-2.0), and its search prices each option through `bitwidth_map` (bits times the tensor's share of
parameters), so it can search over real GGUF types. So the test is RCO's plan over stock types with imatrix rounding;
GSQ's learned rounding would only improve it. A pass is decisive; a miss is not final against IST's full method.

Steps: (1) llama-quantize the 4B at IQ1_M, IQ2_XXS, IQ2_XS, IQ2_S and IQ3_XXS with one imatrix, dequantize them into
RCO's weight store (new adapter for `src/store.py`); (2) RCO search at 2.10 bits, KL objective, the WickBook calib text;
(3) llama-quantize with one `--tensor-type` per tensor, bytes checked against stock IQ2_XXS; (4) median wiki KLD against
BF16 with the WickBook ladder's settings, and llama-bench beside stock IQ2_XXS and IQ2_S. Where: one A40 rental (the
WickBook card), about 1 to 1.5 hours, cap $2; not npc, because the search holds a copy per option in RAM (more than
32 GB). Held until the owner's Claude usage resets (8 Dec).

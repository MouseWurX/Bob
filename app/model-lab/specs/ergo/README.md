# Spec: Wicked Ergo (a WickTrim + WickBook build of Ergo 1.1T)

Written 7 December 2026 by the Models project, on the owner's ask ("how much would it cost to make a wicked ergo?").
Plan and cost only: nothing has run, nothing is rented. Every size, time and gain here is an estimate, unproven in our
lab, as we have yet to test. The cost card goes to the owner after WickBook's 4B ladder results are in, and nothing is
spent without his go.

## The model

Amazon Ergo (`Amazon-FMR/Ergo`, released 1 December 2026, Amazon Ergo Open-Weights License: running, changing and
sharing allowed under its use policy). From its `config.json`:

| Part | Shape | Parameters |
|---|---|---|
| Layers | 64: 1 dense block, then 63 MoE blocks | |
| Attention | GQA, 64 query heads, 8 KV heads, head 128, Q/K RMSNorm; local window 512 with RoPE (theta 1e6), every 4th layer global with no RoPE | about 9.7B |
| Routed experts | 256 per layer, 8 active, sigmoid top-k (DeepSeek-style balance bias), routed scale 2.83; each expert up + down, ReLU², width 4096, output RMSNorm | about 1,082B (98%) |
| Shared expert | one per MoE layer, width 8192 | about 8.5B |
| Dense block | width 32768 | about 0.5 to 0.8B |
| Word table and output head | 262,144 x 8192 each, not tied | about 4.3B |
| Total / active | | about 1,105B / about 55B |

Weights ship as MXFP4 (626 GB), MXFP8 (1.17 TB) and BF16 (2.22 TB, `Amazon-FMR/Ergo-bf16`). Transformers runs it
(`ErgoForCausalLM`), so the PyTorch steps can use it. llama.cpp and Lamplight cannot run it yet.

## What "wicked" means here

1. **Merge near-twin experts.** In each layer, experts whose router rows and weights are close (cosine on weights and on
   their outputs over the observation text) merge into one, weighted by use. Credit: expert merging as in HC-SMoE
   (Chen et al. 2024) and M-SMoE (Li et al. 2023).
2. **Cut idle experts** (WickTrim's 0-bit choice): experts the router seldom picks on our text are removed, scored by
   REAP (Lasby et al. 2025: router weight times output size), with the cut sized by the drift it adds.
3. **WickBook bits** for the kept routed experts: about 1.75 to 2.0 bits a weight (WBH1_L to WBH2_XXS). Attention,
   shared experts, dense block, router and the two word tables stay at about 4.5 bits (our mixer rule).
4. **Heal**: tune only scales (and, if the 4B ladder shows it helps, the WickBook books) toward the full Ergo's odds on
   scorer-passed lessons plus the neutral mix in [../open-sets.md](../open-sets.md).

Active experts stay at 8. Top-6 is one test arm on the measuring step (about 20% less work a word); it does not change
the file size.

## Sizes (estimates)

The always-used parts (about 23B) at about 4.5 bits are about 13 GB in every build.

| Routed experts kept | Experts at 1.75 bits | at 2.0 bits | Whole file |
|---|---|---|---|
| 50% (128 a layer) | 118 GB | 135 GB | 131 to 148 GB |
| 30% (77 a layer) | 71 GB | 81 GB | 84 to 94 GB |
| 20% (51 a layer) | 47 GB | 54 GB | 60 to 67 GB |

The owner's PC has 16 GB of graphics memory and 32 GB of RAM, so none of these fit in memory. They would run there
only with Lamplight's experts-from-drive mode (LLAMA_MOE_DRIVE, off by default), reading about 6 to 7 GB of experts a
word before cache hits. Expect a few words a second at best. Unproven in our lab, as we have yet to test.

Target for the first build: about 30% kept after twin merges, at WBH1_XL (1.8 bits): about 87 GB.

## Steps, card and cost

Card: one 8 x H200 pod (1,128 GB of graphics memory; MXFP4 Ergo is 626 GB). Price read 3 December: H200 $5.29 an hour,
so about $42 an hour for the pod. Disk: a 3 TB network volume for a few days, about $10. Recheck prices on the day.

| Step | What | Hours | Cost |
|---|---|---|---|
| 0 | Free: CPU self-tests, cloud dry run of the kit at real data type on a 2-layer slice | 0 | $0 |
| 1 | Canary: 2 layers on one H200, every new step (observe, merge, WickBook, heal) once | 2 to 4 (1 card) | $10 to $21 |
| 2 | Download MXFP4 (626 GB) through kc_download, load | 1 | about $45 |
| 3 | Observe: router use, REAP scores, twin similarity, and the full model's top-32 odds on the heal and check text (saved, so the teacher never loads again) | 3 | about $130 |
| 4 | Merge twins, cut idle experts, write the cut model in BF16 (about 330B) | 1.5 | about $65 |
| 5 | Statistics for WickTrim and WickBook on the cut model (per expert) | 10 to 24 | $420 to $1,020 |
| 6 | WickBook books and codes, planner picks bits | 4 to 8 | $170 to $340 |
| 7 | Heal | 3 to 6 | $130 to $255 |
| 8 | Check drift against the saved odds, publish gate, write GGUF, private upload (about 90 GB) | 2 | about $85 |
| | **Total, steps 2 to 8** | **about 25 to 46 pod hours, 2 to 3 days** | **about $1,045 to $1,940** |

Ask for a cap of $2,200 for steps 2 to 8 and $25 for the canary, as two separate gos. The RunPod balance (about $200 on
3 December, $20 kept free) does not cover the full run; the owner would need to add about $2,000.

Step 5 is the biggest unknown: the Qwen 4 35B statistics were estimated at about 10 hours on a smaller pod. Fewer text
tokens for rare experts, or reusing step 3's observations, may cut it. The canary measures it before the big go.

## Before any spend

1. Lamplight runs Ergo (new architecture), reads WickBook tensors, and runs experts from the drive for it. Asked of the
   Lamplight project.
2. The Lab lists Ergo in its family table and runs these steps as Lab jobs (the owner's rule: real work runs through
   our tools, and any model Lamplight runs the Lab must fully support). Asked of the Lightsmith project.
3. WickBook passes its own gates on the 4B ladder first (fake-quant KLD at most 0.172, 0.13 after the heal).
4. Kit uses kit-common: safety.sh, dollar caps only, stall watchdog, kc_download for every download, live packing.

## Quality check

Drift against the full Ergo on held text (KLD median and mean, same top word) from step 3's saved odds, then the
quick screen (two-tier testing), then the 65 held-out jobs on a rented card if the quick screen passes. The full Ergo
is the bar, not a stock quant: there is none yet.

## Two-card target (added 7 December 2026, the owner's ask)

For serverless on 2 x H200 (about 280 GB, about 240 GB for weights after context). With WickBook at a true 2.0 bits a
weight (scales counted) and the always-used parts at about 13 GB, the routed experts can keep about 845B to 900B
parameters: **about 200 to 215 experts a layer kept, a cut of only 15 to 22%**. At 1.75 bits almost nothing needs
cutting (about 250 GB uncut, just over). First target: about 200 kept, WBH2_XXS, about 225 GB.

### Community work to start from or beat (checked 7 December 2026)

| Who | What | Size | Measured quality | Use for us |
|---|---|---|---|---|
| [nota-ai/Amazon-Ergo-Global-Pruned-15](https://huggingface.co/nota-ai/Amazon-Ergo-Global-Pruned-15) | 15% of experts cut, per-layer counts 200 to 256 (layers 1, 2, 62, 63 kept whole), MXFP4 kept bit-exact | 503 GiB | average 85.64 vs 88.18 full (-2.5); AIME -10, LiveCodeBench -5.5, GPQA -3 | Start point: about our cut. Skips our cut step. |
| [goutam/Ergo-REAP-192E-MXFP4](https://huggingface.co/goutam/Ergo-REAP-192E-MXFP4) | REAP, 192 of 256 kept every layer, kept-expert list published | 482 GB | none given | Second start point, or its kept list as a check on ours |
| [tedin7/ergo-compact-lab](https://github.com/tedin7/ergo-compact-lab) and [Tomd7/Ergo-1.0-Compact-GGUF](https://huggingface.co/Tomd7/Ergo-1.0-Compact-GGUF) | REAP + rarity weighting + SPARE per-layer budget, about 167.5 kept, IQ2_XXS experts | 207.5 GB | 81.3% vs 90.1% on its 364-task set (90% kept); HumanEval 86.6 vs 95.7 | The bar to beat at the same size. Runs on llama.cpp with PR 33735 (per-layer expert counts) or antirez/ds4. |
| [r3352/Ergo-R192Fast-2x-DGX-Spark](https://github.com/r3352/Ergo-R192Fast-2x-DGX-Spark) | 192 kept, IQ2_XXS/IQ1_M experts | 194 GiB | no drift numbers | Another bar; shows a patched llama.cpp runs Ergo |

None publish per-expert usage or REAP scores, so our observe step still runs, but shorter. The IQ-quantized GGUFs are
not a start for WickBook (squeezing an already-squeezed file); the MXFP4 cuts are.

### Cost for the two-card build (estimates, same 8 x H200 pod, about $42 an hour)

| Step | Hours | Cost |
|---|---|---|
| Canary (2 layers, one H200) | 2 to 4 | $10 to $21 |
| Download full Ergo MXFP4 (teacher) and the Nota 15% cut | 1.5 | about $65 |
| Observe: usage, teacher top-32 odds, check Nota's cut against our scores | 2 to 3 | $85 to $130 |
| Statistics (work grows with active size, about the same as before) | 10 to 24 | $420 to $1,020 |
| WickBook codes (about 2.7 times more kept weights than the 87 GB plan) | 11 to 22 | $465 to $930 |
| Heal | 3 to 6 | $130 to $255 |
| Check, GGUF, private upload (about 225 GB) | 3 | about $130 |
| **Total, without the canary** | **about 30 to 60 pod hours** | **about $1,295 to $2,530** |

Cap $2,800 plus $25 for the canary. It costs more to make than the 87 GB build because far more experts are squeezed,
but it keeps far more of them: the 15% cut alone measured -2.5 points against -8.8 for the 167-expert IQ2 cut.
Lamplight: port the upstream llama.cpp Ergo support and PR 33735 (per-layer expert counts) rather than writing them.

### Second arm: 50% REAP at about 3.3 bits, judged with knowledge lookup on (added 7 December 2026)

The owner's idea: we have a knowledge lookup system (keyword plus embedding search), and REAP's losses fall mostly on
rare facts, so a deeper cut with more bits a weight may beat a mild cut at 2 bits once lookup is on.

- 128 experts a layer kept (REAP), WQH3_M / WBH3_M (3.3 bits): experts about 223 GB, whole file about 236 GB. Fits
  2 x H200 with little room; WBH3_S (3.0 bits) is about 216 GB if context needs more.
- Judge both arms twice: lookup off and lookup on (the same index and tool for both). Losses outside facts (Nota's 15%
  cut lost 10 points on AIME and 5.5 on LiveCodeBench) are not fixed by lookup, so coding and maths decide.
- Shares download, observe and statistics with the 2-bit arm (statistics are taken on the uncut model). Adds: cut 1.5 h,
  codes 6 to 13 h, heal 3 to 6 h, check and upload 2 h: about 12.5 to 22.5 pod hours, $530 to $955.
- Both arms together: about $1,825 to $3,485, cap $3,800. Canary for both arms on 2 layers: $15 to $30.

Not routing to an expert (a router mask) keeps it in the file, so it saves no memory. A useful halfway step for
Lamplight: skip masked experts at load time. Then one file can be tried at several cut levels on a real card before we
write a cut file. Unproven in our lab, as we have yet to test.

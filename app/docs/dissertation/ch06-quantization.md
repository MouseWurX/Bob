# Chapter 6. Quantization: squeezing a brain into a home PC

*Added 29 November 2026. It gathers the squeezing work that was spread over chapters 11 and 13 (formerly 9 and 11), and adds the findings of 26 to 30 November. Nothing measured has been changed in the move. How a test is run is in chapter 4; the speed of the packed files is in section 5.8.*

## 6.1 Introduction and research question

Quantization stores each weight in fewer bits, so a brain fits a smaller card. Section 2.2.1 treated it as a fixed condition of local inference. That stopped being true for this project: no released brain of the size Bob needs fits a 16 GB card with 32 GB of RAM at the bits it is published in, so the squeezing itself became part of the work. The question of this chapter is: **at a fixed file size, which way of squeezing keeps a brain closest to its full self, and does that closeness carry over to Bob's jobs?**

The answer so far, in short: how the bits are rounded matters far more than how many there are, and closeness on text does not yet show up as better job scores on small brains.

## 6.2 Prior work this chapter builds on

Every method below was invented by others. We built our own tools from their papers, and where our results differ from theirs, the difference is ours to explain.

- **GPTQ** (Frantar, Ashkboos, Hoefler and Alistarh, 2022). Rounds a layer's weights one column at a time, and uses second-order information from real inputs to push each column's rounding error onto the columns not yet rounded. It made 3- and 4-bit models practical. [arXiv:2210.17323](https://arxiv.org/abs/2210.17323)
- **QuIP and LDLQ** (Chee, Cai, Kuleshov and De Sa, 2023). Shows that rounding goes better when the weights and their input statistics are "incoherent", and gets there with random rotations. Its rounding rule, LDLQ, is the optimal member of a family of adaptive rounding methods that includes GPTQ. [arXiv:2307.13304](https://arxiv.org/abs/2307.13304)
- **QuIP#** (Tseng, Chee, Sun, Kuleshov and De Sa, 2024). Replaces QuIP's rotations with the faster randomized Hadamard transform and rounds groups of weights to points of the E8 lattice, which made 2-bit models usable. [arXiv:2402.04396](https://arxiv.org/abs/2402.04396)
- **QTIP** (Tseng, Sun, Hou and De Sa, 2024). Codes long runs of weights with a trellis, a path through a small state machine, so a code can be much longer than a lattice point at the same bits and decode fast. These are the "trellis" codes of this chapter. [arXiv:2406.11235](https://arxiv.org/abs/2406.11235)
- **YAQA** (Tseng et al., 2025), "Model-Preserving Adaptive Rounding". Rounds each layer to keep the whole model's output close, not only the layer's own output, using an estimate of the second-order effect on the model's final odds from both the input and the output side. [arXiv:2505.22988](https://arxiv.org/abs/2505.22988)
- **NariQ** (Kim, 2026). A recent system that combines trellis codes, Hadamard rotations and YAQA rounding with a different bit width per part, picked by measured loss, plus a "banded" output head. It publishes packed files and a llama.cpp fork, but not its quantizer. Its claim that 3 bits a weight matches the full brain on agent tasks is unproven in our lab, as we have yet to test. [arXiv:2611.26157](https://arxiv.org/abs/2611.26157)

llama.cpp's own types (Q2_K to Q8_0, the IQ types, and Q2_0) are the baseline everything here is measured against, and Bob's published files use them.

## 6.3 How squeezing is measured

- **Drift from the full brain.** The main screen is the mean KL divergence (KLD) of the squeezed brain's next-token odds from a reference, on wikitext-2 text. The reference is BF16 or Q8_0, and each table says which. Lower is closer. Two plainer numbers go with it: how often the top token is the same ("same top"), and the ratio of perplexities.
- **Size.** Sizes are whole files in GB, or bits per weight of the linear layers with their scales ("sides") counted, so methods are compared at the same size.
- **Jobs.** A screen is not a job. Where a file was also run on the 65 held-out Bob jobs (section 4.6), that is reported, and lossy squeezes are judged on jobs by the absolute gate of section 4.3.3.2.
- **One run each** unless a row says otherwise. Small brains (0.6B to 4B) are used first, because they are cheap and fail loudly; that a finding holds for big brains is not assumed.

## 6.4 Why stock 2-bit files of Flash-Next came out too big (23 to 24 November)

**The 2-bit size story, told straight.** The first IQ2_XXS of Bobert came out at 65.8 GB, far above what a 2-bit file of a 101B brain should be. Two parts of Flash-Next have shapes llama.cpp's usual 2-bit types do not fit:

- **The down experts are 640 numbers wide.** The IQ2 types work in blocks of 256, and 640 does not divide by 256, so these fell back to about 4.5 bits (about 17 GiB instead of about 8). llama.cpp b12359 also has Q2_0, 2.25 bits in blocks of 64, and 640 divides by 64. MouseWurX pointed out that the published Flash-Next files ship at 2 bits. The fix forces the down experts to Q2_0 in IQ2_XXS and IQ2_M (commit beaf0db5 on branch claude/project-thread-et6g5x). It was proven first on a tiny test file with the same widths, quantized with the real llama-quantize b12359: the down experts came out Q2_0, gate and up IQ2_XXS.
- **The word-pattern table is 160 numbers wide.** Every 2- and 3-bit type needs rows of 64 or 256, so the smallest type that fits is Q4_0, about 4.5 bits, about 27 GiB. It was Q4_0 in the first file too. It had been said during the night that this table would be cut to 2 bits; that was said before it was checked, and it was wrong. Unsloth's files end in a 28.8 GB part, which matches the table's size, but their tensor types were not read, so whether they solve this differently is not known.

The table costs drive space, not memory: Bob reads only a few rows of it per word, straight from the drive. Predicted sizes, and the memory each IQ2_XXS needs without the table:

| Cut | IQ2_XXS | IQ2_M | Q3_K_M | IQ4_XS | Q4_K_M | Memory at IQ2_XXS |
|---|---|---|---|---|---|---|
| Bobert 80% | 56.8 GB | 61.9 | 80.6 | 83.4 | 103 | about 28 GB |
| Riker 70% | 53.6 GB | 58.3 | 74.4 | 76.9 | 95.7 | about 25 GB |
| Bill 60% | 50.4 GB | 54.6 | 68.3 | 70.4 | 88.4 | about 21 GB |

For scale, Unsloth's full Flash-Next UD-Q2_0 is 70.5 GB.

**What the pods made (24 November).** Every file was checked against the publish gate on the pod: size within about 10% of the prediction, it loads, and it answers "the capital of France" and "17 + 25" sensibly. Sizes are from the checked repo listings (log `app/docs/flashnext-cuts-log.md`).

| Cut | IQ2_XXS | IQ2_M | Q3_K_M | IQ4_XS | Q4_K_M |
|---|---|---|---|---|---|
| Bobert 80% | 56.75 GB, pass | 61.0, pass | 81.65, pass | 84.4, passed but lost when the pod's disk filled | not made |
| Riker 70% | 53.53, pass | 57.28, pass | 75.4, pass | 77.85, pass | 95.01, pass |
| Bill 60% | 50.30, **failed** ("France." and "25"), not uploaded | 53.56, pass | 69.16, pass | 71.3, pass | 86.96, pass |

Every measured size landed within 2% of its prediction, so the Q2_0 fix did what it should. The gate also did its job: it kept a broken file from going up.

**Why Bill's IQ2_XXS broke.** Flash-Next has small hyper-connection mixers in every layer (`hc_attn`, `hc_ffn_down` and their inject parts). llama.cpp b12359 squeezes them to IQ2_XXS along with the experts, as its quant log for this file confirms. Bobert's and Riker's IQ2_XXS files passed the gate with the same treatment, so why Bill alone broke is not yet known; the deepest cut may simply have the least to spare. A mixed-bit retest kept those mixers higher (KLD against Bill's own Q8_0, wikitext-2, 24 chunks of 512; PR #347, commit c6ebf49):

| Bill file | Size | KLD | Same top | Perplexity ratio |
|---|---|---|---|---|
| IQ2_XXS (mixers at 2 bits) | 50.30 GB | 2.437 | 43.1% | 7.64 |
| MX2_S (mixed bits) | 51.93 GB | 1.016 | 63.4% | 1.84 |
| IQ2_M | 53.56 GB | 1.336 | 57.2% | 2.44 |
| MX2_M (mixed bits) | 54.08 GB | 0.818 | 67.4% | 1.53 |
| MX3_S (mixed bits) | 58.68 GB | 0.593 | 72.5% | 1.27 |

![Figure 6.1: mean KLD against file size for Bill, stock llama.cpp types against mixed-bit files](figures/bill-mixed-bits.svg)

*Figure 6.1. The mixed-bit retest from the table above. MX2_S is smaller than IQ2_M and closer; MX2_M is about the same size and closer still.*

So a mixed-bit file smaller than IQ2_M beats it on every screen. The MX files are not published. These screens are far from full quality at every size, and screens are not job scores.

## 6.5 Better rounding at the same size: GPTQ and GSQ (25 to 27 November)

llama.cpp b12359's Q2_0 stores each weight as one of the codes -1, 0, 1 and 2 times one 16-bit scale per 64 weights. Its stock writer sets the scale from the largest weight, so the code 2 is never used, and it ignores the importance matrix. Better-rounded codes fit the very same type, so better rounding is free in size. Our own Q2_0 writer matches llama-quantize byte for byte, and two better rounders were built on it: GPTQ (section 6.2) and GSQ, a learned rounding.

**Pilot on Qwen3-1.7B** (only the down projections at Q2_0; KLD against Q8_0, whose own KLD is 0.003):

| File | Stock rounding | GPTQ | GSQ |
|---|---|---|---|
| A, 1.89 GB: KLD (same top) | 3.36 (37%) | 0.38 (77%) | 0.32 (79%) |
| B, 1.34 GB: KLD | 12.33 | 0.88 | 0.67 |

**On Bill, the 60% cut** (all files 51.93 GB, KLD against Bill's Q8_0, rented RTX PRO 6000, $16.14):

| Bill file | KLD | Same top | Publish gate |
|---|---|---|---|
| MX2_S, mixed bits, stock rounding (section 6.4; 1.016 in the first run) | 1.00 | 63.7% | |
| MG2_S, down experts rounded by GPTQ | 0.590 | 72.5% | pass |
| MQ2_S, 33 of 48 down experts by GSQ, the rest by GPTQ | 0.595 | 72.7% | pass |

So GPTQ on the down experts gives Bill, at 51.93 GB, the closeness that stock rounding only reaches at 58.68 GB (MX3_S, KLD 0.593). GSQ gave no more than GPTQ on Bill and took about 4.5 minutes a tensor against GPTQ's 24 minutes for all of them. The files and logs of that run were lost when the pod deleted itself before its cap; nothing was uploaded, and the kit now saves the pod's logs every 30 minutes. A rule-based bit picker (RCO) lost to the mixed-bit recipe on Bill (KLD 3.56 against 1.01), because the mixers' errors do not add up the way the picker assumes.

How GPTQ files do on Bob's jobs is unproven in our lab, as we have yet to test.

## 6.6 Trellis codes: LDLQ against YAQA (28 November)

Our trellis maker (draft PR #365) codes every linear layer with a QTIP-style trellis (section 6.2), rounds it by LDLQ or by YAQA, and runs the search on the card. Lamplight reads the files back exactly (KLD about 0 against a float copy of the same codes). The first tests used Qwen3-0.6B at 2 bits, every linear layer squeezed, on one rented RTX 4090. KLD is against BF16 on wikitext-2.

| File | Bits a weight (linears) | File size | KLD | Same top | Perplexity ratio |
|---|---|---|---|---|---|
| Stock Q2_K | 2.625 | 0.481 GB | 9.22 | 0.9% | 5,547 |
| Stock Q2_0 | 2.250 | 0.461 GB | 14.98 | 0.0% | broken |
| Q2_0, GPTQ rounding | 2.250 | 0.461 GB | 1.652 | 45.6% | 4.26 |
| Trellis, LDLQ | 2.046 | 0.450 GB | 1.021 | 52.9% | 2.33 |
| Trellis, YAQA (light damping) | 2.046 | 0.450 GB | 1.239 | 52.1% | 3.04 |
| Trellis, YAQA, damping 0.1 | 2.046 | 0.450 GB | 0.968 | 54.0% | 2.30 |
| Trellis, YAQA, damping 0.3 | 2.046 | 0.450 GB | 1.215 | 51.4% | 2.96 |
| Trellis, YAQA, damping 1 | 2.046 | 0.450 GB | **0.812** | 58.1% | 2.07 |

Sources: `trellis-pilot__yaqa-sweep2-summary.txt` and `trellis-pilot__yaqa-sweep2-kld.tsv`; 128 chunks of 512 tokens for the second-order statistics.

- **Rounding beats bits, against a fair baseline.** The "stock Q2_K" row above was made without an importance matrix, so it understates llama.cpp. An earlier version of this section said the trellis files were "7 to 11 times closer" than it; that comparison was unfair and is withdrawn (corrected 6 December). A third sweep (28 November, $0.67) made llama.cpp's own 2-bit files with an importance matrix from the same 128 chunks: at the same size as the trellis files, IQ2_XXS with every linear at one type has KLD 3.65, so trellis (0.84 to 1.02 in that sweep) is about 4 times closer. Q2_K with every linear at one type and an importance matrix scores 1.26 at 2.625 bits; only llama.cpp's Q2_K mix (0.711 at 2.95 bits, 44% more bits in the linears) beats the trellis files. llama.cpp's "IQ2_S" setting uses IQ2_XS as its base type, so with every linear at one type it gives the very same file as IQ2_XS. Sources: `trellis-pilot__vs-stock-kld.tsv` and `trellis-pilot__vs-stock-summary.txt`.
- **At 3 bits** (28 November, RTX 3090, $0.30), trellis rounded by YAQA at damping 1 has KLD 0.181 at 3.05 bits, against llama.cpp's IQ3_XXS mix 0.749 at 3.01 bits and Q3_K_M mix 0.216 at 3.87 bits (`trellis-pilot__3bit-kld.tsv`).
- **GPTQ alone** writes into the very same Q2_0 type as stock and cuts its KLD from 14.98 to 1.65.
- **YAQA against LDLQ.** In the first canary, with statistics from only 16 chunks, YAQA lost to LDLQ (KLD 1.44 against 1.16), while its own estimate of its drift was 2.4 times lower than LDLQ's. That pointed at noisy output-side statistics. With 8 times the tokens and damping of the output side, YAQA at damping 1 beat LDLQ by about a fifth (0.812 against 1.021). The ranking across dampings is not smooth (0.3 is worse than 0.1), so one run per damping is not enough to pick a value. Sweep 3 and the 3-bit run repeated damping 1: it gave 0.913 and 0.902 with the same seed and 0.841 with another, beating LDLQ by 10 to 13% each time, less than the about 30% the YAQA paper reports. The KLD of these 0.6B sweeps is scored on 8 chunks of 512 tokens.
- **Still far from the full brain.** A 0.6B brain at 2 bits is badly hurt by every method: asked to finish "The capital of France is", none of the files said Paris; the best KLD file trailed off into "A) A) A)". These are screens of the method, not usable files.
- **What comes next.** The comparison against llama.cpp's own types is above. Next are Inkling 2 Mini at about 7 GB for the Legion Go, and only after small brains work across several cards, the full Flash-Next. All of these are unproven in our lab, as we have yet to test.

## 6.7 Bits by part and bits by word (27 to 28 November)

NariQ's idea (section 6.2) is to give each part of the brain the bits it needs rather than one type for all. Two forms were built (PR #386, off by default):

- **Bits by part** picks a type for each tensor so the whole file lands on an exact size, by the loss each tensor's squeeze is expected to cause (estimated from a Fisher score of the full brain's own odds, or from the importance matrix).
- **Bits by word** splits the output head into bands of the vocabulary by how likely each word is, each band with its own type. A banded file has no single output head, so plain llama.cpp, Ollama and LM Studio refuse it; Lamplight loads it on every back end (patch 0150), and with every band at one type it gives the same words as a plain file.

**Pilot on Qwen3-4B** (rented, $2.83; every file at the same whole-file size; KLD on wikitext):

| At the size of | Stock | By part | By part and word | By part, importance matrix |
|---|---|---|---|---|
| Q4_K_M | 0.0473 | **0.0295** (38% closer) | 0.0360 | 0.0429 |
| Q3_K_M | 0.155 | 0.082 | **0.080** | |

For comparison at the Q4_K_M size: IQ4_XS 0.064, an older mixed-bit recipe 0.123 (retired), and Q5_K_S 0.015 at 14% more size. At Q4 the word bands squeezed rare words too hard (down to IQ2_XXS), which is why adding them made the file worse there.

**On Bob's held-out jobs.** Four Qwen3-4B files of the same size were run on the 65 held-out jobs (rented L40S, `bits-jobs__results.tgz`):

| Qwen3-4B file | Inbox | Office | Repo | Web | Of 65 | Writing t/s |
|---|---|---|---|---|---|---|
| Stock | 4 | 4 | 1 | 1 | 10 | 204.7 |
| By part | 5 (1 harm) | 2 | 1 | 0 | 8 | 202.2 |
| Healed (text) | 7 | 4 | 1 | 1 | 13 | 204.4 |
| Healed (agent sessions) | 4 | 6 | 1 | 2 | 13 | 204.5 |

A 4B brain does few of these jobs at any setting, so a gap of 2 or 3 jobs is within one run's noise. The 38% closer file did not score better, and it made the only harm. So, on this evidence, closeness on text has not carried over to Bob's jobs for a small brain. Whether it does for Bob's big brains is unproven in our lab, as we have yet to test.

## 6.8 Healing a squeezed brain (25 to 28 November)

Healing here means tuning only a squeezed file's scales and norms, never its codes, toward the full brain's own odds. It is not training on lessons. MouseWurX ruled that healing may practise on the full brain's own replies to public agent tasks (never the held-out jobs, and no Claude-written text), scoring only the brain's own tokens, mixed about 70:30 with general replies.

- **Qwen3.5 2B, on the laptop's processor** (300 and 199 steps, about 3.5 and 4.1 hours). On the heal's own check, IQ2_XXS went from top-64 KL 0.64 to 0.32 and same top 55.5% to 68.9%; Q2_K from 0.24 to 0.17 and 71.5% to 75.6%. On the full evaluation text after healing, IQ2_XXS has KLD 0.375 and 72.1% same top, Q2_K 0.201 and 77.9%.
- **Qwen3-4B Q4_K_M, text heal against agent-session heal.** Healing on text cut the drift on wikitext by 23% and on agent sessions by 8%. Healing on agent sessions cut wikitext drift by 7% and agent drift by 31%. Tool checks were unchanged (21 of 21). So each heal helps most on what it practised.
- **On the held-out jobs** (section 6.7), both healed Qwen3-4B files scored 13 of 65 against 10 for stock, with no harm. That is a hint, inside one run's noise, not a result.

## 6.9 NariQ's packing in Lamplight (27 to 28 November)

NariQ's own files cannot be loaded by stock llama.cpp or Ollama, because their trellis types have numbers stock llama.cpp has not assigned. MouseWurX's call was "We do it! Each needs to not be slow." So Lamplight reads NariQ's six trellis types (patch 0136, draft PR #387) on the processor, CUDA and Vulkan, with every run correct. NariQ's own CUDA code only runs on Ampere cards and newer, so older NVIDIA cards fall back to the processor until we add our own kernel. How fast the types run is in section 5.8: on CUDA they now match or beat the stock types, and on Vulkan they are still slow for short replies. NariQ's published 27B file and its claims about agent tasks are unproven in our lab, as we have yet to test.

## 6.10 WickTrim: cutting experts and bits under one budget (29 to 30 November)

Cutting whole experts (REAP, Lasby et al., 2025; section 13.7.8) and squeezing the rest (sections 6.5 to 6.7) were so far done one after the other. WickTrim picks both under one file-size budget: how many experts each layer keeps, and how many bits each kept part gets, by the drift each choice is expected to add. It builds on REAP's expert scores and on the trellis codes and rounding of section 6.6. The name is MouseWurX's ("trimming the wick burns brighter on less"). Step 1, the planner, the 0-bit expert-cut cost and a mask that leaves the template's own words out of the statistics, is in draft PR #413, off by default.

**The target.** MouseWurX set it on 30 November: a brain smaller than Ternary Bonsai's 2-bit file of a 27B brain (5.99 GB), about 5.5 GB, that scores at least Bonsai's 57 of 65 on the held-out jobs over three rounds. The new brain is to be called Hexalisk. The lead route is Inkling 2 Mini with about a quarter of its experts cut and about 1.6 bits for the rest, healed on its own passing jobs; the backup is the dense Qwen3.8 27B at about 1.5 bits. Whether either reaches the target is unproven in our lab, as we have yet to test. An outside review of the plan (30 November) pointed out that cutting experts does nothing for a dense 27B, and that 65 jobs, which swing by up to 9 between identical runs, are too few to show "best small brain"; a sealed set of 150 or more jobs with a win rule written before training is planned.

**The fifth canary (inkcan5, two rented A40 cards, about $5.30).** The canary ran Inkling 2 Mini from its released weights (BF16 perplexity 5.435) on one shared batch of statistics. Its statistics text was 16,625 tokens, about half of it Bob's own tool work from passing tuning jobs. Rounded by LDLQ at one width each, then by bits by part, the planner's own drift estimates were:

| Experts' codes | Drift estimate | Size |
|---|---|---|
| 1 bit, LDLQ | 0.0484 | 0.270 GB |
| 2 bits, LDLQ | 0.0090 | 0.531 GB |
| 3 bits, LDLQ | 0.0022 | 0.792 GB |
| 4 bits, LDLQ | 0.00057 | 1.054 GB |
| Bits by part at the 2-bit size, LDLQ | 0.0024 | 0.502 GB |
| Bits by part at the 2-bit size, YAQA | 0.00043 | 0.502 GB |
| WickTrim's pick (115 of 128 experts kept), YAQA | 0.00013 | 0.502 GB |

At the 2-bit size, the planner found that keeping 115 of 128 experts and spending the saved bytes on more bits was better than keeping all 128 (0.00055 against 0.00065 in its estimate); keeping 102 was worse. These are the planner's estimates on the sizes of the squeezed tensors only, not KLD on text and not job scores. The cut itself was only recorded, because a cut file needs the brain pruned and converted again.

**The heal failed, and why.** The canary stopped at the heal step. Two causes were found and fixed (draft PR #427):

- **Too little heal text.** Only 2 tuning jobs passed Bob's scorer, giving 3,395 tokens, fewer than the heal's 9 chunks need. The canary had drawn its tuning jobs from one family, two jobs. It now draws four jobs each from mail, Office and repo, checks the heal's token count early, and holds back a quarter for the heal's own check when the text is short.
- **Blender scenes that never started.** 8 of 14 Blender starting scenes failed, because the brain wrote code for an older Blender (old render engine names, removed material inputs and settings) and misused the helpers. The prompt now names Blender 5.3, the helpers accept the common mistakes, the brain gets one round to fix its own error, and each failure's reason is logged.

The canary has not yet been run again, so whether the heal now runs, and what WickTrim's files score on jobs, is unproven in our lab, as we have yet to test.

## 6.11 The small WickTrim test, and stock against trellis (1 to 4 December)

Before spending on a 27B or 35B, WickTrim was proved on a small dense brain: Qwen3.5 4B (a Heretic build), at two sizes matched to the bytes of stock IQ2_XXS ("size 2") and IQ1_M ("size 1.6"). Four files at each size: STOCK, NARIQ (YAQA by part), WICK (with the template mask of section 6.10) and HEAL-WICK.

**Canaries.** Five canaries found and fixed bugs that would have wasted the full run (each cost $0.40 to $1.50): the Qwen3.5 template refuses chats with only a system turn; the converter reorders one set of columns in the linear-attention output, so the statistics had to follow it; the MTP layer has no statistics and must never be coded. On the fifth canary (11 tensors) every build step passed, with KLD at size 2 of WICK 0.555, NARIQ 0.558 and stock 0.571, and every size 1.6 file babbled.

**The full run, round 1 (2 to 3 December).** WICK at size 2 had a median KLD of 0.172 against stock IQ2_XXS's 0.348, half the drift at the same bytes. Healing added 0.4% to the top-word match.

**Stock against trellis, and MouseWurX's I/K rule (home PC, 3 December).** MouseWurX proposed a format rule: parts that are used often and are sensitive get I-quants at more bits, parts used often but not sensitive get K-quants for speed, rare parts get I-quants down to 1 bit. On the home PC, wikitext KLD and writing speed (tg128, tokens a second):

| File | KLD | Writing |
|---|---|---|
| WICK-2 (trellis) | 0.337 | 279 |
| HEAL-WICK-2 (trellis, healed) | 0.323 | 279 |
| Stock IQ2_XXS | 0.559 | 258 |
| Rule, K-quants, size 2 | 0.648 | 274 |
| Rule, I-quants, size 2 | 0.647 | 273 |
| Rule, I-quants, about 3.5 bits | 0.115 | 240 |
| Rule, K-quants, about 3.5 bits | 0.124 | 248 |

![Figure 6.2: mean KLD against writing speed for trellis, stock and format-rule files of Qwen3.5 4B Heretic](figures/trellis-vs-format-rule.svg)

*Figure 6.2. The table above as a picture. At size 2 the trellis files sit up and to the left: closer and faster than stock IQ2_XXS and the I/K rule files of the same size.*

At 2 bits, trellis was 40% closer to the full brain than stock IQ2_XXS and also wrote faster; the healed file was the smallest, closest and fastest. On a dense brain the I/K rule lost to trellis, and the K-quants were only 3% faster to write at 3.5 bits while drifting more. The rule's remaining value is for the rare experts of a mixture of experts, which a dense brain does not have. Reading: WICK-2 read 12,461 tokens a second on the home PC's 5070 Ti against IQ2_XXS's 10,726. Job scores for these files are unproven in our lab, as we have yet to test.

On 3 December MouseWurX paused all squeezing work except on Qwen 4. A WickTrim run on the uncensored Qwen 4 35B (no expert cuts, two rented H200 cards, cap $150, sizes matched to stock IQ2_XXS, IQ3_XXS and IQ4_XS) is ready and waits for his go. Plain uncensored Qwen 4 35B files (BF16, Q8_0, Q6_K, Q5_K_M, Q4_K_M, IQ4_XS and Q3_K_M) are public at MouseWurX/Qwen4-35B-A3B-Uncensored-GGUF.

## 6.12 WickBook: a format of our own (designed 4 December)

The same trellis format gave NariQ's file a KLD of 0.562 and WickTrim's 0.172 (section 6.11), so it was the planner, not trellis, that made the difference. MouseWurX asked for a format that is ours end to end and better on both quality per bit and speed. The design picked, WickBook, uses small learned code books per tensor (four weights to an entry, widths from 1.5 to 3.0 bits in quarter steps), a rotation folded into the weights (a live rotation only on the FFN down part), a planner that picks the width per 128-row tile, and books trained during the heal. A processor check on Gaussian weights at 2 bits gave mean squared error 0.098 for 4-weight books and 0.095 for 6-weight books against about 0.069 for trellis, so the books must win back that gap through training.

Gates before any spending: on the home PC, fake-quant KLD no worse than 0.172; after the heal, 0.13 or better; a Lamplight kernel reading at least 1.2 times IQ2_XXS. WickBook is paused with the other squeezing work and restarts on Qwen 4 35B, which needs per-expert tiles and a rented card for the statistics. Nothing of it was measured by 6 December; the first measurements are in section 6.13.1.

## 6.13 After 6 December: WickBook measured, folding against cutting, and GSQ-RCO (7 to 18 December)

After the draft of 6 December, three rented runs answered questions this chapter had left open, and MouseWurX changed the default way Bob squeezes a brain. Each finding below is one run on one brain unless it says otherwise; the full tables are in the Model lab specs named with each.

### 6.13.1 WickBook on a real kernel (7 to 8 December)

WickBook (section 6.12) was built into Lamplight and run on a rented card through the engine's real code, on Qwen3.5 4B Heretic, with KLD against BF16 on 32 chunks of 2,048 words (4 x A40, $3.69). Every WickBook file spends exactly the bytes of the stock file it is compared with.

| File, at IQ2_XXS's bytes (2.10 bits) | Wiki mean KLD | Wiki median | Same top word | Tool-work mean KLD |
|---|---|---|---|---|
| Stock IQ2_XXS | 0.562 | 0.349 | 68.5% | 1.074 |
| WickBook, width per 128-row tile (the Lab planner) | 0.611 | 0.308 | 68.2% | 0.978 |
| WickBook, 2 bits everywhere | 0.390 | 0.192 | 74.4% | 0.740 |
| **WickBook, aligned widths only (2, 3, 4, 6 bits)** | **0.342** | **0.168** | **75.6%** | **0.692** |
| WICK-2 trellis, for reference (another run) | 0.336 | 0.172 | 75.6% | 0.781 |

Across sizes the aligned file beat stock up to Q2_K's bytes (2.88 bits: 0.200 against 0.245) and lost from IQ3_XXS's bytes upward, by a widening margin (Q4_K_M's bytes: 0.080 against 0.029). Three things follow. The format works at about 2 bits: 39% less drift than stock at the same bytes, level with WickTrim's trellis file on plain text and lower on tool work. The fine-grained planner lost: picking a width for every 128 rows did worse than plain 2 bits at every size up to about 4.5 bits, because the planner the Lab ran weighed only the input side and pushed over 40% of the weights to 1.5 bits. That is a planner fault, so the per-tile idea itself is not yet fairly tested. And from 3 bits up, stock rounding with an importance matrix is the better choice.

**Speed.** The first run wrote 45 times slower than stock. A cost model in the WickBook report predicted about 9 ms a word, not 234, which pointed outside the multiply: the coded parts had been running on the processor. With that fixed, writing came in at 0.57 times stock and prompts at 0.85 times, where the model said they would land. Lamplight then wrote a one-word product that rounds the input to 8-bit integers once, keeps the code book in shared memory and reads 16 index bytes at a time. On a rented RTX PRO 6000 whole-model writing went from 97.8 to 313.5 tokens a second on CUDA (stock 350.5, 0.89 times) and from 76.9 to 222.6 on Vulkan (stock 288.3, 0.77 times). On the A40 with the real file: writing 159.7 against stock IQ2_XXS's 189.5 (0.84 times, up from 0.57), prompts 0.93 to 0.96 times, inside the noise. The cost was drift against the file's own full-precision twin rising from 0.000080 to 0.000280, still a thousandth of the file's drift from BF16. The rest of the writing gap is launch count (about 500 WickBook launches a word against about 400 for stock).

On 8 December MouseWurX made WickBook research only: it is offered again only if it beats a GSQ-RCO file of the same bytes on both speed and quality (section 6.13.3).

### 6.13.2 Folding experts into their twins loses to cutting, and both lose to fewer bits (8 December)

Section 13.7.8's redirect test hinted that merging a cut expert into a kept twin does not help. The merge-bits test asked it directly on Qwen3.6 35B-A3B: at about the same expert bytes, is it better to cut half the experts, to fold each cut expert into its closest kept one, or to keep all 256 experts at fewer bits? Three runs on one L40S cost $3.03 in all. KLD is against BF16 on wikitext; reading and writing speeds are llama-bench pp512 and tg128.

| File | File GB | Wiki mean / median KLD | Same top word | Lessons-text mean KLD | Read | Write |
|---|---|---|---|---|---|---|
| Half the experts cut, Q8_0 | 20.22 | 0.506 / 0.132 | 75.8% | 0.517 | 9,991 | 150 |
| Half folded into twins, Q8_0 | 20.22 | 0.782 / 0.289 | 68.6% | 0.773 | 8,010 | 150 |
| Half cut, IQ4_XS | 11.45 | 0.511 / 0.134 | 75.7% | 0.527 | 11,582 | 159 |
| Half folded, IQ4_XS | 11.45 | 0.788 / 0.293 | 68.5% | 0.786 | 6,744 | 161 |
| **All 256 experts, IQ2_XXS** | **11.29** | **0.181 / 0.068** | **83.7%** | **0.411** | 6,741 | 164 |
| All 256 experts, IQ4_XS (twice the bytes) | 20.26 | 0.017 / 0.006 | 95.1% | 0.123 | 9,666 | 160 |

![Figure 6.3: mean KLD of cutting, folding and keeping every expert at fewer bits, Qwen3.6 35B-A3B](figures/merge-bits.svg)

*Figure 6.3. The table above. At about 11.3 GB, keeping every expert at 2 bits drifts about a third as much as cutting half of them at 4 bits; folding is worse than a plain cut at both widths.*

Cutting half the experts costs a mean KLD of about 0.5 whatever the bits: at 4 bits the cut drifts almost exactly as it did at 8, so losing the experts is nearly all of it. Rounding all 256 to 2 bits costs 0.18. Folding lost at every width and read prompts slower. The price of the 2-bit file is prompt reading, about 42% slower than the 4-bit cut, while writing was the same or faster. For WickTrim's planner (section 6.10) this says: spend bytes keeping experts at low bits before cutting any, and drop "fold into a twin" from the options. Real jobs, a 25% cut at 3 bits and a busy-experts-at-4, rare-at-2 split are not yet run.

### 6.13.3 GSQ-RCO becomes the default way to squeeze (8 December)

IST Austria's GSQ-RCO pairs an exact-budget bit planner (RCO) with learned rounding (GSQ, section 6.5), and writes stock GGUF types, so its files run at full speed in any llama.cpp. Its published Qwen 4 35B-A3B IQ3_XXS was tested on a rented L40S against the catalog's unsloth UD-Q4_K_XL, both whole on the card and held to 16 GB like the home PC (Lamplight 50, $0.65):

| File | On the card | Mean KLD vs Q8_0 | Same top word | Perplexity vs Q8_0 | Write, held to 16 GB | Read, held to 16 GB |
|---|---|---|---|---|---|---|
| UD-Q4_K_XL | 24.7 GB | 0.036 | 92.1% | +0.2% | 6.9 | 557 |
| GSQ-RCO IQ3_XXS, IST's 41 GB word table | 15.5 GB | 0.123 | 86.3% | +1.4% | 121.2 | 2,607 |
| GSQ-RCO IQ3_XXS, unsloth's 11.5 GB word table | 15.5 GB | 0.126 | 86.6% | +1.5% | 121.0 | 3,283 |

The 15.5 GB file sits whole on a 16 GB card and is inside the 3% perplexity bar, where the 24.7 GB file spills; the 13 times writing gap is partly the pod's server processor, so its size needs the home PC (section 5.12 has those numbers). Unsloth's small word table did as well as IST's large one and saves 29 GB of disk. With the MTP head beside it at 16 GB the file no longer fit and writing fell to 29 tokens a second; section 5.12 tells how GUPPI was taught to fit it.

On these numbers MouseWurX made GSQ-RCO the default quantization path on 8 December, with WickBook kept as research. It is not yet a same-size test of GSQ against stock rounding (unsloth's UD-IQ3_XXS is the planned partner), and IST's I-quant writer for mixtures of experts is not public, so for our own weights the Lab can run RCO's planner over stock types but not yet GSQ's full method. The held-out job scores of this file are in section 13.7.15. Section 6.14 tells what WickTrim built in its place, and how it compares with this file.

### 6.13.4 Which rows of Qwen 4's word-pair table are ever read (13 to 18 December)

Qwen 4 carries an 11.5 GB word-pair table (section 5.11) that is a hash table: each word reads several of its 160 million rows, picked by hashing the last few words. A count over 10 MB of Latin-script text touched 10.7% of the rows, and fresh text kept touching new ones, so no row "belongs" to a language. On 16 December MouseWurX ruled that KLD is logged for this work but never used to judge it: only the held-out jobs decide. Under that rule, hiding the 54% of rows a larger count never read gave no worse answers on the 65 held-out jobs over three rounds (141 against 143 of 177, every round inside stock's own swing; section 13.7.15), though on text it cost a mean KLD of 0.179, which under that rule is logged, not judged. Training only the rows the lessons read (model 1) and giving a small brain its own taught table (model 1b) are built in the Lab and have not finished a run.

## 6.14 WickTrim on standard types: level with GSQ-RCO on Qwen 4 (21 to 23 December)

On 21 December WickTrim stopped writing trellis codes. A two-layer trial on Qwen 4 35B had given trellis only a tie with stock IQ3_XXS (KLD 0.316 against 0.320, 161 against 162 tokens a second), but the reason to stop was another: only Lamplight reads trellis files, and a plain GGUF runs in llama.cpp, LM Studio and Ollama. WickTrim now takes GSQ-RCO's shape (section 6.13.3) and builds it on the NariQ-style planner of sections 6.10 and 6.11, without trellis. The full write-up is the WickTrim technical report, [huggingface.co/spaces/MouseWurX/WickTrim-paper](https://huggingface.co/spaces/MouseWurX/WickTrim-paper) (23 December); the code, runs and raw scores are in [github.com/MouseWurX/WickTrim](https://github.com/MouseWurX/WickTrim). This section gives its main results; the report has every table, all 47 studies and their sources.

**The method in four steps.**

1. **A price for each choice.** Each tensor gets a ladder of standard llama.cpp types (IQ2_XXS up to Q8_0), and each rung a price in drift. The price is the **Masked Job Fisher**: YAQA's two-sided estimate (which inputs are loud, and which outputs the final answer is sensitive to), counted only on words the model chose itself while doing real jobs. Template words get weight 0, as in NariQ, and so do the words a tool call's grammar writes for it. The calibration text is the full model's own replies on the tuning jobs, mixed half and half with wikitext; held-out jobs are never used.
2. **A check of the price.** A few single layers are squeezed for real first. If measured over estimated cost varies more than 8 times between layers, the prices are rescaled to the measured ones before any plan is made.
3. **An exact-budget plan.** The planner buys upgrades in order of drift saved per byte until the stock file's byte count is spent, following RCO's exact-budget pick with this price in place of RCO's. An expert cut is the 0-bit rung of the same ladder, but no released file cuts any.
4. **Learned rounding.** A second pass re-rounds the finished file inside each tensor's type, keeping a change only if it lowers the input-side error. The goal is GSQ's; the search is WickTrim's own coordinate descent using forward passes only, so it is not GSQ. Files with this step carry "-R" in the name.

The file is a plain GGUF written by llama-quantize. No engine change is needed.

**Qwen 4 35B-A3B, Qwen's own weights (22 December).** Released files, wikitext-2 against BF16, one A100:

| File | Size | Wiki KLD | Code KLD | Speed, share of stock |
|---|---|---|---|---|
| **WICK-3-R, IQ3_XXS** | 26.09 GB | **0.110** | **0.134** | 106% |
| stock IQ3_XXS | 25.82 GB | 0.266 | 0.265 | |
| **WICK-4-R, IQ4_XS** | 31.07 GB | **0.048** | **0.058** | 98% |
| stock IQ4_XS | 30.85 GB | 0.098 | 0.108 | |
| **WICK-4-R, Q4_K_M** | 33.74 GB | **0.036** | **0.044** | 104% |
| stock Q4_K_M | 33.29 GB | 0.082 | 0.093 | |
| **WICK-5-R, Q5_K_M** | 36.97 GB | **0.031** | **0.036** | 96% |
| stock Q5_K_M | 36.81 GB | 0.044 | 0.051 | |

Source: WickTrim report, section 5.1 (`q4join-summary.txt`, `q4join-kld.tsv`, `q4join-kld-code.tsv`). The ± margins, 0.0006 to 0.0045, are in the report.

- **59%, 51%, 56% and 29% less drift than stock** on wikitext, and 28% to 53% less on code, for 0.4% to 1.4% more bytes.
- **The small "joining matrices" were the fix that closed on GSQ-RCO.** These `hc_*` tensors pass every layer's output. The first version kept them at the file's main type, as stock does; ISTA DASLab's file keeps them at Q8_0. Swapping only those into our 3-bit file took its drift from 0.161 to 0.109. The released files now keep them at 8 bits or more; given the same change, stock gains 8% to 11%, and our files still lead it by 23% to 53%.
- **Each step is worth something.** In the first version, the plan alone took 17% to 35% off stock's drift, and rounding took off another 6% to 12% (on code, 8% or less).
- **Speed is close.** The four files write at 96% to 106% of stock. Only the Q5_K_M file is under the 97% gate, and speeds varied by about 5% between runs of the same file.

**Against GSQ-RCO files (23 December).** Scored in one run with the same texts, the same BF16 reference and the same 8-bit word table, so only the model parts differ:

| Model part | File | Wiki KLD | Code KLD |
|---|---|---|---|
| 14.46 GB | ISTA DASLab Q2_K_XL | 0.154 | 0.165 |
| 14.46 GB | Xylolabs Q2_K_XL | 0.140 | 0.147 |
| 14.57 GB | **WICK-3-R** | **0.107** | 0.131 |
| 15.54 GB | ISTA DASLab IQ3_XXS | 0.117 | 0.128 |
| 15.54 GB | Xylolabs IQ3_XXS | **0.105** | **0.117** |
| 19.55 GB | **WICK-4-R, IQ4_XS size** | 0.046 | 0.053 |
| 20.92 GB | ISTA DASLab Q4_K_S | 0.044 | 0.051 |

Source: WickTrim report, section 5.6 (`q4gsq-summary.txt`, `q4gsq-kld-wiki.tsv`, `q4gsq-kld-code.tsv`).

- **At the same size of model part, WickTrim wins**: 23% less drift than Xylolabs' file and 30% less than ISTA DASLab's on wikitext.
- **Against ISTA DASLab's IQ3_XXS, the file tested in section 6.13.3, it is about level**: with its own 4-bit word table WickTrim is 6% lower on wikitext and ISTA's 4% lower on code, just past the error. WickTrim's download is 26.1 GB against 37.3 GB.
- **Xylolabs' IQ3_XXS, 1.0 GB larger, beats it on code** (13% less drift) and is level on wikitext. It is the closer 3-bit file where it fits.
- **At 4 bits, about level** with ISTA DASLab's Q4_K_S, in a model part 1.4 GB smaller.
- **On Glimmer 1.5 30B**, with the same room on the card, WickTrim beats ISTA DASLab's file (8% less drift on wikitext, 6% on code) and loses to Xylolabs' (6% and 12% more). The two GSQ-RCO makers differ by 13% at that size, so a method's name does not settle the result.

**Two more models, and the failures.**

- **Glimmer 1.5 30B (dense).** The first plans drifted 3.3 and 5.7 times as much as stock, because the price was wrong by up to 702 times between layers and starved the back layers. Correcting the prices with six measured layers (step 2 above) fixed it: the released files drift 35%, 31%, 52% and 37% less than stock IQ3_XXS, IQ4_XS, Q4_K_M and Q5_K_M, at 99% to 104% of stock's speed. A first IQ4_XS file wrote at 89% of stock and was held back; a plan that kept more tensors at the fast type replaced it.
- **Cascade 3 30B (mixture of experts).** Its experts fit only five types, so the first 18 GB plan tied stock and a 12 GB file could not finish "The capital of France is"; it was published, caught and removed. Learned rounding made 2-bit experts usable: a 14.3 GB file for 16 GB cards drifts 78% less than a plain mix of the same bytes. Rounding alone, at stock's own types, took 30% off an 18 GB file and 2% (within the error) off a 22.6 GB one. Plain IQ4_NL experts, 0.9 GB more, beat the rounded 18 GB file by 23%.

**What this does and does not show.** Every result is drift, a distance from the full model on text. None of the released files has run Bob's held-out jobs, and section 6.7 showed closeness need not become jobs; on 16 December MouseWurX ruled that the jobs decide (section 6.13.4). ISTA DASLab have tested their files on real tasks; WickTrim's job scores, its speed on the home 16 GB card and a file with experts cut are unproven in our lab, as we have yet to test. Each result is one run. The full runs cost about $90 for Qwen 4 and $37 for Cascade, rented.

## 6.15 Threats to validity and limits

- **Small brains.** Most results are on 0.6B to 4B brains, and small brains react to squeezing differently from big ones.
- **Screens are not jobs.** KLD on wikitext measures closeness on general text. Section 6.7 shows it need not predict Bob's jobs.
- **Single runs.** Nearly every row is one run. The YAQA dampings in section 6.6 do not rank smoothly, which says the noise between runs is not small.
- **Our implementations.** GPTQ, LDLQ, YAQA and the trellis codes are our own builds from the papers. A gap to a paper's numbers may be ours.
- **Rented stand-ins.** WickBook's kernel speeds came from an A40 and an RTX PRO 6000, and the GSQ-RCO test held an L40S to 16 GB; a server processor is slower than the home PC's for experts in RAM (section 6.13). WickTrim's December files were timed on A100 and H200 cards (section 6.14).
- **Drift only, for the big files.** WickTrim's results on Qwen 4, Glimmer and Cascade are KLD on text, not jobs (section 6.14).

## 6.16 Summary

- Stock 2-bit types did not fit Flash-Next's shapes; Q2_0 for the 640-wide experts and mixed bits for the mixers fixed the sizes and the screens (section 6.4).
- Better rounding is free in size and is the biggest lever measured: GPTQ gives Bill at 51.93 GB what stock rounding needs 58.68 GB for (section 6.5).
- Trellis codes at about 2 bits are about 4 times closer to the full 0.6B brain than llama.cpp's IQ2_XXS of the same size with an importance matrix (an earlier "7 to 11 times" used a baseline without one); at 3 bits they beat llama.cpp's Q3_K_M mix with 0.8 fewer bits; YAQA beat LDLQ once it had enough tokens and damping (section 6.6).
- Bits by part made a Qwen3-4B file 38% closer at the same size, but that did not show up on Bob's jobs (section 6.7).
- Healing helps most on what it practises; healed files scored a little higher on jobs, inside the noise (section 6.8).
- NariQ's files now load in Lamplight on every back end (section 6.9).
- WickTrim picks expert cuts and bits under one budget; on Inkling 2 Mini its planner preferred keeping 115 of 128 experts with more bits, but the heal step failed for lack of text and is fixed, not yet re-run (section 6.10).
- On a dense 4B, WickTrim's 2-bit file drifted half as much as stock IQ2_XXS (0.172 against 0.348), and trellis beat MouseWurX's I/K rule on both drift and writing speed (section 6.11).
- WickBook, a code-book format of our own, is designed with gates set before any spending (section 6.12). Measured on a 4B, its aligned widths drift 39% less than stock IQ2_XXS at 2 bits but lose from 3 bits up, its per-tile planner lost, and a new kernel took its writing from 0.57 to 0.84 times stock (section 6.13.1).
- Folding cut experts into their twins loses to a plain cut, and both lose badly to keeping every expert at fewer bits: at about 11.3 GB, all 256 experts at 2 bits drift 0.18 against 0.51 for half of them at 4 bits (section 6.13.2).
- GSQ-RCO is now the default squeeze: its Qwen 4 35B IQ3_XXS fits whole on a 16 GB card at +1.4% perplexity and writes about 121 tokens a second where the 4-bit file spills (section 6.13.3).
- Over half of Qwen 4's word-pair table is never read by Latin text, and hiding it cost nothing on the held-out jobs (section 6.13.4).
- WickTrim left trellis on 21 December and now plans standard GGUF types to an exact budget, with learned rounding, in GSQ-RCO's shape on its own planner. On Qwen 4 35B its files drift 29% to 59% less than stock at four sizes, and its 3-bit file is about level with ISTA DASLab's GSQ-RCO file (6% lower on wikitext, 4% higher on code) in a 26.1 GB download against 37.3 GB. Job scores are not yet run (section 6.14).

## References

- Chee, J., Cai, Y., Kuleshov, V. and De Sa, C. (2023). QuIP: 2-Bit Quantization of Large Language Models With Guarantees. https://arxiv.org/abs/2307.13304
- Dadgarnia, A. et al. (2026). GSQ. https://arxiv.org/abs/2604.18556
- Frantar, E., Ashkboos, S., Hoefler, T. and Alistarh, D. (2022). GPTQ: Accurate Post-Training Quantization for Generative Pre-trained Transformers. https://arxiv.org/abs/2210.17323
- Lasby, M., Lazarevich, I., Sinnadurai, N., Lie, S., Ioannou, Y., and Thangarasa, V. (2025). REAP the Experts: Why Pruning Prevails for One-Shot MoE Compression. arXiv:2510.13999. https://arxiv.org/abs/2510.13999
- Helcig, M. and Alistarh, D. (2026). RCO. https://arxiv.org/abs/2605.00649
- Kim, D. (2026). NariQ: Sub-3-Bit Quantization for Long-Horizon Agentic Tasks. https://arxiv.org/abs/2611.26157
- Tseng, A., Chee, J., Sun, Q., Kuleshov, V. and De Sa, C. (2024). QuIP#: Even Better LLM Quantization with Hadamard Incoherence and Lattice Codebooks. https://arxiv.org/abs/2402.04396
- Tseng, A., Sun, Q., Hou, D. and De Sa, C. (2024). QTIP: Quantization with Trellises and Incoherence Processing. NeurIPS 2024. https://arxiv.org/abs/2406.11235
- Tseng, A. et al. (2025). Model-Preserving Adaptive Rounding (YAQA). https://arxiv.org/abs/2505.22988
- MouseWurX (2026). WickTrim technical report: planning standard GGUF types, and expert cuts, to an exact file size. 23 December. https://huggingface.co/spaces/MouseWurX/WickTrim-paper
- llama.cpp. https://github.com/ggml-org/llama.cpp

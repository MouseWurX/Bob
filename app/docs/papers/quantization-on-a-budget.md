# Rounding Beats Bits, Until the Jobs

### Low-Bit Quantization on a Few Dollars of Rented Compute: What Small-Model Screens Show, and What They Do Not

**MouseWurX** · Draft, 6 December 2026, postscript 23 December · Drawn from chapter 6 of the dissertation ([ch06](../dissertation/ch06-quantization.md))

> **Status: draft for review.** Every number below is a measured number. Each table names the file it comes from, and copies of the small result files sit beside this paper in [data/quantization-on-a-budget/](data/quantization-on-a-budget/). Appendix B lists each claim with its source and says where a source is missing. Nothing here has been checked on a big brain or in the running app.

---

## Abstract

A home PC with one 16 GB card cannot hold the brains a local agent needs at their published bits, so the brains must be squeezed to about 2 to 3 bits a weight. We asked what a single person can learn about squeezing at that level for a few dollars of rented compute, and whether what they learn carries over to agent work.

We reimplemented GPTQ, LDLQ (QuIP), QTIP-style trellis codes and YAQA rounding, wrote their output into GGUF files that a llama.cpp-based engine reads, and screened them on Qwen3-0.6B against llama.cpp's own types built with an importance matrix from the same text. Each 0.6B sweep cost between $0.30 and $0.67 on one rented 24 GB card. At matched size (about 2.05 bits a weight in the linear layers), trellis files drifted about 4 times less from the full brain (mean KL divergence 0.81 to 1.04) than llama.cpp's IQ2_XXS (3.65). At about 3 bits, trellis with YAQA rounding (0.181 at 3.05 bits) beat every llama.cpp type we built up to 3.87 bits (Q3_K_M mix, 0.216). Rewriting the codes of llama.cpp's own Q2_0 type by GPTQ cut its drift from 14.98 to 1.65 at the same byte count. YAQA beat LDLQ in all four of our paired measurements, by 10 to 21% rather than the about 30% its authors report, and only once it had 8 times more statistics text and stronger damping; with 16 chunks it lost.

Three findings temper this. First, an earlier comparison in our own notes overstated the gain (7 to 11 times) because its "stock" baseline had no importance matrix; we correct it here. Second, the same trellis format gave a 4B brain a median drift of 0.562 under one bit planner and 0.172 under another, so the planner mattered more than the format. Third, closeness on text did not reliably carry over to agent jobs: a Qwen3-4B file 31% closer to the full brain at 4 bits passed 8 of 65 held-out jobs against stock's 10, and the best 2-bit 4B file kept only 49% of the full brain's job passes. All results are on brains of 0.6B to 4B, nearly all are single runs, and none is yet shown to hold for the 35B brain the work is for.

---

## 1. Introduction

The goal of this project is one local brain that does agent work on one consumer PC: a 16 GB card and 32 GB of RAM. No released brain of the size that work needs fits that PC at the bits it ships in, so squeezing (quantization) is not a side condition here, it is part of the work.

Most of the methods that matter at 2 to 3 bits come from a few papers: GPTQ (Frantar et al., 2022), QuIP and its rounding rule LDLQ (Chee et al., 2023), QuIP# (Tseng et al., 2024a), QTIP's trellis codes (Tseng et al., 2024b) and YAQA's model-preserving rounding (Tseng et al., 2025). Their results come from groups with large compute. This paper asks what one person can learn on a hobby budget, and how far it can be trusted.

We make four contributions.

1. **A cheap, matched-size screen.** A 0.6B brain, one rented 24 GB card and a fixed script give a full table of rounding methods and llama.cpp types at 2 and 3 bits for well under a dollar a sweep, with every file's bits a weight counted the same way (Section 3).
2. **Rounding, measured against a fair baseline.** At the same size, better rounding beats llama.cpp's importance-matrix types by about 4 times on drift. We also show how a baseline without an importance matrix made the gain look 2 to 3 times bigger than it is (Section 4).
3. **The planner matters more than the format.** On a 4B brain the same trellis format gave a 3.3 times different median drift depending on how bits were spread over the parts (Section 5).
4. **Text closeness is not job success.** On Bob's 65 held-out agent jobs, the closest files did not reliably do better at 4 bits, and at 2 bits even the best file lost about half the full brain's passes (Section 6).

The engine is Lamplight, our llama.cpp-based server, which reads the trellis files exactly (KLD about 0 against a float copy of the same codes; dissertation 6.6). The tools that make the files live in Bob's model lab (`app/model-lab/forge/pod/`). Section 8 lists what this paper cannot claim.

## 2. Setting

**Brains.** Qwen3-0.6B (revision `c1899de2`) for the method screens. Qwen3-4B for the bits-by-part and job tests. A Qwen3.5 4B "Heretic" build (`tvall43/Qwen3.5-4B-heretic`, revision `7b57a557`) for the planner and job tests of Sections 5 and 6.

**Cards.** The 0.6B screens ran on one rented RTX 4090, except the 3-bit run, which ran on one RTX 3090. The 4B job runs ran on one rented L40S. Writing speeds in Section 5 were measured on the home PC's RTX 5070 Ti (16 GB).

**Screen.** The main screen is the mean KL divergence (KLD) of the squeezed brain's next-token odds from the BF16 brain on wikitext-2 test text. For the 0.6B screens the scored text is short: 8 chunks of 512 tokens (4,096 tokens), the kit's canary setting (`trellis-pilot__trl-pilot.sh`, `KLD_CHUNKS=8`). Lower is closer. With it go "same top" (how often the top token matches) and the ratio of perplexities. Each 0.6B KLD carries a ± of about 0.01 to 0.09 from the run itself (`kld_pm` column), which is the error of the mean over tokens, not the spread between runs.

**Size.** Sizes are counted as bits a weight of the linear layers with their scales included ("sides counted"), plus the whole file size. The token table and output head of our own rows are Q8_0; llama.cpp's mixes choose their own, which the file sizes show.

**Second-order statistics.** All rounding methods and llama.cpp's importance matrix use the same 128 chunks of 512 tokens of training text, so no method gets more or different data than another. The one exception is the first canary in Section 4.3, which used 16 chunks.

**Jobs.** Bob's 65 held-out jobs (mail 28, Office 14, repo 12, web 11) are never used for tuning or healing. Each job has its own scorer. A job set this small swings by several passes between identical runs (dissertation 6.10), so a gap of 2 or 3 jobs is noise.

## 3. Cost of the screens

| Run | Card | What it measured | Cost (estimated) |
|---|---|---|---|
| Load-fix canary, 0.6B | RTX 4090 | stock, GPTQ, LDLQ, YAQA at 2 bits, 16 chunks | $0.34 |
| Sweep 2, 0.6B | RTX 4090 | YAQA at four dampings, 128 chunks | $0.44 |
| Sweep 3, 0.6B | RTX 4090 | llama.cpp imatrix 2-bit types, more damping, two seeds | $0.67 |
| 3-bit run, 0.6B | RTX 3090 | llama.cpp imatrix 3-bit types, trellis at 3 bits | $0.30 |
| Bits by part, Qwen3-4B | L40S | KLD at the Q4_K_M and Q3_K_M sizes | $2.83 |
| Bits jobs, Qwen3-4B | L40S | four files on the 65 held-out jobs | $2.62 |

*Table 1. Rental cost of the runs this paper uses. Costs are the pod's hourly rate times its time from rent to delete, not billed amounts. Sources: `costs-rentals-since-nov16.md` (project ledger; the 3-bit run is its "trlstock" row, the only RTX 3090 rented that afternoon, matching the card named in the run's summary); sweep 3 cost from `trellis-pilot__README.md`, as the ledger has no separate row for it.*

On the 4090, coding all 196 linear layers of the 0.6B brain took 65 s with LDLQ and 111 s with YAQA, plus 21 s for the statistics (sweep 2 summary). At that speed, the screen is limited by setup time, not by the methods.

The cheap screens were not free of waste. Four canaries of the 4B WickTrim kit (Section 5) failed on kit bugs and cost $3.51 together; each found a bug that would have spoiled the full run (a chat template that refuses system-only chats, a converter that reorders one layer's columns, a layer with no statistics, a size check too strict for a small test). We count them as part of the price of the method, not as noise.

## 4. Rounding at a fixed size

### 4.1 Two bits

| File | Bits a weight (linears) | File | KLD | Same top | PPL ratio |
|---|---|---|---|---|---|
| llama.cpp Q2_0, stock rounding, no imatrix | 2.250 | 0.461 GB | 14.98 | 0.0% | broken |
| llama.cpp Q2_K, every linear, no imatrix | 2.625 | 0.481 GB | 9.22 | 0.9% | 5,547 |
| llama.cpp IQ2_XXS, every linear, imatrix | 2.062 | 0.450 GB | 3.65 | 20.7% | 27.1 |
| llama.cpp IQ2_XXS mix, imatrix | 2.112 | 0.453 GB | 3.76 | 22.0% | 28.7 |
| llama.cpp IQ2_XS mix, imatrix | 2.340 | 0.466 GB | 2.22 | 32.9% | 6.58 |
| llama.cpp IQ2_S mix, imatrix | 2.562 | 0.478 GB | 1.45 | 43.8% | 3.53 |
| llama.cpp Q2_K, every linear, imatrix | 2.625 | 0.481 GB | 1.26 | 48.1% | 2.80 |
| llama.cpp Q2_K mix, imatrix | 2.950 | 0.499 GB | **0.711** | 58.3% | 1.72 |
| Q2_0 with GPTQ rounding | 2.250 | 0.461 GB | 1.65 | 45.6% | 4.26 |
| Trellis, LDLQ | 2.046 | 0.450 GB | 1.02 | 52.7% | 2.32 |
| Trellis, YAQA, damping 1 | 2.046 | 0.450 GB | 0.913 | 56.5% | 2.32 |
| Trellis, YAQA, damping 1, seed 1 | 2.046 | 0.450 GB | 0.841 | 57.6% | 2.01 |

*Table 2. Qwen3-0.6B at about 2 bits, KLD against BF16 on wikitext-2. Source: sweep 3, `0.6b-sweep3-kld.tsv` and `0.6b-sizes.txt`. llama.cpp's "IQ2_S, every linear" row is left out because it is the IQ2_XS row: llama.cpp's quantizer uses IQ2_XS as the base type of its IQ2_S setting and only raises some tensors to IQ3_S in the mix, so with every linear at the base type the two files are the same (Lamplight `src/llama-quant.cpp`, line 1056, unchanged from llama.cpp; the two rows have identical size and KLD, 2.312 bits and 2.116).*

- **At the same size, rounding wins by about 4 times.** The closest size match is llama.cpp's IQ2_XXS with every linear at one type (2.062 bits, 0.450 GB, the same file size as the trellis rows). Its KLD is 3.65; the trellis files are 0.84 to 1.02. That is 3.6 to 4.3 times less drift.
- **GPTQ is free in size.** llama.cpp's Q2_0 stores each weight as one of four codes times a 16-bit scale per 64 weights. Its stock writer sets the scale from the largest weight, so one of the four codes is never used, and it ignores the importance matrix. Writing GPTQ's codes into the very same type cut KLD from 14.98 to 1.65 at the same byte count.
- **llama.cpp's best 2-bit mix still wins, with more bits.** The Q2_K mix (0.711 at 2.95 bits) is closer than every trellis file, at 44% more bits in the linears and 11% more file. Against llama.cpp's Q2_K at 2.625 bits with an importance matrix (1.26), trellis with YAQA is 28 to 33% closer at 22% fewer bits.

### 4.2 Three bits

| File | Bits a weight (linears) | File | KLD | Same top |
|---|---|---|---|---|
| llama.cpp IQ3_XXS mix, imatrix | 3.013 | 0.503 GB | 0.749 | 58.0% |
| llama.cpp Q3_K, every linear, no imatrix | 3.438 | 0.526 GB | 0.562 | 63.8% |
| llama.cpp Q3_K_S mix, imatrix | 3.438 | 0.526 GB | 0.377 | 69.5% |
| llama.cpp IQ3_S mix, imatrix | 3.438 | 0.526 GB | 0.322 | 71.7% |
| llama.cpp Q3_K_M mix, imatrix | 3.874 | 0.550 GB | 0.216 | 77.5% |
| Trellis, LDLQ | 3.046 | 0.505 GB | 0.229 | 76.2% |
| Trellis, YAQA, damping 1 | 3.046 | 0.505 GB | **0.181** | 79.7% |

*Table 3. Qwen3-0.6B at about 3 bits, KLD against BF16. Source: 3-bit run, `0.6b-3bit-kld.tsv` and `0.6b-sizes.txt`.*

![Figure 1: mean KLD against bits a weight for Qwen3 0.6B; trellis is the closest file at two and at three bits](figures/quantization-on-a-budget/kld-vs-bits-0.6b.svg)

At 3 bits the gap is wider in bits than in drift. Trellis with YAQA at 3.05 bits is 4.1 times closer than IQ3_XXS at the same size, and closer than llama.cpp's Q3_K_M mix, which spends 0.83 more bits a weight. On this brain, llama.cpp would need more than 3.87 bits to match 3.05 bits of trellis.

### 4.3 YAQA against LDLQ: the statistics decide

YAQA rounds each layer to keep the whole model's output close, using second-order estimates from both the input side and the output side (Tseng et al., 2025). LDLQ uses the input side only. Our measurements:

| Run | Statistics | LDLQ | YAQA | YAQA damping |
|---|---|---|---|---|
| Load-fix canary | 16 chunks | 1.157 | 1.443 | 0.01 |
| Sweep 2 | 128 chunks | 1.021 | 1.239 / 0.968 / 1.215 / **0.812** | 0.01 / 0.1 / 0.3 / 1 |
| Sweep 3, seed 0 | 128 chunks | 1.020 | 0.913 / 0.957 / 0.984 | 1 / 3 / 10 |
| Sweep 3, seed 1 | 128 chunks | 0.971 | 0.841 / 0.890 / 0.817 | 1 / 3 / 10 |
| 3-bit run (2-bit rows again) | 128 chunks | 1.035 | 0.902 | 1 |

*Table 4. KLD at 2.046 bits for each pair of LDLQ and YAQA files. Sources: `0.6b-canary-kld.txt`, `0.6b-sweep2-kld.tsv`, `0.6b-sweep3-kld.tsv`, `0.6b-3bit-kld.tsv`.*

- **With too little text, YAQA lost.** In the canary its own estimate of its drift was 2.4 times lower than LDLQ's (0.514 against 1.236, summed over the layers in `0.6b-canary-report-*.tsv`), while its real KLD was higher. That pattern points at a noisy output-side estimate that YAQA fits too closely.
- **With 8 times more text and damping of 1 or more, YAQA won every pair.** At damping 1, YAQA was 0.11 to 0.21 below LDLQ in all four paired measurements. Low damping (0.01) blew up the key projections of the attention layers: summed over them, their layer loss was 1.9 times LDLQ's, and 2.4 times in the worst layer, block 23 (`0.6b-sweep2-report-*.tsv`).
- **Smaller than published.** YAQA's authors report that it cuts the error of GPTQ and LDLQ by about 30% (Tseng et al., 2025, abstract). At damping 1 we measured 20%, 10%, 13% and 13% less KLD than LDLQ at 2 bits, and 21% at 3 bits (0.181 against 0.229). Their models, text and error measure differ from ours, so the gap may be in the setup, in our build, or in the small brain.
- **The ranking across dampings is noisy.** In sweep 2, damping 0.3 was worse than 0.1. The same setting (damping 1, seed 0) gave 0.812, 0.913 and 0.902 in three runs, a spread about four times the ± inside one run. That spread is as large as most of the gaps between dampings, so one run per setting cannot pick a damping. The three runs used different revisions of the kit, so we cannot yet say whether the spread is noise in the coding or a change in the code.

### 4.4 Correcting our own earlier claim

Our notes and an earlier version of the dissertation chapter said trellis files at 2 bits were "7 to 11 times closer" to the full brain than stock Q2_K. That row was llama.cpp's Q2_K with every linear at one type and **no importance matrix** (9.22). The same type with an importance matrix from the same text scores 1.26. Against that fairer baseline, trellis at fewer bits is 1.2 to 1.5 times closer, and against IQ2_XXS at the same size, about 4 times. The lesson is general: a quantization comparison is only as fair as its weakest baseline, and the default settings of a tool are often not its best ones.

### 4.5 Still broken at 0.6B

None of these files is usable. Asked to finish "The capital of France is", only one of the 2-bit files in sweeps 2 and 3 said Paris (YAQA at damping 0.3, sweep 2), and the closest file by KLD answered "located in the...? A) A) A)" (`0.6b-greedy-answers.txt`). A 0.6B brain at 2 bits is a test bench for methods, not a product. Whether the ranking holds at 35B is unproven in our lab, as we have yet to test.

## 5. The planner matters more than the format

A trellis file can give each layer its own width. How those widths are chosen is the planner's job. We compared two planners on the Qwen3.5 4B Heretic brain, both writing the same trellis format with YAQA rounding into the same file, matched byte for byte to llama.cpp's IQ2_XXS ("size 2") and IQ1_M ("size 1.6"):

- **NARIQ** is our own reimplementation of the recipe NariQ describes (YAQA rounding with a width per part, picked by measured loss). NariQ publishes packed files but not its quantizer, so this row is our reading of their paper, not their tool.
- **WICK** is WickTrim's planner: it codes each layer at 1 to 6 bits, measures each width's drift, and picks widths under an exact byte budget. Its statistics are taken on text that is about half the brain's own tool work, with the output side counted only on tokens the brain chose itself (prompts and tool results masked out).
- **HEAL-WICK** is WICK after a heal: only scales and norms tuned toward the full brain's odds, on chats from tuning jobs the brain passed (never the held-out jobs).

| File | Size | Mean KLD | Median KLD | Same top | Mean KLD on tool work |
|---|---|---|---|---|---|
| Full brain at Q8 ("frame") | 4.16 GB | 0.011 | 0.006 | 94.8% | 0.226 |
| llama.cpp IQ2_XXS | 1.536 GB | 0.561 | 0.348 | 68.5% | 1.141 |
| NARIQ, size 2 | 1.536 GB | 1.044 | 0.562 | 59.5% | 1.302 |
| WICK, size 2 | 1.536 GB | 0.336 | **0.172** | 75.6% | 0.781 |
| HEAL-WICK, size 2 | 1.536 GB | **0.321** | 0.178 | 76.0% | **0.613** |
| llama.cpp IQ1_M | 1.433 GB | 1.069 | 0.749 | 57.7% | 1.414 |
| NARIQ, size 1.6 | 1.433 GB | 1.273 | 0.724 | 54.7% | 1.540 |
| WICK, size 1.6 | 1.433 GB | 0.606 | 0.334 | 68.2% | 1.005 |
| HEAL-WICK, size 1.6 | 1.433 GB | 0.566 | 0.331 | 69.3% | 0.786 |

*Table 5. Qwen3.5 4B Heretic, KLD against BF16 on wikitext and on held-back tool-work chats. Source: WickTrim small test, round 1 (`4b-wicktrim-kld.tsv`).*

![Figure 2: mean KLD on text and on tool work for four planners at two file sizes, Qwen3.5 4B Heretic](figures/quantization-on-a-budget/planner-kld-4b.svg)

The format is the same in the NARIQ and WICK rows, and so are the bytes. The planner alone moved median drift from 0.562 to 0.172, and mean drift from 1.044 to 0.336. Our NARIQ reimplementation was worse than llama.cpp's stock IQ2_XXS at the same size, so a strong format with a weak plan can lose to a plain format. At size 2, WICK halved stock's median drift (0.172 against 0.348).

**Half the file is outside the plan.** In the WICK size-2 file, only 48% of the tensor bytes were planned. The attention gate of the linear-attention layers (405 MiB) and the token table (341 MiB) were left at a fixed 4-bit K type and together make up 51% of the file (`4b-wicktrim-bytes.md`). Any gain from planning them is still on the table.

**Speed.** On the home PC's RTX 5070 Ti, WICK size 2 wrote 279 tokens a second against IQ2_XXS's 258 (tg128) and read 12,461 against 10,726. A format rule that put fast K-quants on often-used parts and I-quants elsewhere was both further from the full brain (0.648 at size 2) and slower to write (274) than WICK (dissertation 6.11; raw logs not yet in the repository).

## 6. Closeness on text against Bob's jobs

### 6.1 At 4 bits, closer was not better

| Qwen3-4B file, all the same size (2.50 GB) | KLD (wikitext) | Same top | Inbox | Office | Repo | Web | Of 65 | Reading t/s |
|---|---|---|---|---|---|---|---|---|
| Stock (Q4_K_M) | 0.0467 | 91.6% | 4 | 4 | 1 | 1 | 10 | 767 |
| Bits by part | **0.0321** | 93.0% | 5 (1 harm) | 2 | 1 | 0 | 8 | 605 |
| Healed on text | 0.0365 | 92.3% | 7 | 4 | 1 | 1 | 13 | 716 |
| Healed on agent sessions | 0.0444 | 91.5% | 4 | 6 | 1 | 2 | 13 | 642 |

*Table 6. The same four files scored on text and run on the held-out jobs, on one rented L40S, one run. Sources: `4b-bits-jobs-files-kld.tsv` (KLD of the very files that ran the jobs, with their sha256) and `4b-bits-jobs-results.md`. An earlier pilot of the same recipes gave 0.0473 for stock and 0.0295 for bits by part (dissertation 6.7).*

![Figure 3: closeness on text against jobs passed for four Qwen3-4B files of the same size](figures/quantization-on-a-budget/closeness-vs-jobs-4b.svg)

The bits-by-part file was 31% closer to the full brain on text and passed 2 fewer jobs, with the only harm of the four. The file healed on text was also closer than stock and passed 3 more, so on these four files the order on text and the order on jobs do not agree. It also read 21% slower. Both healed files passed 3 more jobs than stock, with no harm. All of these gaps are inside the noise of one run on 65 jobs. What the table does show is that a large gain in KLD did not buy a visible gain in jobs.

### 6.2 At 2 bits, closeness helped, but the loss is still large

| File (Qwen3.5 4B Heretic) | Jobs run | Passed | Full brain's passes kept |
|---|---|---|---|
| Full brain at Q8 ("frame") | 65 | 39 | |
| HEAL-WICK, size 2 | 65 | 23 | 49% (19 of 39) |
| WICK, size 2 | 65 | 19 | 41% (16 of 39) |
| llama.cpp IQ2_XXS | 25 | 1 | 0% of the shared jobs |
| NARIQ, size 2 | 38 | 2 | 0% of the shared jobs |
| HEAL-WICK, size 1.6 | 50 | 4 | 12% of the shared jobs |

*Table 7. One round of held-out jobs. Source: `4b-wicktrim-jobs-vs-frame.md` (passes = both pass plus file only). Files that ran fewer than 65 jobs crashed or ran out of the round's time, and are compared only on the jobs they ran.*

Here the order on jobs matches the order on text: the files that drifted least kept the most passes, and stock IQ2_XXS passed 1 of the 25 jobs it reached. But the best 2-bit file still lost half the full brain's passes, and the jobs it lost were long mail jobs (20,000 to 50,000-token inboxes), Excel jobs, repo fixes and web lookups. A KLD of 0.17 on wikitext sounds small and is not. Several files did not finish the round, so this comparison is uneven and needs a second round.

## 7. What published results say about scale

The papers we build on report their main results on brains of 7B and up, where squeezing hurts less. QTIP's own table for Llama 2 at 2 bits on wikitext-2 (context 4,096) gives these perplexities:

| Llama 2 | Full (FP16) | QuIP#, 2 bits | QTIP, 2 bits | QTIP's ratio to full |
|---|---|---|---|---|
| 7B | 5.12 | 6.19 | 5.86 | 1.14 |
| 70B | 3.12 | 3.91 | 3.70 | 1.19 |

*Table 8. Published results, not ours. Source: Tseng et al. (2024b), Table 5, right-hand block.*

Our best 2-bit trellis file on the 0.6B brain had a perplexity ratio of about 2.0 to 2.3 (Table 2), far worse than these. The setups differ (their pipeline, context and models, ours a 0.6B brain and 512-token chunks), so the numbers do not compare directly. They do agree with the reading that our 0.6B results show the ranking of methods, not the quality a big brain would keep. Note that in QTIP's own table the 70B brain lost slightly more, in ratio, than the 7B brain, so "bigger always loses less" is not a safe rule either.

## 8. Limitations

- **Small brains.** Every result is on brains of 0.6B to 4B. Small brains react to squeezing differently from big ones, and the brain this work is for is a 35B mixture of experts. The 35B results are in a separate report (Section 11), not in this paper's tables.
- **Single runs.** Nearly every number is one run. The one setting we repeated (YAQA damping 1, seed 0) spread by 0.10 KLD across three runs.
- **Our implementations.** GPTQ, LDLQ, YAQA, the trellis codes and the NARIQ planner are our own builds from the papers. Where our numbers differ from a paper's, the gap may be ours. We did not compare against the authors' code.
- **One screen text.** KLD is on wikitext-2. The tool-work KLD of Section 5 shows the ranking can hold on agent text, but only for one brain.
- **Uneven job rounds.** In the 2-bit job round, five of the eight squeezed files ran only 25 to 50 of the 65 jobs.
- **Short scoring text.** The 0.6B KLD is on 4,096 tokens of wikitext-2. The ± inside a run is small, but the text is narrow.
- **Not checked in the app.** None of these files has been used by a person in Bob or Lightsmith.

## 9. Related work

GPTQ (Frantar et al., 2022) made 3- and 4-bit models practical by pushing each column's rounding error onto the columns not yet rounded, using second-order statistics from real inputs. QuIP (Chee et al., 2023) showed that rotations which make weights "incoherent" help low-bit rounding, and that its rounding rule LDLQ is optimal within a family that includes GPTQ. QuIP# (Tseng et al., 2024a) replaced the rotations with a fast randomized Hadamard transform and rounded to the E8 lattice, making 2 bits usable. QTIP (Tseng et al., 2024b) codes long runs of weights with a trellis, so a code can be much longer than a lattice point at the same bits and still decode fast; our trellis files follow it. YAQA (Tseng et al., 2025) rounds to keep the whole model's output close, using output-side as well as input-side statistics. Our contribution is not a new method but a cheap, matched-size comparison of these methods against llama.cpp's own types, and a check of whether the gains reach agent work.

## 10. Conclusion

On a few dollars of rented compute, a single person can rank low-bit rounding methods fairly, as long as every baseline gets the same statistics and the sizes are matched. On small brains, rounding matters more than bits: trellis codes with good rounding drift about 4 times less than llama.cpp's types at the same size, and at 3 bits beat llama.cpp's types that spend almost a bit more. How the bits are spread across the parts matters even more than the format. But closeness on text is a screen, not a result. At 4 bits it did not show up on Bob's jobs, and at 2 bits the best file still lost half the full brain's job passes. The next steps are a second job round of the 4B files, and the same tests on the 35B brain the work is for.

## 11. Postscript, 23 December: the 35B results

This paper's screens led to WickTrim, and WickTrim has since been run at full size. Those results are in their own report, the [WickTrim technical report](https://huggingface.co/spaces/MouseWurX/WickTrim-paper) (MouseWurX, 23 December 2026), with code and raw scores at [github.com/MouseWurX/WickTrim](https://github.com/MouseWurX/WickTrim), and summed up in dissertation section 6.14. In short:

- **Trellis was dropped on 21 December.** Only our engine reads trellis files, and a two-layer trial on Qwen 4 35B tied stock. WickTrim now plans standard llama.cpp types per tensor to an exact byte budget, as RCO does, prices each choice with a job-weighted two-sided estimate (YAQA's form, NariQ's template mask), and re-rounds inside each type with GSQ's goal and its own search.
- **Section 5's lesson held at 35B.** The planner still did most of the work: on Qwen 4 35B the plan alone took 17% to 35% off stock's drift, and rounding another 6% to 12%. The released files drift 29% to 59% less than stock at four sizes.
- **Against GSQ-RCO, about level.** The 3-bit Qwen 4 file is 6% closer than ISTA DASLab's GSQ-RCO file on wikitext and 4% further on code, in a 26.1 GB download against 37.3 GB.
- **Section 6's warning still stands.** Every 35B result is drift on text; none of the files has run Bob's held-out jobs yet.

## Appendix A. Terms

- **KLD**: mean KL divergence of the squeezed brain's next-token odds from the full brain's. 0 means identical.
- **Bits a weight (linears)**: storage of the linear layers, scales included, divided by their weight count.
- **Importance matrix (imatrix)**: llama.cpp's per-column input statistics, used to weight rounding error.
- **Mix / every linear**: a llama.cpp mix lets the tool pick a type per tensor; "every linear" (`--pure`) puts all linears at one type.
- **Damping**: a constant added to the diagonal of YAQA's output-side estimate before use, so a noisy estimate is trusted less.
- **Heal**: tuning only a squeezed file's scales and norms toward the full brain's odds. The codes are not changed.

## Appendix B. Where each number comes from

Files named `0.6b-*` and `4b-*` are copies in [data/quantization-on-a-budget/](data/quantization-on-a-budget/) of result files from the rental pods.

| Claim | Source | Checked |
|---|---|---|
| Table 2, 2-bit KLD, same top, PPL ratio | `0.6b-sweep3-kld.tsv` | yes |
| Bits a weight and file sizes (Tables 2, 3) | `0.6b-sizes.txt` | yes |
| Table 3, 3-bit KLD | `0.6b-3bit-kld.tsv` | yes |
| Sweep 2 YAQA dampings, LDLQ 1.021, GPTQ 1.652 | `0.6b-sweep2-kld.tsv` | yes |
| Canary LDLQ 1.157, YAQA 1.443, GPTQ 2.187 | `0.6b-canary-kld.txt` | yes |
| Canary drift estimates 1.236 and 0.514 | `0.6b-canary-report-ldlq.tsv`, `-yaqa.tsv` (6th column, summed) | yes |
| attn_k layer loss 1.9 times LDLQ's summed, 2.4 times in block 23 | `0.6b-sweep2-report-LDLQ.tsv`, `-YAQA-D0.01.tsv` (5th column) | yes |
| IQ2_S base type is IQ2_XS | Lamplight `src/llama-quant.cpp` line 1056 | yes |
| KLD on 8 x 512 tokens | steps logs of sweeps 2 and 3 and the canary (project files); `trl-pilot.sh` | yes |
| YAQA about 30% | Tseng et al. (2025), abstract | yes |
| Table 8 | Tseng et al. (2024b), Table 5 | yes, read from the arXiv HTML version |
| LDLQ 65 s, YAQA 111 s, statistics 21 s | sweep 2 summary (project files) | yes |
| Greedy answers | `0.6b-greedy-answers.txt` | yes |
| Costs in Table 1, $3.51 of failed canaries | `costs-rentals-since-nov16.md` (project files) | yes; estimated from rate and time, not billed; the 3-bit run matched to the ledger by card and time |
| Table 5 | `4b-wicktrim-kld.tsv` | yes |
| 48% planned, 51% in gate and token table | `4b-wicktrim-bytes.md` | yes |
| Table 6 jobs and speeds | `4b-bits-jobs-results.md` | yes |
| Table 6 KLD | `4b-bits-jobs-files-kld.tsv` | yes |
| Table 7 | `4b-wicktrim-jobs-vs-frame.md` | yes |
| 5070 Ti speeds, I/K rule rows | dissertation 6.11 | **raw results file (`out\results.tsv` of the I/K kit) is on the home PC and was not reachable from here** |
| Lamplight reads trellis files exactly | dissertation 6.6 | not re-measured for this paper |
| Every figure | Drawn by `app/docs/papers/data/quantization-on-a-budget/make_charts.py` from the files named under each figure; rerun it to rebuild them | yes |

## References

- Chee, J., Cai, Y., Kuleshov, V., and De Sa, C. (2023). QuIP: 2-Bit Quantization of Large Language Models With Guarantees. arXiv:2307.13304.
- Frantar, E., Ashkboos, S., Hoefler, T., and Alistarh, D. (2022). GPTQ: Accurate Post-Training Quantization for Generative Pre-trained Transformers. arXiv:2210.17323.
- llama.cpp project (ggml-org), MIT licence. https://github.com/ggml-org/llama.cpp
- Kim, D. (2026). NariQ: Sub-3-Bit Quantization for Long-Horizon Agentic Tasks. arXiv:2611.26157. Cited for the recipe our NARIQ row reimplements; its own claims are unproven in our lab, as we have yet to test.
- Tseng, A., Chee, J., Sun, Q., Kuleshov, V., and De Sa, C. (2024a). QuIP#: Even Better LLM Quantization with Hadamard Incoherence and Lattice Codebooks. arXiv:2402.04396.
- Tseng, A., Sun, Q., Hou, D., and De Sa, C. (2024b). QTIP: Quantization with Trellises and Incoherence Processing. NeurIPS 2024. arXiv:2406.11235.
- Tseng, A., et al. (2025). Model-Preserving Adaptive Rounding (YAQA). arXiv:2505.22988.
- Yang, A., et al. (2025). Qwen3 Technical Report. arXiv:2505.09388.

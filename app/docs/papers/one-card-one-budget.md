# One Card, One Budget

### Running a 35B Mixture-of-Experts Model Fast on One 16 GB Consumer Card

**MouseWurX** · Draft, 6 December 2026 · Drawn from chapter 5 of the dissertation ("Running models fast", sections 5.3 and 5.9 to 5.14, on draft PR #446) and from the home-PC runs of 6 December

> **Status: draft for review.** Every number below comes from the dissertation, from the 6 December run data in `app/docs/test-results/data/2026-12-06-qwen4-speed/`, or from a published source, as listed in Appendix B.

---

## Abstract

We run 35B-parameter mixture-of-experts (MoE) models with 3B active parameters on one desktop: a 16 GB RTX 5070 Ti, 32 GB of DDR5 and an 8-core processor. Most of the model lives in RAM, and the card holds what fits. Over three weeks of measurement, the settings mattered more than the engine. Against llama.cpp's own defaults, our settings finish a 300-token job 2.4 to 2.9 times sooner, and nearly all of that comes from options any llama.cpp user can pass.

On 6 December the same lesson showed up against a faster rival engine, FLYX. Our race harness had left the reading step at llama.cpp's default of 512. At step 2048, with nothing else changed, our engine read an 11.5K-token prompt at 2,394 tokens a second against FLYX's 1,920, and wrote at 90.5 to 106.5 against FLYX's 76.6 to 85.9, on Qwen 4 35B-A3B.

The main point of this paper is that four things share one card budget: the model's layers, the expert copy cache, the attention mask of the reading step (context × step × 2 bytes) and the chat memory. We had seen the trade between them in November. On 6 December we measured it for Qwen 4 at long chat sizes. At 256K, an 8,000 MiB expert cache left 17 of 42 layers on the card and wrote 23.5 tokens a second. A 4,000 MiB cache kept all 42 and wrote 71.8. At 1M the mask alone is 4 GiB at step 2048. Step 2048 left only 3 to 4 of 42 layers on the card there. Step 512 made 1M usable, at 25.8 tokens a second. When these runs were made, our fitting layer, GUPPI, had no rule that sized the cache by chat size. One was added later on 6 December, after these runs. We also report what lost: automatic cache "fill", stream-ahead, guessing ahead on Qwen 4, and progressive chat-memory tiers, which never reached Qwen 4's attention layers.

---

## 1. Introduction

A 35B MoE model with 3B active parameters is the sweet spot for a home agent. It is big enough to code and use tools, and each word touches only about a tenth of the weights. But the file is 22 to 25 GB at 4 bits, and the card has 16. The standard answer is to keep the attention and shared weights on the card and the experts in RAM, then tune what remains.

This paper asks one question: **on a single 16 GB card, what decides speed, and how should the card's memory be spent?**

We make three contributions.

1. **Settings beat kernels, measured twice.** Against stock llama.cpp, and again against FLYX, a faster engine, most of the gap was one or two settings (Sections 3 and 4).
2. **One budget, four claimants.** The step's attention mask, the expert copy cache, the chat memory and the model's layers compete for the same card memory. A part that grows with chat size pushes layers to the processor, and writing speed falls off a cliff. We measured where the cliff is for Qwen 4 at 64K, 128K, 256K and 1M (Section 5).
3. **Negative results, kept.** Several tricks that won elsewhere lost on this machine. We report them with their numbers, because a trick that loses here is a bug or a mismatch to fix, not a closed question (Section 6).

The engine is Lamplight, our patched llama.cpp. The app that runs it is Bob, and GUPPI is the part of Bob that fits each model to the machine. Appendix A describes each in one sentence.

## 2. Setting

**Hardware.** One desktop: RTX 5070 Ti (16 GB), Ryzen 7 9800X3D (8 cores), 32 GB DDR5, Windows. Section 7 adds results from a rented 24 GB card held back to 16 GB, and says so.

**Models.**

- **Qwen3.6 35B-A3B**, unsloth UD-Q4_K_XL (22.4 GB). Most November results.
- **Qwen 4 35B-A3B** (released 3 December). It has 42 layers as the fit counts them, and only 10 of its layers keep a growing chat memory. It also has an MTP head and an 11.5 GB word-pair table that stays mapped from the drive (dissertation 5.11). Its body is 24.7 GB against Qwen3.6's 22.4 GB.
- **Qwen3.6 27B** (dense), for contrast (Section 7).

**Terms.** *Reading step* is llama.cpp's micro-batch (`-ub`). It sets prompt-reading speed and the size of the attention mask. *Expert copy cache* (`--moe-cache-mib`) keeps the hottest experts on the card. *Fit* (`--fit`) is llama.cpp's planner. It decides which layers go on the card and leaves a margin free. *Chat memory* is the KV cache. All speeds are tokens a second. "Read" is prompt reading and "write" is writing.

**The 6 December runs.** Qwen 4 35B-A3B in unsloth's UD-Q4_K_XL quantization (two-part GGUF). The engine was a Lamplight test build with Qwen 4 support (source 8465b72, CUDA 13.5), not yet in main Lamplight. Every row used `-fa on`, `--load-mode mmap`, `-np 1`, `--fit on --fit-target 600`, `--moe-cache-cpu-share 0` and `--backend-sampling`, with greedy sampling. The prompts were 1,373, 11,462 and 32,065 tokens long (called 1.4K, 11.5K and 30K below). Run 1 wrote 128 tokens and runs 2 and 3 wrote 256. FLYX was v0.3.1-7-ga0c7041e, built 6 December, run with `--ctx 65536 -n 128` once with guessing ahead off and once with automatic MTP.

**Protocol.** The November runs follow the dissertation's method (section 4.3.3). There, each row is loaded one or more times, a cool-down comes first, and temperature, clocks and throttle reasons are logged. Each table below says how many loads it rests on. For the 6 December runs we report the last run of each row. That is the third run for the 64K to 256K rows of runs 1 and 2, and the second for run 3 and the 1M rows. The first run after each load is cold: it took 18 to 76 seconds to the first word on the 1.4K prompt.

## 3. Settings beat the engine (November)

On 18 November we timed Bob's settings against llama.cpp's own defaults on Qwen3.6 35B (dissertation 5.2, 20 loads over 2 rounds). Bob's settings finished a 300-token job 2.4 to 2.9 times sooner. Almost all of that came from options any llama.cpp user can pass: the reading step, flash attention, the fit margin and the chat-memory type.

The gain was in reading and the first word. Writing, the speed felt through a whole answer, gained much less:

| Prompt | Bob's settings (write) | Stock defaults (write) |
|---|---|---|
| Short | 109.8 | 82.9 |
| 32K | 98.5 | 83.8 |
| 128K | 63.9 | 63.6 |
| 256K | 42.3 | 48.1 |

*Table 1. Writing speed, Bob's settings against stock llama.cpp, Qwen3.6 35B on the home PC (dissertation 5.2).*

At 256K the stock defaults wrote 12% faster. That fits the budget problem of Section 5, where card memory spent on bigger steps and caches comes out of the layers.

Three other November findings frame the rest:

- **Only `-ub` drives reading speed** (`-b 8192` with `-ub 4096` behaves like 4096/4096; dissertation 5.3.1).
- **512 MB is the floor for the fit margin.** At 256 MB a real spill starts. A 512 MB margin wrote 19% faster than 1 GB at 32K and 18% faster at 128K (dissertation 5.3.2, 1 to 2 loads per setting).
- **The engine's own tricks gave a few percent each.** The biggest single find of 22 November was a slowdown the engine had caused itself: patch 0040 held the code prompt to 23 to 24 tokens a second against 82 to 88 with it off (dissertation 5.12).

## 4. The same lesson against FLYX (2 to 6 December)

FLYX is a separate C++/CUDA engine (Apache 2.0). It is about 160,000 lines against Lamplight's 630,000, NVIDIA only, and built for a few model families including Qwen 4 (dissertation 5.10).

### 4.1 Where FLYX led, and why (dense 27B, 2 to 3 December)

On a dense 27B (Qwen3.8 27B UD-IQ3_XXS, 4K context, three prompts: code, explain, summary), FLYX wrote 69.6 / 69.3 / 68.7 plain against Lamplight's 58.8 / 58.2 / 57.5. With guessing ahead (MTP) it wrote 218.1 / 149.7 / 174.2 against 127.2 / 93.0 / 110.0. A day of porting FLYX's ideas took Lamplight to 165.2 / 93.4 / 142.6. That is about three quarters of FLYX on code and summary.

An Nsight profile (one run per engine and mode) put the plain gap mostly on kernel count: about 1,900 kernels a word against about 600. In a follow-up count, about 75% of the plain gap came from kernel count and about 25% from host work between words. With guessing ahead, Lamplight's draft-and-check loop made about 190 syncs and 117 memory copies a round, while FLYX made 11 syncs in the whole run. The syncing loop explained about 40 to 50% of that gap (dissertation 5.10). FLYX is not faster because of one clever kernel. It is faster because its loop stays on the card.

### 4.2 Qwen 4 35B: one setting closed the reading gap (6 December)

On Qwen 4 35B, an earlier race had found FLYX reading prompts about 2.5 times faster than Lamplight. On 6 December we found that the race harness had run Lamplight at llama.cpp's default reading step of 512, while Bob itself was set to 2048. Rerun on the home PC at 64K context:

| Row | Read, 11.5K prompt | Read, 1.4K prompt | Write after 11.5K | Write after 1.4K |
|---|---|---|---|---|
| Lamplight, step 512 (llama.cpp default `-b`/`-ub`) | 710 | 516 | 89.6 | 104.6 |
| Lamplight, step 512 + stream-ahead | 714 | 799 | 54.7 | 104.4 |
| Lamplight, step 1024 + stream-ahead + pinned upload | 1,428 | 1,027 | 87.6 | 102.0 |
| Lamplight, step 2048 + stream-ahead + pinned upload | 2,224 | 1,653 | 85.7 | 102.4 |
| **Lamplight, step 2048** | **2,394** | 856 | **90.5** | **106.5** |
| FLYX, plain | 1,920 | 1,434 | 76.6 | 85.9 |
| FLYX, MTP | 1,811 | 1,355 | 80.2 | 81.0 |

*Table 2. Qwen 4 35B on the home PC, 6 December, third (warm) run of each row. All Lamplight rows kept 42 of 42 layers on the card, with an 8,000 MiB expert cache and q8_0 chat memory. Source: run 1 console log (Appendix B).*

![Figure 1: reading and writing speed for each reading step against FLYX, Qwen 4 35B, 11.5K prompt](figures/one-card-one-budget/reading-step-vs-flyx.svg)

- **On the long prompt, step 2048 alone beat FLYX:** 2,394 against 1,920 reading (1.25 times), and 90.5 against 76.6 writing.
- **On the short prompt, FLYX still read faster than plain step 2048** (1,434 against 856). Stream-ahead with pinned upload read it at 1,653. Short-prompt reads were noisy in this run, so we trust the long-prompt column more.
- **Lamplight wrote faster in every row from step 1024 up:** 85.7 to 106.5 against FLYX's 76.6 to 85.9.
- **The words were not identical.** A bigger step changes the rounding, and FLYX shows the same effect. MouseWurX's rule of 23 November lets a stock llama.cpp setting whose words are steady from run to run, such as the reading step, be a default (dissertation 5.4.4).
- **Step 2048 peaked at 15.4 GB on the card** at 64K (15,443 MiB).
- **FLYX reads in big steps too.** Its own log shows it re-planning to "4096-row prefill passes" before the long prompt. Its template made the short prompt 1,427 tokens against our 1,373.

The dissertation had already named the reading step as the main lever and step 4096 as the reference (dissertation 5.12, 20 November row). That finding had not reached the Qwen 4 harness.

## 5. One budget, four claimants

### 5.1 What we already knew (18 November)

The trade was already on record for Qwen3.6 35B:

- **The mask.** The attention mask is a table of context × step × 2 bytes. Its pinned host copy matched Windows' "shared GPU memory" rise to the MiB in every load from 32K to 256K. The card's own compute buffer grows with the same mask, from 1.3 GB at 32K to 3.3 GB at 256K (dissertation 5.3.4).
- **Bigger steps push layers off the card.** At 256K with a 3.5 GB copy cache, writing fell from 42.5 at step 4096 to 33.6 at 7168, then to 20.6 at 8192, where only 30 of 41 layers stayed on the card (dissertation 5.3.1, 1 load per setting, Figure 5.1).
- **Bigger fit margins push layers off too.** At 256K, a 4 GB margin left 33 of 41 layers on the card and wrote 21.1. One 6x3.5 row left 22 of 41 and wrote 15.0 (dissertation 5.3.2).
- **The proposed fix was not built until 6 December.** Section 5.3.6 listed "one shared card budget" as an improvement still to try: size the layers, the hot-experts cache and the step's work space together for the chosen context, with a smaller step as the context grows. It was marked unproven in our lab, as we have yet to test.

### 5.2 What a real Bob saw (6 December)

Bob runs Qwen 4 at a 256K chat with a q8 chat memory and the expert cache set by hand to 8,000 MiB, the best 64K setting from 4 December (dissertation 5.11). It wrote only 15 to 19 tokens a second, not the 86 to 90 measured at 64K. The card also spilled into Windows shared memory: 0.5 GB at step 2048 and 1.27 GB at GUPPI's 6144. After a 28K read, step 2048 gave 1,980 read and 19.0 write, and step 6144 gave 2,429 read and 14.8 write (Finish Bob thread report, Appendix B).

### 5.3 Measuring the cliff for Qwen 4 (6 December)

We then held everything else fixed and varied the chat size and the expert cache. Step 2048 as in Bob's setup, q8 chat memory unless stated, writing speed after a 1.4K and an 11.5K prompt (a 30K prompt at 1M).

| Chat size | Chat memory | Expert cache (MiB) | Layers on the card (of 42) | Write after 1.4K | Write after 11.5K |
|---|---|---|---|---|---|
| 64K | q8 | 8,000 | 42 | 103.4 | 91.0 |
| 128K | q8 | 8,000 | 42 | 87.7 | 86.4 |
| 256K | q8 | 8,000 | 17 | 23.5 | 22.2 |
| 256K | q8 | 6,000 | 39 | 63.1 | 61.2 |
| 256K | q8 | 4,000 | 42 | 71.8 | 63.3 |
| 256K, step 4096 | q8 | 4,000 | 42 | 63.2 | 47.1 |
| 256K | q4_0 | 8,000 | 26 | 34.5 | 32.1 |
| 256K | 3-step progressive (q3_0 + q8_0:8192 + q4_0:65536) | 8,000 | 24 | 31.4 | 29.3 |
| 1M | 3-step progressive | 3,000 | 4 | 16.0 | 13.3 |
| 1M | 2-step progressive (q3_0 + q4_0:65536) | 3,000 | 4 | 16.2 | 13.7 |

*Table 3. Qwen 4 35B writing speed by chat size and expert cache, home PC, 6 December (runs 2 and 3). Layer counts are from each row's fit log line.*

![Figure 2: layers on the card and writing speed as the chat grows and the expert cache shrinks](figures/one-card-one-budget/expert-cache-cliff.svg)

- **A bigger step costs writing at 256K even with every layer on the card.** Step 4096 with a 4,000 MiB cache wrote 47.1 after the long prompt, against 63.3 at step 2048.
- **At 256K the 8,000 MiB cache cost two thirds of writing.** Cutting it to 4,000 brought every layer back to the card and tripled writing, at the same chat size. The 6,000 cache was close behind.
- **Squeezing the chat memory did not fix it.** q4_0 or 3-step progressive memory with the cache still at 8,000 kept only 24 to 26 layers on the card and wrote 29 to 35. The cache was the problem, not the chat memory. Section 6.3 gives a second reason.
- **At 1M nothing fit at step 2048.** Writing fell to 13 to 16. Free RAM dropped to 0.3 to 0.9 GB, and the card spilled 1.3 GB. A flat q4_0 row with a 2,500 MiB cache kept 3 layers on the card. Its log says the copy cache switched itself off, because no layer had all of its experts in RAM. It wrote 15.0 after the short prompt and 12.7 after one run of the 30K prompt. Then the test's RAM guard stopped it ("RAM floor: 1763 MB < 2500").

**Why 1M is different: the mask.** At 1,048,576 tokens of context, the mask is 1,048,576 × 2,048 × 2 bytes = 4 GiB at step 2048, and 1 GiB at step 512. At step 2048 the fit left only 3 to 4 of 42 layers on the card. At step 512 it kept 30, and 1M became usable (Table 4): 25.8 tokens a second after both the 1.4K and the 30K prompt, with a card peak of 15,918 MiB.

| Chat size | Step | Fixed cache: size, layers, write | Small floor + fill: layers, write |
|---|---|---|---|
| 64K | 2048 | 8,000, 42, 103.4 | 42, 67.5 |
| 128K | 2048 | 8,000, 42, 87.7 | 42, 16.4 |
| 256K | 2048 | 4,000, 42, 71.8 | 42, 50.6 |
| 1M, q4_0 chat memory | 512 | not run | 30, 25.8 |
| 1M, q4_0 chat memory | 2048 | 2,500, 3, 15.0 | 3, 15.2 |

*Table 4. Fixed expert cache against "fill" (a 1,000 MiB floor that grows into the room left after the layers), writing after a 1.4K prompt, 6 December (run 3; the fixed 1M row is from run 2). No fixed-cache row at 1M and step 512 was ever set up in the run scripts, so the 0 in the run's chart is an empty cell, not a failure.*

### 5.4 The rule that was missing

When these runs were made, GUPPI had no rule that sized the expert cache by chat size. In Bob's code on main, when the cache is on, it starts at a fixed 4,096 MiB (`COND_CACHE_MIB`, app/src/conductor.js). The check that turns it on looks at the model's experts, file size and card size, but not at the context (app/src/llamacpp.js). On this PC the cache was 8,000 MiB, set by hand from the 64K result. Fit then planned the layers around a cache it treated as fixed. That is the November trade again, this time paid by the cache instead of the step or the margin.

**Added after these runs (6 December).** The Finish Bob thread then gave GUPPI a cache-by-chat-size rule (commit 01610115, on the home PC and not yet on main when this was written). It keeps the cache at 8,000 MiB up to 128K, uses 4,000 at 256K and 2,000 beyond that. The step shrinks along with it, through 4096, 2048, 1024 and 512. How well the rule works in Bob is unproven in our lab, as we have yet to test.

The best measured picks for this PC, from Tables 3 and 4:

| Chat size | Step | Expert cache | Write |
|---|---|---|---|
| 64K | 2048 | 8,000 MiB | 103 |
| 128K | 2048 | 8,000 MiB | 88 |
| 256K | 2048 | 4,000 MiB | 72 |
| 1M | 512 | 1,000 MiB floor + fill | 26 |

*Table 5. Best measured settings by chat size for Qwen 4 35B on the home PC, 6 December. Writing after a 1.4K prompt.*

![Figure 3: writing speed against chat size, with the expert cache sized to the chat and fixed at 8,000 MiB](figures/one-card-one-budget/write-vs-chat-size.svg)

The general rule these numbers support: **plan the card from the chat size down.** Reserve the step's mask and work space and the chat memory first, put every layer on the card, and give the expert cache only what is left. At very long chats, shrink the step before the cache, because the mask grows with context × step. This is the "one shared card budget" of dissertation 5.3.6, now with measurements behind it for one model on one PC. Built as a GUPPI rule, it is unproven in our lab, as we have yet to test.

## 6. What lost, and why it matters

Each of these won somewhere else, or was expected to win. Under MouseWurX's rule of 6 December, a trick that loses here is our bug to find, not a reason to switch it off for good.

### 6.1 Automatic fill

"Fill" was meant to do the right thing on its own: keep a small cache floor, place the layers, then grow the cache into what is left. It lost at every chat size where a fixed cache also ran (Table 4). At 128K it wrote 16.4 against 87.7. Fill kept all 42 layers on the card at 64K, 128K and 256K, so layer placement does not explain the loss. The cause lies in how the cache fills or is used, and we do not know it yet. We list it as an engine bug. Fill was the only row run at 1M with step 512.

### 6.2 Stream-ahead

Stream-ahead uploads the next experts while the card works. On Qwen 4 at step 512 it dropped writing after the long prompt from 89.6 to 54.7. At step 2048, with pinned upload, it read 2,224 against plain step 2048's 2,394 and wrote 85.7 against 90.5 (Table 2). It kept the same words as plain. The day's win over FLYX was the bigger step alone, and the run report was corrected to say so.

### 6.3 Progressive chat memory never reached Qwen 4's attention

Lamplight's progressive memory (patch 0039) keeps older tokens at fewer bits. On Qwen 4, every row that turned the tiers on logged this line 10 times, once each for layers 3, 7, 11 and so on up to 39: "split_mark_write: layer N is stored outside the split-aware attention; it reads its whole K and V from the main cache (no Progressive Memory) now". No row without the tiers logged it. Each tiered row also logged that the tier setting was "NOT USED for the idx_: MLA brains keep a different cache", so the tiers did not reach Qwen 4's indexer cache either. So at 256K the tiers saved nothing on those layers, which fits their 29 to 35 tokens a second in Table 3. This is an engine gap, not a property of the idea. On Qwen3.6 in November, the mixed 3/4/8-bit memory had failed on speed, while flat q3_0 passed perplexity and the needle test and saved 22% of chat memory at 256K (dissertation 5.12).

### 6.4 Guessing ahead on an MoE that spills

On Qwen 4 with experts in RAM, every guessed word must also be checked on the processor. MTP 1 was about level with plain, and MTP 3 and 7 were slower. MTP with the copy cache was the worst row, because the cache thrashed (dissertation 5.11, 4 December). On a dense model held whole on the card, the same idea won big (Section 7). Guessing ahead pays when the check is cheap, and on a 16 GB card with an MoE in RAM it is not.

## 7. Contrast: a dense 27B must be whole on the card

A dense model uses every weight for every word, so any layer left in RAM costs speed at once. On a rented RTX 4090 with 8 GB held back to act as a 16 GB card, Qwen3.6 27B wrote 85 to 141 tokens a second whole on the card with MTP3 and copy guesses, and 25 to 55 when Bob's `--fit 512` left layers in RAM (dissertation 5.9, runs v5 to v9, about $3.25).

| File and setting | first / long / edit / code (write) | Card memory |
|---|---|---|
| Q3_K_M + MTP3 + copy, q4 chat memory, 32K, forced whole | 85 / 98 / 657 / 135 | 14,894 MiB |
| IQ3_XXS + MTP3 + copy, 64K, q4, forced whole | 106 / 92 / 680 / 141 | 14,224 MiB |
| Q3_K_M with Bob's `--fit 512` and MTP | 25 to 50 | – |
| Q3_K_XL / IQ4_XS / Q4_K_M, spilled | 15 / 10 / 5.5 | – |

*Table 6. Dense 27B on a card held to 16 GB (dissertation 5.9).*

The fastest file was not the best one. IQ3_XXS was fastest, but scored lowest on held-out jobs (42 of 65 against 48 for Q3_K_M) and on the photo test (33 of 56 against 48 to 54). For a dense model the budget rule is simpler: whole or nothing. Bob's GUPPI now tries each file both ways and keeps "whole" when it is safe and at least 5% faster (Bob PR #416). That was proven only on the rented card. On the home PC it is unproven in our lab, as we have yet to test.

## 8. Limitations

- **One PC.** The home-PC results come from one card, one processor and one driver. Other machines may pick differently.
- **Single runs.** Most 6 December rows are the third warm run of one session, not medians of rounds. Many November rows rest on 1 to 3 loads, and say so.
- **Raw logs.** The 6 December run consoles, the fit and attention lines, and a table of every row with its settings are published in app/docs/test-results/data/2026-12-06-qwen4-speed/ (personal paths replaced). The per-row logs, FLYX logs and run scripts are on the home PC, and the README there gives the archive's sha256. The Finish Bob thread's 256K test in Section 5.2 left no output files on the home PC, only screenshots, so those numbers rest on its report.
- **Rented 16 GB is not 16 GB.** Section 7 used a 24 GB card with 8 GB held back.
- **Words.** The step-2048 rows do not write the same words as step 512. Quality at the Table 5 picks has not been checked on Bob's held-out jobs.
- **Build.** The Qwen 4 rows ran on a Lamplight test build that is not yet in main Lamplight.
- **Fill at 1M.** The only usable 1M row is a fill row. No fixed-cache row was run at 1M and step 512, so Table 5's 1M pick is not a fair head-to-head.

## 9. Related work

**Expert offloading.** Keeping MoE experts in host memory and caching hot ones on the card is an established line of work. Examples are MoE-Infinity (Xue et al., 2024) and Fiddler (Kamahori et al., 2024), which runs experts on the processor instead of copying them. Our copy cache follows the same idea inside llama.cpp. What this paper adds is the interaction with context length on a fixed 16 GB budget.

**Paged and quantized chat memory.** PagedAttention (Kwon et al., 2023) manages KV memory in blocks for serving. KIVI (Liu et al., 2024) quantizes KV to 2 bits. Our progressive tiers belong to this family. Section 6.3 shows that such a scheme does nothing on layers the attention path never routes through it.

**Practice.** A widely read llama.cpp guide for MoE offload keeps attention and shared weights on the card, sends routed experts to the processor (`-ot exps=CPU` or `--n-cpu-moe`), and recommends `-b 4096 -ub 4096` (Doctor Shotgun, 2026). That matches our step finding; the guide does not discuss the step's cost in card memory at long context. For scale, a published llama-bench run with a similar model fully on a 32 GB RTX 5090 (Qwen3.5-35B-A3B UD-Q4_K_XL, q8_0 chat memory) reports 7,026 tokens a second reading 512 tokens and 194 writing (JohnTDI-cpu, 2026). Our 16 GB card with experts in RAM reaches about half that writing speed at 64K. These are different cards, models and context, so the gap is a size of the cost, not a measurement of it.

**Speculative decoding.** Draft-and-verify methods (Leviathan et al., 2023) and built-in multi-token heads speed up writing when verifying is cheap. Section 6.4 shows the case where it is not.

## 10. Conclusion

On one 16 GB card, the biggest speed levers were settings, not kernels, and we had to find that twice. The deeper lesson is that the card is one budget. The step's mask grows with context × step, and the chat memory grows with context. A fixed expert cache holds its share no matter what, so at long chats the layers pay. At 256K that cost Qwen 4 two thirds of its writing speed. We knew the trade in November and wrote the fix down as an idea. It was built into the part of Bob that fits models to the machine only on 6 December, after these runs. The fix is to plan the card from the chat size down, give the expert cache only what is left, and shrink the step before the cache at very long chats.

---

## Appendix A. Out of scope, in one sentence each

- **Lamplight** is llama.cpp plus our own numbered patches, built for Bob (dissertation 3.4).
- **Bob** is the desktop agent app that runs Lamplight and picks its settings.
- **GUPPI** is the part of Bob that fits a model to the machine. It picks the step, the cache and placement, and since 26 November it can calibrate per PC (dissertation 5.5).
- **FLYX** is an independent CUDA inference engine (enwove/flyx, Apache 2.0) that we raced against and ported ideas from (dissertation 5.10).

## Appendix B. Where each number comes from

| Claim | Source | Checked |
|---|---|---|
| 2.4 to 2.9 times sooner; Table 1 writing | Dissertation 5.2 (draft PR #446, ch05-running-models-fast.md) | yes |
| Only `-ub` matters; 256K step sweep 42.5 / 33.6 / 20.6, 30 of 41 layers | Dissertation 5.3.1 | yes |
| Fit margin 512 MB; +19% / +18%; 4 GB margin 33 of 41 at 21.1; 22 of 41 at 15.0 | Dissertation 5.3.2 | yes |
| Mask = context × step × 2 bytes; compute buffer 1.3 to 3.3 GB | Dissertation 5.3.4 | yes |
| "One shared card budget" proposed, untested | Dissertation 5.3.6 | yes |
| Patch 0040: 23 to 24 against 82 to 88 | Dissertation 5.12 | yes |
| FLYX 27B race, porting result, Nsight split | Dissertation 5.10 | yes |
| Qwen 4 body 24.7 GB; MTP 1 level, 3 and 7 slower; cache thrash | Dissertation 5.11 | yes |
| 23 November reading-step rule | Dissertation 5.4.4 | yes |
| Step 4096 as the reference | Dissertation 5.12 (20 November row) | yes |
| 27B whole against fit; Table 6; jobs and photo scores | Dissertation 5.9 | yes |
| FLYX read about 2.5 times faster in the earlier race | Handoff notes quoted in the speed thread's start, 10:40 AM | quoted, **not re-measured** |
| Table 2 (run 1); same-words note; 15.4 GB peak; harness at step 512 | Speed thread "Make Lamplight faster than FLYX", 6 December, 11:41 AM to 12:07 PM Edmonton time; `app/docs/test-results/data/2026-12-06-qwen4-speed/read-console.txt` | yes |
| Stream-ahead lost (correction) | Same thread, 11:56 AM, after the Finish Bob thread read the raw log | yes |
| Bob's real 256K: 15 to 19 write; spill 0.5 / 1.27 GB; 1,980 / 19.0 and 2,429 / 14.8 | Finish Bob thread report, relayed into the speed thread at 12:15 PM | relayed report; **raw log not in the repository** |
| Table 3 (runs 2 and 3) and every layer count | app/docs/test-results/data/2026-12-06-qwen4-speed/read2-console.txt and fit-and-attention-lines.txt; speed thread 12:31 PM and 1:09 PM charts | yes |
| 1M RAM 0.3 to 0.9 GB, 1.3 GB spill | Speed thread, 1:09 PM report | from the report |
| Table 4 (fill against fixed); 1M at step 512, 25.8; RAM-guard stop | app/docs/test-results/data/2026-12-06-qwen4-speed/run3-console.txt, read2-console.txt and README.md; speed thread 2:06 PM chart | yes |
| Model file and quant, engine source, FLYX version, flags, prompt lengths | app/docs/test-results/data/2026-12-06-qwen4-speed/README.md (from the run scripts and per-row logs, which are kept on the home PC) | yes |
| Progressive memory skips Qwen 4's 10 attention layers (log line) | app/docs/test-results/data/2026-12-06-qwen4-speed/fit-and-attention-lines.txt | yes |
| 10 of the layers hold chat memory, native context 1,048,576 | Finish Bob thread, relayed into the speed thread at 12:34 PM | relayed report |
| 4 GiB and 1 GiB mask at 1M | Arithmetic from the formula in dissertation 5.3.4 | yes |
| GUPPI cache start 4,096 MiB, no chat-size rule before these runs | app/src/conductor.js (`COND_CACHE_MIB`), app/src/llamacpp.js (`condCacheWanted` call), main at b903ca2 | yes |
| Chat-size rule added after the runs (8,000 / 4,000 / 2,000 MiB; step 4096 / 2048 / 1024 / 512) | Finish Bob thread, commit 01610115 on the home PC, as relayed 6 December | relayed; **commit not yet seen on GitHub** |
| Every figure | Drawn by `app/docs/test-results/data/2026-12-06-qwen4-speed/make_charts.py` from the files named under each figure; rerun it to rebuild them | yes |

## References

- Kamahori, K., Tang, T., Gu, Y., Zhu, K., and Kasikci, B. (2024). Fiddler: CPU-GPU Orchestration for Fast Inference of Mixture-of-Experts Models. arXiv:2402.07033.
- Kwon, W., Li, Z., Zhuang, S., et al. (2023). Efficient Memory Management for Large Language Model Serving with PagedAttention. SOSP. arXiv:2309.06180.
- Leviathan, Y., Kalman, M., and Matias, Y. (2023). Fast Inference from Transformers via Speculative Decoding. ICML, PMLR 202. arXiv:2211.17192.
- Liu, Z., Yuan, J., Jin, H., Zhong, S., Xu, Z., Braverman, V., Chen, B., and Hu, X. (2024). KIVI: A Tuning-Free Asymmetric 2bit Quantization for KV Cache. ICML, PMLR 235: 32332-32344. arXiv:2402.02750.
- llama.cpp project (ggml-org), MIT licence. https://github.com/ggml-org/llama.cpp
- Xue, L., Fu, Y., Lu, Z., Mai, L., and Marina, M. (2024). MoE-Infinity: Efficient MoE Inference on Personal Machines with Sparsity-Aware Expert Cache. arXiv:2401.14361 (v3; v1 was titled "Offloading-Efficient MoE Model Serving").
- Doctor Shotgun (2026). Performant local mixture-of-experts CPU inference with GPU acceleration in llama.cpp. Hugging Face blog, 30 January 2026. https://huggingface.co/blog/Doctor-Shotgun/llamacpp-moe-offload-guide
- JohnTDI-cpu (2026). RTX 5090 (CUDA) vs Radeon AI PRO R9700 (Vulkan), Qwen3.5-35B-A3B MoE Q4_K_XL llama-bench results. llama.cpp discussion #19890, 25 February 2026. https://github.com/ggml-org/llama.cpp/discussions/19890
- enwove/flyx, Apache 2.0. (FLYX engine; we found no published speed numbers for it.)

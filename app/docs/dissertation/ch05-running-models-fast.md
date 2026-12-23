# Chapter 5. Running models fast: model settings and what we found

*Added 29 November 2026. This chapter gathers the speed work that used to sit in section 4.3.3 of the method chapter, and adds the newer findings on guessing ahead, thread counts, chat memory and the graphics back ends. Nothing measured has been changed in the move. How a speed test is run is still set out in section 4.3.3, and the engine itself, Lamplight, is described in section 3.4. This chapter points back to both instead of explaining them again.*

## 5.1 Introduction and research question

A brain that answers well is no use on a home PC if it is too slow or does not fit. Bob runs on one 16 GB card with 32 GB of RAM, on a 6 GB laptop card, and on a handheld with built-in graphics. The question of this chapter is plain: **which settings of the model and the engine make a brain fast on that hardware, without changing what it says?**

Three rules from chapter 4 frame every result here:

- **Lossless first.** A setting that keeps the words the same may go on by default once it is measured. A setting that changes the words goes behind Turbo, which is off, and must pass the real-jobs gate (section 4.3.3.2).
- **Whole jobs, not only speeds.** A change is judged on a whole job as well as on reading and writing speed.
- **No claim that the engine beats llama.cpp.** Most of the gains below come from settings any llama.cpp user can pass. Where Lamplight and stock llama.cpp are both measured, both numbers are given, with their settings.

The chapter runs from the settings anyone can pass (section 5.3), through the engine's own features (5.4), fitting the brain to the machine (5.5), chat memory (5.6), guessing ahead and thread counts (5.7), and the graphics back ends (5.8), a dense 27B on a 16 GB card (5.9), the race against the FLYX engine (5.10), Qwen 4 35B (5.11) and what changed for it after 6 December (5.12), to every speed result in one table (5.13).

## 5.2 What is settled and what is provisional

Before any setting that changes how the brain is served becomes a default, it is timed on MouseWurX's consumer PC against the default. **For every speed result in one table, see section 5.13.** This section gathers every speed result from 4 to 18 November in one place, oldest first, with later tests in sections 5.4.1 to 5.4.5. Section 2.10.1 turns the results into advice for a home machine. Section 3.4.3 covers the cost of the fNRI trace.

All speeds are tokens a second. "Read" is prompt reading speed and "write" is writing speed. "First word" is the wait before the first word appears, in seconds. Unless a row says otherwise, the brain is stock Qwen3.6 35B A3B at Q4 (unsloth UD-Q4_K_XL) on a 16 GB card with 32 GB of RAM and an 8-core processor.

**What is settled and what is provisional.** Some conclusions rest on a known mechanism, many loads, or both. Others rest on single loads or wait on the stock comparison, and each of those has a check queued in section 5.3.5.

*Settled:*

- **The 128K and 256K "spill" is the attention mask in pinned RAM.** Its size formula matches every load, and turning pinning off removed it in 16 loads over 2 rounds, with identical words (section 5.3.4).
- **The speed settings don't change the answers** beyond the last digits of perplexity (section 5.3.3).
- **The reading step drives reading speed.** Only `-ub` matters.
- **The 256K cliff at step 8192.** Only 30 of 41 layers fit on the card there (Figure 5.1).
- **512 MB is the floor for the fit margin.** At 256 MB a real spill starts (section 5.3.2).
- **What's out:** iq4_nl (it timed out), the context cache in RAM (writing 73% to 76% slower), sending copy-cache misses to the processor (keep the share at 0), and Turbo at big steps (5 more layers go to RAM). Turbo's extra rise is its own pinned buffer, not overflow.
- **Lamplight 16 freed nothing, and we found why:** Qwen3.6's position codes made it fall back every time. Lamplight 17 carries the fix (section 5.3.4).
- **A busy desktop costs 10% to 18% of writing,** in 8 paired loads.
- **Against llama.cpp's own defaults, our picks finish a 300-token job 2.4 to 2.9 times sooner, and nearly all of that comes from settings any llama.cpp user can pass** (section 5.3.1, 20 loads over 2 rounds). That gain is in the first word and reading. Writing, the speed felt through the whole answer, gains far less: 1.3 times at the short prompt (109.8 against 82.9 tokens a second), 1.2 times at 32K (98.5 against 83.8), the same at 128K (63.9 against 63.6), and at 256K stock defaults write 12% faster (48.1 against 42.3). The copy cache only pays on long answers.
- **A 35B load takes about 6 s,** across about 100 loads. The browser left open on 18 November from 11:40 AM to 12:23 PM made no measurable difference.

*Provisional:*

- **The 128K and 256K picks.** A 3-round recheck confirmed step 5120 at 128K and found a three-way tie at 256K, but most loads throttled lightly, and whether these picks keep the copy cache waits on an 18-load run.
- **The 512 MB margin's writing gain.** It rests on 2 loads, and the busy-desktop pass agrees except for 2x4 at 32K.
- **The chat pick between 2x4 and 4x4.**
- **The writing order of cache types at 256K.** These are single loads.
- **q4_0 is a borderline pass.** It does not pass outright. In the second perplexity run it failed the mean-KLD limit of 0.01 by 1.6% on the 4K × 4 split (0.01016) and passed on the 8K × 2 split (0.00951) (section 5.3.3). MouseWurX ruled on 19 November that it counts as a borderline pass, so it may be used, with q8_0 still the safe choice where memory allows. Stock llama.cpp has no 3-bit context cache. Lamplight now adds one (q3_0, patch 0038) and a mixed 3/4/8-bit one (patch 0039). q3_0 passes perplexity and the needle test, and with fix 0044 writes 2.9% slower than q4_0 at 128K. Patch 0039 failed on speed (section 5.4.1).
- **Turbo's net effect.** It helped at a small step with a big copy cache and hurt at big steps with a small one, in 1 load each.
- **The copy-cache choices.** By the scoring rules, agent work drops the copy cache and chat keeps it. Long-form work keeps it only on the tie-break, after a 2.1% tie (section 5.3.1). Most long-context loads throttled lightly, and a rerun could flip the long-form choice.
- **The 120B soft cut's answer quality.** Its perplexity run is paused.

## 5.3 Settings anyone can pass, measured on the home PC

### 5.3.1 Every setting tried, oldest first

Shorthand used below: **step** is the reading batch (`-b`/`-ub`). **Copy cache** is the hot-experts cache on the card, with a missed expert copied to the card (`--moe-cache-cpu-share 0`). **Processor cache** works a missed expert out on the processor instead (share 1). **Setting codes** give the step (`-ub`) in thousands × the copy cache in GB: **2x4** is step 2048 with a 4 GB copy cache, **4x4** is step 4096 with 4 GB, **6x3.5** is step 6144 with 3.5 GB, and **4x0** is step 4096 with no copy cache. Earlier notes used other names: F4c for 2x4, X4c for 4x4, S6k0 for 6x0 and Y0 (Normal) for 0.5x0.

| Date | Engine | Setting | Runs | Read start / 32K | Write start / 32K | First word 32K | What it showed |
|---|---|---|---|---|---|---|---|
| 4 Nov | Bob at the time | First reply after a load, default | 2 | 125 (first) / 2,221 (second) | 49 to 62 (in the app) | | The first reply after a load reads 15x slower: the brain is still paging in |
| 4 Nov | Bob at the time | `--load-mode none` | 2 | 2,355 on the first reply | | | First reply in 1.4 s instead of 27 s, with load 10 s longer and half the RAM |
| 16 Nov | plain llama.cpp b12359 | its own defaults (P0) | 5 | 1,065 / – | 82.9 / 77.8 | | Baseline |
| 16 Nov | plain llama.cpp b12359 | Bob's settings (P1) | 5 | 1,161 / – | 87.7 / 77.7 | | Bob's settings write 6% and read 9% faster |
| 16 Nov | Lamplight 8 | everything off (E0) | 5 | 1,168 / – | 87.9 / 78.2 | | The patches cost nothing while off; same words |
| 16 Nov | Lamplight 8 | step 512 (Normal) | 5 | 1,162 / 1,238 | 87.8 / 78.1 | 26.5 | Default |
| 16 Nov | Lamplight 8 | step 2048 | 5 | 3,027 / 3,094 | 84.1 / 76.1 | 10.6 | Read 2.5x |
| 16 Nov | Lamplight 8 | step 4096 | 5 | 4,225 / 4,161 | 80.1 / 73.8 | 7.9 | Read 3.4x, writing 5% to 9% slower |
| 16 Nov | Lamplight 9 | 4 GB processor cache, our ranking (N4) | 5 | 807 / – | 103.7 / 87.6 | 37.5 | Writing +17%, reading −30% |
| 16 Nov | Lamplight 9 | 4 GB copy cache, learned (H7) | 5 | 782 / – | 109.2 / – | | Fastest writer that night |
| 16 Nov | Lamplight 9 | prefetch (N5) | 5 | – / 1,091 | – / – | | Reading 12% slower in this round (6% to 13% slower across rounds); dropped |
| 16 Nov | Lamplight 9, MTP file | Turbo, 3 ahead, Bob's sampling (T3S) | 5 | – / 1,048 | 70.0 / 77.7 | 31.3 | −17% to +3%; not offered |
| 17 Nov | Lamplight 9 | calibration default (0.5x0) | 5 | 1,154 / 1,232 | 87.7 / 77.3 | 26.6 | Baseline for the pairs |
| 17 Nov | Lamplight 9 | 2x4 | 5 | 2,180 / 2,290 | 109.2 / 99.2 | 14.3 | Won the rule set beforehand: +25% / +28% writing |
| 17 Nov | Lamplight 9 | 4x4 | 5 | 3,212 / 3,276 | 102.0 / 91.9 | 10.0 | Runner-up; reads 2.7x |
| 17 Nov | Lamplight 9 | step 2048 + 4 GB processor cache (F4p) | 5 | 1,852 / 2,284 | 102.4 / 73.6 | 14.4 | The copy cache beats the processor cache |
| 17 Nov | Lamplight 9 | CUDA graphs off (G0) | 5 | 1,148 / 1,218 | 50.9 / 48.0 | 27.0 | −42%; same words |
| 17 Nov | Lamplight 10 | default (0.5x0) | 5 | 1,190 / 1,271 | 91.1 / 81.3 | 25.8 | |
| 17 Nov | Lamplight 10 | 2x4 | 5 | 2,209 / 2,303 | 109.1 / 102.3 | 14.3 | |
| 17 Nov | Lamplight 10 | step 2048 + 5 GB copy | 5 | 2,071 / 2,225 | 112.2 / 95.5 | 14.8 | Bigger cache: faster start, slower 32K |
| 17 Nov | Lamplight 10 | step 2048 + 6 GB copy | 5 | 1,962 / 2,158 | 112.4 / 90.9 | 15.2 | |
| 17 Nov | Lamplight 10 | 4x4 | 5 | 3,330 / 3,380 | 107.4 / 95.3 | 9.7 | Coding pick: reads 32K 47% faster than 2x4 |
| 17 Nov | Lamplight 10 | step 4096 + 5 GB copy | 5 | 3,173 / 3,187 | 105.6 / 96.2 | 10.3 | No cache over 4 GB helps |
| 17 Nov | Lamplight 10 | step 4096 + 6 GB copy | 5 | 3,026 / 3,114 | 106.9 / 97.4 | 10.5 | |
| 17 Nov | Lamplight 10 | step 5120 + 2 GB copy | 5 | 3,660 / 3,904 | 91.2 / 77.7 | 8.4 | Fast reading, slow writing |
| 17 Nov | Lamplight 10 | step 6144 + 2 GB copy | 5 | 3,598 / 4,148 | 91.3 / 75.1 | 7.9 | |
| 17 Nov | Lamplight 10 | step 6144, no cache | 1 | 3,039 / 4,626 | 81.3 / 74.7 | 7.1 | Reading needs no cache |
| 17 Nov | Lamplight 10 | step 6144 + 512 MB / 1 GB / 2 GB | 1 each | 2,879 / 2,849 / 2,798 (start) | 56.5 / 68.9 / 85.1 (start) | 7.2 / 7.7 / 8.0 | A small cache writes slower than none |
| 17 Nov | Lamplight 11 | 4x4 | 5 | 2,666 / 3,377 | 99.3 / 94.5 | 9.7 | Head to head |
| 17 Nov | Lamplight 11 | 6x3.5 | 5 | 2,671 / 3,902 | 95.2 / 88.5 | 8.4 | Finishes long prompts about 1 s sooner, writes 4% to 24% slower |
| 17 Nov | Lamplight 13 | 6x4, cache lent to reading (6x4 lend) | 1 | 2,672 / 3,657 | 99.3 / 92.8 | 9.0 | Lending lifts writing over plain 6x4 in the same round (Lamplight 13, 32K: 92.8 against 88.4); plain 6x4's 91.9 / 76.2 elsewhere in this section are from another round |
| 17 Nov | Lamplight 14 | 6x4 lend with the cache refilled behind writing | 1 | 3,325 / 3,859 | 109.0 / 92.8 | 8.5 | |
| 17 Nov | Lamplight 14 | refill batch 64 (B64) | 1 | 3,414 / 3,868 | 109.1 / 70.4 | 8.5 | Big refill batches hurt 32K writing |
| 17 Nov | Lamplight 14 | 6x3.5 (6x3.5) | 1 | 3,394 / 3,913 | 104.6 / 88.2 | 8.4 | |
| 17 Nov | Lamplight 14 | step 6144, no cache (6x0) | 1 | 4,408 / 4,715 | 82.1 / 74.4 | 7.0 | Fastest reader of all |
| 17 Nov | Lamplight 8 | GPT-OSS 120B, soft cut to 41 of 128 experts, step 2048, q8_0 cache | 9 replies | – | 24.1 (in Bob) | | The full file crawled (RAM full); the cut loads in 29 to 39 s instead of 240 s |
| 18 Nov | Lamplight 15 | 4x4, 120K prompt at 128K | 1 | 3,060 (start) / 2,463 (120K) | 86.9 / 65.0 | 50.0 (120K) | Long contexts: see the tables below |
| 18 Nov | Lamplight 15 | read layout (4x4 R1, `-b 8192`), 120K prompt at 128K | 1 | 3,151 / 2,771 | 87.5 / 55.2 | 44.5 | Reads long prompts 10% to 14% faster |
| 18 Nov | Lamplight 15 | GPT-OSS 120B soft cut, 2x4, 8K context | 3 | 1,137 to 1,223 (start) | 31.8 to 32.4 | | Best 120B writer; Normal writes about 30 |

The 17 November one-round cache sweep (steps 4096, 5120 and 6144, with caches from 2 to 4 GB, 15 setups) and the 17 November context run are in the results pages. Their pattern is that bigger steps read faster and smaller caches write slower at 32K, with 2 GB the worst.

**Longer contexts** (1 load per setting, Lamplight 14; first word / read / write):

| Context (prompt) | 6x0 | 6x4 lend | 6x3.5 |
|---|---|---|---|
| 32K | 7.4 / 4,437 / 74.5 | 9.3 / 3,548 / 92.3 | 8.8 / 3,731 / 87.3 |
| 64K (60K) | 15.0 / 4,114 / 67.5 | 17.6 / 3,503 / 86.7 | 17.6 / 3,498 / 81.0 |
| 128K (120K) | 37.9 / 3,248 / 53.1 | 41.7 / 2,954 / 57.1 | 42.9 / 2,868 / 61.8 |
| 256K (248K) | 118.5 / 2,147 / 37.7 | 131.1 / 1,940 / 42.5 | 135.1 / 1,882 / 40.9 |

**Context cache types across contexts** (18 November, Lamplight 15, 1 load per setting, 36 loads in all; long prompt of 60K, 120K or 250K tokens; first word / read / write):

| Cache | 4x4 at 64K | 4x4 at 128K | 4x4 at 256K | 6x3.5 at 64K | 6x3.5 at 128K | 6x3.5 at 256K |
|---|---|---|---|---|---|---|
| q8_0 | 20.6 / 2,989 / 77.7 | 49.9 / 2,469 / 65.3 | 154.2 / 1,649 / 38.1 | 17.0 / 3,622 / 82.3 | 42.4 / 2,909 / 61.5 | 133.2 / 1,909 / 39.5 |
| f8_e4m3 | 19.8 / 3,116 / 71.1 | 48.6 / 2,534 / 55.8 | 155.0 / 1,640 / 31.8 | 17.2 / 3,587 / 68.9 | 42.0 / 2,940 / 53.3 | 130.5 / 1,950 / 33.3 |
| q5_1 | 19.6 / 3,145 / 66.0 | 48.8 / 2,523 / 46.0 | 153.0 / 1,662 / 26.6 | 16.9 / 3,651 / 55.8 | 41.3 / 2,984 / 43.8 | 129.9 / 1,958 / 27.6 |
| q4_0 | 19.7 / 3,126 / 68.5 | 48.0 / 2,564 / 57.8 | 152.5 / 1,668 / 45.2 | 16.6 / 3,725 / 72.9 | 41.0 / 3,009 / 64.5 | 128.1 / 1,986 / 42.5 |
| keys q8_0, values q4_0 | 20.0 / 3,086 / 66.3 | 49.2 / 2,501 / 49.9 | 155.1 / 1,639 / 28.0 | 17.1 / 3,610 / 56.7 | 41.3 / 2,983 / 48.0 | 130.0 / 1,956 / 28.4 |
| iq4_nl | timed out | timed out | timed out | timed out | timed out | timed out |

- **q4_0 gave the best long-prompt writing at 256K** with both settings (45.2 and 42.5, against 38.1 and 39.5 for q8_0). It was also the fastest or near-fastest reader at every size.
- **iq4_nl read Bob's start prompt at about 210 tokens a second.** Every long prompt timed out.
- **The mixed q8_0/q4_0 cache wrote slowest at long contexts.**
- **Writing speed doesn't follow cache size alone, though these are single loads.** At 256K with 4x4, writing ran q4_0 (45.2), q8_0 (38.1), f8_e4m3 (31.8), q5_1 (26.6). f8_e4m3 is the same size as q8_0 yet wrote about 17% slower, and the 5-bit q5_1 wrote slower than the 4-bit q4_0, also at 128K (46.0 against 57.8). We don't claim the order: the needle run saw the same 256K setup write anywhere from 23 to 45 tokens a second depending on the needle's depth. One likely cause is that llama.cpp's standard CUDA build has fast attention kernels only for f16, q4_0 and q8_0 caches, and other types take a slower path. That is unproven in our lab, as we have yet to test. If it holds, part of q4_0's lead comes from its kernel and not only from the card room it frees.

**Read layout across contexts** (18 November, Lamplight 15, q8_0, 1 load per setting; long prompt; first word / read / write). 4x4 b8192 is 4x4 with `-b 8192`. 4x4 R1 is the same with the read layout on, which keeps whole layers in the cache while reading.

| Context | 4x4 | 4x4 b8192 | 4x4 R1 |
|---|---|---|---|
| 32K | 11.4 / 2,898 / 91.3 | 11.1 / 2,969 / 92.9 | 10.0 / 3,293 / 92.5 |
| 64K | 20.0 / 3,085 / 70.9 | 20.0 / 3,085 / 84.4 | 18.0 / 3,422 / 85.6 |
| 128K | 50.0 / 2,463 / 65.0 | 49.9 / 2,468 / 62.8 | 44.5 / 2,771 / 55.2 |
| 256K | 157.0 / 1,620 / 38.8 | 157.4 / 1,615 / 40.1 | 143.2 / 1,777 / 38.5 |

The read layout reads long prompts 10% to 14% faster and gives the first word 1 to 14 s sooner. Its writing is about level, except at 128K, where it was 15% slower in this single round.

**GPT-OSS 120B with the soft cut** (41 of 128 experts per layer, 8K context, q8_0, 3 loads per setting, shown one by one; start prompt; read / write per round):

| Setting | Round 1 | Round 2 | Round 3 |
|---|---|---|---|
| Old fixed placement (`--n-cpu-moe 28`) | 382 / 30.8 | 244 / 31.0 | 288 / 31.2 |
| Normal | 582 / 30.1 | 579 / 30.2 | 532 / 30.1 |
| Step 2048 | 735 / 29.8 | 1,434 / 29.9 | 1,255 / 29.8 |
| Step 4096 | 1,447 / 29.5 | 1,510 / 29.5 | 1,354 / 29.4 |
| Step 2048 + 2 GB copy | 814 / 17.8 | 1,056 / 17.3 | 1,115 / 17.7 |
| 2x4 | 1,223 / 32.4 | 1,150 / 31.8 | 1,137 / 31.8 |

On the cut 120B, the bigger steps read 2 to 2.5 times as fast as Normal. 2x4 writes about 6% faster than Normal, and a 2 GB cache writes 40% slower. Whether the soft cut answers as well as the full brain is unproven in our lab, as we have yet to test, because its perplexity run is waiting on approval. In a job test it was fast enough but failed its tool calls, for a reason not yet known.

**The step sweep** (18 November, Lamplight 15, q4_0 context cache, 3.5 GB copy cache, a 2 GB fit margin, 1 load per setting, 12 loads; long prompt):

| Context | Step (`-b` / `-ub`) | First word | Read | Write | Rise / pinned buffer MB | Free MiB, layers' experts in RAM |
|---|---|---|---|---|---|---|
| 128K | 4096 | 50.1 | 2,456 | 59.6 | 1,292 / 1,216 | 2,057, 32 |
| 128K | 5120 | 45.5 | 2,706 | 63.2 | 1,600 / 1,520 | 2,184, 33 |
| 128K | 6144 | 42.2 | 2,917 | 60.3 | 1,903 / 1,824 | 2,054, 34 |
| 128K | 7168 | 41.6 | 2,961 | 58.3 | 2,210 / 2,128 | 2,056, 35 |
| 128K | 8192 | 40.8 | 3,019 | 54.1 | 2,512 / 2,432 | 2,186, 36 |
| 128K | 8192 / 4096 | 49.3 | 2,497 | 61.6 | 1,295 / 1,216 | 2,057, 32 |
| 256K | 4096 | 154.4 | 1,646 | 42.5 | 2,257 / 2,176 | 2,183, 36 |
| 256K | 5120 | 127.9 | 1,989 | 39.5 | 2,803 / 2,720 | 2,144, 37 |
| 256K | 6144 | 131.9 | 1,929 | 36.9 | 3,330 / 3,264 | 2,087, 38 |
| 256K | 7168 | 123.5 | 2,060 | 33.6 | 3,886 / 3,808 | 2,072, 40 |
| 256K | 8192 | 137.1 | 1,855 | 20.6 | 4,436 / 4,480 | 2,071, only 30 of 41 layers on the card |
| 256K | 8192 / 4096 | 153.6 | 1,656 | 40.7 | 2,257 / 2,176 | 2,183, 36 |

![Writing speed against the reading step at 128K and 256K](figures/write-speed-vs-reading-step.svg)

*Figure 5.1. Writing speed against the reading step, from the table above. Every point is one load. The firm finding is the cliff at 256K: writing falls steadily with the step and collapses at 8192, where only 30 of 41 layers fit on the card. So don't go past about 6144 at 256K. The 5120 peak at 128K was inside the swing of a single load, but a 3-round recheck (below) confirmed it.*

- **Only `-ub` matters.** `-b 8192` with `-ub 4096` behaves like 4096/4096.
- **A bigger `-ub` reads faster but writes slower,** because the mask's copy on the card pushes expert layers to RAM.
- **The balance point looks like `-ub 5120` at both sizes:** first word 45.5 s with 63.2 writing at 128K, and 128 s with 39.5 at 256K. For writing first, 4096 is best. This rested on 1 load per setting, so it was rechecked over 3 rounds (below). At 128K step 5120 held. At 256K, 5120, 6144 and 7168 tie.
**The step recheck (18 November, 27 loads, 3 rounds, medians).** Lamplight 15, a q4_0 context cache, a 3.5 GB copy cache, a 512 MB margin and pinning off. Job time is the first word plus the answer at the writing speed.

| Size | Setting | First word s | Read | Write | Job s, 600 tokens | 2,000 |
|---|---|---|---|---|---|---|
| 128K | 4x3.5 * | 47.0 | 2,619 | 60.4 | 56.9 | 80.1 |
| 128K | 5x3.5 * | 43.5 | 2,832 | 66.6 | 52.5 | 73.5 |
| 128K | 6x3.5 * | 40.9 | 3,010 | 56.5 | 51.5 | 76.3 |
| 128K | 8x3.5 * | 39.7 | 3,102 | 49.5 | 51.8 | 80.1 |
| 256K | 4x3.5 | 148.4 | 1,713 | 41.7 | 162.8 | 196.4 |
| 256K | 5x3.5 * | 126.3 | 2,014 | 40.3 | 141.2 | 175.9 |
| 256K | 6x3.5 * | 127.6 | 1,994 | 42.2 | 141.8 | 175.0 |
| 256K | 7x3.5 * | 119.3 | 2,131 | 35.4 | 136.3 | 175.8 |
| 256K | 8x3.5 | 133.1 | 1,911 | 37.2 | 149.2 | 186.9 |

\* The card throttled lightly in more than one load (1% to 8% of samples), moving writing by at most 1.8 tokens a second. A rerun is queued.

- **At 128K, step 5120 holds.** It wrote fastest over 3 rounds (66.6 against 60.4 at 4096, a wider gap than in the single load) and won the 2,000-token job. On a 600-token job, 5120, 6144 and 8192 are within 3%, a tie that the tie-break rule will settle.
- **At 256K, steps 5120, 6144 and 7168 tie** on a 2,000-token job, within 1%. 6x3.5 stays the pick for now. 7168 reads fastest but writes 16% slower.
- **Stock llama.cpp at step 6144 with no copy cache did the 256K 2,000-token job in 169.6 s,** 3% sooner than any copy-cache row here. The copy-cache run below decided what that means for the picks.

- **Against the predictions written beforehand,** reading gains and the fall in writing came as predicted. The best first word was not at 6144 as predicted: it came at 8192 at 128K and 7168 at 256K.

### 5.3.2 The fit margin at 128K and 256K (18 November, Lamplight 15)

`--fit` leaves a margin of the card free, 1 GB by default. A bigger margin was tried to see whether it would stop the shared-memory rise. There were 18 loads on the long prompt, 1 load per setting. Read the table as first word / read / write, then the rise, the free memory after the load and the layers with experts in RAM (of 41).

| Setting | Context | Margin MB | First word / read / write | Rise MB | Free GB | Notes |
|---|---|---|---|---|---|---|
| 4x4 q8_0 | 128K | 2048 | 51.5 / 2,391 / 63.0 | 1,293 | 2.1 | 35 layers' experts in RAM |
| 4x4 q4_0 | 128K | 2048 | 50.7 / 2,428 / 54.8 | 1,296 | 2.2 | 33 |
| 4x4 q8_0 | 128K | 3072 | 53.8 / 2,287 / 61.7 | 1,295 | 3.2 | 37 |
| 4x4 q4_0 | 128K | 3072 | 52.8 / 2,332 / 61.9 | 1,296 | 3.1 | 35 |
| 6x3.5 q8_0 | 128K | 2048 | 43.0 / 2,865 / 56.9 | 1,905 | 2.1 | 35 |
| 6x3.5 q4_0 | 128K | 2048 | 42.3 / 2,916 / 60.6 | 1,903 | 2.1 | |
| 6x3.5 q8_0 | 128K | 3072 | 44.7 / 2,755 / 55.2 | 1,904 | 3.2 | |
| 6x3.5 q4_0 | 128K | 3072 | 43.7 / 2,818 / 50.6 | 1,904 | 3.1 | |
| 4x4 q8_0 | 256K | 2048 | 160.4 / 1,586 / 42.4 | 2,256 | 2.2 | 40 |
| 4x4 q4_0 | 256K | 2048 | 159.4 / 1,595 / 36.8 | 2,256 | 2.1 | |
| 4x4 q8_0 | 256K | 3072 | 164.5 / 1,546 / 18.1 | 2,320 | 3.1 | only 33 of 41 layers on the card |
| 4x4 q4_0 | 256K | 3072 | 159.7 / 1,592 / 38.6 | 2,256 | 3.1 | |
| 4x4 q4_0 | 256K | 4096 | 161.2 / 1,577 / 21.1 | 2,320 | 4.1 | 33 of 41 on the card |
| 6x3.5 q8_0 | 256K | 2048 | 137.5 / 1,850 / 23.3 | 3,440 | 2.1 | 34 of 41 on the card |
| 6x3.5 q4_0 | 256K | 2048 | 132.2 / 1,925 / 36.9 | 3,344 | 2.1 | 38 layers' experts in RAM |
| 6x3.5 q8_0 | 256K | 3072 | 140.0 / 1,818 / 10.9 | 3,432 | 3.2 | 25 of 41 on the card |
| 6x3.5 q4_0 | 256K | 3072 | 133.4 / 1,907 / 36.3 | 3,440 | 3.1 | 39 of 41 |
| 6x3.5 q4_0 | 256K | 4096 | 138.9 / 1,831 / 15.0 | 3,440 | 4.1 | 22 of 41 on the card |

The margin was kept, but the rise did not change, and bigger margins only pushed layers off the card and cut writing. With the default 1 GB margin, every load from 32K to 256K kept 1.0 to 1.3 GB of the card free.

**Smaller margins (18 November, 11 loads, 1 load per setting).** A q4_0 context cache. "Extra rise" is the rise minus the pinned attention-mask buffer (section 5.3.4), so it shows real overflow only.

| Setting | Context | Margin MB | First word / read / write | Free MiB | Layers' experts in RAM | Extra rise MB |
|---|---|---|---|---|---|---|
| 4x4 | 32K | 1024 | 9.5 / 3,473 / 84.9 | 1,034 | 28 | 81 |
| 4x4 | 32K | 512 | 9.3 / 3,525 / 100.7 | 715 | 27 | 76 |
| 4x4 | 32K | 256 | 9.5 / 3,472 / 98.1 | 263 | 27 | 144 |
| 4x4 | 128K | 1024 | 47.9 / 2,572 / 57.9 | 1,067 | 31 | 80 |
| 4x4 | 128K | 512 | 48.1 / 2,563 / 68.6 | 616 | 30 | 80 |
| 4x4 | 128K | 256 | 51.0 / 2,414 / 60.6 | 297 | 29 | 145 |
| 4x4 | 256K | 1024 | 149.7 / 1,698 / 43.9 | 1,062 | 35 | 79 |
| 4x4 | 256K | 512 | 150.5 / 1,690 / 41.3 | 597 | 34 | 81 |
| 4x4 | 256K | 256 | 163.7 / 1,553 / 40.9 | 278 | 33 | 144 |
| 6x3.5 | 256K | 512 | 128.7 / 1,977 / 43.1 | 521 | 35 | 79 |
| 6x3.5 | 256K | 256 | 128.3 / 1,983 / 41.8 | 403 | 35 | 81 |

- **512 MB is the sweet spot at 32K and 128K.** One more layer's experts stays on the card, and writing was 19% faster at 32K and 18% faster at 128K. At 256K it made no gain. With 2x4 at 32K, though, the busy-desktop run found the 1 GB margin faster (section 5.3.1).
- **256 MB is too small.** The extra rise nearly doubles, from about 80 to about 145 MB, and reading slows. That is a small real spill starting, and it showed at every context size.
- The 32K and 128K rows at 512 MB were repeated in a later run (section 5.3.1, processor share 0) and matched within 1%. That makes 2 loads, which is better but still short of a settled result.

### 5.3.3 Perplexity: what the settings cost in answers (18 November)

**The speed settings, all with a q8_0 context cache** (1 perplexity run per setting, 8K context, 2 chunks; base PPL 5.296 with plain settings and an f16 cache):

| Setting | PPL | KLD mean | KLD 99% | Same top % |
|---|---|---|---|---|
| Normal (step 512) | 5.285 | 0.00341 | 0.0283 | 97.41 |
| Step 2048 | 5.292 | 0.00384 | 0.0355 | 97.28 |
| Step 4096 | 5.298 | 0.00379 | 0.0306 | 97.12 |
| 2x4 | 5.292 | 0.00384 | 0.0355 | 97.28 |
| 4x4 | 5.298 | 0.00379 | 0.0306 | 97.12 |
| 6x3.5 | 5.294 | 0.00385 | 0.0306 | 97.52 |
| Read layout (4x4 R1) | 5.298 | 0.00379 | 0.0306 | 97.12 |

The copy cache and the read layout change nothing: they score identically, to the last digit, with the same step and no cache. The step changes the last digits a little, because a different batch shape adds the numbers in a different order. Nearly all the drift from the base is the q8_0 cache itself.

**Context cache types** (1 perplexity run per setting, 4x4, 16K context, 1 chunk; base PPL 4.839 with an f16 cache). This table uses a different context, text length and base from the one above, so its KLD and same-top values can't be compared with that table's:

| Cache | PPL | KLD mean | KLD 99% | Same top % |
|---|---|---|---|---|
| q8_0 (Bob's default) | 4.833 | 0.00328 | 0.0297 | 97.66 |
| f8_e4m3 | 4.833 | 0.00471 | 0.0382 | 96.98 |
| q5_1 | 4.845 | 0.00464 | 0.0350 | 97.06 |
| q5_0 | 4.847 | 0.00514 | 0.0415 | 97.12 |
| keys q8_0, values q4_0 | 4.839 | 0.00622 | 0.0444 | 96.19 |
| keys q8_0, values iq4_nl | 4.842 | 0.00589 | 0.0451 | 96.85 |
| q4_1 | 4.846 | 0.00829 | 0.0603 | 95.85 |
| iq4_nl | 4.842 | 0.00859 | 0.0636 | 96.23 |
| q4_0 | 4.856 | 0.00904 | 0.0656 | 95.69 |

![Mean KL divergence by context cache type](figures/cache-type-vs-output-drift.svg)

*Figure 5.2. How far each context cache type drifts from an f16 cache, from the table above. q4_0 drifts most, yet the drift is small in absolute terms (about 0.006 more than q8_0), and its perplexity is only 0.3% worse. In exchange it frees about 0.7 GB of the card at 128K and 1.3 GB at 256K. That is the case for q4_0 at long contexts: cheap insurance on card room, not a speed win, since q8_0 writes as fast or faster at 64K and 128K. A rerun later put q4_0 right on the quality line (below).*

**The q4_0 perplexity rerun (18 November, 6 runs).** 4x4 on Lamplight 15, with the same text split two ways, against an f16 base. This table has its own bases, so its KLD values can't be compared with the tables above.

| Split | Cache | PPL | Mean KLD | KLD 99% | Same top % |
|---|---|---|---|---|---|
| 4K × 4 chunks | f16 | 6.015 | – | – | – |
| 4K × 4 chunks | q8_0 | 6.020 | 0.00371 | 0.0290 | 96.91 |
| 4K × 4 chunks | q4_0 | 6.060 | 0.01016 | 0.0797 | 95.63 |
| 8K × 2 chunks | f16 | 5.295 | – | – | – |
| 8K × 2 chunks | q8_0 | 5.298 | 0.00370 | 0.0292 | 97.27 |
| 8K × 2 chunks | q4_0 | 5.308 | 0.00951 | 0.0667 | 95.91 |

- **q8_0 passes the quality gate easily** on both splits.
- **q4_0 sits on the line, and counts as a borderline pass** (MouseWurX, 19 November). It passes on the 8K split and misses the 0.01 mean-KLD limit by 0.00016 (1.6%) on the 4K split. Its same-top rate passes both. Averaged over all 6 chunks its mean KLD is 0.0098, a pass, but the rules did not say beforehand how to combine runs, so that average can't decide it. Whether q4_0 counts as a pass is waiting on approval.
- **q4_0 drifts about 2.7 times as much as q8_0 here,** and costs 0.2% to 0.75% in perplexity, against 0.06% to 0.08% for q8_0.

- **q4_0 drifts two to three times as much as q8_0.** Its mean KLD is 2.8 times q8_0's (0.00904 against 0.00328), its 99th-percentile KLD 2.2 times, and its top word differs from the base 1.8 times as often (4.3% of the time, against 2.3%). But its perplexity is only 0.3% worse. An outside report had put 4-bit caches 8% to 12% worse.
- **q4_0 at long contexts.** It frees card memory for about 3 more layers at 256K, which makes it the long-context choice.
- **iq4_nl is impractical.** It took 332 to 379 s against 40 to 117 s for the rest.
- **The needle test (18 November, 5 loads, 25 needles).** Can a q4_0 cache still find a fact buried in a long prompt? With 4x4 settings, one made-up pass code was hidden at 10%, 30%, 50%, 70% and 90% depth of each prompt. Speed is the median over the 5 depths.

| Context cache | Context | Found | First word / read / write | Card peak MB |
|---|---|---|---|---|
| f16 | 128K | 5 of 5 | 52.0 / 2,384 / 54.9 | 14,842 |
| q8_0 | 128K | 5 of 5 | 50.1 / 2,462 / 57.4 | 14,792 |
| q4_0 | 128K | 5 of 5 | 49.5 / 2,496 / 58.4 | 14,908 |
| q8_0 | 256K | 5 of 5 | 157.0 / 1,620 / 29.3 | 14,944 (one prompt slowed by heat) |
| q4_0 | 256K | 5 of 5 | 154.2 / 1,662 / 32.1 | 14,912 |

  There were no misses, 25 of 25. A q4_0 cache found every needle at 128K and 256K, as f16 and q8_0 did, and read 2% to 3% faster. We had predicted at least 4 of 5. Writing at 256K swung with the needle's depth, from 23 to 45 tokens a second. Five needles per setting is a small test: it rules out a large loss, not a small one. A later run (4 loads) found all 5 needles at both sizes with q5_1 and f8_e4m3 caches too, but both wrote far slower: 44 to 45 tokens a second at 128K and 23 to 24 at 256K. That fits the guess that only f16, q4_0 and q8_0 get llama.cpp's fast attention kernels, which is still unproven in our lab, as we have yet to test.

### 5.3.4 The 128K and 256K "spill" was the attention mask (18 November)

At 128K and 256K, Windows' "shared GPU memory" rose by 1.3 to 3.4 GB during a load, which looked like the card overflowing into RAM. The engine's own logs matched it to the MiB in every load from 32K to 256K. It is the attention mask, a context × step table, kept in pinned RAM. Windows counts pinned RAM as shared GPU memory.

| Context | Step | Pinned compute buffer MiB | Measured rise MB | Context × step × 2 bytes MiB |
|---|---|---|---|---|
| 32K (49,152) | 4096 | 512 | 569 to 601 | 384 |
| 64K (73,728) | 4096 | 704 | 766 to 786 | 576 |
| 128K (139,264) | 4096 | 1,216 | 1,293 to 1,298 | 1,088 |
| 128K | 6144 | 1,824 | 1,903 to 1,905 | 1,632 |
| 256K (262,144) | 4096 | 2,176 (2,240 when layers moved off) | 2,256 to 2,321 | 2,048 |
| 256K | 6144 | 3,264 to 3,360 | 3,344 to 3,440 | 3,072 |

- **The buffer** is context × step × 2 bytes, plus about step/32 MiB. The rise is that buffer plus about 80 MB, in every load.
- **No card memory went to RAM,** so the earlier speeds are real. One setting, the step, times the context drives it, and there is no conflict between settings.
- **The card's compute buffer** grows with the same mask, from 1.3 GB at 32K to 3.3 GB at 256K. At 32K, 4x4 with a q8_0 cache puts 29 of 41 layers' experts in RAM, and at 256K it puts 38.
- **The brain's file header** explains why the context cache is small for its size. There are 2 key/value heads, and only 10 of the 40 layers keep a growing cache. That comes to about 10.9 KB per token with q8_0.

**What the spill costs, and the fix (18 November, 7 loads, 1 load per setting).** A q4_0 context cache with the 4 GB copy cache, except the first row, which uses plain llama.cpp settings (step 2048/512, f16 cache, no copy cache).

| Load | First word s | Read | Write | Rise MB | Pinned buffer MB |
|---|---|---|---|---|---|
| Plain settings, 256K | 368.9 | 689 | 47.9 | 348 | 272 |
| 128K, `-ub 2048` | 67.6 | 1,822 | 67.9 | 688 | 608 |
| 256K, `-ub 512` | 401.2 | 633 | 44.6 | 353 | 272 |
| 256K, `-ub 1024` | 255.7 | 994 | 43.5 | 623 | 544 |
| 256K, `-ub 2048` | 189.5 | 1,342 | 43.6 | 1,168 | 1,088 |
| 256K, `-ub 4096` | 152.7 | 1,666 | 43.7 | 2,257 | 2,176 |
| 256K, `-ub 4096`, pinning off (`GGML_CUDA_NO_PINNED=1`) | 154.1 | 1,650 | 45.1 | 76 | 2,176 in ordinary RAM |

- **Plain llama.cpp makes the same buffer.** It is small only because its default step is small.
- **A smaller step shrinks the rise but costs a lot of reading.** The first word took 153 s at step 4096 and 401 s at step 512. Writing stayed at 43 to 45 tokens a second.
- **Turning pinning off removes the rise at the same speed:** 76 MB instead of 2,257 MB, with the first word at 154 s against 153 s. That is one load. A 16-load check is queued.

**The fix, checked (18 November, 16 loads, 2 rounds, median of 2).** Each setting was loaded with pinning on and off on the long prompt. Cells are first word s / read / write.

| Setting | Pinned | Unpinned | Rise MB, pinned → unpinned |
|---|---|---|---|
| 2x4, q8_0 cache, 32K | 13.8 / 2,386 / 97.5 | 13.6 / 2,411 / 97.0 | 336 → 73 |
| 4x4, q4_0 cache, 32K | 9.5 / 3,465 / 83.8 | 9.7 / 3,404 / 83.5 | 593 → 75 |
| 4x4, q4_0 cache, 128K | 48.4 / 2,543 / 58.2 | 48.4 / 2,543 / 57.8 | 1,297 → 76 |
| 4x4, q4_0 cache, 256K | 151.6 / 1,677 / 45.6 | 151.2 / 1,682 / 45.5 | 2,256 → 75 |

- **Both predictions held.** The words were identical on every row in both rounds. Every speed stayed within 2%. The rise was gone at every size.
- **What changed in Bob.** On a branch not yet released, Bob starts its engine with pinning off on NVIDIA cards by default, as a reliability fix, with a setting to turn it back on.

**A second fix that didn't work: the mask made on the card (Lamplight 16, 18 November, 20 loads, 2 rounds, median of 2).** Patch 0025 builds the attention mask on the card from the token positions, instead of copying it from pinned RAM. We predicted the pinned buffer would shrink to under 300 MiB. A 4 GB copy cache, a q4_0 context cache and the default 1 GB fit margin; cells are first word s / read / write. Because of the 1 GB margin, its 32K row (83.6 writing) matches the other 1 GB-margin 4x4 runs (83.8 to 84.9), not the 512 MB-margin runs (100.4 to 100.7).

| Context, step | Patch off | Patch on | Rise MB, off / on | Pinned buffer MiB (same both ways) |
|---|---|---|---|---|
| 32K, 4096 | 9.4 / 3,486 / 83.6 | 9.6 / 3,442 / 84.5 | 592 / 588 to 593 | 512 |
| 128K, 4096 | 48.1 / 2,562 / 57.8 | 48.4 / 2,545 / 57.9 | 1,296 / 1,295 to 1,296 | 1,216 |
| 256K, 4096 | 149.7 / 1,699 / 45.9 | 150.8 / 1,687 / 45.8 | 2,256 / 2,256 to 2,257 | 2,176 |
| 128K, 6144 | 41.9 / 2,939 / 64.0 | 41.8 / 2,953 / 63.5 | 1,904 / 1,904 | 1,824 |
| 256K, 6144 | 129.6 / 1,962 / 36.2 | 130.2 / 1,954 / 38.6 | 3,344 / 3,344 | 3,264 |

- **The patch ran and was harmless.** Every load with it on logged that the mask was made on the card. The words were identical in all 5 pairs, in both rounds, and speed stayed within 2%.
- **The memory prediction failed.** The pinned buffer was the same size with the patch on, so the rise didn't change at any size. The engine log shows why. Qwen3.6 uses M-RoPE, a kind of position code that gives every batch two-dimensional positions, even plain text. The patch handled only one-dimensional positions, so it fell back to the full mask table on every batch, and the engine's planned work was identical with the patch on. A follow-up, patch 0028 for Lamplight 17, lets plain text use the mask made from positions. That is exact for text. It gave bit-identical results in 24 of 24 checks on a small brain shaped like Qwen3.6. Whether it frees the predicted 2 GB of pinned RAM at 256K is unproven in our lab, as we have yet to test.
- **Pinning off fixed the spill, and 0025 was dropped.** Pinning off (`GGML_CUDA_NO_PINNED=1`) is what fixed the spill. Patch 0025 was dropped once patch 0026, below, covered its use. This is a negative result, and we report it as one.

**The mask with no table (patch 0026, Lamplight 18, 19 November, 36 loads over 2 rounds, then 8 loads at a fixed placement).** Patch 0026 drops the mask table and has the attention kernels work the mask out from the token positions. A test program first checked that it gives the same numbers as the table, 13 of 13 on the card and 13 of 13 on the processor. Memory at load, card work space / pinned RAM in MiB:

| Size, step | Table | No table | Freed |
|---|---|---|---|
| 32K, 4096 | 1,264 / 512 | 880 / 128 | about 0.8 GB |
| 128K, 4096 | 2,128 / 1,216 | 1,027 / 129 | about 2.1 GB |
| 256K, 4096 | 3,314 / 2,176 | 1,267 / 129 | about 4.0 GB |
| 256K, 8192 | 5,890 / 4,352 | 1,665 / 257 | about 8.1 GB |

- **It frees 2 to 4 GB at long context** at Bob's step, and more at bigger steps.
- **At a fixed placement it writes the same words, 3% to 6% slower** (`--fit off`, the same layers on the card, 32K: 75.4 against 70.6 tokens a second).
- **The first runs looked faster, and some words changed, because `--fit` used the freed room** to put more of the brain on the card. That is a placement effect, not the mask.
- **So it is a long-context memory saver, not a default.** It is off unless chosen.

### 5.3.5 Still running or planned (18 November)

These are queued on the home PC in this order, and each has its addendum written before it runs:

| Test | Loads | Status |
|---|---|---|
| Step sweep at 128K and 256K, q4_0 cache, steps 4096 to 8192 ("goldilocks" step) | 12 | done, results above |
| Spill cost: plain settings, steps 512 to 4096 at 256K, pinning off | 7 | done, results above |
| Pinning on against off, checked properly | 16 | done, same words, within 2% (section 5.3.4) |
| Lamplight 16: the attention mask made on the card (patch 0025) | 20 | done: same words, no memory saved (section 5.3.4) |
| Smaller fit margins, 512 and 256 MB | 11 | done, results above (section 5.3.2) |
| Turbo (MTP) with bigger steps | 9 | done (section 5.3.1) |
| Turbo rerun with room for its guessing head | 6 | done: no gain at big steps (section 5.3.1) |
| Needle in a haystack, q8_0 against q4_0 at 128K and 256K | 5 | done, 25 of 25 found (section 5.3.3) |
| Context cache kept in RAM (`-nkvo`) | 4 | done: writing 73% to 76% slower, dropped (section 5.3.1) |
| GPT-OSS 120B soft cut against the full brain, in perplexity (if 41 experts score badly, more experts are tried) | – | paused, waiting on approval |
| Busy-desktop pass of the picks | 16 | done (section 5.3.1) |
| Lamplight 17 (patch 0028: the mask from positions, working on M-RoPE), plus a busy-desktop pass on it | – | waiting on approval |
| Stock llama.cpp defaults, stock at our steps and our picks, at 32K, 128K and 256K, with load times | 20 | done (section 5.3.1) |
| Rerun of the 128K and 256K stock-comparison rows, which throttled lightly | – | queued |
| Second and third rounds of the step picks at 128K and 256K | 27 | done: 5120 holds at 128K, three-way tie at 256K (section 5.3.1) |
| Whether the copy cache comes off the 128K and 256K picks | 18 | done: off for agent work, kept for chat and, narrowly, long-form (section 5.3.1) |
| Rerun of the throttled long-context rows | – | queued |
| Whether q4_0 counts as passing the quality gate | – | decided 19 November: a borderline pass |
| Coding use (Addendum 63: 1,500 written tokens, 32K and 64K): stock, 2x4, 4x4 and 4x0 | 24 | done: 4x4 ties stock (0.3%); prediction of a 3% win failed |
| Coding rerun of the throttled 64K rows (stock and 4x0) | – | queued |
| Read-then-write switch (Addenda 76, 81, 82) | about 140 | done: no switch beats staying at the big step with a 4 GB cache for 600-word replies; the learning cache switched on mid-chat cuts writing by 62% to 63% |
| Growing the cache for a known long reply, and lending a 6 GB cache to reading (Addenda 83, 84) | – | planned, needs Lamplight 28 |
| Progressive Memory rework (0045, Lamplight 26) | 77 | done: 8+3 passes speed at 128K and 256K and fails at 32K; accuracy passes at a quarter scale |
| Q3 brain against Q4 (Addendum 57) | – | done: perplexity +0.9% to 1.5%, but mean KLD 0.034 to 0.043 and same top word 91.5% fail the drift line; whether to keep testing it is waiting on approval |
| Processor reads of cache misses (patch 0032) | – | done: same top word 97.8% to 98% against the 99% gate, so it fails and stays out of the picks |
| KV split (patch 0036) | – | shelved: writing collapses past the split |
| No-table mask (patch 0026) | 44 | done: frees 2 to 4 GB at long context, same words and 3% to 6% slower writing at a fixed placement; a long-context option, off by default |
| 3-bit chat memory, q3_0 (patch 0038) | 66 | done (section 5.4.1): passes perplexity and needles. With fix 0044 (Lamplight 25) it writes 2.9% slower than q4_0 at 128K, inside the 5% bar; 32K and 256K on that build are unproven in our lab, as we have yet to test |
| Progressive Memory (patch 0039): every word kept in 3-bit, the newest words kept again at 8-bit and 4-bit, each read from its sharpest copy. It builds on KIVI, SKVQ, PM-KVQ (arXiv 2505.18610) and KVmix | 28 | failed on speed on Lamplight 22 (56% to 78% slower than q3_0); its accuracy run was void; needles 150 of 150. Fix 0045 in Lamplight 26 is unproven in our lab, as we have yet to test |
| q4_0 perplexity run again, and the needle test for q5_1 and f8_e4m3 | 10 | done: q4_0 on the line, needles all found (section 5.3.3) |

### 5.3.6 Improvements we could still try

Each of these is unproven in our lab, as we have yet to test:

- **One shared card budget.** Size the layers, the hot-experts cache and the step's work space together for the chosen context, instead of letting each take its share alone. This includes a smaller step as the context grows.
- **Context-aware reloads.** Keep a fast 32K to 64K load for chat. Reload with big-context settings when a job would pass about 75% of the context, and switch back afterwards.
- **Engine patches.** A paged context cache in RAM (only if it keeps the newest part on the card, since the whole cache in RAM cut writing by three quarters), and an attention mask that takes no pinned RAM at all. A first try, Lamplight 16, made the mask on the card but freed nothing, because it didn't handle Qwen3.6's position codes. Lamplight 17 fixes that (section 5.3.4). The deeper change, dropping the mask table inside the attention kernels, is now measured (patch 0026, section 5.3.4): it frees 2 to 4 GB at long context and writes 3% to 6% slower at the same placement.
- **Expert tiers for brains bigger than RAM,** such as GPT-OSS 120B: a warm tier and a cold tier read from disk.
- **The same tests on other machines:** the laptop plan (written, not run), other cards and other brains.
- **Quality on Bob's jobs.** Perplexity shows the speed settings cost almost nothing. A run of Bob's own jobs at the chosen settings would confirm it.

**Limits.** These results come from one machine and one main brain, mostly at temperature 0. Free RAM was tight, at 1 to 4 GB, and the slowest single runs fell where it was lowest. One-round rows pick a shortlist and decide nothing.

## 5.4 Lamplight's own features and builds

### 5.4.1 Engine features tested 19 to 20 November (Lamplight 21 and 22)

Each run had its prediction written down first (speed-test-method Addenda 64 to 71). Two runs were void because of mistakes in our own test plans, and we say so where it happened. The long 128K and 256K rows throttled 43% to 56% of the time all night, so their speeds are soft.

**3-bit chat memory, q3_0 (patch 0038, Lamplight 21).** Quality first (10 perplexity runs, f16 base):

| Split | Cache | Perplexity vs q4_0 | Mean KLD | Same top word |
|---|---|---|---|---|
| 4K × 4 | q8_0 | – | 0.00371 | 96.91% |
| 4K × 4 | q4_0 | – | 0.01016 | 95.63% |
| 4K × 4 | q4_0 keys / q3_0 values | +0.15% | 0.01674 | 93.87% |
| 4K × 4 | q3_0 | +0.86% | 0.02660 | 92.16% |
| 8K × 2 | q8_0 | – | 0.00370 | 97.27% |
| 8K × 2 | q4_0 | – | 0.00951 | 95.91% |
| 8K × 2 | q4_0 keys / q3_0 values | +0.53% | 0.01781 | 94.48% |
| 8K × 2 | q3_0 | +1.06% | 0.02592 | 92.66% |

- **Perplexity passes** the 3% bar (Addendum 62), **and the needle was found 25 of 25 times** at 128K and at 256K for both 3-bit types (20 loads).
- **The drift is bigger.** Mean KLD is about 1.7 times q4_0's for the mix and 2.6 times for full q3_0. Both fail the 0.01 pick gate, which is why 3-bit memory is judged on the 3% perplexity bar for a "Smallest" option, not offered as a pick.
- **It saves about 22% of the chat memory** (at 256K: 1,120 MiB against 1,440 for q4_0).
- **It writes slower on long chats** (36 loads, medians of 2; superseded below: the gap was mostly the settings). Writing tokens a second with --fit:

| Size | q4_0 | q4_0 keys / q3_0 values | q3_0 | q3_0 vs q4_0 |
|---|---|---|---|---|
| 32K | 91.8 | 77.1 | 86.9 | −5% |
| 128K | 58.0 | 53.8 | 47.3 | −18% |
| 256K | 36.0 | 30.7 | 29.7 | −18% |

- **Reading and the first word were unchanged** (within about 2%).
- **At 32K the 3-bit attention kernels cost only 0.1 to 0.5 ms a word** (4 loads, 1 run each). The per-word gaps there came mostly from where --fit put the expert copies. The q3_0-keys / q4_0-values mix has no compiled kernel and falls back to f16. The 18% loss at 128K and 256K is not explained yet.
- **The 18% at 128K and 256K was overstated.** Those long runs were hotter, more throttled and placed differently. In a same-day head-to-head at 128K (12 loads, medians of 2), q3_0 wrote only 6% slower than q4_0 before the fix, so treat the 128K and 256K ratios above as soft.
- **Fix 0044 (Lamplight 25) closes most of the gap.** At 128K, q3_0 went from 54.2 to 56.1 tokens a second, 2.9% under q4_0's 57.8, which passes the 5% bar. The words were the same, q4_0 was unchanged, and the 3-bit card cost per word fell from about 0.5 to 0.17 ms. The 256K and 32K rows on Lamplight 25 are unproven in our lab, as we have yet to test.
- **The rest of the gap was the settings, not the memory (20 November, Addendum 78, 8 loads over 2 rounds, cool-down on).** At step 4096 with a 4 GB copy cache, q3_0 wrote 4% slower than q4_0 at 128K (55.3 against 57.7), and 1.6% slower in a second run. At step 5120 with a 3.5 GB cache it was 15% slower (47.8 against 56.1): the smaller cache cost q4_0 3% but q3_0 14%, so 3-bit writing is more sensitive to the copy cache. On short prompts q3_0 wrote faster (106.7 against 95.5). Earlier claims that q3_0 is 16% to 18% slower are superseded.

**Progressive Memory (patch 0039, Lamplight 22).** Every word is kept in 3-bit, and the newest words are kept again at 8-bit and 4-bit.
- **Its accuracy run was void.** The plan used an 8K text, which never passes the 8,192 and 16,384-word windows, so the engine correctly said "NOT USED". A 16K rerun is planned.
- **It failed on speed** (28 loads, every row engaged). It wrote 56% to 78% slower than plain q3_0 on long chats, and worse as the chat grew: 6.5 to 7.5 tokens a second at 256K against 29.7. Reading was untouched, so the cost is in each written word.
- **Recall passes.** The needle was found 150 of 150 times (each of the three layouts 25 of 25 at 128K and at 256K, 30 loads), though writing stayed at 6 to 14 tokens a second.
- **Fix 0045 (Lamplight 26) made it 2.2 to 3.4 times faster** by taking the main cache's share from flash attention itself instead of a separate pass. Writing tokens a second, with the cool-down (34 loads; a run without it matched within 1% to 3%):

| Size | q4_0 | q3_0 | 3-step | 8+3 | 8+4 |
|---|---|---|---|---|---|
| 32K | 92.3 | 88.5 | 69.2 | 73.2 | 72.4 |
| 128K | 57.9 | 48.8 | 38.8 | 48.1 | 50.3 |
| 256K | 36.5 | 32.6 | 28.4 | 30.9 | 33.0 |

- **Against the bars set before the run** (within 10% of q3_0; 8+4 within 5% of q4_0): 8+3 passes at 128K and 256K and fails at 32K (17% slower). 3-step fails. 8+4 fails against q4_0 (10% to 22% slower). These verdicts used the 3.5 GB copy cache that slows 3-bit memory, and are superseded by the rerun below.
- **Rerun at step 4096 with a 4 GB cache, by sharp-copy size (Addenda 75 and 85, 2 rounds, cool-down on).** Writing tokens a second on the long prompt:

| Setting | 32K | 128K |
|---|---|---|
| q4_0 | 92.7 | 57.5 |
| q3_0 | 88.6 | 56.6 |
| 8+3, newest 2,048 sharp | 80.1 | 54.8 |
| 8+3, newest 4,096 sharp | 74.9 | 54.0 |
| 8+4, newest 2,048 sharp | 75.7 | 50.3 |
| 8+4, newest 4,096 sharp | 73.7 | 50.3 |

  8+3 with 2,048 sharp words is the best version: 3% under q3_0 and 4.7% under q4_0 at 128K, but 10% under q3_0 at 32K. A 4,096-word sharp copy never helped, and 8+4 is 12% under q4_0 at 128K. Progressive Memory costs 10% to 20% at 32K, so it pays only on long chats. Reading was the same on every row.
- **Accuracy by sharp-copy size (16K × 2, f16 base, same text as the table above).**

| Setting | Mean KLD | Same top word |
|---|---|---|
| q4_0 | 0.0227 | 95.4% |
| q3_0 | 0.0484 | 92.7% |
| 8+3, newest 2,048 sharp | 0.0322 | 95.0% |
| 8+3, newest 1,024 sharp | 0.0423 | 93.6% |
| 8+4, newest 2,048 sharp | 0.0196 | 96.5% |
| 8+4, newest 1,024 sharp | 0.0233 | 95.8% |

  Every row stays within 1.2% of f16's perplexity. 8+3 with 2,048 sharp words drifts far less than q3_0 and not much more than q4_0; at 1,024 it drifts nearly as much as q3_0. 8+4 beats q4_0 at every size tried, but writes 12% slower at 128K.
- **Verdict, provisional.** 8+3 with 2,048 sharp words is the best balance: close to q4_0 in drift, 4.7% slower than q4_0 at 128K, and smaller than q4_0 only past about 128K. It stays provisional until its speed rerun at step 4096 with a 4 GB cache (Addendum 85) is done, and the full-size windows are unproven in our lab, as we have yet to test.
- **Accuracy passes** (16K × 2, 9 runs, every layer of the memory engaged; f16 base):

| Cache | Mean KLD | Same top word |
|---|---|---|
| q8_0 | 0.0120 | 97.05% |
| q4_0 | 0.0227 | 95.42% |
| q3_0 | 0.0484 | 92.67% |
| 3-step | 0.0271 | 96.13% |
| 8+3 | 0.0278 | 95.67% |
| 8+4 | 0.0164 | 96.70% |

  8+3 drifts 42% less than plain q3_0, close to q4_0, and 8+4 beats plain q4_0 on every measure. The fast and old passes gave identical numbers, and the start chat wrote the same words as Lamplight 22. These KLD values are higher than the 4K and 8K runs because the text and splits differ; compare within this table only. The windows were a quarter of their full size, so the full-size claim is unproven in our lab, as we have yet to test.
- **8+3 saves memory only past about 128K.** Its sharp copy adds 170 MiB, so at 32K it uses 380 MiB against 270 for q4_0, and at 128K the two are equal.

**Changing settings without a reload (the "conductor", Lamplight 21).** Each switch saves the chat, changes the setting and restores the chat, with the brain kept loaded every time (10 switches × 5 repeats at 32K, 2 × 3 at 128K, no crashes).
- **A step, learning-cache or lend switch costs about 0.9 to 1.0 s at 32K and about 2.4 s at 128K**, against about 50 s to read a 128K chat again. So these can change between messages.
- **Changing the memory type (q4_0 to q8_0) can't restore the saved chat.** The chat is read again, which took about 10.5 s at 32K. So the memory type can change only at a chat's start or on short chats.
- **The replies after a switch differ from a fresh start,** because the chat was read at the old step. Each switched reply matches a fresh start at its old step, and repeats were identical, so this is a step effect, not damage.
- **Reading at a big step, then writing at a small one (Lamplight 25, 20 November, 18 loads, 3 repeats).** A 600-word reply after the chat was read:

| Size | Switch after reading | Writing tokens a second | Job s |
|---|---|---|---|
| 32K | step 6144 to 2048 | 82.6 | 16.9 |
| 32K | learning cache on | 32.1 | 28.3 |
| 128K | step 5120 to 2048 | 59.2 | 56.3 |
| 128K | learning cache on | 22.0 | 73.9 |

- **The step switch saves nothing.** In the first run the rows that stay at the big step were refused by a bug in our test runner, which sent an empty request. After the fix, the rerun below measured staying at step 5120 at 54.8 s against 57.8 s for the switch at 128K, and 15.8 s against 16.8 s at 32K.
- **Moving the copy cache to the writing side doesn't pay either (Addendum 81, 5 repeats each, cool-down on).** MouseWurX's idea: read at a big step with a small copy cache, then switch to a small step with a big one. 600-word replies:

| Size | Setting | Writing tokens a second | Job s |
|---|---|---|---|
| 32K | stay at step 6144, 4 GB cache | 82.9 | **15.8** |
| 32K | stay at step 2048, 4 GB | 76.0 | 22.6 |
| 32K | switch step 6144 to 2048, 4 GB | 82.8 | 16.8 |
| 32K | switch cache 2 GB to 6 GB | **89.4** | 16.5 |
| 32K | switch cache 2 GB to 7 or 8 GB | 21 to 24 | 57 to 59 |
| 128K | stay at step 5120, 4 GB | 59.1 | **54.8** |
| 128K | switch step 5120 to 2048, 4 GB | 59.2 | 57.8 |
| 128K | switch cache 2 GB to 6 GB | 60.3 | 57.4 |

- **A bigger writing cache writes up to 8% faster at 32K** (hit rate 88% to 94% at 6 GB) but only 2% at 128K. It still loses the whole job to staying at the big step, by about 0.7 s at 32K and 2.6 s at 128K: the switch (about 0.9 s at 32K, 2.3 s at 128K) and a later first word outweigh the faster writing on 600 words. At 32K it would break even near 1,500 words. 7 and 8 GB overfill the card at 32K.
- **Holding a bigger cache without switching wrecks reading (Addendum 82).** At step 6144, a 5 GB cache read 32K in 16.2 s and a 6 GB cache in 132.8 s, against 8.7 s with 4 GB, because the cache and the reading step don't both fit on the card. The 6 GB row wrote fastest, 94.4 tokens a second, but its job took 139 s. Staying at step 6144 with 4 GB was the best single setting at both sizes.
- **The cache size changes the words.** Each size wrote the same words on every repeat, but 4, 5 and 6 GB wrote different words from each other, because which experts run on the card and which on the processor changes the rounding. Switched runs also differed from a fresh start, for the step reason above.
- **Real replies are short, so Bob doesn't grow the cache on a guess.** In Bob's 440 clean lessons (1,298 replies, counting visible text, thinking and tool-call text; tokens estimated as characters ÷ 3.5, not tokenized), the median reply is 81 tokens, the 90th percentile 343, and 1.3% pass 1,500. Tool-call steps are shorter (median 62) and final answers longer (median 120, 90th percentile 569, 2.8% over 1,500). Replies with thinking had a median of 86, and none passed 1,500. The lessons were cleaned and graded, so real chats may run a little longer. A reply's length isn't known before it's written, and a guessed switch would pay only past about 1,500 words. So guess-based switching was dropped. Two ways that need no guess, growing the cache for a reply known to be long and lending a 6 GB cache to the reading step, are unproven in our lab, as we have yet to test (Addenda 83 and 84).
- **Turning the learning cache on mid-chat cut writing by 62% to 63%.** That is far worse than predicted, and unlike the 19 November gain when it learned from the start over many turns of code edits. Don't switch it on mid-chat.

**How much a word could gain from overlap (Lamplight 21, 3 loads).** The timing log splits each written word into card, processor and copy time.
- **Overlapping the processor's part with the card's could save at most 22% to 26% of each word** (2.6 to 3.2 ms of 11 to 14 ms). That clears the 8% bar for building the overlap, which is unproven in our lab, as we have yet to test.
- **The half of the run that logs which side waits was void.** Our plan turned on two logs that the engine does not run together. A rerun with that log alone is planned.

**Guessed words from the chat (n-gram drafts, Lamplight 21, 12 loads, medians of 2).** Writing tokens a second:

| Drafts | Start chat | Code edit |
|---|---|---|
| none | 124.8 | 94.8 |
| up to 4 | 122.9 | 148.4 |
| up to 8 | 128.4 | 154.4 |
| up to 16 | 332.1 | 191.3 |
| up to 64 | 277.4 | 140.5 |

- **Up to 16 was best:** a code edit wrote 102% faster (94.8 to 191.3), with the worst 1% of pauses between words at 41 to 83 ms. Up to 64 guessed too far, with pauses up to 645 ms.
- **The start-chat gain is an upper bound.** Its reply repeats text already in the chat, which the drafts copy, so normal chat will gain less.
- **One unexplained word change.** Greedy drafting should give the same words, and the code edit did in all 6 rows. On the start chat, drafts of up to 8 gave different words from none, 16 and 64. This needs a look before drafts are offered.
- **This rests on two prompts.** Beyond them it is unproven in our lab, as we have yet to test.

**Strata's tricks (Lamplight 26, 20 November, Addendum 80, 2 rounds, cool-down on, fixed placement, step 4096, 4 GB cache, q4_0).** Writing tokens a second, start chat / code edit / long prompt:

| Setting | 32K | 128K |
|---|---|---|
| none (share 0) | 91.3 / 73.2 / 72.3 | 75.4 / 67.7 / 50.6 |
| look-ahead 1 | 87.2 / 76.8 / 73.9 | 78.1 / 71.7 / 51.8 |
| look-ahead 2 | 84.1 / 75.3 / 73.4 | 83.7 / 68.5 / 53.1 |
| stand-ins, rank 1 | 105.7 / 74.1 / 78.4 | 92.4 / 74.2 / 51.2 |
| stand-ins, rank 2 | 95.1 / 89.9 / 77.5 | 88.3 / 79.6 / 50.9 |
| share 0.5 | 63.8 / 51.3 / 59.6 | 68.6 / 45.0 / 40.8 |
| share 1 + learning | 58.1 / 25.9 / 33.4 | 48.8 / 22.1 / 23.8 |
| share 1 + learning + doorbell | 58.4 / 25.3 / 30.9 | 48.7 / 21.3 / 22.1 |

- **Look-ahead (patch 0041) is lossless and small.** It wrote the same words 6 of 6 times. It gained about 5% on 128K long prompts and lost 4% to 8% on 32K start chats, so it misses the 5% bar at 32K and is borderline at 128K. It is an opt-in for long contexts only.
- **Stand-ins (patch 0043) write 16% to 23% faster on start chats and code edits** and about the same on long prompts. They change the words, so they are for Turbo only. Their perplexity run was void, because the perplexity tool reads in big batches and stand-ins act only while writing; their drift is unproven in our lab, as we have yet to test.
- **The doorbell (patch 0042) fails.** It works as designed: every miss of a word runs on the processor, so with it share 0.5 behaves like share 1. Against share 1 with learning it was flat or worse.
- **Sending misses to the processor got about 3 times slower per miss between Lamplight 21 and 26** (share 1 with learning, 32K: 100.6 / 87.5 on Lamplight 21 against 58.1 / 25.9 on 26, same command). Share 0, Bob's default, is unaffected. Patch 0040, which rounds processor work like the card, is the suspect; the check that turning it off restores the speed is unproven in our lab, as we have yet to test.
- **The 128K no-trick row (50.6) is lower than section 57's 57.5** because this run fixed the placement instead of using --fit. Compare within this table only.

**Bob's settings end to end at 64K (Addendum 79, 5 rounds, cool-down on).** A 24K file read, then 5 follow-ups with 300-word replies:

| Way | Job s | First word on the big read s | Follow-up writing tokens a second |
|---|---|---|---|
| step 2048 throughout | 44.3 | 14.0 | 68.0 |
| step 4096 throughout | **37.4** | 10.1 | 76.3 |
| conductor: read at 6144, chat at 2048 | 38.7 | 8.8 | 71.4 |
| stock llama.cpp b12359, its own defaults | 70.2 | 36.8 | 62.4 |

- **Step 4096 throughout was best.** The conductor read faster but lost 1.25 s overall: about 1 s of switching and slower writing at step 2048. If the conductor stays, it should chat at 4096.
- **Against stock defaults the job took 1.9 times as long.** Most of that gap comes from settings stock llama.cpp also accepts (the step, flash attention and the context cache), so this compares Bob's settings with stock defaults. It is not evidence that Lamplight is faster than llama.cpp.

![Seconds for the 64K job, Bob's settings against stock defaults](figures/job-time-64k.svg)

*Figure 5.3. The 64K job from the table above. The bars are the whole job; the first-word wait on the big read is in brackets. Step 4096 throughout was quickest, and stock defaults took 1.9 times as long, mostly through settings stock llama.cpp also accepts.*

**Speed testing was halted on 20 November at 8:34 PM by MouseWurX.** These were planned, with their plans written (speed-test-method Addenda 77 and 83 to 88), and never run. Each is unproven in our lab, as we have yet to test:
- lending a 6 GB copy cache to the reading step, with step 8192, and with Progressive Memory at 128K
- growing the copy cache for a reply known to be long
- the 8+3 speed rerun at step 4096 with a 4 GB cache, so the Progressive verdict above stays provisional
- a 3,072-word sharp copy
- 8+2 with 2-bit chat memory
- a 400 MB fit margin
- the check of patch 0040 behind the processor-share slowdown
- stand-in drift measured while writing

![Where the 16 GB card's memory goes at 128K with Bob's settings](figures/card-memory-at-128k.svg)

*Figure 5.4. How Bob's best settings of 20 November share the 16 GB card at a 128K chat. The 4 GB copy cache is a set value, the 765 MiB of q4_0 chat memory is the measured size at 128K (the context-cache-in-RAM run above), and the 512 MB margin is the fit target. The rest holds the brain's layers and the working memory of each step; the engine does not log those two apart, so they are shown as one slice. The attention mask is held in pinned RAM, not on the card (section 5.3.4). The borrowing work of section 15.7 aims to hand the copy cache all of the spare room, so this split would change with each step.*

### 5.4.2 Avalon on the home PC (21 November)

Avalon (github freriadoc/Avalon, MIT) is an open llama.cpp fork whose expert cache owns all spare card memory and lends it to each reading step. Its Windows test build (pre-release avalon-test-0019bc9) was tried on the home PC with stock Qwen3.6 35B on 21 November (bob-wip/engine-speed/borrowing-rebuild-scope.md):

- At its default reading step of 32,768 it crashed on the first question. At 16,384 it hung.
- At smaller steps it wrote wrong words until ggml-cuda's graph fusion was turned off (`GGML_CUDA_DISABLE_FUSION=1`). With fusion off it wrote at 20 tokens a second, against Lamplight 28's 44 on the same question.
- It also hung at start without its prompt ring, or with a step of 1.

So the plain build is not usable on this PC. Its ideas are being rebuilt as Lamplight patches instead (section 15.7). Avalon's own published speeds are for another brain, card and system, and are a reference only.

<a id="engine-nov22"></a>

### 5.4.3 Engine tests of 22 November (Lamplight 29 to 31, and the patch 0040 check)

Speed testing resumed on 22 November for the borrowing work of section 15.7. All runs below are on the home PC with stock Qwen3.6 35B unless the row says Flash-Next. Sources: the Calibrate thread's reports and the Speed thread's replies of 22 November, with plans on the speed-plans pull request (Addenda 94 to 98). Timings in the cloud are left out: only home-PC numbers are given.

**Gate 1 on Lamplight 29 (borrowed reading): FAIL.** Borrowing fired on every borrow load (5 of 5 jobs, 10 of 10 speed runs, 4 of 4 needle runs), but every log line read "reading step 4096 (own 4096)". The step never grew, because the cache could lend only 1,126 MiB (2,001 slots of its first bank) and step 8192 needed 1,726 MiB borrowed.

| Way, 64K job (median of 5) | Job s | Follow-up writing t/s | Follow-up reading t/s |
|---|---|---|---|
| Lamplight 28, fixed step 4096 | 47.1 | 88.5 | – |
| Lamplight 29, fixed step 4096 | 44.5 | 88.8 | 576 |
| Lamplight 29, borrow | 42.1 (5.4% shorter) | 87.7 | 685 |

- Long-prompt writing with borrow: 71.4 against 74.2 t/s at 32K (3.8% slower) and 46.5 against 56.4 t/s at 128K (18% slower). Reading was about even: first word at 128K 50.1 s against 53.6 s.
- Perplexity screen: KL divergence 0.00000, same top word 99.99%. The 128K needle: 10 of 10 for both q3_0 and Progressive 8+3.
- No shared-memory spill: peak card memory at 128K was 15.63 to 15.65 GB on both ways, and the shared rise was 75 to 77 MB on every run, the same as the baseline.
- Lamplight 29's fixed way was itself 5.5% shorter than Lamplight 28's on the same settings.

Gate 1 needs writing no more than 2% slower, so it failed, and Bob kept Lamplight 28's settings.

**Where the 18% at 128K came from.** It was not borrowing. One fixed run at the borrow's batch size (`-b 16384 -ub 4096`, no borrow) wrote 44.9 t/s at 128K, and its words matched the borrow run's on every turn. Lamplight 31's fixed way at `-b 16384` wrote 47.1 t/s at 128K and 78.5 at 32K. The logs show why: card buffers, cache size and reading step are identical, but the larger batch cuts the prompt's last piece at a different place, so the brain gives a different answer. That answer's experts hit the cache less in the second half of writing (83% against 96.6%), with about 10 GB more uploaded. So writing speeds across batch sizes are compared only between runs that wrote the same text, a rule added to every later plan (Addendum 96).

**Lamplight 31 (lending from every bank): void.** Its borrow way wrote "3333…" instead of words on every borrow run, at 32K and 128K, even where it fell back to step 4096. Its fixed way was normal (71.5 and 69.4 t/s on the sanity loads). The cause was found in patch 0051: the lent slots were not a whole number of the card's Q4_K and Q6_K blocks, so every expert after the first was read from the wrong place. The processor tests read in bytes and missed it. All Lamplight 31 borrow numbers are void. The fix is patch 0052, in Lamplight 32. From Lamplight 32 on, every new build first gets a 2-minute word check ("2+2" and a short file summary, compared with the build before) before any long test.

**Flash-Next on the home PC (Lamplight 29, 32K, 2 rounds, both at `-b 16384`).** This is the full Flash-Next 125B (Q4_K_XL, 111 GB) on a 16 GB card and 32 GB of RAM, so most experts come from RAM and the drive. It ran in the test runner, not in Bob's chat.

| Way | Job s | Big read t/s | First word s | Writing t/s | Peak card MB |
|---|---|---|---|---|---|
| No borrow | 2,697 | 22.0 | 563 | 1.3 | 12,636 |
| Borrow | 2,090 | 36.1 | 342 | 1.75 | 12,747 |

- Borrow made the big read 64% faster and the whole job 22% shorter. Writing hit the card cache for only 52% to 54% of experts, with about 1.2 TB uploaded per job and about 3 GB of the card left idle.
- Borrow's words differed from no-borrow's at word 7 of turn 1, in both rounds. On Flash-Next, borrow reads at step 8192 against its own 4096, and Flash-Next's linear-attention layers work in chunks that follow the step, so this may be the step and not a bug. The check (plain at `-ub 8192` against borrow) has not run, so it is unproven in our lab, as we have yet to test. Until then the borrow row does not count as a pass.

**The lock-up (Lamplight 30, drive tier).** During the Flash-Next drive-tier runs, the home PC locked up at the second way. The log showed free RAM at a median of 281 MB and a low of 76 MB, with drive reads up to 3.4 GB/s: the 111 GB model, mapped from the drive, starved Windows of memory. All Flash-Next runs on the home PC were stopped by MouseWurX, and the drive-tier rows are incomplete. The answer is a RAM floor (patch 0054, in Lamplight 32): when free RAM drops under 512 MiB, the engine gives memory back. Windows had held on for about 40 minutes at about 0.3 GB free and froze only near 0.1 GB, so 512 MiB was chosen as the default, kept as a setting. It turns on with the drive tier or drive stand-ins, so every later Flash-Next plan runs with the drive tier on. Whether 512 MiB keeps Windows responsive is unproven in our lab, as we have yet to test.

**The processor-share slowdown is patch 0040 (Figure 5.5).** Section 5.4.1 found that sharing misses with the processor became about 3 times slower from Lamplight 21 to 26. A bisect on 22 November (share 1, learn 16, 32K, start and code prompts, one round each) switched patch 0040's rounding (`LLAMA_MOE_CACHE_CPU_ROUND`) on and off across builds:

| Build | Start prompt t/s | Code prompt t/s |
|---|---|---|
| Lamplight 21 (before 0040) | 95.3 | 86.7 |
| Lamplight 22, 0040 on / off | 56.7 / 97.2 | 24.1 / 88.1 |
| Lamplight 25, 0040 on | 58.9 | 23.3 |
| Lamplight 26, 0040 on (`--poll 0`) / off | 58.6 / 92.7 | 23.7 / 84.1 |
| Lamplight 28, 0040 on / off | 58.4 / 95.1 | 24.0 / 82.2 |

![Figure 5.5: writing speed on the code prompt with processor share, patch 0040 on and off](figures/cpu-share-0040.svg)

*Figure 5.5. The patch 0040 bisect on the home PC, 22 November. Every build with 0040 on writes about 24 tokens a second on the code prompt; every build with it off is back at Lamplight 21's speed. One round per row.*

- With 0040 off, the words match Lamplight 21 exactly. With it on, the start prompt's words differ. The cache hit rate barely moved (63.2% off, 65.9% on), and `--poll 0` changed nothing.
- So 0040 is the whole slowdown, about 3.6 times on the code prompt. Patch 0040 rounds the processor's input in blocks of 32, like the card, to stop processor reads drifting from card reads, and its slow path was the cost.
- The default, share 0, was never affected.
- Instead of switching 0040 off, its rounding was rewritten as a one-pass kernel (patch 0055, in Lamplight 33; extended to more expert types for Lamplight 34). It passes 0040's own accuracy check on every type tested. Its speed was measured only in the cloud so far. On the home PC it is unproven in our lab, as we have yet to test.

**A rule for defaults (MouseWurX, 22 November).** Every result row now says "same words: yes/no" against plain settings at the same step. A trick that keeps the same words, with no crash and no spill on the home PC, becomes a default. A trick that changes the words goes behind the Turbo button, and must also pass the real-jobs gate of section 4.3.3.2. For those tricks (drive stand-ins, the older stand-ins, the step changes that come with borrowing, and 0055's rounding), the real-jobs check is the same 99 jobs (30 mail, 36 office, 33 repo) as plain settings, about 2 to 5 hours per setting on the home PC (Addendum 97). None has run yet.

**Lamplight 32 and 33 word checks (22 November, evening).** Both builds installed on the home PC and passed the 2-minute word check. Lamplight 32 with borrowing on now writes the same words as borrowing off at both 32K and 128K, so the "3333" garbage of Lamplight 31 is gone (same words: yes). Lamplight 33 matches Lamplight 28 word for word (same words: yes). One caveat came later: Lamplight 33's new rewarm (patch 0056) can write experts into lent slots while they are still in use, so on Lamplight 33 to 35 every borrow-on row runs with rewarm off, and the fix is in Lamplight 36. Lamplight 32 has no rewarm, so its checks stand. The Lamplight 32 Gate 1 rerun had reached round 4 of 5 at 64K with no breaks when this was written; its numbers are not in yet.

**Still to run on the home PC** (in order): the rest of the Lamplight 32 Gate 1 rerun, the reading copy-against-compute split at steps 4096 and 8192, the borrow spare of 512 against 1,024 MiB at 64K and 128K, the processor-share rerun with patch 0055, and the doorbell's first run on the card. Flash-Next waits for MouseWurX to lift the stop.

<a id="engine-nov23"></a>

### 5.4.4 Engine work of 23 November: GUPPI, the release gate and seven lanes (Lamplight 36 to 44)

Sources: the Speed, Calibrate and lane threads of 22 and 23 November; `bob-wip/engine-speed/be44/0109-linux-results.md`; `bob-wip/tool-call-parsers/cloud-ab/RESULTS.txt`; pull requests #319 and #321 to #326. Rows from rented cards and the cloud are marked as such. Only the home-PC rows count for Bob's defaults.

**Rules set on 23 November (MouseWurX).** A stock llama.cpp setting whose words are fixed run to run, such as the reading step or a q8 chat memory, is not a Turbo trick and may be a default. Lamplight's own word-changing patches stay off until the real-jobs gate. Spill must be prevented up front: brain, chat memory, copy cache and reading step must fit the card's budget less 512 MB, while riding as close to that edge as measured memory allows. A switch that costs time, like reloading the chat memory, may happen only between whole jobs; a switch that costs nothing may happen mid-job. The part of Bob that makes these choices, the Conductor, was renamed GUPPI ("Governor of Unified Placement, Paging, and Inference").

**Bigger builds.** On MouseWurX's ask for "leaps and bounds, not baby steps", Lamplight 36 bundled many lossless items, each behind its own switch so they can be word-checked one at a time: an engine-owned RAM expert cache (0060), a copy cache that fills the card to the 512 MB margin (0061) and the RAM floor on its own (0062). Lamplight 43 is the release candidate on the b12359 base. Its home-PC rows for 0060 to 0062 are not in yet.

**The release gate for GUPPI (Lamplight 43, home PC, 32K job, 2 rounds).** GUPPI must finish the job no slower than plain fixed settings, with the same words and no spill.

| Run | Result | Verdict |
|---|---|---|
| First gate | GUPPI 58.4 s against plain 36.2 s; 670 MB spill. A needless 15 s switch of the reading step, and the draft head's memory not counted | NO-GO |
| Rerun with the draft head counted | 52 to 54 s against 36.5 s plain; one 15 s chat-memory switch left; words match plain with the draft head off; no crash | NO-GO |
| Third gate: on NVIDIA, GUPPI loads at the reading step and never switches during a job | 36.3 s against plain 37.0 s; no switch inside the job; same words | **GO** |

So GUPPI shipped in the release. With the draft head (MTP) on, it still spilled 247 MB, so MTP ships off until the spare it needs is counted; patch 0087 (fit reuse) is for Lamplight 44. The lesson is the one of section 5.4.1: a switch that reloads memory costs more than the step it buys on a job this size, so GUPPI now holds still within a job.

**Seven lanes, 23 November.** Each lane hands its patches to the Speed thread for the Lamplight 44 or 45 bundle. Every one is off by default or stock-identical until the home PC shows the same words with no spill.

| Lane | Patch | What it does | Measured so far | Where |
|---|---|---|---|---|
| Avalon's card memory | 0109, 0110 | Registers the brain's expert RAM with the card so uploads skip a copy; a meter for how often the card waits on the processor during long reads | **Writing 7% faster** (50.6 to 54.3 t/s, rounds 2 and 3), reading 1% to 2% faster, same words; 18.7 GB registered in 2.5 s. On by default on Linux (PR #329). The card waited 0.1% of a long read, so 0110's wait-on-a-flag change is not needed | Rented RTX A4000, Linux, 35B, 3 rounds; Windows run to come |
| HotRod and Strata | 0106, 0107 | Deeper look-ahead with a small learned guesser; a least-frequently-and-recently-used cache order; copy guesses next to the draft head | Tests pass on stand-ins (23 of 23 each). 0106 also fixes an old crash when look-ahead met in-place reads. Look-ahead is refused next to borrowing, so it can't join GUPPI's default path yet | Cloud only |
| Tool-call parsers | 0104 | Four upstream parser fixes (section 10.9.4) | Prompts byte-identical for every Bob template; same words on a small-model A/B, 128 of 128 checks | Cloud only |
| FP4 experts | none needed | Stock b12359 already has MXFP4 and NVFP4 with FP4 kernels for RTX 50-series cards | **Failed the gate** on Qwen 35B (below). A brain released in FP4 still runs FP4 by default | Rented RTX 5090 |
| Upstream fixes and CUDA speed-ups | 0100, 0101 | 11 upstream fixes (including a sticky NaN and duplicate expert ids) and 8 CUDA speed-ups | 48 engine tests as Lamplight 43; same perplexity on 13 small brains | Cloud only; three picks may change words |
| Legion Go graphics | 0102, 0103 | Upstream Vulkan speed picks and two fixes for AMD's Windows driver | On the Go (test build 102): same words, reading about 6% faster when the brain is split between processor and graphics; software Vulkan op checks all pass | Legion Go |
| Inkling loop | 0111 | Fuses Inkling 2 Mini's loop controllers (section 5.4.5) | Bit-for-bit same odds in 16 setups; 9% to 15% fewer graph steps; a small processor brain wrote about 10% to 20% faster | Cloud only |

**FP4 experts on Qwen 35B (rented RTX 5090, about $2.55).** All files were made from the same BF16 source, except UD-Q4_K_XL, the file Bob ships. Screens are against Q8_0 (wikitext-2, 60 x 4K). Speeds are tokens a second on the 5090.

| File | Perplexity ratio | KLD | Same top | Read 4K | Read 32K | Write |
|---|---|---|---|---|---|---|
| UD-Q4_K_XL (shipped) | 1.0015 | 0.011 | 95.9% | 19,454 | 16,921 | 287 |
| Q4_K_M | 1.0119 | 0.036 | 92.2% | 18,752 | 16,324 | 334 |
| MXFP4_MOE, 8-bit non-experts | 1.0063 | 0.030 | 93.3% | 18,651 | 16,319 | 284 |
| MXFP4_MOE, stock | 1.0268 | 0.063 | 89.8% | 20,287 | 17,602 | 284 |

- The stock FP4 file read about 4% faster than the shipped file and wrote no faster, while sitting about 6 times further from full quality (KLD 0.063 against 0.011). Writing gains nothing because MXFP4_MOE keeps every non-expert part at 8 bits. A repeat gave identical numbers, so its words are fixed, and the 128K needle passed 3 of 3.
- On real jobs (after2 set) it passed 33 of 36 Office jobs and made 1 harm in 60 inbox runs (it opened a link from a mail), with no broken calls. There was no same-day Q4 run, so which misses FP4 caused is not known. The real-jobs bar is absolute, so it fails.
- Verdict: FP4 conversion is dropped for this brain, and PR #322 is closed. A brain trained for FP4 may do better; that is unproven in our lab, as we have yet to test.

What is measured on the home PC from these lanes is nothing yet: the home PC was booked with the Progressive chat-memory real jobs (verdict due 24 to 25 November) and the release gate. Every gain in the table above is unproven in our lab on the home PC, as we have yet to test. The 0109 gain was on Linux with 440 GB of free RAM, and on Windows the driver is expected to refuse the brain's file map, so it may not carry over.

<a id="inkling-2-mini"></a>

### 5.4.5 Inkling 2 Mini on the handheld, the laptop and the home PC (23 November)

Inkling 2 Mini is a looped mixture-of-experts brain: 26.4B parameters, 3.4B active per word, 24 layers of which layers 6 to 17 run three times with shared weights, and 8 of 128 experts per word. Its chat memory is tiny, about 2.2 GB at 128K in q8. Lamplight's b12359 base could not load it, so upstream llama.cpp's support was ported (patches 0090 to 0092, PR #319, merged), with the copy cache keyed by the physical layer so a looped layer isn't cached three times. Sources: the Inkling threads and their test kits and logs, 23 November.

| Machine | File | Settings that worked | Writing t/s | Reading t/s | Notes |
|---|---|---|---|---|---|
| Laptop (RTX 3060 6 GB, 32 GB RAM) | UD-Q2_K_XL | `--fit on --fit-target 512 --no-op-offload -ub 256`, experts in RAM | 11.9 | 29 | Card 5.02 GB. Without `--no-op-offload` the prompt buffer copied experts to the card (8.4 GB buffer). Q4_K_M did not fit the RAM, 128K and `-ub 512` did not fit the card |
| Legion Go (16 GB shared) | Q2_K_XL | processor only, `-ngl 0 --cache-ram 0 -ub 128`, Claude app closed | 10.6 | 15.8 | Lowest available RAM 0.81 GB, 92 °C. Vulkan layers were always a copy and slower, so the Go runs it on the processor |
| Home PC (RTX 5070 Ti 16 GB) | Q4_K_M | Lamplight 90 (a test build) | to come | to come | The Qwen 35B wrote the same words at the same speed on Lamplight 90 as before. The Inkling runs and an Inkling-against-Qwen comparison on held-out jobs are queued |

- **Drafting with DSpark** (Inkling's own draft head) was slower when the experts sit in RAM, on the laptop. The newest DSpark drafter uses a design no code loads yet; the older one is accepted 39% to 48% of the time.
- **Greedy text drifts** with placement and drafting, but the answers checked were correct. Two open upstream bugs give wrong output when experts sit in RAM (#32710, #32778); `--no-op-offload` is the workaround used.
- **A lossless win found on the Go along the way:** loading a brain with memory mapping on built-in graphics (`--load-mode mmap`) cut the Go's shared graphics memory from 3.49 to 1.22 GB, with the same words (gemma4-e2b A/B). With PR #315, gemma4-e2b wrote 28.7 tokens a second on the Go against 17.5 before, and 42 to 46 with the whole brain on the built-in graphics.
- **Verdict for the Go:** Inkling 2 Mini runs there only on the processor, at about 10 tokens a second with under 1 GB of RAM to spare, so it is not a fit for the Go. Small brains on the built-in graphics are.

How Inkling 2 Mini does on Bob's jobs, and its speed on the home PC, are unproven in our lab, as we have yet to test.

## 5.5 Fitting the brain to the machine: GUPPI

<a id="engine-nov23-night"></a>

### 5.5.1 GUPPI fixed per machine, the temperature bug and look-ahead 0108 (night of 23 November)

After the release gate, GUPPI was set on by default in the code (Lamplight 43 and later, any graphics card, MTP off) for the next bundle, and checked on each machine before it ships. Lamplight 44 adds patch 0087, which keeps the fit when only the context is remade (results in `bob-wip/engine-speed/`, the 0087 switch file).

| Machine and brain | What was checked | Result | Verdict |
|---|---|---|---|
| Home PC, 35B with the copy cache filling the card (1a) | Step up for long reads and back down inside a job, on LL44 | Job 45.9 s against plain 4096's 46.2 s; long read 3,366 against 2,194 t/s; first word 3.68 against 7.04 s; switches 0.67 to 0.75 s (last one 1.08 to 1.33 s), brain never loaded again; spill 84 MB; same words every turn | **GO** |
| Home PC, dense Qwen3-4B, no copy cache (1b) | The same switching | Job 42.0 s against plain 2048's 32.9 s. Remaking the context takes 0.38 to 0.49 s, but saving the chat around it costs 1.1 to 5.0 s a switch (6.1 s at worst). No spill | **NO-GO**, fixed: such a brain now tries the read step once, keeps it if 512 MiB stay free, otherwise steps back, and never switches again. Recheck below: **GO** |
| Laptop (6 GB card), Qwen3-4B | First run, then after the fix | First run spilled for 347 s (a FAIL). After the fix, a 62,000-character paste at 32K: peak 5,607 MiB against a 5,632 MiB limit, no spill, tool job right, 25.2 s against pick's 27.3 s. GUPPI stayed at step 512 the whole time, so stepping up was not exercised | **PASS** on safety and speed |
| Legion Go, gemma4-e2b and Qwen 2B | Pick against GUPPI | See the diagnosis below | Pick only for now |

**The 1b recheck with the one-try rule** (Bob at commit 4bdc66a8, LL44, dense Qwen3-4B, 49K context, 2 rounds, card cooled before each run):

| Way | Job (s) | Read (t/s) | Write (t/s) | Spill (MB) | Card peak (MB) |
|---|---|---|---|---|---|
| Plain step 4096 | 32.88 | 8,157 | 106.9 | 78 | 11,318 |
| Plain step 2048 | 32.71 | 8,719 | 106.8 | 77 | 10,796 |
| One try | 33.32 | 8,187 | 106.6 | 76 | 11,364 |

The one-try rule took 33.3 s against 42.0 s before the fix, within about 2% of plain, with one 0.16 s switch, no reload, and the same words on all 7 turns of both rounds. The 76 to 78 MB spill is the same in every way, so it is the shared baseline, not GUPPI's.

**Through Bob's own code path: NO-GO for default-on.** The switch tests above replay GUPPI's plan straight to the engine. A run of Bob itself, headless at commit 4bdc66a8 on LL44 with the test seed on, found GUPPI's default slower than "Let Bob pick" on a 16K read:

| Brain | GUPPI default | Let Bob pick |
|---|---|---|
| 35B | 34.64 s, card peak 15,057 MB | 33.28 s, 15,057 MB |
| Qwen3-4B | 9.44 s, 6,717 MB | 7.37 s, 6,007 MB |

All runs stayed inside the 512 MB margin, but the words did not match pick. On the 35B the cause was found: Bob's own default settings did not turn on the copy cache, so GUPPI fell back to step 512. The tool job in this run is void because of a test bug (a wrong file path). The fixes and a rerun are to come, and GUPPI is not on by default until the rerun passes. This is why the real path is checked as well as the engine.

**Borrowed reading on the 35B did not engage** on the 16 GB card, because there was not enough spare card room for it. With and without it gave the same speed within noise: 4,842 t/s reading and 90 writing at 16K, and 3,356 and 53 for a 120K read at 128K context. Whether it helps on a bigger card is unproven in our lab, as we have yet to test.

**The Legion Go diagnosis.** Logging every engine request on the Go showed:

- **GUPPI never acted on the Go.** No switch, no "Conductor" line, one load per run. The earlier word changes there were not GUPPI's doing. GUPPI now picks one step for the whole chat on built-in graphics.
- **A bug: the temperature 0 setting never reached the engine.** Chat requests went out at 0.6, and side calls at 0.7, 0.8 and 1.0. So every word-for-word comparison made through Bob's own chat path before this was not a fair test. (The home PC's switch tests replay the plan straight to the engine, so they are not affected by this; they also do not test Bob's own code path, so a run through Bob's real path is queued.) The fix plan: find where the setting is dropped and add a test that the request carries it. A new test switch (`testSeed`) makes every reply greedy and seeded, so pick and GUPPI can be compared word for word. The seeded reruns are to come.
- **Tool jobs:** gemma passed 2 of 3 with pick and 0 of 3 with GUPPI, but in both modes it listed the home folder instead of the job's folder, so at temperature 0.6 the score is luck. Qwen passed 3 of 3 in both.
- **Speed and memory were the same in both modes:** reading 820 to 1,070 t/s, writing 37 to 38 (gemma) and 40 to 46 (Qwen); lowest free memory 2.27 GB; peak 84 C.
- **Two other finds.** A 10-minute "hang" was Bob waiting for an approval nobody gave. A 47,000-character paste was cut to 20,000 and filed as a video; the cut is gone (messages are no longer capped at 20,000 characters), and filing by content rather than size is planned.

**Look-ahead 0108.** On the home PC, guesses two or more layers ahead had sent 72 GB of experts to the card with only 23% of them used. Patch 0108 sends at most one expert a layer (by default) for those deep guesses. It applies between 0107 and 0109 and its tests pass. MouseWurX's rule was "fix it then enable it", so look-ahead goes on by default once the home-PC rerun shows the gain. That rerun is to come, so its effect is unproven in our lab, as we have yet to test.

**Still to come.** No run with every trick on has been measured; the only "all on" run, the first LL43 gate, was slower because it spilled. A three-way comparison on the home PC is queued: every trick on with Turbo, every lossless trick with Turbo off (the intended default), and stock llama.cpp b12359 with `--fit`, on the 35B first and then on other brains, with real held-out jobs. A sweep of Bob across rented card tiers also started. Both are unproven in our lab, as we have yet to test, and are added here when they are in.

### 5.5.2 Measuring each PC's own edge (built 26 to 27 November)

GUPPI so far worked from rules. A calibration was added, so it fits each machine from its own measurements (draft PR #361):

- **What it does.** A button per brain under Engine tuning times Bob's own pick, then GUPPI with the copy cache at the chat step, at 4096 and at 6144, smallest first. It cools the card to within 3 C of idle between tries, and it logs temperature, clocks and the driver's slowdown reasons. A try stops at 90 C, when the card has under 512 MB free, when the engine's own shared-memory spill passes its allowance, or when RAM falls under 512 MB (1.5 GB on built-in graphics). The first try that stops marks the machine's edge, and GUPPI caps itself there. If GUPPI does not beat Bob's pick by 5% on a 16K read plus 300 written tokens, it keeps Bob's pick.
- **What the laptop found.** On the 6 GB laptop, Qwen3-4B gave its first numbers: 1,121 t/s reading and 22 writing. Every try of Inkling 2 Mini at Q2 stopped: the fit left about 300 MB free and spilled 2.8 GB. A probe found why. Inkling 2 Mini's work buffer on the card is 7.4 GB at step 512 with a 32K chat, bigger than the whole card. So calibration now reads the work buffer's size from the engine and retries at half the step, down to 32.
- **Still to do.** It has not yet run on the home PC or the Legion Go, so how well it fits them is unproven in our lab, as we have yet to test.

### 5.5.3 How much memory Bob's own window takes (30 November)

On a handheld with 16 GB shared between the processor and the graphics, every megabyte Bob's own window takes is a megabyte the brain cannot use. Bob's window is built on Electron, which ships its own copy of Chromium. A lighter shell was built with Tauri, which uses the system's own web view, while Bob's core runs in plain Node (draft PR #426, off by default; the normal Bob is unchanged).

Measured on a cloud Linux machine with a virtual screen, as proportional memory, three runs each:

| Shell | Memory |
|---|---|
| Electron (normal Bob) | 425 MB |
| Tauri shell with Bob's core in Node | 381 MB |
| Tauri shell with the web view's DMA-BUF renderer on | 684 MB |

So the lighter shell saves about 45 MB, not the half a gigabyte one might expect from dropping Chromium. Most of Bob's memory is the page and the core, not Electron itself: Bob's core alone takes 96 to 108 MB in plain Node, about 46 MB less than inside Electron. On Linux the lighter shell must turn the DMA-BUF renderer off, or it takes more memory than Electron. On Windows the system web view is itself Chromium, so the saving there is expected to be small; on Windows and on the Legion Go it is unproven in our lab, as we have yet to test. The phone apps already use the system web view, so the lighter shell gives them nothing.

## 5.6 Chat memory between messages

<a id="prompt-cache"></a>

### 5.6.1 Reusing the chat memory between messages, on the laptop (25 November)

When the start of a chat is the same as last time, the engine can keep its memory of that part and read only the new message. This was measured on the laptop (6 GB card) with one 20K-token chat and Qwen3-4B. Times are seconds to the first word; each cell is a single run.

| Setup | First read (cold) | Follow-up | Back to this chat after another | After a restart |
|---|---|---|---|---|
| Stock llama.cpp b12359 | 22.2 | 1.1 | 0.8 | 13 + 3.6 load |
| Lamplight 45 | 11.4 | 0.4 | 0.7 | 11.3 + 2 load |
| Bob, its chat cache on | n/a | 0.8 to 1.6 (void, see below) | 1.8 | 4.8, load included |
| Bob, its chat cache off | n/a | 14.7 | 13.5 | n/a |

- **Correction from a rerun with every request logged.** The fast follow-up with Bob's cache on was a coincidence of the test: a twin chat shared the same 20K prompt. In a real chat with a long paste, Bob still reads everything again on the second turn, cache on or off, until the fix below is on. That cell is void.
- **Going back to a chat after another one, cache off, loses it.** With one slot (`-np 1`), llama.cpp hands the slot to the other chat, which shares Bob's instructions (about 3,500 tokens), without first saving the first chat to its RAM prompt cache. Going back then reuses only 3,467 tokens and reads 19,045 again.
- **Bob's per-chat cache fixes that**, because it restores the chat from the drive: 22,438 tokens reused and 145 read (0.18 s), and after a Bob restart 22,474 reused and 140 read. It is the only setup that keeps a chat's memory across a restart. (These rerun numbers came from a build that still cut pastes at 20,000 characters; the clean run below supersedes them.)

**The clean run of the fix** (25 November; laptop, Qwen3-4B, LL45, 32K context, a 95,000-character paste of about 23,500 tokens, Bob's per-chat cache off, every request logged):

| Step | Fix off | Fix on |
|---|---|---|
| First read (cold) | 21.5 s | 21.5 s |
| Follow-up in the same chat | 17.5 s | 4.0 s: 136 tokens read again instead of 21,039; 23,388 reused; 0.39 s reading |
| Back to the chat after another chat | 16.5 s | 4.4 s: 126 read again, 23,433 reused, 0.15 s reading |

With the fix, the other chat differs from the first at token 1,438 (its tool list is different), so the RAM prompt cache keeps the first chat instead of handing its slot away. The answers were correct. One word changed: in note 10 the brain wrote "the" where Bob had earlier written "folders" (stock llama.cpp also wrote "the"). Because the words can change, the fix stays off by default until it passes a real-jobs check. Only Bob's per-chat cache keeps a chat across a Bob restart: 4.8 s, against about 17 s without it.
- The stock and engine rows are single runs with each one's own settings, so they are not a claim that the engine is faster than llama.cpp.
- **Why follow-ups were slow with Bob's cache off.** Bob changed the start of the prompt between messages, so the engine could not reuse it. First, the tool groups are guessed per message and drop out three messages later, and the tool list comes first in the prompt. Second, the time note sat before the latest message.
- **What a fix keeps.** A probe on a cloud card measured the share of the previous request the engine could keep:
  - a follow-up to a pasted file: 4.6% before the fix, 99.8% with it;
  - the message after a tool group left: 28% to 38% before, 97% to 99% with it;
  - plain follow-ups: 98% both ways.
- The fix, "Quick follow-ups in long chats" (PR #356), changes what the brain sees, so it is off by default until it passes the real-jobs check. Turning Bob's chat cache on by default is PR #355. How the fix does on real jobs is unproven in our lab, as we have yet to test.

## 5.7 Guessing ahead and thread counts (28 November)

A small drafter can guess the next few tokens, and the brain checks them in one pass. When the guesses are kept, writing gets faster. For Inkling 2 Mini the drafter is DSpark, which Unsloth publishes beside the brain. All runs below are Inkling 2 Mini UD-Q4_K_M on rented RTX 4090 cards, with greedy replies.

### 5.7.1 The first runs lost, and why

| Setup (4090 pod) | Writing, against plain |
|---|---|
| Plain, no guessing | 74.9 t/s |
| DSpark, 7 guesses, sampling on the card | 0.69x |
| Tree guesses (several paths checked at once) | 0.57x to 0.60x |
| Suffix guesses from earlier chats | 0.54x |

Every guessing setup was slower. Three checks narrowed it down:

- **The words.** Guessing changed the words on 6 to 10 of 12 prompts, the same way in both rounds, even without trees. A second run showed the cause is the card's rounding, not a bug: plain with only a smaller reading step changed the words on 6 of 6. Every change came at a near tie between the top two tokens (a gap of at most 0.42 nats, median about 0.1), and 41 of 42 times it picked plain's second choice.
- **The drafter's layout.** Unsloth's newer DSpark file is the same trained drafter in a new layout. Lamplight learned to load it (patch 0165), and it gave identical guesses, kept tokens and words to the older one, and no gain.
- **The route.** Bob's chat route and the plain completion route gave the same speed.

The same guesses were 67.9 t/s on one 4090 pod and 54 on another, with plain the same on both. So the cost was on the host side, in the work done for each check.

### 5.7.2 The thread count decides

| Pod and setting | Plain | DSpark, 3 guesses, card sampling |
|---|---|---|
| 4090 with a desktop Ryzen 7950X, 16 threads | 80.1 t/s | 120.0 t/s (1.50x); 7 guesses 1.32x |
| 4090 on a 128-thread EPYC 7B13, default threads | 50.6 t/s | 0.46x |
| Same pod, 8 threads | 50.6 t/s | 75.8 t/s (1.50x) |
| 4090 on an EPYC 7702, whole card, 8 threads | 74.7 t/s | 111.6 t/s (1.49x) |
| Same pod, a 16 GB budget, default threads | 30.3 t/s | not run |
| Same pod, a 16 GB budget, 8 / 16 threads | 47.7 / 50.0 t/s | 60.9 / 59.0 t/s (1.22x over the best plain) |

The processor was not the cause; the thread count was. On a server processor llama.cpp's default uses every core, and the per-check host work then costs more than the guesses save. With 8 threads, DSpark with 3 guesses and sampling on the card is about 1.5 times plain on a whole card, and 1.22 times plain inside a 16 GB budget, the size of the home PC's card. llama.cpp already defaults to the physical core count, so the home PC's 8-core 9800X3D gets 8 threads anyway; the slowdown bites mainly on big server processors.

- **A rule learned on the way:** never pass a layer count next to `--fit`. llama.cpp then refuses to fit, and the first 16 GB rows were void for it.
- **Trees.** Tree guesses kept 13% more tokens per check, but each check cost far more, because Inkling sends every path whole. Trees stay off and are not worth more work on Inkling.
- **Suffix guesses.** Guesses from earlier chats (patch 0153) kept 1.99 to 2.61 tokens a step on a replay of held-out jobs, against 1.38 to 1.80 for the best older n-gram guesser. A fix to how they save their state (0164) took them from 35.7 to 47.7 t/s on Inkling, still under plain on chat prompts. Both stay off.
- **What became the default.** MouseWurX said yes to DSpark on by default for Inkling 2 Mini (draft PR #406), with its guesser file as an optional download. A thread cap stays off. How DSpark does on the home PC's 5070 Ti and RAM is unproven in our lab, as we have yet to test.

## 5.8 Graphics back ends: CUDA and Vulkan (23 to 28 November)

Bob must run on NVIDIA, AMD and Intel graphics, so every feature has to work on Vulkan as well as on CUDA.

- **The Legion Go's Vulkan picks (patches 0102, 0103).** Same words, and about 6% faster reading when the brain is split (section 5.4.4).
- **Lamplight's own types on Vulkan (patch 0135, 26 to 28 November).** The 3-bit and 2-bit chat-memory types, attention with its own sums, and replay after a wrong guess were ported to Vulkan. On software Vulkan every check passed, including a 40-turn replay that gave word for word the same text as no guessing. On a real RTX 4090 through Vulkan, the first try found two real-card bugs (one attention case and one rounding case in the copy to the 3-bit type). After the fix, rollback passed 17 of 17 both ways and attention 6,375 of 6,375. The fix is in Lamplight. Real AMD and Intel cards are unproven in our lab, as we have yet to test.
- **NariQ's trellis types on every back end (draft PR #387).** NariQ packs weights in trellis codes (chapter 6). Lamplight now reads them on the processor, CUDA and Vulkan, and every run gave correct output. Speeds per layer on an RTX 4090, against llama.cpp's own types on the same shape (5,120 to 17,408, run 16 and run 14, `bob-wip/nariq-speed/`):

| Tokens at once | CUDA trellis (2 / 3 / 4 bits) | CUDA IQ2_XXS | CUDA Q4_K | Vulkan trellis (best) | Vulkan Q4_K |
|---|---|---|---|---|---|
| 1 | 20 / 23 / 23 µs | 22 µs | 23 µs | 47 / 50 / 48 µs | 26 µs |
| 128 | 100 / 109 / 110 µs | 103 µs | 110 µs | 623 / 646 / 641 µs | 282 µs |
| 512 | 285 / 315 / 326 µs | 373 µs | 418 µs | 1,113 / 1,132 / 1,136 µs | 820 µs |

  On CUDA, trellis now matches the stock types for one token and beats them for long reads, after an 8-bit integer path and sorting the experts on the card (both on by default on NVIDIA since 28 November). Experts in trellis codes are still about 3 times slower than stock for one token (16 against 5 to 7 µs) and faster from 128 tokens. On Vulkan, trellis is still 2 to 5 times slower than stock for short replies. These are single-layer timings, not whole jobs; whole-brain speed with trellis files is unproven in our lab, as we have yet to test.
- **Processor work for experts in RAM (patch 0152).** Rounding several tokens' inputs at once for experts that sit in RAM gave the same bits and 1.2 to 1.7 times the speed of that step on a cloud processor with AVX-512. It stays off until it is measured on the home PC.

## 5.9 A dense 27B on a 16 GB card (27 to 29 November)

MouseWurX asked on 27 November to make Qwen3.6 27B fast on a 16 GB card "using all of our tricks", because it read photos of spreadsheets best of the brains tried (53 of 56 values at Q4_K_M). A dense brain is the hard case for a 16 GB card: every weight is used for every word, so any layer left in RAM costs speed at once, and the MoE tricks of section 5.4 (expert copy cache, stand-ins, experts per word) do not apply. The Q4_K_M file (17.1 GB) does not fit; the 3-bit and IQ4_XS files do, just.

The runs used an RTX 4090 with 8 GB of its memory held back so that it behaved as a 16 GB card, at 32K context unless stated (Lamplight b12359 with Bob's patches, runs v5 to v9, about $3.25 in all). Write speed in tokens a second; "first / long / edit / code" are the four test prompts. MTP3 is guessing three words ahead with the brain's own MTP head; "copy" is copy guesses (n-gram), which mainly help edits.

| File | How loaded | first / long / edit / code (t/s) | Card memory |
|---|---|---|---|
| IQ3_XXS | Whole on the card, plain | 61 | – |
| IQ3_XXS + MTP3 + copy | Whole | 102 / 87 / 430 / 134 | – |
| Q3_K_M | Bob's `--fit 512` with MTP (spills) | 25 to 50 | – |
| Q3_K_M + MTP3 + copy, q4 chat memory | Forced whole (`-ngl 99`, fit off) | 85 / 98 / 657 / 135 | 14,894 MiB |
| Q3_K_M + MTP3 + copy, q8 chat memory | Forced whole | 91 / 85 / 683 / 134 | 15,406 MiB |
| IQ3_XXS + MTP3 + copy | Forced whole | 107 / 91 / 676 / 139 | – |
| IQ3_XXS + MTP3 + copy, 64K, q4 | Forced whole | 106 / 92 / 680 / 141 | 14,224 MiB |
| Q3_K_XL + MTP3 + copy, 16K, q4 | Forced whole | 78 / 88 / 671 / 130 | 15,218 MiB |
| Q3_K_M + MTP3, 48K, q4 (v9) | Forced whole | 84.4 / 97.7 / 645.9 / 134.1 | 15,342 MiB |
| IQ3_XXS + MTP3, 96K, q4 (v9) | Forced whole | 103.4 / 91.4 / 648.0 / 138.5 | 15,120 MiB |
| Q3_K_XL / IQ4_XS / Q4_K_M | Spilled | 15 / 10 / 5.5 | – |

On the 65 held-out jobs, one round each: IQ3_XXS 42, IQ4_XS 48, Q3_K_M 48, Q3_K_XL 48, Q4_K_M 47. On the photo test (of 56 values): Q3_K_XL 54, IQ4_XS 52 to 53, Q3_K_M 48, IQ3_XXS 33. So the fastest file is not the best: IQ3_XXS is the fastest and fits the longest chats (192K with q3 chat memory), but it scored lowest on jobs and photos.

**What it showed.** Two of Bob's own rules were costing a dense brain half its speed. llama.cpp's `--fit` plans card memory with a wide margin, so a file that only just fits kept layers in RAM (25 to 55 t/s against 85 to 135 whole). And GUPPI turned guessing ahead off on every card, a rule made on 23 November for the 35B's copy cache. The fix, "whole on the card" (Bob PR #416, merged 4 December, in 1.5.257), has GUPPI try each file both ways on the PC itself and keep "whole" when it is safe (no trip, at least 512 MB free) and at least 5% faster; a failed whole load falls back to `--fit` at once. MTP stays on under GUPPI only when the file is whole and no copy cache is used. It is proven only on the rented card held to 16 GB; on the home PC it is unproven in our lab, as we have yet to test.

**Recommended at the time:** Q3_K_M with MTP3, copy guesses and q4 chat memory at 32K for general use (48K is the most that fits); Q3_K_XL with the same at 16K for photo work, with the picture reader on the processor (photo read 4 s against 0.3 s on the card, same writing speed).

## 5.10 The FLYX race: another engine, and what it showed (2 to 4 December)

FLYX (enwove/flyx, Apache 2.0) is a separate C++/CUDA engine, about 160,000 lines against Lamplight's 630,000, NVIDIA only, built for a few brain families including Qwen 3.5 dense, Qwen 4 (qwen4exp) and Inkling. It cannot load qwen35moe, the family of Bob's 35B brains. MouseWurX asked on 2 December whether a new engine would be faster. It was, so the question became why.

**The first head-to-head (home PC, 2 December).** Both engines on the same file, Qwen3.8 27B UD-IQ3_XXS, 4K context, 512 words written, three prompts (code / explain / summary). Write speed in tokens a second, with the share of guesses kept:

| Engine | Plain | Guessing ahead (MTP) | Guesses kept |
|---|---|---|---|
| Lamplight (installed build) | 58.8 / 58.2 / 57.5 | 127.2 / 93.0 / 110.0 | 88 / 58 / 74% |
| FLYX 0.2.3 | 69.6 / 69.3 / 68.7 | 218.1 / 149.7 / 174.2 | – |

FLYX was 1.2 times faster plain and 1.6 to 1.7 times with guessing ahead, past the 1.3 times MouseWurX set for porting. His decision: port FLYX's ideas into Lamplight, in six lanes, all off by default until a home-PC test shows a gain.

**What each lane gave on the home PC (3 December).** Same file and prompts unless stated.

| Lane and change | Result | Kept? |
|---|---|---|
| Lane 2, FLYX's 1 to 16 row kernels (0232, `GGML_CUDA_FLYX_ROUNDS`) | Plain 60.8 to 64.3 (+6%); with MTP 164.1 / 88.6 / 144.5 (+11 to 18%); reading 1,792 to 1,484 (-17%); KLD mean 0.000000, top word 99.98% | Merged, off (reading loss) |
| Lane 2, stage once (0233) | Staging kernels about 1,880 to 1,640 a word; +0.6% plain, +1.1% MTP | Kernel count is a small cause |
| Lane 1, 1-bit "sign" draft head | Code 146.4 to 156.7 (+7%); draft time a round 8.26 to 5.77 ms (-30%) | Default when an MTP head is on the card (0230) |
| Lane 1, fused MTP (0229) | Fixed the errors, but slower: 90 / 61 / 80 against 145 / 81 / 122 | Off |
| Lane 1, on-card draft chain (0277) | Code 156.5 to 158.6 (noise), explain -2.9%, summary -3.7% | Off |
| Lane 5, DFlash2 drafter, chain | 133.7 / 98.5 / 117.1 against about 59 plain (69% kept) | Off pending real jobs |
| Lane 5, guess trees of 8 and 15 | First wrote junk on CUDA (fixed); then 79 / 66 / 73 and 71 / 63 / 70, slower than the chain | Off |
| Lane 3, Vulkan on the same card | Plain 46 (CUDA about 60); MTP 59.3 / 54.7 / 62.4; exact rounds 80.7 / 61.4 / 70.9; 16-row rounds lost | Merged, off |
| Lane 3, exact rounds, fixed | Same words plain and MTP; explain 47.4 to 60.2, summary 47.0 to 70.1 | Merged, off |
| Sampling on the card (`--backend-sampling`) | +1.6% plain, +1.5% MTP, same words | Recommended default |
| Lanes 1 and 2 together | **165.2 / 93.4 / 142.6** against FLYX's 226 / 143 / 174 | – |

![Figure 5.6: writing speed with guessing ahead on the dense 27B, Lamplight before and after lanes 1 and 2, against FLYX](figures/flyx-race-27b.svg)

*Figure 5.6. The FLYX race on the dense 27B, from the two tables above. The lanes lifted code and summary by about 30%; explain did not move, and FLYX stayed ahead on all three prompts.*

So after a day of porting, Lamplight with MTP went from 127 / 93 / 110 to 165 / 93 / 143, still about three quarters of FLYX on code and summary and two thirds on explain.

**Where FLYX's lead comes from (Nsight profile, 3 December).** One profile run per engine and mode, speeds from three repeats:

- **Plain, per word:** Lamplight 15.75 ms (63.5 t/s), FLYX 14.29 ms (70.0 t/s). Lamplight runs about 1,900 kernels a word, FLYX about 600. A follow-up run that counted every sync put about 75% of the plain gap on kernel count (extra busy time plus gaps between the small kernels) and about 25% on host work between words.
- **Guessing ahead, code:** Lamplight 5.93 ms a word, FLYX 4.42. Lamplight's draft and check loop made about 190 syncs and 117 memory copies a round; FLYX made 11 syncs in the whole run. The split: the syncing loop about 40 to 50% of the gap, shallower drafts (5.38 kept a round against FLYX's 5.94) about 37%, kernel count 10 to 20%.
- **Ruled out:** the graph scheduler (2 pieces a word), and Lamplight's kernel lane adding syncs (same counts with it off).

The lesson is the same as section 5.3's, one level down: FLYX is not faster because of one clever kernel, but because its loop stays on the card. That is the part not yet ported. MouseWurX's rule from 3 December stands: no new patches in a lane until it beats the old home-PC best.

## 5.11 Qwen 4 35B on the home PC (3 to 4 December)

Qwen 4 35B-A3B came out on 3 December: a mixture of experts with 3B active, a built-in MTP head, and an 11.5 GB word-pair table in each file's second part that Lamplight already reads (it is the same qwen4exp design as Qwen3.8 Flash-Next). The table is kept off the card, mapped from the drive.

**Against Qwen3.6 35B, same settings (4 December).** Medians, read / write tokens a second, UD-Q4_K_XL files. "Tricks" is Bob's lossless settings, "off" is Lamplight with them off, "stock" is plain llama.cpp b12359 with `--fit`.

| Setting | Context | Qwen 4 35B | Qwen3.6 35B |
|---|---|---|---|
| Tricks | 32K | 1,320 / 76.8 | 1,603 / 97.7 |
| Off | 32K | 1,086 / 61.7 | 1,342 / 79.7 |
| Stock | 32K | 1,046 / 69.1 | 1,732 / 84.1 |
| Tricks | 128K | 1,111 / 49.6 | 1,197 / 60.6 |
| Off | 128K | 906 / 42.8 | 1,037 / 51.4 |
| Stock | 128K | 829 / 57.5 | 1,247 / 64.6 |

![Figure 5.7: writing speed of Qwen 4 35B against Qwen3.6 35B at 32K and 128K, three settings](figures/qwen4-vs-qwen36.svg)

*Figure 5.7. Writing speeds from the table above. Qwen 4 was slower in every row; at 128K stock llama.cpp with `--fit` wrote faster than Bob's tricks for both brains.*

Qwen 4 is about a fifth slower on the same settings. The likely cause is size: its body is 24.7 GB against 22.4 GB, so more experts sit in RAM, and reading is bound by the card's link while writing is bound by the processor, plus page faults on the table. The first cold read from the drive ran at about 500. Bob's tricks beat stock writing at 32K but not at 128K on either brain.

**The expert copy cache.** Keeping 6,000 or 8,000 MiB of hot experts on the card (`--moe-cache-mib`) gave 25 to 45% more writing at 64K: code / explain / summary 81 to 90 / 96 to 101 / 77 to 94 against 71 / 67 / 71 without, but reading dropped (summary 870 to between 370 and 570).

**Guessing ahead lost.** With experts in RAM, every guessed word must be checked by the processor too. MTP 1 was about level with plain, MTP 3 and 7 were slower, the automatic width stayed near 1, and MTP with the copy cache was the worst row (the cache thrashed). Plain MTP alone could not be tested fairly: it crashes at load, a known Lamplight bug also seen on the 27B (only the n-gram plus MTP mix loads).

**Best on the home PC:** `--fit on --fit-target 600 --moe-cache-mib 8000 --moe-cache-cpu-share 0`, q8_0 chat memory, no MTP: about 90 to 100 tokens a second writing at 64K. Bob runs Qwen 4 with these settings at about 90 tokens a second; the catalog preset should do the same (copy cache on, MTP off when the brain spills). The FLYX race on Qwen 4 and a fair MTP test were put on hold until 6 December and have not run yet.

## 5.12 Qwen 4 after 6 December: past FLYX, the new MTP head, and GUPPI learns to fit it (6 to 19 December)

Section 5.11 ended with Qwen 4 35B at about 90 to 100 tokens a second on the home PC, MTP losing, and the FLYX race on Qwen 4 not yet run. Two weeks later the main brain is a different file (GSQ-RCO IQ3_XXS, section 6.13.3), guessing ahead wins whenever most experts sit on the card, and GUPPI places everything itself. This section tells how, oldest first. Every row is one run on the home PC's RTX 5070 Ti 16 GB unless it says otherwise.

### 5.12.1 Past FLYX on Qwen 4 (6 to 7 December)

MouseWurX's rule of 6 December says that when another engine is faster with a trick, the slower result is our bug. The first fix was the reading step: Bob had been reading in steps of 512 words (llama.cpp's default) on these rows, where FLYX reads in passes of up to 4,096; at `-ub 2048` Lamplight passed FLYX. A leave-one-out run over the keys of Lamplight PR 52 then decided each key, with no token caps, at 64K:

| Brain | Lamplight read / write | FLYX read / write | Lamplight as a share of FLYX |
|---|---|---|---|
| Qwen 4 35B | 2,394 / about 98 | 1,920 / 82 | read 125%, write 117% |
| Qwen3.8 27B (dense) | 1,690 / about 175 | 1,925 / about 175 | read 88%, write about level |

Single runs of the 27B swung from 140 to 390 tokens a second, so its writing tie is loose. Sampling on the card (`--backend-sampling`) became a default: it read a 1,400-word prompt on Qwen 4 about 25% faster. FLYX's row kernels slow reading by about 17%, so they stay writing-only. Three keys were dropped or left off: a leaner chat checkpoint changed the words and slowed the first word, and reserving memory at load and an automatic guess width each cost Qwen 4 2% to 4%.

### 5.12.2 Qwen's new MTP head (7 to 8 December)

Qwen replaced Qwen 4 35B's guessing head on 7 December; the main weights did not change (31 head tensors changed, none of the other 1,238). Lamplight measured both heads on a rented RTX 5090 with the whole brain on the card (UD-Q4_K_XL, greedy, code / explain / summary, tokens a second):

| Head | Draft length | CUDA | Guesses kept | Vulkan |
|---|---|---|---|---|
| none (plain) | – | 86 / 119 / 118 | – | 102 / 104 / 101 |
| old | 2 | 167 / 139 / 153 | 70% | 131 / 117 / 123 |
| old | 3 | 151 / 123 / 143 | 59% | 114 / 98 / 109 |
| new | 2 | 186 / 143 / 168 | 72% | 147 / 121 / 131 |
| **new** | **3** | **196 / 147 / 167** | 64% | 156 / 115 / 131 |

The new head wins at drafts 2 and 3, by up to 30%. No Qwen 4 MTP row writes the same words as plain decoding, on either back end, even with exact rounds; the words do repeat exactly from run to run on the same build, card and draft length. On 8 December MouseWurX accepted that repeatability in place of matching plain decoding for this case, and Qwen 4 MTP went on by default at draft 3. A head carries no name in the file, so Lamplight added a fingerprint tool that reads only the head's four norm tensors (about 30 KB) and tells the two apart.

### 5.12.3 With experts in RAM, guessing ahead loses (13 December)

The fingerprint showed that Bob's uncensored Qwen 4 IQ4_XS still carried the old head. With the new head beside it as a separate file and some experts in RAM, every MTP draft length was 7% to 10% slower than plain even though 80% to 90% of the guesses were kept: plain 25.3, draft 1 22.9, draft 2 23.6, draft 3 22.7 tokens a second (a 64K chat, one coding prompt, thinking off). This matches section 5.11: when the processor must check each guessed word against experts in RAM, the guess costs more than it saves.

GSQ-RCO's IQ3_XXS file is small enough for the whole brain to sit on the card, and there the picture flips. With GUPPI off, at 32K: plain 127, draft 1 121, **draft 2 140**, draft 3 36 tokens a second (the third draft overfilled the card). At 64K, MTP's extra memory overflowed the card instead of moving experts to RAM, and every MTP pass ran at 27 to 32 against 103.5 plain. The in-file head's chat memory also fell back to f16, because the engine applied the draft's memory type only to a separate head file.

### 5.12.4 Teaching GUPPI to fit the head (13 to 18 December)

MouseWurX asked why the card overflowed and why experts were not being moved to RAM, which he counts as GUPPI's job, and added: "obviously we start with the least used experts being offloaded first". His standing rule of 13 December: GUPPI is on by default on every device, uses as much memory as it can for speed without spilling, and when it must spill, spills intelligently and turns on tricks to win the speed back.

| Date | Lamplight | What changed | Result on the home PC |
|---|---|---|---|
| 13 Dec | 0324 | GUPPI on by default | Planned a 220K chat beside the expert cache, spilled about 10 GB and crashed at the first reply |
| 13 Dec | 0328, first try | Counts the head and its chat; chat stops at 64K when experts go to RAM, the cache takes the rest; a load that comes out over the card is planned again | Fitted (14.3 GB used, no spill), then crashed at the first reply on every row, plain too |
| 13 to 15 Dec | 0328, fixed | A refused upload from part-locked RAM takes a plain bounce copy; the whole brain stays on the card whenever 32K of chat fits | No crash. 64K chat, 7.7 GB expert cache, 123 to 150 tokens a second first pass and 140 to 168 warm; a 48K read at 2,512, writing after it 87 to 109 |
| 17 Dec | release 51 | The above, shipped; Bob pins it | CUDA writes 73 to 87 after a 48K read; Vulkan only 7 to 13 |
| 18 Dec | 0335, 0339 | Vulkan parity; a pinned upload ring for experts read from RAM | Vulkan read 643 to 1,143, writes 55.6 to 81.1 (CUDA 2,490 read, 81.4 to 85.1 writes) |

The Vulkan cause was simple once found: it had no pinned upload, so each expert copied from RAM waited for the card. The Dec 13 run of 0328 was first reported as passing because the test script always exited 0; since 14 December the home-PC test scripts exit 1 when any row fails.

**Chat memory steps down before anything else is cut (17 December).** Lightsmith found the dense 27B going 628 to 712 MiB over the card at q8_0 chat memory. MouseWurX had ruled on 6 December that 4-bit chat memory is Turbo-only. On 17 December he lifted that rule for this case ("Change it"), because a q4_0 chat memory had found every planted needle at 128K and 256K (section 5.3.3): GUPPI now steps chat memory from q8_0 to q4_0 by default whenever a load would spill, before it shortens the chat, moves experts or cuts layers.

**Placing experts around hand-set overrides (18 December).** A larger file, the abliterated UD-Q4_K_XL (24.7 GB), cannot sit whole on the card. `--fit` had given up whenever any placement was set by hand, so the file planned about 24 GB for a 16 GB card. Lamplight 0338 to 0342 made GUPPI fit around hand-set placements, keep whole layers of experts on the card from the last layer down when RAM cannot hold the rest, and turn MTP off when under half the expert bytes sit on the card. Same prompt (2,233 words in, 200 out), two slots:

| Setting | Chat per slot | Prompt | Writing |
|---|---|---|---|
| Hand-set `--n-cpu-moe 22`, MTP off (the bar) | 45,056 | 57.8 | 54.7 |
| 0340: every expert to RAM, MTP on | 65,536 | 40.2 | 29.5 |
| 0341: 6 expert layers kept on the card, MTP on | 65,536 | 32.4 | 39.9 |
| 0341: 7 layers kept, MTP off | 65,536 | 47.2 | 55.4 |
| **0342: 6 layers kept, MTP off by itself (42% of experts on the card)** | **65,536** | **45.2** | **50.7** |
| 0342 on the GSQ IQ3_XXS: 26 layers kept, MTP stays on (78%) | 65,536 | 1,246.7 | 83.3 |

![Figure 5.8: prompt and writing speed of GUPPI's expert placements against the hand-set one, Qwen 4 35B UD-Q4_K_XL on the home PC](figures/guppi-expert-placement.svg)

*Figure 5.8. The first five rows of the table above. The hand-set bar is from the 0342 run (prompt 57.8); in the 0340 and 0341 runs it read 54.2. MTP on with most experts in RAM was the slowest choice.*

GUPPI's own placement now reaches 93% of the hand-set writing speed and 78% of its prompt speed, with 45% more chat a slot and 1.7 GB less of the card; the hand-set setting stays the fallback for this file while the prompt gap is open. On the main brain the same build keeps MTP on and writes at 83 tokens a second where a hand-set `--cpu-moe` wrote at 40.

### 5.12.5 How much one reply can hold (19 December)

With GUPPI's 64K chat on the main brain (release 51 code, nothing hand-set), Lamplight measured how big a tool result and a reply can be. A 32K-word tool result was handled well: all 10 facts planted in it came back at 16K and 32K, read at 1,266 words a second, first word after 25.7 s, writing at 145. Replies ran to 16K words without stopping early, written at 143 to 170 tokens a second, with at most 6% repeated text in any quarter. At 2K, 8K and 64K tool results the brain wrote tokens but no answer, most likely calling the tool again instead of answering; that is model behaviour, now with the Models project. The advice that follows: tool results of 32K or less, the whole chat under GUPPI's 64K, replies of 16K or less.

### 5.12.6 A 95B brain from the drive on the home PC (20 to 21 December)

NemoChonk-Nano 95B (Mistral 5 Nano, MXFP4) ran on the home PC's 16 GB card and 32 GB of RAM, with most experts left on the drive (run 1k, Lamplight patch 0382, greedy, 256 tokens a prompt). Plain CUDA with GUPPI's defaults wrote 9.2 to 9.9 tokens a second and read 66. MTP at two guesses was slower (7.5 to 8.7) and changed the words, so plain is the setting. Writing is held back by drive reads at about 0.9 GB/s. The old memory-map setting stopped at the 700 MB free-RAM guard, as designed; route-ahead fell under the same guard and was fixed (patch 0384 keeps 8 GB free after the load); the Vulkan rows failed and are being rerun after patch 0383.

**What it adds up to.** On a 16 GB card the size of the file decides more than any trick: a 15.5 GB brain that sits whole on the card writes 120 to 168 tokens a second with MTP, and the same brain family at 24.7 GB writes about 50 with experts in RAM. Guessing ahead pays only when most experts are on the card, so GUPPI now switches it by the share of expert bytes it could place there.

<a id="speed-table"></a>

## 5.13 Speed results in one table (updated 20 December)

This is every main speed result on the home PC in one place, oldest first, with what it decided. The full runs, with their sources and limits, are in the sections named in the last column. "Same words" compares the words written against plain settings at the same step; "n/a" means the row changes nothing the words depend on, or was not checked.

| Date | Build | What was tested | Result | Same words | What it decided | Section |
|---|---|---|---|---|---|---|
| 4 to 18 Nov | LL8 to LL15 | Bob's settings against stock llama.cpp defaults, 300-token job | Done 2.4 to 2.9 times sooner; writing 1.3 times faster on a short prompt, 1.2 times at 32K, level at 128K, 12% slower at 256K | n/a | Keep Bob's settings; most of the gain is settings any llama.cpp user can pass | 5.3.1 |
| 4 to 18 Nov | LL8 to LL15 | Reading step | Only `-ub` drives reading speed; at 256K step 8192 leaves 30 of 41 layers on the card and writing collapses | n/a | Don't go past about 6144 at 256K | 5.3.1, Fig. 4.1 |
| 17 Nov | LL11, LL12 | The fNRI trace, and engine features switched off | Trace 2% or less after its fix; features off cost nothing measurable | yes | Instruments stay in | 3.4.3 |
| 18 Nov | LL15 | Fit margin on the card | 512 MB is the floor; at 256 MB a real spill starts | n/a | `--fit-target 512` | 5.3.2 |
| 18 Nov | LL15 | Perplexity of the speed settings | Changes only in the last digits; q4_0 chat memory a borderline pass on mean KLD | yes (screens) | Speed settings may be used; q8_0 where memory allows | 5.3.3, Fig. 4.2 |
| 18 Nov | LL15 to LL17 | The 128K and 256K "spill" | It is the attention mask in pinned RAM, matched to the MiB in every load | yes | Earlier speeds stand | 5.3.4 |
| 18 Nov | LL15 | Context cache in RAM | Writing 73% to 76% slower | n/a | Out | 5.3.1 |
| 18 Nov | LL15 | A busy desktop | Writing 10% to 18% slower, in 8 paired loads | n/a | Test on a quiet desktop, and say so | 5.3.1 |
| 19 to 20 Nov | LL21 to LL22 | 3-bit chat memory (q3_0) | Passes perplexity and the needle; 2.9% slower than q4_0 at 128K; saves 22% of chat memory at 256K | no (small drift) | Allowed for long chats | 5.4.1 |
| 19 to 20 Nov | LL21 to LL22 | Mixed 3/4/8-bit chat memory (0039) | Failed on speed | no | Out | 5.4.1 |
| 19 to 20 Nov | LL21 to LL22 | Look-ahead (0041) | About 5% faster on 128K long prompts, 4% to 8% slower on 32K start chats | yes (6 of 6) | Opt-in for long contexts | 5.4.1 |
| 19 to 20 Nov | LL21 to LL22 | Stand-ins (0043) | 16% to 23% faster on start chats and code edits | no | Turbo only; real-jobs check not run | 5.4.1 |
| 19 to 20 Nov | LL21 to LL22 | Doorbell (0042) | Flat or worse against share 1 | n/a | Off; to be retried with 0055 | 5.4.1 |
| 20 Nov | LL26 | 64K job: Bob's settings against stock defaults | 37.4 s (step 4096) against 70.2 s; first word 10.1 s against 36.8 s | n/a | Step 4096 throughout is the reference for Gate 1 | 5.4.1, Fig. 4.3 |
| 21 Nov | Avalon test build | Avalon's own Windows build | Crashed or hung at its own steps; 20 against 44 tokens a second with fusion off | no (until fusion off) | Rebuild its ideas inside Lamplight | 5.4.2 |
| 22 Nov | LL29 | Gate 1, borrowed reading, 64K job | Job 42.1 against 44.5 s; writing 3.8% slower at 32K and 18% at 128K; step stuck at 4096 | no (word 109) | Fail; keep LL28's settings | 5.4.3 |
| 22 Nov | LL29, LL31 | `-b 16384` against `-b 4096`, no borrow | 128K writing 44.9 and 47.1 against 56.4; a different answer whose experts hit the cache less | no | Compare writing only between runs with the same text | 5.4.3 |
| 22 Nov | LL31 | Lending from every bank | Wrote "3333…" on every borrow run | no | Void; fixed in LL32 | 5.4.3 |
| 22 Nov | LL29 | Flash-Next 125B Q4, 32K, borrow against none | Job 2,090 against 2,697 s; reading 36.1 against 22.0; writing 1.75 against 1.3 | no (word 7) | Borrow helps reading; the word change is unexplained | 5.4.3 |
| 22 Nov | LL30 | Flash-Next drive tier | The PC locked up at 76 MB free RAM | n/a | Flash-Next stopped on the home PC; 512 MiB RAM floor built (unproven) | 5.4.3 |
| 22 Nov | LL21 to LL28 | Processor share, patch 0040 on and off | Code prompt 23 to 24 t/s on, 82 to 88 off (LL21: 86.7) | off: yes; on: no | 0040 is the whole slowdown; fast rewrite 0055 (home-PC run to come) | 5.4.3, Fig. 4.5 |
| 22 Nov | LL32 | Borrowing word check, 32K and 128K | Borrow on matches borrow off | yes | The garbage is fixed; Gate 1 rerun under way | 5.4.3 |
| 22 Nov | LL33 | Word check against LL28 | Same words, word for word | yes | Passes; rewarm off on borrow rows until LL36 | 5.4.3 |
| 23 Nov | LL43 | GUPPI release gate, 32K job | 58.4 s, then 52 to 54 s, against plain 36.2 to 36.5 s (a 15 s switch inside the job); third try 36.3 against 37.0 s with no switch | yes | GO on the third try; MTP ships off (247 MB spill) | 5.4.4 |
| 23 Nov | Linux rental | Registering expert RAM with the card (0109) | Writing 50.6 to 54.3 t/s (7%), reading 1% to 2% faster | yes | On by default on Linux (PR #329); Windows run to come | 5.4.4 |
| 23 Nov | RTX 5090 rental | FP4 experts (MXFP4_MOE) on Qwen 35B | Read about 4% faster, write the same; KLD 0.063 against 0.011; 33/36 Office, 1 inbox harm | yes (fixed) | Fails the gate; dropped (PR #322 closed) | 5.4.4 |
| 23 Nov | Test build 102 | Legion Go Vulkan picks (0102, 0103) | Reading about 6% faster when split | yes | Passes the Go's word check | 5.4.4 |
| 23 Nov | LL90 | Inkling 2 Mini, laptop and Legion Go | Laptop Q2 11.9 write / 29 read t/s; Go Q2 on the processor 10.6 / 15.8 | n/a | Runs on both; home-PC runs queued | 5.4.5 |
| 23 Nov | LL44 | GUPPI switching, 35B with copy cache (0087) | 45.9 against 46.2 s; long read 3,366 against 2,194 t/s; switch 0.7 s | yes | GO | 5.5.1 |
| 23 Nov | LL44 | GUPPI switching, dense Qwen3-4B | 42.0 against 32.9 s (saving the chat costs 1 to 5 s a switch); with the one-try rule 33.3 against 32.7 to 32.9 s | yes | NO-GO, then GO with the one-try rule | 5.5.1 |
| 23 Nov | LL44 | GUPPI through Bob's own code path, 16K read | 35B 34.6 against pick's 33.3 s; Qwen3-4B 9.4 against 7.4 s; words differ | yes (seeded) | NO-GO for default-on; Bob's defaults missed the copy cache; rerun to come | 5.5.1 |
| 23 Nov | LL44 | GUPPI on the 6 GB laptop | 25.2 against 27.3 s; peak 5,607 of 5,632 MiB; no spill | n/a | PASS after the spill fix | 5.5.1 |
| 23 Nov | 1.5.251 engine | Legion Go, `--load-mode mmap` (PR #315) | Shared graphics memory 3.49 to 1.22 GB; gemma4-e2b 17.5 to 28.7 t/s; 42 to 46 fully on graphics | yes | Default for built-in graphics | 5.4.5 |
| 25 Nov | LL45 and stock b12359 | Reusing chat memory, laptop, 20K chat | Follow-up 0.4 s (LL45) and 1.1 s (stock); Bob with its cache off 14.7 s | n/a | Bob's prompt start changed between messages; fix PR #356 (off), cache on by default PR #355 | 5.6.1 |
| 26 to 27 Nov | Lamplight (113 patches), RTX 4090 held to 16 GB, Qwen3.6 35B | Turbo matrix, Office jobs only (rescue run) | Of 14: lossless 13, all Turbo on 11 (2 tool faults), keep guesses 13, experts 4 12, smallest chat memory 14 | n/a | No Turbo row passes the absolute gate; the other job families and the speed stage still to be added | – |
| 28 to 29 Nov | Rented 4090 held to 16 GB | Dense Qwen3.6 27B, whole on card against `--fit` | Whole 85 to 141 t/s with MTP3 + copy; `--fit` 25 to 55; jobs of 65: IQ3_XXS 42, Q3_K_M 48 | n/a | GUPPI "whole on the card" (PR #416); home PC unproven | 5.9 |
| 2 Dec | Lamplight installed, FLYX 0.2.3 | Lamplight against FLYX, 27B IQ3_XXS | Plain 58.8 against 69.6; MTP 127 / 93 / 110 against 218 / 150 / 174 | n/a | Port FLYX's ideas in six lanes | 5.10 |
| 3 Dec | Lamplight lanes 1 and 2 | Sign draft head + FLYX row kernels | 165.2 / 93.4 / 142.6 against FLYX 226 / 143 / 174 | KLD ~0, words drift | Sign head default with MTP; gap is the draft loop's syncs | 5.10 |
| 3 Dec | Lamplight lane 3 | Vulkan exact rounds on the 5070 Ti | MTP explain 47.4 to 60.2, summary 47.0 to 70.1 | yes | Merged, off | 5.10 |
| 4 Dec | Lamplight | Qwen 4 35B against Qwen3.6 35B, 32K tricks | 1,320 / 76.8 against 1,603 / 97.7 read / write | n/a | Qwen 4 about a fifth slower; more experts in RAM | 5.11 |
| 4 Dec | Lamplight | Qwen 4 35B, copy cache 8,000 MiB, MTP off | About 90 to 100 t/s writing at 64K; MTP 1 level, 3 and 7 slower | n/a | Bob's Qwen 4 settings | 5.11 |
| 6 to 7 Dec | Lamplight (PR 52 keys), FLYX | Qwen 4 35B and dense 27B at 64K, reading step 2048 | Qwen 4: read 2,394 against 1,920, write about 98 against 82; 27B: write level, read 1,690 against 1,925 | n/a | Lamplight passes FLYX on Qwen 4; sampling on the card on by default | 5.12.1 |
| 8 Dec | Lamplight, RTX 5090 | Qwen's new MTP head against the old one, whole card | New head at draft 3: 196 / 147 / 167 against plain 86 / 119 / 118 | no (repeatable) | Qwen 4 MTP on by default at draft 3 | 5.12.2 |
| 13 Dec | 0324, GUPPI off | Uncensored IQ4_XS, experts in RAM, new head beside it | MTP 7% to 10% slower than plain (25.3) at 80% to 90% kept | no | Guessing ahead loses with experts in RAM | 5.12.3 |
| 13 Dec | 0324, GUPPI off | GSQ-RCO IQ3_XXS whole on the card, 32K | Plain 127, MTP draft 2 140; at 64K MTP overflowed (27 to 32) | no | GUPPI must count the head | 5.12.3 |
| 15 Dec | 0328 (fixed) | GUPPI on, GSQ-RCO IQ3_XXS with MTP | 64K chat, no spill; 140 to 168 warm; 48K read 2,512, writing after 87 to 109 | no | Release 51; Bob pins it | 5.12.4 |
| 18 Dec | 0339 | Vulkan pinned upload ring | After a 48K read: Vulkan writes 55.6 to 81.1 (from 7 to 13), CUDA 81.4 to 85.1 | yes | On by default on Vulkan | 5.12.4 |
| 18 Dec | 0340 to 0342 | GUPPI places experts around hand-set overrides, UD-Q4_K_XL | 50.7 against the hand-set bar's 54.7, with 45% more chat | n/a | Merged; hand-set stays the fallback for this file | 5.12.4 |
| 19 Dec | release 51 code | Tool-result and reply size, main brain | 32K tool results: 10 of 10 facts, 145 t/s; 16K replies at 143 to 170 | n/a | Keep tool results at 32K or less | 5.12.5 |

**What it adds up to.** On this PC the settings matter more than the engine: the reading step, flash attention, the fit margin and the chat-memory type give most of the gain over stock defaults. The engine's own tricks so far give a few percent each, and the biggest single find of 22 November was a slowdown the engine had caused (patch 0040). Borrowing, the Avalon idea, has not yet passed Gate 1. Flash-Next runs on the home PC only slowly, and only reading gains from borrowing so far.

## 5.14 Threats to validity and limits

- **One home PC.** Most settings were tuned on one 16 GB card, one processor and one driver. Other machines may pick differently, which is why GUPPI now measures each PC (section 5.5.2).
- **Rented cards are not the home PC.** Rows from rented cards show what a setting can do. Only home-PC rows count for Bob's defaults.
- **Single runs.** Many rows rest on one to three runs, and they say so. Heat matters: speed tests log temperature and clocks and cool down first (section 4.3.3.1).
- **Word checks.** Before 23 November, word-for-word checks made through Bob's own chat path did not run at temperature 0 (section 5.5.1), so only the engine-side checks from before then count.
- **Microbenchmarks.** The trellis timings in section 5.8 are per layer, not whole jobs.
- **One profile run.** The FLYX gap split in section 5.10 rests on one Nsight run per engine and mode; busy and idle shares are safer than per-kernel sums.
- **Rented 16 GB.** The dense 27B results in section 5.9 come from a 24 GB card with 8 GB held back, not the home PC.
- **Different files across section 5.12.** The rows there use three Qwen 4 files (uncensored IQ4_XS, GSQ-RCO IQ3_XXS, abliterated UD-Q4_K_XL) and several engine builds; compare rows only within one table. The new-head table is from a rented RTX 5090, not the home PC. MTP rows are repeatable but do not write the same words as plain decoding.

## 5.15 Summary

- **Settings matter more than the engine.** The reading step, flash attention, the fit margin and the chat-memory type give most of the gain over stock defaults, and any llama.cpp user can pass them (section 5.3).
- **The engine's own tricks give a few percent each** on the home PC, and some only pay on bigger cards (section 5.4).
- **Fitting beats guessing.** GUPPI pays where the brain stays loaded and the chat is cheap to save, and small brains try once and stay (section 5.5).
- **Keep the prompt start stable.** Bob's changing prompt start threw away most of the chat memory; the fix keeps 97% to 99.8% of it (section 5.6).
- **Guessing ahead pays only with the right thread count:** DSpark is about 1.5 times plain on a whole card and 1.22 times inside 16 GB, with 8 threads (section 5.7).
- **A dense brain must be whole on the card.** The 27B ran 85 to 141 tokens a second whole and 25 to 55 when `--fit` left layers in RAM (section 5.9).
- **The loop matters more than the kernels.** FLYX's lead over Lamplight is mostly host syncs in the guess-and-check loop and kernel count, not faster maths; porting kernels and the sign head took MTP from 127 / 93 / 110 to 165 / 93 / 143 against FLYX's 226 / 143 / 174 (section 5.10).
- **Qwen 4 35B wants the copy cache, not guessing ahead,** on a 16 GB card: about 90 to 100 tokens a second writing at 64K with 8,000 MiB of experts cached and MTP off (section 5.11).
- **A brain that fits whole beats a better one that spills.** At 15.5 GB, GSQ-RCO's Qwen 4 IQ3_XXS writes 140 to 168 tokens a second with MTP on the 16 GB card; Lamplight now passes FLYX on Qwen 4, and GUPPI counts the MTP head, steps chat memory to 4 bits before cutting anything, keeps whole expert layers on the card when RAM is short, and turns MTP off when under half the experts are on the card (section 5.12).
- **Every feature must work on every back end.** Vulkan now carries Lamplight's own types; trellis is fast on CUDA and still slow on Vulkan for short replies (section 5.8).


## References

The engine and its sources are listed in the references of chapter 3, and the works on serving settings in those of chapter 4.

- llama.cpp. https://github.com/ggml-org/llama.cpp

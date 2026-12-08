# Word-pair table: see where quality goes, then make it smaller

Spec from the Models project for a Lab measurement on Qwen 4 35B-A3B (and Qwen3.8 Flash-Next, the same qwen4exp
design). Nothing here is measured on the real table's drift yet; all of it is unproven in our lab, as we have yet to
test.

## Why

The word-pair (n-gram) table, GGUF tensor `per_layer_token_embd`, is the biggest single part of Qwen 4 35B: 20.5B of
its 56.8B weights (36%, from the official safetensors headers), 128 wide. Stored as IQ4_NL it is 11.52 GB, more than
half of a 2-bit file. It is read from the drive a few rows a word (Lamplight 0030), so it costs drive space and RAM,
not card memory. Rows are picked by hashing the last few tokens, so some rows are read all the time and many never.

## What we already know (Dec 7, npc, scripts)

| Table type | Size | Weight error vs Q8_0 | Rows match | Notes |
|---|---|---|---|---|
| IQ4_NL (shipped) | 11.52 GB | 7.6% | 0.997 | 200,000 real rows |
| Q2_0, stock rounding | 5.76 GB | 72% | 0.78 | 200,000 real rows; stock rounding zeroes 80% of values |
| Q2_0, best-fit scale | 5.76 GB | 41% | | made-up data only |
| Q3_0, best-fit scale | 8.96 GB | 20% | | made-up data only; Lamplight reads Q3_0 tables |
| Trellis 2 / 3 bits | | 27% / 14% | | made-up data only; Lamplight can't read a trellis table yet |

Weight error is not drift. No KLD has been run on any of these.

## The dial (Lamplight A11, PR 83, patch 0305)

`LLAMA_TABLE_KEEP=<file>` (or `--table-keep FILE`): rows on the list read as before, all others read as zeros.
Lists: text ids and ranges, `.u32` (little-endian ids) or `.bits`. `LLAMA_TABLE_KEEP_TILE=16` works in 16-row tiles.
`LLAMA_TABLE_KEEP_TOP=P` keeps the first P% of an ordered list. The log says "keeps K of N rows" at load and
"D of L lookups read a dropped row" at exit. With every row kept the words are the same as with no key.

## Step 1: count which rows are read

- Text: Bob's tuning jobs (mail, office, repo, web; the brain's own runs) plus wikitext-2 train. Never the 65
  held-out jobs ([heldout-jobs-pack.md](heldout-jobs-pack.md)).
- Counting: by the engine itself (Lamplight A11b, PR 83): `LLAMA_TABLE_COUNT=<out.u32>` writes one little-endian
  uint32 read count per row at a clean exit, with the engine's own n-gram hash, before any mask (about 640 MB of RAM
  on the 35B). Run the counting text through llama-perplexity with it set; no ported hash.
- Output: `table-rank.u32`, row ids busiest first, ties by lower id, never-read rows left out; `table-rank.tsv`
  (row id, reads) beside it. The same file is the hot-row list for A13.
- Report: share of reads in the busiest 1%, 10% and 50% of rows; share of rows never read.

## Step 2: the sweep (where quality goes)

One file, no rebuilds. For each keep level 100, 50, 20, 5 and 0% (`LLAMA_TABLE_KEEP_TOP`, by `table-rank.u32`):

- Drift against the same file with no key: quick drift first ([kld.md](kld.md), quick text of 4 chunks),
  the full 32 chunks only for the levels that look usable.
- Two texts: wikitext-2 test, and Bob tool-work text from tuning jobs not used for counting.
- Per tier: drift split by the rows the drift's tokens read (busy = top 10% of reads, rare = the rest that were read,
  never = not in the counts). This shows where the loss comes from.
- "D of L lookups read a dropped row" for each level.
- The 0% row is the floor: the model with no table at all.

Then the held-out jobs ([quality-bar.md](quality-bar.md)) only for the smallest level that passes the drift bar.

## Run 1 results (8 Dec 2026, one A40, 61 min, under the $4.75 cap)

Qwen4-35B-A3B UD-Q4_K_XL, Lamplight PR 83 at 340700fc. Counting text: wikitext-2 train plus 167 lesson chats.

- Rows: 160,003,584. Read at least once: 17,142,027 (10.71%). The busiest 1% of the table holds 54.7% of reads.
- Drift (mean KLD against the full table, 32 x 2048; wiki test / lessons drift half):

  | Kept | Share of table | Wiki | Lessons | Same top word (wiki) |
  |---|---|---|---|---|
  | every read row | 10.71% | 0.553 | 0.737 | 71.9% |
  | busiest 8.0M rows | 5.00% | 0.738 | 0.994 | 67.3% |
  | none | 0% | 1.687 | 1.803 | 50.3% |

- The 50 and 20 rows matched "read" exactly. That was a kit bug, not the engine: `LLAMA_TABLE_KEEP_TOP=P` is a percent of the
  whole table, capped at the list, so 100, 50 and 20 all kept the full list. Only 5 cut anything (to 47% of the read rows).
  Fixed: one list file per level (`rank-<P>.u32`), no `_TOP`.
- What it shows: dropping the rows a 10 MB counting text never read already costs a third of the "none" drift on wiki,
  and lessons are worse. New text reads many rows the counting text did not. Cutting rows by count does not hold up at
  this counting size. Changing the table's bits (Q3_0, trellis; Step 3) is the better bet than dropping rows.
- Hot rows: 0 MiB 98.6 t/s writing, 2,634 t/s prompt; 1024 MiB 88.4 / 679 (slower); 4096 MiB crashed in the table window
  ("could not take 4 KiB"). Sent to Lamplight on the handoffs board. On a 503 GB RAM box the system's own cache already
  holds the table, so hot rows can only help on a small-RAM machine; unproven in our lab, as we have yet to test.
- The engine's "keeps" and "lookups read a dropped row" lines did not show in the logs. The kit now counts each drift
  text's own row reads in the reference run and works out kept rows and dropped lookups itself (`lookups.py`).

## Step 3: bits by row use (Lamplight A12, after step 2)

From step 2: busy rows 3 to 4 bits, rare rows 1 to 2, never-read rows 0, under a byte budget (Q3_0's 8.96 GB and
Q2_0's 5.76 GB as the first two). Rounding: best-fit scale per block (a lookup table has no inputs, so GPTQ-style
error spreading gains nothing); trellis only once Lamplight reads a trellis table.

Step 3a (8 Dec, after run 1): every row at one smaller type first, since run 1 showed rows can't be dropped. Kit
`app/model-lab/forge/pod/table-bits/`: the shipped UD-Q4_K_XL with only the table rewritten by Lamplight's own
llama-quantize (every other tensor copied through a per-tensor type list). Arms: copy (pipeline check, drift must be near
zero), Q3_0 (8.96 GB), Q2_KV (6.40 GB, best of four scales), Q2_0 (5.76 GB, stock rounding). Drift on the same two texts as
run 1, plus llama-bench. One 48 GB card with 128 GB+ RAM, about 1 hour, cap $3.

Results (8 Dec, L40S, 24 min, about $0.50, Lamplight c80fd76e). Drift against the shipped file; the copy arm drifted
exactly 0, and llama-quantize's log shows only the table was converted.

| Table | File | Saved | Wiki KLD mean / median | Same top (wiki) | Lessons KLD mean / median | Same top (lessons) |
|---|---|---|---|---|---|---|
| IQ4_NL (shipped) | 36.24 GB | - | 0 | 100% | 0 | 100% |
| Q3_0 | 33.68 GB | 2.6 GB | 0.030 / 0.010 | 93.2% | 0.036 / 0.008 | 92.6% |
| Q2_KV | 31.12 GB | 5.1 GB | 0.054 / 0.016 | 91.5% | 0.064 / 0.012 | 90.7% |
| Q2_0 | 30.48 GB | 5.8 GB | 0.108 / 0.030 | 88.2% | 0.129 / 0.023 | 87.7% |

Speed did not change (about 121-123 t/s writing, 4.7-4.9k t/s prompt). Q2_KV is the best trade: its second 2.5 GB
costs less drift per GB than Q3_0's first 2.6 GB, while Q2_0's last 0.64 GB doubles the drift. The difference is the
scale: Q2_KV tries four scales per block, Q2_0 takes the largest value. Every arm was rewritten from IQ4_NL values, so a
table written from Q8_0 or BF16 should do better; unproven in our lab, as we have yet to test. Next: Q2_KV from the Q8_0
source, then rows by use (A12) only if it still pays.

Hot rows (handoff 7 retest, same run): 0 MiB 121 t/s writing / 4,838 prompt; 1024 MiB 108 / 2,407; 4096 MiB 107 / 2,320.
No crash now, but on this 175 GB RAM pod the hot window is slower than leaving it to the system's cache.

## Step 4: hot rows in RAM (Lamplight A13, PR 83, patch 0306)

Speed only, same words: `LLAMA_TABLE_HOT=table-rank.u32` with `LLAMA_TABLE_HOT_MIB=1024` and `4096` (or
`LLAMA_TABLE_HOT_TOP=P`), against the table read wholly on demand. First-word time and writing speed. On the sweep's
rental this is cheap to add; the number that matters is on a 16 GB card with 32 GB RAM, which a rental only
approximates.

## Where it runs

Kit: `app/model-lab/forge/pod/word-table/` (word-table-pod.sh; `PRELAUNCH=1` checks it, `test-dry.sh` runs it with fake
tools). It pins Lamplight PR 83, the UD-Q4_K_XL files, wikitext-2 and the clean lessons by sha256.


Not the owner's home PC for long runs (owner, Dec 7). On a rented card through the Lab or the Forge, with
kit-common's safety (dollar cap only, live pack, stall watchdog). Estimate: one L40S, about 2.5 hours, about $3, cap $5
(unproven: the 35B with the table on the processor at this card size has not been timed).

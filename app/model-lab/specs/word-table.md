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

## Step 3: bits by row use (Lamplight A12, after step 2)

From step 2: busy rows 3 to 4 bits, rare rows 1 to 2, never-read rows 0, under a byte budget (Q3_0's 8.96 GB and
Q2_0's 5.76 GB as the first two). Rounding: best-fit scale per block (a lookup table has no inputs, so GPTQ-style
error spreading gains nothing); trellis only once Lamplight reads a trellis table.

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

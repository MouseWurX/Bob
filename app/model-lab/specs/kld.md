# KLD and "same top word" in the Lab: spec

For the Lab screens in Lightsmith (gap 3 in [tutorials/gaps.md](../tutorials/gaps.md)). Written 7 December 2026 by the
Models project. This says what to measure, how Lamplight measures it, and which numbers a correct screen should show
on a model we have already measured. No Lab code here.

## What the screen shows

On every ladder rung and every made model (quantized, cut, merged or healed), beside Surprise (perplexity):

| Field | From the `llama-perplexity` log | Shown as |
|---|---|---|
| Drift (KLD) | `Mean    KLD: 0.034322 ± 0.001332` | `0.034 ± 0.001` |
| Median drift | `Median  KLD: ...` | smaller, under drift |
| Same top word | `Same top p: 91.538 ± 0.110 %` | `91.5%` |
| Surprise vs reference | `Mean PPL(Q)/PPL(base)  : 1.014562 ± ...` | `1.015x` (keep the plain Surprise too) |
| Against | the reference file's type | `vs BF16` or `vs Q8_0`, always shown |

- KLD: how far the model's next-word odds moved from the reference, averaged over every scored word. 0 is identical;
  lower is better. Same top word: how often the model's first choice is the reference's first choice; higher is better.
- Headline is the **mean** KLD, because every table we have uses it. The median is shown too because our WickTrim
  headline (0.172) is a median (see "Numbers to check against").
- Status words, if the screen wants one (dot plus word, no emoji). Taken from the stock ladder below; the owner can move
  the lines: **close** under 0.05 (Q4_K_M and up), **some drift** 0.05 to 0.2 (3-bit), **far** over 0.2 (2-bit and below).

## The reference

1. If the Lab has the model's BF16 (or F16/F32) GGUF, use it: label `vs BF16`.
2. Otherwise use its Q8_0: label `vs Q8_0`. Q8_0 is very close to BF16 (0.003 on the 4B below), so the numbers are
   comparable, but the label must say which.
3. Nothing at Q8_0 or above: show "no reference" in place of the numbers. Never measure against a smaller quant.
4. The reference must be the made model's own parent (same lineage) with the same word list. `llama-perplexity` stops
   with an error if the vocabularies differ; show that as "word list differs from the reference", not as a crash.
   An expert cut keeps the word list, so cut models are measured against the uncut parent.

## The text and settings (fixed, no options)

- Text: wikitext-2 raw, test split, `wiki.test.raw`, from `wikitext-2-raw-v1.zip` in the Hugging Face dataset
  `ggml-org/ci` (the same file our rental kits use). Licence CC BY-SA 3.0: download it once into the Lab's data
  folder, don't ship it in the app. If it can't be downloaded, say so and skip KLD; don't swap in another text,
  because the numbers would no longer match anything.
- `-c 2048 --chunks 32`: 32 chunks of 2,048 words, the same as the WickTrim and stock runs below, so the screen can be
  checked against them. Only the second half of each chunk is scored (32 x 1,023 = 32,736 words).

## How Lamplight makes it (two runs of `llama-perplexity`)

Both runs go through the Lab's existing tool runner, card first, then the processor when the card run fails, exactly
as Surprise does today (`brain/src/lab_ladder.rs`, `perplexity()`).

1. Once per reference (saves the reference's odds):

       llama-perplexity -m REF.gguf -f wiki.test.raw -c 2048 --chunks 32 --kl-divergence-base REF.kld

   A MoE reference bigger than the card: add `--n-cpu-moe 999` (experts in system memory, the rest on the card).
   Write to `REF.kld.part` and rename when the run ends well, so a stopped run never leaves a broken file.
2. For each made model (the text is inside `REF.kld`, so no `-f`):

       llama-perplexity -m MADE.gguf -c 2048 --chunks 32 --kl-divergence-base REF.kld --kl-divergence

   Read the five lines in the table above. If the log has no `Mean    KLD:` line, run it once more: in our kits 3 of 7
   runs on a tiny brain ended before the closing statistics were written (26 Nov, processor only).

The `.kld` file is big: `32 x 1,023 x (words in the vocabulary + 4) x 2` bytes. Qwen3.5 and Qwen 4 (248,320 words):
about 16.3 GB. Qwen3 (151,936): about 9.9 GB. The size depends on the word list, not on the model's size. So:

- Check free disk before run 1 and say how much it needs.
- Keep one `.kld` per reference, keyed by the reference file's sha256 plus `c=2048 chunks=32`, and reuse it for every
  model made from it. Delete it when its reference is deleted, and show it in the Lab's disk use.
- The ladder already measures every rung; after this, one reference run plus one short run per rung.

## Numbers to check against

Qwen3.5 4B Heretic (`tvall43/Qwen3.5-4B-heretic`, revision `7b57a557`), against BF16, wikitext-2 test, `-c 2048
--chunks 32`, Lamplight on an L40S, 2 to 3 December 2026 (WickTrim small test, round 1). Stock files used an
importance matrix. A correct screen on the same files and settings should show these to about the given ± (expected,
unproven in our lab across machines, as we have yet to test).

| File | Mean KLD | ± | Same top word | Surprise vs BF16 |
|---|---|---|---|---|
| Q8_0 | 0.0030 | 0.0006 | 98.4% | 1.002x |
| Q6_K | 0.0057 | 0.0005 | 97.2% | 1.009x |
| Q5_K_M | 0.0180 | 0.0010 | 93.8% | 1.023x |
| Q4_K_M | 0.0343 | 0.0013 | 91.5% | 1.015x |
| IQ4_XS | 0.0424 | 0.0014 | 90.5% | 1.043x |
| Q3_K_M | 0.0888 | 0.0020 | 87.1% | 1.043x |
| IQ3_XXS | 0.152 | 0.002 | 82.8% | 1.091x |
| Q2_K | 0.251 | 0.003 | 78.3% | 1.177x |
| IQ2_M | 0.265 | 0.003 | 77.6% | 1.170x |
| IQ2_XXS | 0.563 | 0.005 | 68.6% | 1.592x |
| IQ1_M | 1.066 | 0.007 | 57.8% | 2.533x |

WickTrim on the same brain and the same text, same bytes as IQ2_XXS (1.536 GB):

| File | Mean KLD | Median KLD | Same top word |
|---|---|---|---|
| Stock IQ2_XXS | 0.561 | 0.348 | 68.5% |
| WICK-2 | 0.336 | **0.172** | 75.6% |
| WICK-2 healed | 0.321 | 0.178 | 76.0% |

So "WICK-2 0.172 vs stock 0.348" is the **median**; the means are 0.336 vs 0.561. The owner's PC measured the same
pair at 0.34 vs 0.56 (means), which agrees. Sources: rental summary `wick-tree-stock__summary.txt` (Models project
files) and the paper draft `app/docs/papers/quantization-on-a-budget.md`, table 5 (Bob branch
`claude/project-thread-c57oul`). WickTrim files are not yet made in the Lab (gap 1), so only the stock rows can be
checked in the app today. The quickest check: a ladder on this 4B; its Q8_0, Q4_K_M and Q2_K rungs should land on the
rows above.

## Tests Lightsmith can write without hardware

- Parse a saved `llama-perplexity --kl-divergence` log (the closing block from `Mean PPL(Q)` to `Same top p`) into the
  five fields; a log without `Mean    KLD:` gives "run again", then "not measured".
- Reference pick: BF16 present, only Q8_0, only Q4_K_M (no reference), different word list.
- The `.kld` cache: same reference and settings reuse the file; a different sha256 makes a new one; a `.part` file is
  never used.
- A fake `llama-perplexity` (as `brain/tests/lab_run.rs` already fakes it) prints the block above; the rung and the
  made-model card show `0.034 ± 0.001`, `91.5%`, `vs BF16`.

Done means the owner has run a ladder in the app and the rungs match the table.

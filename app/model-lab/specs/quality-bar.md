# Spec: the quality bar for a smaller file (3% / 5%)

For Lightsmith (Lab gap 17). Written 7 December 2026. The rule is the owner's, as recorded in
[../AGENTS.md](../AGENTS.md) section 3, with the jobs check as the owner set it on 7 December; the worked numbers are
from a real ladder, named below.

## The rule

Compare each file with the **next bigger file on the same ladder** (same model, same text, same reference):

    step = Surprise(this file) / Surprise(the file one level up) - 1

| Step | Verdict | What the Lab does |
|---|---|---|
| 3% or less | **Pass** | Offer it. |
| over 3% to 5% | **Pass only after a jobs check** | Offer the jobs check. If it passes, offer the file as "a smaller option", never the default. |
| over 5% | **Fail** | Don't offer it. Show why. |

Surprise is perplexity. Both files must be measured on the same text with the same settings; a step between two
different texts means nothing.

**The jobs check: a loose guard against a catastrophic drop, nothing finer.** The owner, 7 December 2026: "It's a loose
rule. We just don't want to see catastrophic loss in quality", then "looser, on both counts, remember, its a loose
barrier", and "if it was 5 i might not be upset." Run the held-out pack ([heldout-jobs-pack.md](heldout-jobs-pack.md)), three rounds of 65, on the smaller
file and on the file one level up, the same way. The smaller file passes unless:

- its average is **more than 5 fewer a round** than the level up (more than 15 over the three rounds), or
- its repo set (coding and code fixing) is **more than 3 fewer a round** on average (of its 12).

5 a round is a little above the middle of the round-to-round swing seen on 30 November (0 to 9, 4 in the middle),
so only a drop well past ordinary wobble fails. Show both files' rounds and swings beside the verdict.

- **Quality of the answer, not the same words** (the owner, 7 December: "Different answers are OK as long as the
  quality of the answer doesn't drop."). Each set's scorer judges whether the job was done right, never whether the
  words match the bigger file. KLD and "same top word" are screens only and never fail a file.
- **Coding counts most** (the owner: "Coding and code fixing is where this matters most"). Hence the repo limit above;
  show the repo line first.

**A second rule on top** (also the owner's): brains under 35B stay at Q4. A Q3 file of a small brain can pass the
3% step and still not be offered. 35B and up may go lower, after the check.

## Worked numbers

Qwen3.5 4B (Heretic), every stock type made from the same BF16 file, perplexity against BF16 on wikitext-2 test
(32 × 2,048 tokens), rented L40S, 3 to 4 December 2026 (WickTrim tree run, `wick-tree-stock__summary.txt` in the Models
project files; kit in Bob draft PR #438). "vs BF16" is that file's perplexity divided by BF16's.

The Lab's usual ladder:

| File | Size | vs BF16 | Step from the level up | Verdict |
|---|---|---|---|---|
| Q8_0 | | 1.0015 | (the mark) | |
| Q6_K | | 1.0087 | 1.0087 / 1.0015 - 1 = **+0.72%** | Pass |
| Q5_K_M | 2.93 GB | 1.0229 | 1.0229 / 1.0087 - 1 = **+1.41%** | Pass |
| Q4_K_M | 2.58 GB | 1.0146 | 1.0146 / 1.0229 - 1 = **-0.82%** | Pass (lower than the level up: see note 1) |
| Q3_K_M | | 1.0431 | 1.0431 / 1.0146 - 1 = **+2.82%** | Pass on Surprise, but this brain is under 35B: stays at Q4 |
| Q2_K | 1.81 GB | 1.1775 | 1.1775 / 1.0431 - 1 = **+12.88%** | Fail |

Other steps from the same run:

| From | To | Step | Verdict |
|---|---|---|---|
| Q4_K_M (1.0146) | Q3_K_L (1.0573) | **+4.22%** | Jobs check first; then a smaller option, never the default (and still blocked by the Q4 rule on this brain) |
| Q4_K_M (1.0146) | IQ3_XS (1.0464) | **+3.14%** | Jobs check first |
| Q3_K_M (1.0431) | Q3_K_S (1.1368) | **+8.98%** | Fail |
| IQ3_XXS (1.0913) | IQ2_M (1.1704) | **+7.24%** | Fail |

A jobs check from the records (one round only, so weaker than the rule asks): Qwen3.6 27B on a rented RTX 4090 held to
16 GB, 28 November, held-out jobs: Q4_K_M 47, IQ4_XS 48, UD-Q3_K_XL 48, Q3_K_M 48, UD-IQ3_XXS 42 of 65
(`docs/test-results/wicktrim-results.csv`, Bob PR #452). Q3_K_M is not behind Q4_K_M on jobs (passes). IQ3_XXS is 6 behind the
level up (Q3_K_M): inside the 5-a-round guard, so it would pass the jobs check if three rounds showed the same. Perplexity was not measured in that run, so the 3% step can't be
worked for it.

## Notes for the screen

1. **A step can come out below zero.** Q4_K_M read lower than Q5_K_M, and Q4_K_S (1.0026) lower than both, on 65,536
   tokens of text. Perplexity on this much text moves by about a percent between near files, so a step near 3% or 5%
   is close to the noise. Show KLD and "same top word" beside it (Lab gap 3): on the same run Q5_K_M had KLD 0.018,
   Q4_K_M 0.034, Q3_K_M 0.089, which does rise level by level.
2. **Steps add up.** Q3_K_M passed its own step (+2.82%) but is 4.3% worse than BF16 in all. Show "vs the full model"
   as well as the step, so a long ladder of passes doesn't hide a big total.
3. **Say which reference.** BF16 or Q8_0; the Lab writes it on the ladder.
4. A screen is not a job score. Passing the bar means "worth offering", not "as good at Bob's jobs".

# Spec: WickTrim

> **Out of date (25 Dec 2026).** Don't build this. It plans from calculated drift. WickTrim is now [a program of its own](https://github.com/MouseWurX/WickTrim), which
> tests every part alone at every size before it plans, and rounds only a plan that has beaten the rivals' files of the same size. The Lab should run that program.

A spec for the Lab to run as a job: inputs, steps, outputs, costs and gates. No Lab code here: Lightsmith builds it.
Today this lives only in rental kits: `forge/pod/trellis/wick-small.sh` (dense), `wick-moe.sh` (mixture of experts),
`wick_plan.py`, `wick_cut_cost.py` and friends (Bob draft PR #452, branch `claude/project-thread-ouaxud`). Fills gap 1
in [tutorials/gaps.md](../tutorials/gaps.md).

## What it does

One byte budget, spent where it hurts least. A cut is a 0-bit squeeze, so cutting experts and choosing bits for each
part are one choice in one unit: how much each option moves the model's own answers (drift). The drift is measured on
the model's own words only (the chat template's words are masked out), on real tool work. Each part is then rounded
with both sides of its statistics (YAQA) into trellis codes. The file lands on the exact bytes of a named stock file, so
the two can be compared fairly. Ideas credited: NariQ (Nari Labs) per-part widths, REAP (Cerebras) expert cuts, YAQA
(arXiv 2505.22988), QTIP and QuIP rounding.

Measured so far: Qwen3.5 4B at the IQ2_XXS size, median KLD 0.172 against stock 0.348; on the home PC 40% closer and
faster to write than IQ2_XXS. The planner made the difference, not the trellis codes.

## Inputs

| Field | What | Default |
|---|---|---|
| Model | BF16 Hugging Face folder or name (a cut model is fine) | none |
| Sizes | One or more WQH names (below), most wanted first | WQH2_XXS |
| Calibration | Tuning jobs the model does itself (mail, office, repo; never held-out) plus wikitext, half and half | 192 chunks of 2048 |
| Expert cuts (MoE only) | Kept share of experts to try: one plain list | 1 (no cuts) |
| Heal | Run [our heal](heal.md) on each file, with a lesson set | off (on when lessons are picked) |
| Cap | Dollars, typed by the owner | 0 (can't start) |

WQH sizes and the stock file whose coded bytes each spends:

| WQH | Stock budget | WQH | Stock budget |
|---|---|---|---|
| WQH1_M | IQ1_M | WQH3_S | IQ3_XXS |
| WQH2_XXS | IQ2_XXS | WQH3_M | IQ3_S |
| WQH2_XS | IQ2_XS | WQH3_L | IQ3_M |
| WQH2_S | IQ2_S | WQH3_XL | Q3_K_L |
| WQH2_M | IQ2_M | WQH4_S | IQ4_XS |
| WQH2_L | Q2_K | WQH4_M | Q4_K_M |
| | | WQH4_L, WQH4_XL | Q5_K_S, Q5_K_M (need the 5-bit ladder) |

Fixed, not settings: token table q4_K, output head q6_K, ladder of 1 to 4 bits (5 and 6 when an L or XL size is
asked). Coded parts: every big linear (attention, linear attention, feed-forward, experts).

## Steps

1. **Pre-checks** (seconds): the model repo has full weights; disk (160 GB for a 4B, 300 GB for every size); the
   card's CUDA matches. Refuse before renting anything that fails.
2. **Build Lamplight** with the trellis types (about 20 minutes).
3. **Reference:** BF16 drift baseline on wikitext-2 (kept outside the results pack).
4. **Frame:** the model at Q8_0 (the ceiling row).
5. **Calibration text:** the frame does the tuning jobs; passed runs feed the heal; the text mixes tool work and wiki.
6. **Statistics:** two-sided statistics (Hessians) per tensor, the output side on the model's own words only. MoE:
   per-expert, streamed one group of layers at a time so disk stays small.
7. **Budget:** make the stock file of each size with an imatrix from the same text; its coded bytes are the budget.
8. **Ladder:** round every part at 1, 2, 3 and 4 bits; record each one's drift and bytes.
9. **Cut costs (MoE with cuts only):** the 0-bit drift of each expert (`wick_cut_cost.py`).
10. **Plan** (`wick_plan.py`): for each kept share, cut the cheapest experts per layer, then pick bits per part to land
    on the budget; the lowest total drift wins. Writes `plan.tsv`, `keep.json`, `report.json`.
11. **Write** the file (YAQA rounding to the plan), cutting experts if the plan says so.
12. **Size check:** coded bytes more than 0.5% over budget stops the run.
13. **Heal** (if on): [heal.md](heal.md). The healed file is the WQH file.
14. **Measure:** drift against BF16 on wikitext-2 and on tool work, perplexity, speed of every file.
15. **Jobs:** the 65 held-out jobs, 3 rounds, on the home PC (free).

## Outputs

- `<model>-WQH<level>_<size>.gguf` per size (runs only on Lamplight; stock llama.cpp can't load trellis types).
- Beside it: the stock file of the same size, the plan and report, `kld.tsv`, speed, a row for the quant graph
  (`points.tsv`: model, family, name, bits a weight, perplexity loss %, mean KLD, GB), `summary.txt`.
- Lineage: model and commit, calibration text sha256, sizes, cuts, heal lessons, cost.

## Gates (hard)

- **Before renting:** cap typed by the owner; dollar cap only (no time limits); kit-common safety on (live pack every
  90 s, stall watchdog, download floor); never a Nov 8 to 14 lesson set; held-out jobs never in calibration or heal.
- **During:** over budget by more than 0.5% stops; the cap stops between sizes, never mid-size.
- **Keep a size** only if it drifts less than its stock file. Speed is shown; a smaller file that is slower is not a
  win.
- **Better than stock** only after jobs: beats both rivals by more than 5 jobs a round on average, and no job family
  lower by more than 1 a round.
- **Upload:** private Hugging Face with sha256; public only on the owner's OK. The WickTrim write-up stays private until
  WQH prompt reading is at least as fast as stock.

## Costs (measured on Qwen3.5 4B, one L40S unless said)

| Run | Cost |
|---|---|
| Canary (2 layers, every step once) | about $2, cap $3 |
| Two sizes, all rows | about $17 before job rounds, cap $25 |
| Every stock type only, measured | about an hour, cap $3 |
| Every WQH size, 3 cards | about $15 |
| Qwen 4 35B MoE | statistics alone about 10 hours, about $105 (estimate); full run cap $150 on two H200s |

## Known gaps and add-ons (all off by default)

- Qwen 4 35B: blocked on expert statistics names, per-expert support and a model revision pin.
- Test arms from PR #452: R (reply-word spans), M (larger of masked and plain drift), W (plan the attention gate,
  28% of a 4B size-2 file, today flat q4_K). Arm W is the top untried idea.
- Busy/rare expert split (busy experts at more bits, rare ones at 1 to 2 bits) needs Lamplight 0172, off unless
  `LAMPLIGHT_EXPERT_SPLIT=1`; untested on a card.
- The token table (about 23% of a 4B size-2 file) is never planned yet.

# Forward tune results

Results of [../fwtune.md](../fwtune.md) runs go here (report.json and a short note per run).

## Dec 8 2026: 4B Heretic, stock IQ2_XXS (npc, Lamplight lane1 build 51546b0)

Report: [2026-12-08-4b-stock-iq2xxs.report.json](2026-12-08-4b-stock-iq2xxs.report.json). Drift against BF16 Heretic,
32 chunks of 2048; probe on calib.txt (64 chunks of 512) on the processor; drift and speed on the 5070 Ti.

| File | Tool-text drift (held out, picks rounds) | Wiki drift (never used to pick) | Same top | Prompt t/s | Write t/s |
|---|---|---|---|---|---|
| stock IQ2_XXS | 1.1207 | 0.5585 | 68.66% | 11,498 ± 727 | 268.7 ± 2.8 |
| forward tuned (3 rounds) | 1.0309 (-8.0%) | 0.5346 (-4.3%) | 68.96% | 11,577 ± 776 | 269.0 ± 2.6 |

- Wiki gain, paired by chunk: -0.0239 ± 0.0031 (7.8 standard errors): a real gain in drift.
- Rounds (tool-text drift, paired gain): 1.0601 (-0.061 ± 0.023), 1.0398 (-0.020 ± 0.008), 1.0309 (-0.009 ± 0.003).
  All kept. Gains hit the 0.8 / 1.25 limit every round, so more rounds or a wider limit may give more (queued run held
  for now).
- 97 gain vectors a round (attn_norm, post_attention_norm, ssm_norm, output_norm, ffn_up row scales); none skipped.
- Speed: the same within noise (same bytes, same types).
- Time: full-model probe 74 s on the processor, squeezed-file probe 30-45 s; each round about 8 min, mostly the
  tool-text drift check on the card. Whole run 47 min with PRE.
- PRE (clip the top 10% outlier matrices to half their range): the clipped full model itself drifted 0.0169 on wiki,
  over the 0.005 limit, so it was dropped before squeezing. A gentler clip is untried.
- Not yet: the held-out jobs. Unproven in our lab, as we have yet to test: whether the drift gain shows up in jobs.

Earlier, Dec 8: program checked end to end on a tiny made-up Qwen 3.5 dense model (Q2_K, processor only); block-scale
edits match the asked gain row by row to f16 rounding (0.13% worst row).

## Dec 8: more rounds, wider limit (from the 3-round file)

One more round with the gain limit at 0.7 / 1.4 moved tool-text drift only 1.0309 -> 1.0283 (paired -0.0027 ± 0.0025,
under the 0.5% keep bar), so the run stopped and kept the 3-round file. The calibration-text probe has levelled off at
about 3 rounds: what is left of the drift is not per-channel size, so more of the same edit won't reach it. The next
gains need other edits (O4 ridge refits, a control vector for the mean shift) or a different probe text.

## Running

- Job-text probe: Rust, C++, JS, mail and Blender lessons from the heal two-thirds set (Java 7 lessons, Unreal none:
  left out), with drift per kind of work (`make_jobtext.py`, job `20261208-071500-fwtune-4b-jobs`).

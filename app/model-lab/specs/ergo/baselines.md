# Ergo: community baselines to beat

Added 8 December 2026. Numbers are as each project publishes them, measured by them, not by us.

## Argodrive "Ergo 2-bit" (argonautlabsai, Argodrive DS4 engine)

A re-quantized derivative of the MXFP4 release: the least-used routed experts go to about 2 bits (up IQ2_XXS, down
Q2_K, with an importance matrix); the most-used experts and everything that is not a routed expert are the released
bytes. Runs only on their DS4 engine (not GGUF: an expert's two matrices may differ in type from its neighbours').
Credit: Argonaut Labs; Amazon's licence.

Drift against the MXFP4 release (same engine, 11,506 written positions of unseen chats: code review, tool use, prose,
translation, maths and science, long context):

| Variant | Size | Prose perplexity | KL, written positions | Same top token |
|---|---|---|---|---|
| Release (MXFP4) | 583.0 GiB | 4.904 | 0 | 100% |
| One rare expert in 2 bits (the floor) | 583.0 GiB | 4.903 | 0.028 | 97.0% |
| Every routed expert in 2 bits | 342.8 GiB | 5.354 | 0.232 | 87.8% |
| Top 10% used kept as released | 366.8 GiB | 5.276 | 0.173 | 89.1% |
| **Top 20% kept as released (their file)** | **390.9 GiB** | 5.183 | **0.158** | 89.4% |
| Top 30% kept as released | 414.9 GiB | 5.145 | 0.139 | 90.7% |

- **The floor.** Changing one rarely used expert already gives KL 0.028: Ergo's routing is sensitive. Any Ergo drift bar
  of ours is read as what it adds over 0.028, and our KLD gates measured on Ergo state the reference (MXFP4 release or
  BF16) and the positions (written only).
- **Their importance weighting.** The down matrix's importance is weighted by (route weight / expert output RMS)^2,
  because Ergo's per-expert output norm rescales each expert. They report it cut KL by about a quarter. We add it as
  a test arm in WickTrim and WickBook statistics for Ergo (off by default, unproven in our lab).
- **Speed is reading.** Experts read from a drive array (22 to 26 GiB/s) on two 96 GB cards: GiB read per token
  3.30 (release) / 1.54 (their file) / 0.71 (all 2-bit), giving 5.2 / 7.9 / 11.7 tokens a second (5.8 / 11.3 / 15.2
  with the drafter `Amazon-FMR/Ergo-dspark`). A card holds 1.8 times as many 2-bit experts. On slower storage the gain
  is smaller. Mac M5 Max 128 GB: 2.1 to 3.3 tokens a second.
- Hosted-continuation test (112 prompts): their file 96.7% same first answer token vs 98.7% for the release; the ds4
  project's all-2-bit GGUF 93.7%.

## How it maps onto ours

- **The owner's busy/rare rule** (AGENTS.md section 4, lever 8): this is that rule, measured on a 1.1T MoE: busy
  experts high, rare experts low. It is the first outside number showing the rule pays on a big MoE.
- **Lamplight A3** (patch 0307, PR 84: up to 8 expert type groups per layer, replacing PR 46's busy/rare split) lets a
  GGUF express it: busy group at 4 bits, rare group at about 2, our WickBook group lower still. **A2/A1** follow.
- **Lamplight 0050 experts-from-drive** (LLAMA_MOE_DRIVE) is the same reading pattern. Their data says bytes per token
  sets the speed, so for drive runs the planner's cost is bytes read per token, not file size.
- **Lamplight 0308 expert skip** gives the 0-bit end of the same scale.

## Bars for Wicked Ergo

| Target | Bar |
|---|---|
| Two-card file (about 225 to 236 GB, about 210 to 220 GiB) | KL below 0.232 (their all-2-bit at 343 GiB), measured their way, against the release |
| Drive file at their size | KL below 0.158 at 391 GiB or less |
| Speed (drive) | fewer GiB read per token than 1.54 at the same KL |

Also beat tedin7's 207 GB compact GGUF (81.3% vs 90.1% on its own test set; see [README.md](README.md)).

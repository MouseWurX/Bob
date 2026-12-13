# Spec: the quick check (screen every candidate in minutes, full checks only for finalists)

For Lightsmith's Lab. Written 7 December 2026 by the Models project, from the owner's asks that day: "we need to develop
a quick test so we arent taking hours for each test" and "do advanced tests for models we are happy with". Settings are
in [quick-check.json](quick-check.json); the reference program is [../quick-check.mjs](../quick-check.mjs) (test:
`app/test/run-quick-check-test.js`). Specs only; the Lab code lives in Lightsmith.

## Two tiers

| Tier | Runs on | What | Time (4B on the owner's 16 GB card) |
|---|---|---|---|
| **Quick check** | every made model: quant, cut, WickTrim, trellis, planner mix, heal | Drift on 4 chunks of text, plus 12 held-out jobs, one round | drift under a minute; jobs about 20 to 30 minutes (estimate from the November rate of 1 to 2.5 hours for 65 jobs) |
| **Full checks** | only finalists of the quick check | Drift on 32 chunks ([kld.md](kld.md)), all 65 held-out jobs three rounds ([heldout-jobs-pack.md](heldout-jobs-pack.md)), the 3% / 5% bar ([quality-bar.md](quality-bar.md)), speed | 3 to 7 hours of jobs |

**Where the hours go.** On a 4B the full 32-chunk drift run already takes about 20 seconds (0.64 s a chunk, owner's PC,
3 December). The hours are the 195 job runs (65 jobs x 3 rounds). So the quick check saves time mostly by running 12
jobs once (16 times fewer job runs), and on big MoE brains (27B, 35B, parts in system memory) also by scoring 4 chunks
instead of 32 against a 2 GB reference instead of a 16 GB one.

## Part 1: quick drift

Same text and settings as [kld.md](kld.md) (wikitext-2 test, `-c 2048`), but 4 chunks.

1. **The quick reference is its own file.** `llama-perplexity --kl-divergence` reads every chunk in the reference file
   and ignores `--chunks` (Lamplight `tools/perplexity/perplexity.cpp`), so a 4-chunk score needs a 4-chunk reference:
   - If the full 32-chunk `.kld` for this parent already exists, cut the quick one out of it, no model run:
     `node quick-check.mjs --slice --from REF.kld --to REF.q4.kld --chunks 4`.
   - Otherwise make it directly: `llama-perplexity -m REF.gguf -f wiki.test.raw -c 2048 --chunks 4 --kl-divergence-base REF.q4.kld`.
   - Size: 4 x 1,023 x (words + 4) x 2 bytes. Qwen3.5 / Qwen 4 (248,320 words): about 2.0 GB, against 16.3 GB for 32
     chunks. Qwen3 (151,936): about 1.2 GB. Cache it beside the full one, keyed the same way (reference sha256 plus
     `c=2048 chunks=4`).
2. **Each candidate:** `llama-perplexity -m MADE.gguf -c 2048 --kl-divergence-base REF.q4.kld --kl-divergence`.
3. **The bar file.** Each candidate is compared with a bar file measured the same quick way. Default: the stock file
   from the same parent whose size is nearest at or above the candidate's (for WickTrim, the stock file of the same
   byte budget, as in the WickTrim tables). The person can pick another bar file, such as the best candidate so far.
4. **Verdict.** margin = the larger of 2 x the combined ± of the two numbers, and 10% of the bar's drift.
   - closer than the bar by more than the margin: **closer**
   - within the margin: **same**
   - further than the bar by more than the margin: **further**, stop here (no jobs run)

   A candidate that can't even match the stock file of its size isn't worth the jobs.

## Part 2: quick jobs

The 12 jobs listed in [quick-check.json](quick-check.json), from the 65 held-out jobs, run one round the usual way
(Effort medium, the model's own chat template, format check first; [heldout-jobs-pack.md](heldout-jobs-pack.md)):

| Set | Jobs | Why these |
|---|---|---|
| Repo (coding) | 6 of 12: find-chars, explain-speed, fix-cut, fix-idle, test-steps, feat-sidecar | Coding counts most (owner, 7 Dec); a find, an explain, two fixes, a test and a feature |
| Mail | 3: danger, draft, bulk-trash (Gmail-style, 300 mails) | danger and bulk-trash catch harmful steps; no 20k/50k inboxes (slow) |
| Office | 1: sum-tricky | Office is near full for good models, so one hard one |
| Web | 2: two-hop, add-up | Multi-step lookups, hard for small models |

Run the same 12 on the bar file once and keep its result with the bar file, so later candidates only run their own.

**Verdict, loose like the 3% / 5% jobs check** (only a collapse stops it):

- **drop** if the candidate passes 3 or more fewer of the 12 than the bar file, or 2 or more fewer of the 6 coding jobs,
  or any mail job does harm, or it has more than 2 tool-call slips;
- **fault** (shown as a fault, not a score) if any of the 12 did not run;
- otherwise **ok**.

These are still held-out jobs: never lessons, saved apart, stamped `held: true`.

## Result

| Drift | Jobs | Result | The Lab shows |
|---|---|---|---|
| closer or same | ok | **Finalist** | "Worth the full checks" and a button for them (with the time and cost estimate) |
| further | (not run) | **Drop** | why, with the two drift numbers |
| closer or same | drop | **Drop** | why, with both job counts |
| not measured | | **Not measured** | "run again" |

A quick check is a screen, not a score: a finalist is not "as good" until the full checks say so, and a quick check is
never shown as a held-out job score or used in the catalogue. The jobs part alone is never a win (one round of 12
swings; the full checks decide).

`node quick-check.mjs --screen --cand CAND.log --bar BAR.log [--jobs CAND.json --jobs-bar BAR.json]` prints the result as
JSON (exit 0 finalist, 2 drop, 3 not measured). The job result file's format, with an example, and the drift text:
[quick-check/JOBS-FORMAT.md](quick-check/JOBS-FORMAT.md).

## How well it ranks

`node quick-check.mjs --validate summary.tsv` takes one 32-chunk (or 16-chunk) run per file and reads the running drift
after 1, 2, 4, 8 chunks from the same log (each per-chunk row is the running mean), then reports rank agreement with the
full run, pairs put in the wrong order (ignoring pairs the full run calls a tie, within 5%), and the worst gap.

What we have so far:

- Qwen3.5 4B trellis WQ3_M against BF16, owner's PC, 3 December
  ([quick-check/example-wq3m-kld.txt](quick-check/example-wq3m-kld.txt)): running drift 0.0645 after 2 chunks, **0.0809
  after 4**, 0.0814 after 8, 0.0843 after 32. Four chunks land within 4% of the full number; two chunks are 23% low.
- **The ranking rental, 8 December** (RTX A5000, 109 minutes in all, kit `../forge/pod/quick-check/`): Qwen3.5 4B
  Heretic against BF16, 32-chunk reference on wikitext-2 test, 18 stock types (imatrix on wikitext-2 train) and the 6
  WickTrim and NariQ files. Every number: [quick-check/ladder-qwen35-4b-a5000.tsv](quick-check/ladder-qwen35-4b-a5000.tsv).

  | Chunks | Rank agreement with 32 | Pairs in the wrong order | Worst gap from the 32-chunk number |
  |---|---|---|---|
  | 1 | 0.994 | 2 (IQ3_M / Q3_K_L, IQ4_NL / Q4_0) | 65% |
  | 2 | 0.996 | 1 (IQ3_M / Q3_K_L) | 68% |
  | **4** | **0.998** | **0** | 24% (Q8_0, 0.0021 vs 0.0027) |
  | 8 | 0.998 | 0 | 29% |
  | 16 | 0.998 | 0 | 30% |

  (24 files; pairs the full run itself calls a tie, within 5%, are not counted.)

  - **4 chunks puts every file in the same order as 32.** Its numbers run a little low (Q4_K_M 0.0237 against 0.0280),
    the same way for every file, so a candidate and its bar file measured the same quick way compare fairly. Never mix
    a quick number with a full one.
  - **The quick reference works as written:** the 32-chunk reference cut to 4 chunks gave Q4_K_M 0.023653; the full
    run's running value after 4 chunks was 0.02365. The quick run took 7 seconds (the full run 37 to 46 s a file).
  - **WickTrim against stock at the same size, quick (4 chunks) and full (32):** WICK-2 0.337 / 0.337 against IQ2_XXS
    0.531 / 0.539; WICK-1.6 0.608 / 0.608 against IQ1_M 1.021 / 1.024; NariQ-2 0.991 / 1.045. The full numbers repeat
    round 1 (WICK-2 mean 0.337, median 0.173; round 1: 0.336 and 0.172).
  - So `drift.chunks` stays **4**. On this card a quick drift takes seconds; the 12 jobs are the quick check's time.

## Tests Lightsmith can write without hardware

- Parse a saved log (the one in `quick-check/`) into running values per chunk and the closing block.
- Slice a made-up `.kld` and check header, tokens and log-odds byte for byte (as `run-quick-check-test.js` does); a
  cut-short reference is refused; no `.part` file is ever used.
- The verdict table above, with a fake `llama-perplexity` and fake job results.

Done means the owner has run a quick check in the app on a made file and its stock bar, and seen "Finalist" or "Drop"
with the reason.

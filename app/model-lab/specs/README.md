# Specs for the Lab (from the Models project)

Model-side specs for Lab screens and jobs that Lightsmith builds. Lightsmith picks them up from this folder. Specs only:
no Lab code here.

| Spec | Lab gap ([../tutorials/gaps.md](../tutorials/gaps.md)) |
|---|---|
| [heldout-jobs-pack.md](heldout-jobs-pack.md) and [heldout-jobs.json](heldout-jobs.json): the 65 held-out Bob jobs as one test, three rounds, swing shown, never lessons | 16, part of 9 |
| [quality-bar.md](quality-bar.md): the 3% / 5% Surprise rule with worked numbers | 17 |
| [lesson-scorer/RULES.md](lesson-scorer/RULES.md): the lesson filter (clean tool calls, job done well, right answer) and its guards (never-train list, held-out jobs), with 30 pass/fail examples. Reference scorer `../lesson-scorer.mjs`, test `../../test/run-lesson-scorer-test.js` | 7, 9 |
| [wicktrim.md](wicktrim.md) and [wicktrim.json](wicktrim.json): WickTrim, expert cuts and bits per part under one byte budget, WQH files | 1 |
| [quick-check.md](quick-check.md) and [quick-check.json](quick-check.json): the quick check, a few-minute screen (4-chunk drift against a small cached reference, 12 held-out jobs one round) run on every made model; only finalists get the full checks. Reference program `../quick-check.mjs`, test `../../test/run-quick-check-test.js` | 3, 16, 17 |
| [heal.md](heal.md) and [heal.json](heal.json): our heal, tuning only a squeezed file's scales toward the full model's odds, offered right after a cut or a WickTrim job | 11, 12 |
| [word-table.md](word-table.md): Qwen 4's word-pair table (36% of the 35B): count which rows are read, sweep the A11 row-mask dial to see where quality goes, row cuts lost (run 1); Q2_KV table saves 5.1 GB at KLD 0.054 (table-bits) | quality dials |
| [knowledge-lookup/embedding.md](knowledge-lookup/embedding.md): which small embedding model for meaning-based lookup (EmbeddingGemma 2), how to blend with keyword search, measured | knowledge lookup |
| [knowledge-lookup/lessons.md](knowledge-lookup/lessons.md): lessons that teach the model to use looked-up passages (answer from them, cite, say when they miss), scorer rules G5 and K1-K4 | knowledge lookup |
| [merge-bits/README.md](merge-bits/README.md): fold experts and spend the freed bytes on more bits, against all experts at fewer bits (the owner's "two heads" idea), on Qwen3.6 35B; kit in `merge-bits/kit/`, run 1 results | WickTrim options (keep, cut, fold) |
| [self-improve/LOOP.md](self-improve/LOOP.md): the self-improvement loop, weak points first. What one run does, what it remembers, the lesson queue. [RULES.md](self-improve/RULES.md) and `rules.json`: what counts as a win. `practice.jsonl`: 200 practice questions with program-checked answers, in the runner's format. `lesson-questions.jsonl`: 600 other questions that lessons are made from. The hidden questions are not in the repository | self-improvement loop |

## heal.json and wicktrim.json

These follow Lightsmith's recipe contract (Lightsmith `docs/lab-recipes.md`, PR 66): copy them over
`brain/specs/heal.json` and `brain/specs/wicktrim.json`. Both say `"ready": false`, because the programs they name,
`lab-heal.py` and `lab-wicktrim.py`, are not written yet. Today both methods run only on rented cards from our kits
(Bob draft PR #452). The args are the contract those programs will keep, so the forms can be built now.

What the programs will print and write, per the contract: `step <words>` and `progress <0..1>` lines; a report JSON at
`{report}` with `summary` lines and a `table`. Heal's table: one row per check (step, held-back drift), then before and
after, kept or not and why. WickTrim's table: one row per file (name, size in GB, bits a weight, drift against
`{against}`, same top word, speed), stock file of the same size beside each WQH file.

Three things the Lab's fields need to change before `ready` can be true:

1. **The full model must be Hugging Face BF16 weights** (a folder with `config.json` and `.safetensors`), not a GGUF.
   Both methods read the full model in PyTorch: heal for its next-word odds, WickTrim for its statistics. Heal's
   `{full}` and WickTrim's `{model}` should point at that folder.
2. **Heal's `{squeezed}` must be a WickTrim or trellis file** (TRL types). Stock types have no scale vectors to tune.
   The Lab should offer Heal only on those files, and after a cut only through WickTrim with Heal after on.
3. **Where it runs.** A 4B WickTrim needs about 160 GB of disk and a 48 GB card (L40S) today. Unproven in our lab, as
   we have yet to test it: whether a 4B heal or WickTrim fits a 16 GB home card. Until then these jobs belong on a
   rented card, through the Forge and kit-common's safety (dollar cap only, live pack, stall watchdog).

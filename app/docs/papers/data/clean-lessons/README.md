# Data behind "Clean Lessons Beat More Lessons"

Read-only mining of the lab's existing files on the home PC, 6 December 2026. No model was run, nothing was rented and no file was changed. The scripts here were run with Node on the PC against the Bob model lab's `out/` folder; pass that folder's parent as the second argument. The raw outputs (leak-all-matches.jsonl, leak-exposure-by-build.json, toolscore-196-exposure.json, toolscore-ask-specialist-misses.json) stay on the PC with the lessons they quote, because the lessons hold held-out test text.

## 1. Leak exposure per build (534 held-out items)

Rule as in the lab's `sample500/scripts/pool.mjs`: first user message, lowercased, whitespace collapsed; **exact** = same text, **near** = same first 60 characters. Every matching row is listed, not only the first. `ideas.jsonl` is not scanned; the held-out row's own line is not counted.

| Build | Lesson folders | Exposed exact | Near only | Total | Copies whose idea id is NOT a 5% hash-holdout |
|---|---|---|---|---|---|
| Riker v1 (24Bob) | lessons | 0 | 0 | **0** | 0 |
| Riker v2 | lessons + lessons-coding | 14 | 0 | **14** | 0 |
| Riker v3 (28Bob, clean lessons) | lessons + 15 v3 folders | 164 | 0 | **164** | 0 |

v3 by held-out set: calibration questions 158, lessons-coding-2 raw 5, out/lessons 1. v3 by folder: recover 35, newtool 23, research 20, understand 16, codefix 12, clarify 11, notes 10, selfcheck 8, gamemaster 7, coding-2 5, languages 5, selfhelp 4, formats 3, refusals 3, reasoning 2 (an item can be in several).

Caveat: every copy carries an idea id that the trainer's md5 5% split (`forge/pod/data.py`) holds out, so if a build was trained through that split with unchanged ids, none of these copies reached training. Folders were scanned as they are today, not as they were on each build's date.

### The 196 tool-score conversations

| Build | Exposed (exact / near) | With a copy whose id is not a hash-holdout |
|---|---|---|
| v1 | 0 | 0 |
| v2 | 0 | 0 |
| v3 / 28Bob | 6 (5 / 1) | 6 |

## 2. Coding race (13 tasks) and quick code test (6)

The raw answers are gone: the race harness wrote them only to a temporary folder, now empty. Score files and console logs survive, and their scores match BOBS-OWN-MODELS.md (thinking on / off: v1 8 / 6, v2 6 / 6, v3 9 / 7).

- The race sends code tasks with **no tools offered**, so a tool-call hand-off was impossible there.
- Every failed race answer ran far enough to define its function (assertion, type, value, key or memory errors, or the token cap); none gave the NameError an answer with no code would give. Hand-offs: v1 0 of 26, v2 0 of 26, v3 0 of 26.
- Quick code test: answers were never saved (answer files start on 12 November) and no tools were offered. v3 scored 6 of 6, so 0 hand-offs; v1 (2 fails) and v2 (3 fails) cannot be decided.

## 3. Tool score: turns calling `ask_specialist` where the reference did not

| Run | Overall | Misses | ask_specialist not wanted | of which reference = no tool |
|---|---|---|---|---|
| 28Bob (clean lessons), bench-three-bobs, 11 Nov | 205/314 | 109 | **12** | 6 |
| 28Bob-e10 | 208/314 | 106 | 14 | 8 |
| 28Bob-e11 | 208/314 | 106 | 12 | 6 |
| Riker n8 (gpt-oss v5 lessons) | 206/310 | 108 | 12 | 7 |
| Riker v2 | 206/314 | 108 | 12 | 5 |
| 20Bob (reference) | 213/314 | 101 | 3 | 2 |

Riker v1 (3) and full Qwen (4) come from the misses lists in `app/docs/forge-runs/benchmarks/` (our count).

Same across the v1, v2 and 28Bob runs: 196 conversations, 123 tool turns and 191 no-tool turns, the same `out/lessons` set, and its tool text (`toolsets.json`, last changed 4 November, before every run). Different: the scoring script was reorganised on 11 to 12 November (the 28Bob run likely used the new code, not diffed for scoring changes), and the 28Bob run was served from a rented card rather than the PC, so the server build may differ.

## Scripts

`leak_audit.mjs`, `toolscore_exposure.mjs` and `ask_specialist_misses.mjs` made sections 1 and 3. They are as run, with the lab folder now passed as an argument instead of written in. One fix since the run: `leak_audit.mjs` now strips the "(hash-holdout)" label before counting items per file, so its `items_exposed_per_file` field lists files and not rows. The per-folder counts above came from a run before that label was added and are correct.

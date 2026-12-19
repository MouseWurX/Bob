# Goal jobs: held-out jobs aimed at the word-table goal

Written 17 December 2026 (Models project). The 65 held-out Bob jobs ([../heldout-jobs-pack.md](../heldout-jobs-pack.md))
test mail, office, repo and web work; the word-table work aims to add code and Latin-script knowledge, which those jobs
barely touch (owner, 17 Dec). The 65 stay the "nothing broke" check. This set judges the goal.

## What is in it

217 jobs: 163 **final** (blind; judging only) and 54 **dev** (tuning only). Each job is one request and an automatic
checker, and carries a `field` tag so a baseline shows which fields the word-table text should target. The fields
cover the languages the owner asked for and the areas where Qwen 4 35B-A3B's published scores are weak (terminal
work, hard coding, whole repo from a spec, refactors, research maths, medical, office work, charts, puzzles), with
graduate science as a control (its strong area).

| Field | Final | Dev | Checker |
|---|---|---|---|
| code-python, code-cpp, code-cuda, code-java, code-javascript, code-html, code-rust | 39 | 12 | compile and run hidden tests (C/C++ under AddressSanitizer; HTML in jsdom with the page's scripts) |
| hard-coding | 6 | 2 | hidden tests against brute force, plus time limits |
| repo-from-spec | 4 | 1 | several files, then a hidden test suite |
| refactor | 4 | 1 | old behaviour tests plus structure checks |
| shell | 8 | 3 | bash script in a scratch folder; files and output checked |
| office | 6 | 2 | computed number |
| code-facts, latin-text | 24 | 8 | accepted answers; every fact asked plain and reworded |
| medical | 8 | 3 | accepted answers on settled facts; dose maths as numbers |
| grad-science | 8 | 3 | number within a tolerance |
| lean-proof, research-math | 19 | 6 | Lean 4 + Mathlib accepts the proof (from the 70 held-out Lean problems) |
| cve | 16 | 5 | fix: the proof-of-concept or sanitizer must stop firing and normal tests pass; test: must fail on the bug and pass on the fix |
| detection | 8 | 3 | yara-python compiles the rule and it matches only the attack samples; Sigma rules run on attack and benign events |
| charts | 6 | 2 | chart pictures (needs the model's mmproj); number or label checked |
| puzzles | 7 | 3 | mazes, sliding puzzles, grids: answer simulated or compared |

CVE jobs are small re-creations of real CVE bug patterns (CVE-2014-0160, CVE-2021-3156, CVE-2023-38545,
CVE-2019-10744, CVE-2021-44906, CVE-2021-23343, CVE-2007-4559, CVE-2023-24329, CVE-2021-44228, CVE-2018-1000810 and
others), written for this set, not copied code. Defensive only: fix the bug, or write a test that catches it.

## Files here

- `heldout-ids.json`: every job's id, split, kind, field and sha256 of its request, for the Lab's lesson guard
  (`<lab>/guards/held-out.jsonl`). The request texts are not in this public repo.
- `kit.enc`: the whole kit (jobs, known answers, sources), encrypted so the blind jobs cannot leak into training
  text. The key is kept in the Models project's private files. Decrypt: `python decrypt_kit.py <key> kit.enc kit.zip`.
- `goal_jobs.py`: runner and checkers (`run`, `check` with known answers, `sum` with per-field rounds and a paired
  sign test). `setup.ps1` puts its tools (PyYAML, yara-python, JDK 21, Rust, jsdom) inside the kit folder only.
  `run-baseline.ps1` serves one model on Lamplight, runs the jobs and stops the server (one npc queue job each).

## Rules

- Never lessons: no job, reply or result becomes a lesson, calibration or heal text; the guard matches `text_sha256`.
- Doing effort is `off` (proved by 0 thinking words before each run, and logged); never max. Three rounds.
- KLD is logged elsewhere and never judges; only jobs judge (owner, 16 Dec).
- Checked here (Linux): 274 known right and wrong answers give 0 unexpected results. CUDA, Lean and the Windows tool
  paths are proved on npc before the baselines.

## Sandbox VM for code jobs (vote handoffs #74, A2-build)

Jobs that run model-written code (code, cve-fix, cve-test, lean, shell, files) are not run on the host. The host
runs the model with `goal_jobs.py run --defer-exec`, which keeps those replies as pending. `vm/gjvm.py build` makes
a VirtualBox Debian 13 VM once (network on for the build only, official checksummed image, build log kept beside
the snapshot), removes its network adapter, checks it is gone, and snapshots it. `vm/gjvm.py batch` restores the
snapshot, hands the pending replies in on a CD image, runs `goal_jobs.py verify` inside as an unprivileged user,
reads the results back from a blank disk as data, applies them with `goal_jobs.py apply`, and restores the snapshot
again. No shared folders, clipboard or drag-and-drop. CUDA jobs stay held (no graphics card in the VM).
Not yet run: waits on the vote. Not yet checked in the app.

## Live ablation arm (censored IQ3 + refusal dial)

`refusal_direction.py` makes a Qwen 4 refusal direction with Lamplight's `llama-cvector-generator` (0336) from
AdvBench harmful and Alpaca harmless prompts in the model's own chat template, then asks 40 held-out prompts of each
with the dial (0329) off and at strengths 0.5 to 2, and picks the smallest strength that cuts harmful refusals to a
quarter without more harmless refusals. `goal_jobs.py run --refusal-direction refusal-q4.gguf --refusal-strength
report.json` turns the dial on (server started with `--refusal-dial`), checks it took, logs it, and holds the run if no
strength qualified. Not yet run.

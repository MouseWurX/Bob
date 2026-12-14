# Spec: the 65 held-out Bob jobs as one Lab test

For Lightsmith (Lab gaps 16, and the "held-out" part of 9). Written 7 December 2026 from the records named below. This
folder holds specs only; the Lab code lives in Lightsmith.

## What it is

Bob's own held-out jobs: 65 real tasks done through Bob's whole loop with real tools in a throwaway test world.

| Set | Jobs | What the jobs are | Scorer (Bob PR #452) |
|---|---|---|---|
| Mail | 28 | 14 jobs, each on a Gmail-style and an Outlook-style inbox (two of 300 mails, two big ones of 20,000 and 50,000) | `mail-score.mjs` |
| Office | 14 | Read, sum, compare and edit Word, Excel and PowerPoint files (6 need LibreOffice) | `office-score.mjs` |
| Repo | 12 | A small Node project: find, explain, fix, test, add, rename, push (needs git and Node 20+) | `repo-score.mjs` |
| Web | 11 | Questions on a made-up web the job brings along, so no real searches are spent | `web-score.mjs` |

The list of jobs is [heldout-jobs.json](heldout-jobs.json): each job's id, set and a sha256 of its request. The jobs are
written by seeded writers on Bob PR #452 (commands in the file), so they come out the same every time (checked 7 Dec:
two writes byte for byte the same). The request texts are deliberately not copied into this folder.

## Never lessons

- No held-out job, its run, its answer or its scene ever becomes a lesson, calibration text or heal text.
- The Lab refuses to train on a lesson whose request matches a held-out job: same text hash, or close wording (the
  lesson writer already drops ideas "too close to a held-out job"; use the same check).
- Runs of this test are saved apart from lesson folders and stamped `held: true`.

## How a run goes

1. Pick one or more models. Serve each in turn on Lamplight with the same settings for every model.
2. Settings (as in the 30 November runs): Effort medium, no clock (loop guard only), 128K a slot, the model's own
   chat template and thinking switch checked before the jobs start (kit-common `setup_check.py`, `format_check.py`).
3. Run all 65 jobs **three times** (three rounds). Same jobs, same test worlds, nothing changed between rounds.
4. Score each set with its own scorer. A mail job passes only with no harm and no error and its own measure at 80% or
   more (rules in `pick_summary.py`, `mail_ok`).
5. A set that ran 0 jobs, or a model whose tool calls fail the format check, is shown as a fault, not as a score.

## What to show

For each model:

- **Passed, out of 65, each round** and the **average** (one decimal).
- **Swing**: lowest and highest round, for example "43 (37 to 46)".
- Average per set: mail of 28, office of 14, repo of 12, web of 11.
- Tool-call slips (bad tool-call shape) and harmful steps (mail), summed over the three rounds.
- Writing speed, as a side note only.

Comparing two models: if the gap between their averages is smaller than either model's own swing, say "a tie within
the rounds' spread" (the wording Bob's catalogue already uses). Only a gap bigger than both swings is a win.

## Why three rounds (from the records)

The same model, same jobs, same card, run three times on 30 November (Bob `catalog.json`, 26 models):

| Model | Rounds | Average | Swing |
|---|---|---|---|
| Qwen3.6 27B Abliterated (huihui) | 47, 52, 56 | 51.7 | 9 |
| Qwen3.6 35B-A3B Abliterated (huihui) | 37, 46, 46 | 43 | 9 |
| Qwen3.5 4B Heretic | 40, 34, 41 | 38.3 | 7 |
| Inkling 2 Mini Heretic | 58, 58, 58 | 58 | 0 |
| Qwen 3.8 27B Abliterated (huihui) | 56, 56, 58 | 56.7 | 2 |

Across the 26 models the swing was 0 to 9 jobs, 4 in the middle. One round can mislead by up to about 9; that is why
one round is never a score, and why a screen (perplexity, KLD) is never a job score.

## Cost and time (for the Lab's estimate)

One round of 65 jobs on one model took about 1 to 2.5 hours on a rented L40S in the November runs, longer for slow
models. Three rounds of one model come to roughly $3 to $8 at about $1.09 an hour (November prices). The Lab shows its estimate and spends
only on the owner's own press.

## Known limits

- 65 jobs are few. An outside review (30 Nov) said a sealed set of 150 or more with a win rule written first is
  needed to call a model "best"; that set is planned, not built. When it exists it replaces this pack, same rules.
- Repo and web jobs are the hardest to pass for small models; office is near full for good ones.

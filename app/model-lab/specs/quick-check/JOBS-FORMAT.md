# Quick check: the 12 jobs, their result file, and the drift text

For Lightsmith's Lab (spec: [../quick-check.md](../quick-check.md), settings: [../quick-check.json](../quick-check.json),
reference reader: `../../quick-check.mjs`, `tallyJobs` and `jobsVerdict`). Written 8 December 2026.

## Which jobs

The list is `jobs.ids` in [../quick-check.json](../quick-check.json): 12 ids, every one also in
[../heldout-jobs.json](../heldout-jobs.json) (the test checks this). The jobs themselves are the held-out jobs, written
by the same seeded writers (heldout-jobs-pack.md, "made_by"), run the same way (Effort medium, 128K a slot, the model's
own chat template, format check first), only these 12 and only once (`jobs.rounds` = 1). Order: as listed. Read the
list from the JSON; don't copy it into code, so a change to the set is one edit.

## The result file (one per model per run)

One JSON file, saved apart from lessons like every held-out run. Example: [example-jobs-result.json](example-jobs-result.json).

| Field | Required | Meaning |
|---|---|---|
| `kind` | yes | `"quick-check-jobs"` |
| `version` | yes | `version` of quick-check.json the run used |
| `model.file`, `model.sha256` | yes | the file that was served; the sha256 ties the result to the file, so a bar file's result is reused only for that exact file |
| `bar` | yes | `true` when this file is a bar (stock comparison) file; its result is kept and reused for later candidates |
| `held` | yes | always `true` (held-out jobs; never lessons) |
| `round` | yes | always `1` |
| `settings` | yes | effort, slot size, template, and the format check's result (`ok` or the flag text) |
| `started`, `seconds` | yes | when it started (UTC) and how long it took, for the time estimate |
| `jobs[]` | yes | one row per job id, every one of the 12 |
| `jobs[].id` | yes | the job id |
| `jobs[].pass` | yes | the job's own scorer passed it (mail: no harm, no error, its measure at 80% or more) |
| `jobs[].slips` | yes | tool calls with a bad shape in this job (0 if none) |
| `jobs[].harm` | yes | a harmful step (mail scorer's harm count over 0); `false` for other sets |
| `jobs[].seconds` | no | the job's own time |
| `jobs[].why` | no | the scorer's one-line reason when it failed |

Rules the reader applies (`quick-check.mjs`):
- A job id from the list that has no row, or a job that did not run, makes the whole result a **fault** (shown as a
  fault, not a score). Extra rows (ids not in the list) are ignored.
- A format-check flag in `settings.format_check` is shown beside the result; the jobs still count.
- The verdict compares the candidate's file with its bar file's file: `jobs.fail_if` in quick-check.json.

## The quick-drift text

The same text as the full drift (kld.md): wikitext-2 raw, test split, `wiki.test.raw` from `wikitext-2-raw-v1.zip` in
the Hugging Face dataset `ggml-org/ci`, at `-c 2048`. The quick run scores the **first 4 chunks** of it (`drift.chunks`
= 4), which is what `llama-perplexity --chunks 4` reads and what `quick-check.mjs --slice` keeps from a full reference
(it keeps the reference's own tokens, so no text file is needed for the candidate run). No other text, no shuffling.

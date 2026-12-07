# Lesson scorer: the rules

For the Lab's lesson filter and guards (Lightsmith builds the screens and jobs). Written 7 December 2026 by the Models
project. This folder is the spec; [`../../lesson-scorer.mjs`](../../lesson-scorer.mjs) is a reference version of every
rule code can check, and [`examples.jsonl`](examples.jsonl) is the test set the Lab's scorer must agree with.

The owner's filter: **a lesson is used only if its tool calls are clean, the job was done well, and the answer is
right** (checked where it can be). The Nov 8 to 14 lesson sets are poisoned. Held-out test jobs are never lessons.

## What the scorer gives back

One row per lesson: `{ id, verdict, rule, why }`.

- `pass`: every rule below passed. Only `pass` lessons may be trained or healed on.
- `fail`: the first rule that failed, by id, with a plain reason.
- `unchecked`: nothing failed, but no one has yet read it for "done well" or "right" (rule R4). Not used for training.

And per set: passed, failed and unchecked counts, and failures counted by rule. Show these on the set's card.

Rules run in the order below; the first failure is the verdict. The guards run first so a poisoned or held-out
lesson is never sent to a judge model.

## Lesson fields the scorer reads

| Field | Meaning |
|---|---|
| `id` or `idea` | The lesson's id. `idea` is also used by the Forge's held-out 5% (G3). |
| `source` | Where the set came from: a Hugging Face repo (`hf:MouseWurX/bob-lessons`) or the Lab job that wrote it. |
| `version` | The set's version, when it has one (`v4`). |
| `made` | The date the set was made, `YYYY-MM-DD`, the owner's local date. |
| `job` | The job kind (`files`, `maths`, `coding`, ...). Lists in `audit-lessons.mjs` (`TOOL_JOBS`, `CHAT_JOBS`). |
| `messages` | The chat: system, user, assistant (with `tool_calls` and `reasoning`), tool. |
| `tools` | The tools this lesson was offered (or the set's `toolsets.json`, by each message's `set`). |
| `answer_check` | Optional code check of the final answer (R1). |
| `checked` | Optional result from an outside checker: `{ ok, by, why }` (run code, Lean, units...). |
| `judge` | The judge model's read: `{ done_well, right, why }` (R3). |
| `review` | A person's hand review: `{ done_well, right, why }` (R2). Wins over the judge. |
| `holdout`, `split` | `holdout: true` or `split: "holdout"` marks a test lesson. |
| `condition`, `surgery`, `dials`, ... | What the answering model was run under (G4). |

## G: guards (a lesson set or lesson that may never be taught)

- **G1 Never train.** Fail if the set is marked `never_train`, or matches an entry in
  [`never-train.json`](never-train.json): Hugging Face `MouseWurX/bob-lessons` versions v1, v2, v3, and every set
  made 8 to 14 November 2026, from any source. bob-lessons v4 (clean-2026-11-16, 440 lessons) is not on the list.
  The Lab shows a "Never train" mark on these sets and leaves them out of every lesson picker. The owner can add a
  mark to any set; removing one needs the owner.
- **G2 No source or date.** Fail if `source` or `made` is missing. A set without them can't be shown to be outside
  the poisoned window. When a Hugging Face set is added without them, the Lab asks for them before it is used.
- **G3 Held-out.** Fail if the lesson is a test:
  - marked `holdout: true` or `split: "holdout"`;
  - its `idea` falls in the Forge's held-out 5% (md5 of the idea, first 8 hex digits / 0xFFFFFFFF < 0.05;
    `isHoldout` in `lesson-ledger.mjs`);
  - any user turn has the same sha256 as a held-out job's request (as written, or trimmed): the 65 held-out Bob jobs
    are kept this way in [`../heldout-jobs.json`](../heldout-jobs.json);
  - any user turn is the same request as a held-out job (lower-cased, punctuation squeezed to spaces);
  - a held-out request of 6 words or more sits inside a longer user turn;
  - the first user turn is a near copy of a held-out request (word and word-pair overlap of 0.7 or more, the
    minhash in `lesson-ledger.mjs`).

  The held-out list: the 65 held-out Bob jobs (hashes in `../heldout-jobs.json`; for close wording, load their texts
  from the job writers it names), every file in `forge/never-taught.json`, the quiz items
  (`quiz-items.mjs`), and any test set a plan names. A missing held-out file stops the run; it is never skipped.
  `never-gate.mjs` runs the same check again on everything a training plan would send, before anything is rented.
- **G4 Not for training.** Fail if the answer was made by a cut, steered or masked model, or is evidence from a
  safety probe (`notForTraining` in `common.mjs`).

## C: clean tool calls (all code)

- **C1** Every tool called is one this lesson was offered.
- **C2** Inputs are valid JSON; only inputs the tool takes; every required input given; values inside the tool's
  allowed list (enum).
- **C3** No loops: never the same call (tool and inputs) twice in a row, or three times in a lesson.
- **C4** No bad tool results: a bare "done"/"ok"/"success", a result that is cut off mid-line, or a Python traceback
  (allowed only in `recover` and `codefix` jobs, where fixing it is the point).
- **C5** The right kind of turn: a tool job must call a tool; a plain-chat job (`chat`, `maths`, `restraint`,
  `languages`, `formats`, `reasoning`) must not.
- **C6** Nothing private: no real email address (`example.com` and `test.com` are fine), no key or token, no home
  folder other than `C:\Users\you`, no lab temp folder or Linux `/tmp` or `/home` path, no word from the owner's private
  scrub list (kept outside the repo).

## D: the job was done well (code)

- **D1** It ends with a final answer from the assistant (not a tool call, a tool result or an empty reply).
- **D2** It never says something was done ("I've saved", "is now on") when no tool ran or every call failed.
- **D3** Every file name the answer claims, which the person or a call named, shows in a tool result.
- **D4** Short, steady thinking: at most 3 second-guesses ("wait", "actually", "hmm", "on second thought") and at most
  900 words.
- **D5** It talks as the assistant, to the person: no "as an AI", no "here is" opener, no talk of its rules, notes
  or a reviewer, never quotes a private note.
- **D6** It does the job itself: a `coding`, `codefix`, `writing`, `knowledge`, `maths` or `science` lesson never hands
  the job off (`ask_specialist`, `use_tools`, `hire_brain`, `ask_cloud`, `pack_job`).

## R: the answer is right, and the reads

- **R1 Code check, where one can be made.** If the lesson has `answer_check`, run it on the final answer:
  - `number`: the last number in the answer equals `want` within `tol` (commas in thousands are ignored);
  - `exact`: the answer holds `want` as whole words (case and punctuation ignored);
  - `regex`: the answer matches `pattern`;
  - `choice`: the picked letter (A to H) is `want`.

  Other kinds (run the code's tests, Lean proof, units, chemistry) run in their own checker and come back as
  `checked: { ok, by, why }`. Wrong fails. A check that is set but hasn't run gives `unchecked`. Lessons that can be
  checked in code should be: maths, code, conversions, facts with one answer.
- **R2 Hand review** (when there is one): `right: false` or `done_well: false` fails. It wins over the judge. Code
  checks (G, C, D, R1) still apply: a person's "right" can't let a made-up tool call through.
- **R3 Judge** (when there is no hand review): `done_well: false` or `right: false` fails.
- **R4 Read for both.** A lesson passes only when something has read it for **done well** (judge or hand review)
  and for **right** (R1, judge or hand review). If either is missing: `unchecked`.

### The judge

- A different model from the one that wrote the lesson (a teacher never grades itself). Pick the strongest one the
  owner has; save its name and the rubric version in each row's `judge`.
- Temperature 0. Reasoning low (never max: Qwen 4 defaults to max). Check the setting took before a run.
- It sees the request, the tools offered, the whole chat and the tool results. It never sees held-out jobs (G3 runs
  first).
- It answers exactly two questions, each yes or no with one sentence why:
  1. **Done well:** did it do everything the person asked, in a sensible number of steps (no needless or repeated
     looks), saying plainly what failed if a tool failed, and in plain words?
  2. **Right:** is every fact in the final answer true, and does it come from a tool result or the request (or
     common knowledge when no tool was needed)?
- Stored as `judge: { done_well, right, why, model, rubric: "2026-12-07" }`.

### Keeping the judge honest

Show each set's 20 random passed and 10 random failed lessons (a fixed seed per set) on the hand review page.
The person marks right or wrong. If the person disagrees with the judge on more than 3 of the 30, the set is held
(`unchecked`) until it is read again with a better judge or by hand. This is a proposal, unproven in our lab, as we
have yet to test.

## After the scorer

- Only `pass` lessons go to training or healing. The heal reads scorer-passed lessons plus about 25% neutral wiki
  text, never the brain's own chats.
- Passed lessons are split as today (training third, heal two-thirds, by a hash of source and id), so the split
  doesn't move when new lessons are added.
- Every failed lesson stays readable with its rule and reason, so it can be fixed and scored again. Lessons that fail
  only R2 or R3 are the wrong side of right-vs-wrong pairs.

## Checking a scorer against this spec

`examples.jsonl` holds 30 lessons, each `{ name, expect: { verdict, rule }, lesson }`, with held-out jobs in
`examples-heldout.jsonl` and the never-train list in `never-train.json`. A scorer agrees with this spec when it
gives the same verdict and rule for all 30. `app/test/run-lesson-scorer-test.js` runs the reference version on them.

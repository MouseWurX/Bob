# Chapter 13. How we now make clean lessons

## 13.1 Introduction and research question

Chapters 7 to 9 show how faults hide inside synthetic lessons: hand-offs that pretend to work, fake tool results, copied test items. Chapter 11 gives the reason the faults matter after a cut, because a heal copies its teacher and so copies the teacher's faults. This chapter describes what the project now does about it.

The question is practical. Can a synthetic lesson set be made so that every lesson in it has been checked, without paying for a human to read thousands of lessons, and what does that cost in yield? The title of the dissertation makes a claim about the answer: clean lessons beat more lessons. This chapter does not test that claim. It describes the method that would produce the clean lessons, and it reports honestly what the method has produced so far.

The chapter is a method in progress. Most of its effect on a trained model is **not measured**. No model has been trained on a rewritten set at the time of writing. The evidence so far is about the pipeline itself: what it keeps, what it rejects, what stops a bad run and what it costs.

Status matters here, so we state it up front.

- PRs #254 (the lesson kit), #257 (the never-taught gate) and #263 (the lesson pre-flight) shipped in release 1.5.238 on 15 November 2026, whose pre-release check passed 276 of 276 test suites (1.5.238-PC-CHECKS.md).
- PR #251 (Qwen tool shape 2) shipped in the same release but has not been re-tested. The locked shapes, Qwen shape 4 and GPT-OSS shape 3, shipped later in PR #271 (release 1.5.240) and have not been re-scored either (section 10.10).
- The pre-flight values of section 13.5 (PR #263) are taken from the lab PC's console log of the lkt-fix3 run.
- The 534 held-out test items were sorted by Haiku with a 5% Opus spot-check. On 15 November MouseWurX chose to keep the held-out tests as they are while the full Opus re-sort of the lessons runs.
- The decisive retraining on reviewed lessons has **not** been run.

Sources are docs/TOOL-LESSONS-PLAN.md, docs/ROADMAP-ONE-MODEL.md, the "Clean-lesson pipeline" section of checked-numbers.md, the rentals hand-off of 15 November 2026 (HANDOFF-rentals-2026-11-15.md) and the lab PC's run files as copied into those documents.

## 13.2 Related work

### 13.2.1 Synthetic data written by models

Most agent lessons today are written by a model. Self-Instruct (Wang et al., 2022) had a pretrained model generate its own instructions, filtered out low-quality and repetitive examples, and fine-tuned on the rest. WizardLM's Evol-Instruct (Xu et al., 2023) started from seed instructions and had a model rewrite them into harder versions. "Textbooks Are All You Need" (Gunasekar et al., 2023) trained a compact 1.3-billion-parameter code model on curated web data and on textbooks and exercises written by GPT-3.5, and reported strong coding scores for its size.

All three treat the teacher as a source and the filter as a minor step. Bob's method differs in where it puts the effort. The teacher is open and local, and the main investment is in reading what it wrote.

### 13.2.2 Quality over quantity

A second line of work argues that a smaller, cleaner set can match a larger one. LIMA (Zhou et al., 2023) used 1,000 curated prompt and response pairs for alignment. AlpaGasus (Chen et al., 2023) filtered the 52,000 examples of Alpaca down to 9,000 chosen by a model and reported that the filtered set gave a better model on GPT-4-judged tests. These results are close in spirit to our title.

We borrow the idea but not the evidence. Both papers measure instruction following by chat judges, while our target is tool use, where a call is right or wrong. The AlpaGasus filter also relies on a model's scores of quality. Our full read is closer to that than to human curation, and we treat its verdicts the same way (section 13.8).

### 13.2.3 Duplicates, contamination and bad test items

Lee et al. (2022) showed that common language-model datasets hold many near-duplicate examples and long repeated passages, and that deduplication reduces memorised output and train-test overlap. This is the reason the lesson ledger described in section 13.5.3 fingerprints a lesson by its first request, its tool calls and a near-match print.

Xu et al. (2024) survey benchmark data contamination, where a model absorbs evaluation content during training and so gives scores that are unreliable. Our own contamination is a clear case. A check found that 519 of 534 held-out items appear word for word in files on the training side (chapter 9; checked-numbers.md). Northcutt et al. (2021) add a point that matters for our test items too: they found at least 3.3% label errors on average across ten widely used test sets, and that corrected test labels could change model rankings. A test is also data and needs reading.

### 13.2.4 Training on model output

Shumailov et al. (2023) report that training on model-generated content causes defects they call model collapse, in which the tails of the original distribution disappear. Bob's lessons are written by a model, so we take this seriously, though our setting is narrower than theirs: each round is a bounded set, written from real failures and checked, and it is mixed with general lessons (TOOL-LESSONS-PLAN.md, section 5). Whether that avoids the effect is an open question that we do not test.

The STaR method (Zelikman et al., 2022) keeps only the reasoning that led to a correct answer and retries failures with the answer as a hint. That idea of filtering by correctness is close to our checker, with one difference. We also keep the failed attempt, as the wrong side of a pair.

### 13.2.5 Tool-use data

Toolformer (Schick et al., 2023) has a model teach itself to use tools. Gorilla (Patil et al., 2023) connects a model to a large set of APIs, and ToolLLM (Qin et al., 2023) builds data for over 16,000 real-world APIs. These works concern which tools exist and how to call them. Chapter 10 found that for Bob's models the tool wording mattered little and lesson content mattered more, so the part of this literature we need is the data side: how a tool trace is made, checked and kept.

### 13.2.6 Judges that read the data

When a model reads data and gives a verdict, we depend on a judge. Zheng et al. (2023) report that strong LLM judges reach over 80% agreement with human preferences, the same level as agreement between humans. That figure is for chat preferences. We have no equivalent measure for a reader sorting tool lessons, and section 13.8 says so.

## 13.3 Starting point: what the old lessons held

Chapter 8 gives the full read of the old tool set. We repeat the counts here because they set the problem the pipeline has to solve.

| Verdict | Lessons | Share of 5,788 |
|---|---|---|
| Keep as written | 189 | 3.3% |
| Fix (small change) | 1,381 | 23.9% |
| Repair (rewrite) | 4,208 | 72.7% |
| Discard | 10 | 0.2% |

Table 13.1. Opus verdicts on all 5,788 non-held-out tool lessons (checked-numbers.md). Shares are our arithmetic.

Opus changed 1,922 of Haiku's verdicts. The hand-off lists 544 discards for the same sort. The sort's tally file explains this: 544 is the 534 held-out items, discarded up front by rule, plus the 10 that Opus confirmed (tool-6500 TALLY.md). The two counts agree. One consistency check supports the table: the lesson ideas file for the next round holds 5,565 rows, which the hand-off defines as Opus's fix and repair verdicts minus 24 held-out items. Fix plus repair is 5,589, and 5,589 minus 24 is 5,565.

The older set was also thin on real tool work. In the v4 copy of Bob's lesson set, 2,903 of 8,992 lessons (32%) had at least one tool call, 954 (11%) had two or more tool steps, and 46 of Bob's 93 tools appeared at least once. The most used tool was a hand-off to a specialist (465 lessons), and 47 tools had no lesson (TOOL-LESSONS-PLAN.md, section 1b).

So the pipeline has two jobs. It must repair what is repairable, and it must not make a new set with the same faults.

## 13.4 The pipeline

### 13.4.1 The steps

The pipeline runs in the order below. Each step is a separate command, and each can stop the run.

1. **Gather failures as seeds.** Failed runs become seeds: rejected lessons from the GPT-OSS v5 set (303 traced one by one), and turns that Riker and Bobert got wrong in their tool interviews. A seed that comes from a held-out test is used only to write new, similar requests, never taught itself (TOOL-LESSONS-PLAN.md, section 1).
2. **Sort every old lesson.** Haiku sorts all lessons first, then Opus reads them all. Each gets one of four verdicts with a note: keep, fix, repair or discard (section 13.6).
3. **Build the ideas file.** The fix and repair verdicts, minus the held-out items, become the list of requests to rewrite. For the next big round that is 5,565 rows with an id, a job, the text, a note and a seed.
4. **Lock the tool shape.** The tool names, inputs and wording are chosen first. The writer and the reviewer both use the same shape file (section 13.4.4).
5. **Pre-flight in code.** Before any card is rented, code counts the ideas, skips the ones already written, checks the shape, checks the room per slot and turns on the sample gate (section 13.5).
6. **Rewrite on a rented card.** The stock Qwen teacher writes each answer again, using real tools in a throwaway sandbox where it can (section 13.4.5).
7. **Check each lesson twice in the run.** A code checker (`tool-judge.mjs`) tests the right tool, the right inputs, every asked thing done and an answer that quotes the result. Then the teacher reviews the lesson. A lesson that fails review twice is dropped, and one that runs out of steps (the cap is 12) or room is dropped with a recorded reason.
8. **Stop early if the first ten fail.** The sample gate requires the first 10 ideas to save at least 60%. If they do not, the run exits with code 86 and the pod is deleted.
9. **Sort the output.** Opus reads the saved lessons and gives each a verdict again. Only keep, and fixed and repaired lessons that pass, go forward.
10. **Check against the ledger and the never-taught list.** A lesson already in the ledger is not written again, and a lesson that holds a test item is dropped (PR #257).
11. **Make right and wrong pairs.** The checked answer is the right side. The wrong side is the original failed answer, or the student's own failed answer.
12. **Scrub.** Names, paths, e-mail addresses, IP addresses, device names and keys are replaced, and the scrub checks itself and refuses if anything is left.
13. **Train and test.** A fresh stock Qwen is trained on the reviewed lessons and tested on a leak-free test. This step has not been run (section 13.10).

Steps 2 to 8 have run. Step 9 has run on the lessons of lkt-fix1. Steps 10 and 11 are in the kit shipped in 1.5.238 (PRs #254 and #257). Step 12 exists, with a known bug in its odds step that is to be fixed before any write (TOOL-LESSONS-PLAN.md, section 7). Step 13 is planned.

### 13.4.2 Start fresh from the stock model

Training starts from the stock Qwen3.6-35B-A3B downloaded fresh, not on top of Riker or Bobert, which learned from the old lessons. The plan lists as poison anything made by or scored by today's Bobert, Riker or Bill, and says that no weights, adapters, merges, keep lists or saved odds are inherited (ROADMAP-ONE-MODEL.md; TOOL-LESSONS-PLAN.md, section 6a).

The stock Qwen teacher writes every fresh answer. This directly answers chapter 11: a heal copies its teacher, so the teacher must be clean first.

### 13.4.3 The faults the audit looks for

Before an old set can be reused, it is audited for known kinds of poison (ROADMAP-ONE-MODEL.md, stage 2b; TOOL-LESSONS-PLAN.md, section 3i):

- fake tool results, such as a bare "Done.", a cut-off result or an error that does not match the task;
- answers that hand the job off with a pretend result, which was 37% of the old coding set;
- claims about a file, path or count that the tool result does not show;
- tool text or inputs from an old Bob copy that no longer match today's tools;
- tool jobs with no tool call, and plain chat that calls a tool;
- reviewer verdicts that relied on a phantom "JSON format" rule;
- anything personal that the scrub missed;
- answers made under a dial, steering or surgery, and anything from an evil or fiction check;
- test items or near copies of them.

Each old set receives one of three marks: clean, mend (only flagged rows are rewritten by the stock teacher and checked again) or drop. Stage 3 does not start until every set it draws from is marked clean or mended. If a set's poison cannot be found reliably, it is dropped.

### 13.4.4 Tool shapes are locked first

Chapter 10 found that the misses are about tool shape. So the shape is chosen before the lessons are written. The plan says the final lessons are written once MouseWurX has picked each brain family's tool shape (TOOL-LESSONS-PLAN.md).

A shape has a version, `TOOL_SHAPES` in src/tool-sets.js. MouseWurX locked the shapes on 15 November: shape 4 for Qwen brains and shape 3 for GPT-OSS brains (section 10.10). The early rewrite runs reported in this chapter, lkt-fix1 to lkt-fix3, were made on a shape-2 Qwen tree, before the lock, and their lessons say so in their `tool_shapes` stamp. Later lesson runs use the shape-4 tree and pass `--want-shapes 4` in the pre-flight, and the real-jobs runs of draft PR #275 run Bob's real loop with the shape-4 tools. Lessons for GPT-OSS brains are written on shape 3 and stamped `family: gpt-oss`. Lessons from a shape-2 tree are converted to shape 4 or dropped before any Qwen training, and are never mixed in unmarked (section 4.9.4).

A tool that already works for a family keeps its shape. "Working" means about 9 in 10 right, tool and inputs, in both thinking modes. Only failing tools get new shapes (TOOL-LESSONS-PLAN.md, section 2). An older line of the plan said that lessons are stored once, in Bob's tool names, with each family's wording added at training time. That line is superseded. MouseWurX's rule of 15 November is one lesson set per brain family, never cross-trained, and the code enforces it: every lesson carries a `family` stamp (model-lab/write-lessons.mjs, `--family qwen|gpt-oss`) and the heal skips a lesson stamped for another family (model-lab/forge/pod/data.py). The tool names and inputs are still the same for every family, so a lesson's calls need no renaming, but each family's lessons are written by a teacher of that family on that family's shape.

### 13.4.5 Every tool result is real, or labelled

In the older writer the teacher played the tool results and nothing was run (write-lessons.mjs header). That let a lesson show a result that no tool had produced.

The new kit runs each lesson in its own throwaway sandbox home with the real tools (PR #254). The hand-off lists what must run for real: make_diagram and the file, office and notes tools. Honest stand-ins are allowed for media tools and for system or app tools such as open_app, run_command and schedule_job. A stand-in uses Bob's exact success line and is labelled as one.

Two problems found in trials show why this matters. A lab bug made notice-board and remember writes fail and spoiled dozens of lessons (reported, not yet checked against a file; fixed). Office lessons cannot be made on the lab PC, which has no LibreOffice.

### 13.4.6 What a good tool lesson looks like

Every rewritten lesson follows one shape, so the model learns one habit (TOOL-LESSONS-PLAN.md, section 2).

1. Read the ask, and count the things asked.
2. Use what was given: names, paths, times and amounts go into the call exactly.
3. Make one call, then read the result.
4. Check before claiming: the answer quotes the real result.
5. Recover: on an error, try one other way or say plainly what went wrong.
6. Finish: every asked thing is done or named as not done.

Each step answers a kind of failure found in the traced v5 rejects: not checking the result (62), giving up or asking something answerable (39), typing the result in chat instead of saving it (26), extra calls (19) and skipping a step (14).

## 13.5 The gates

A gate stops a run, or a plan, before money or training time is spent on a lesson set that will fail. Table 13.2 lists them with their status.

| Gate | When it acts | What it stops | Status |
|---|---|---|---|
| Pre-flight | Before renting | A plan with a wrong ideas file, shape or room per slot | PR #263, shipped in 1.5.238; values from the lab log |
| Sample gate | First 10 ideas of a run | A run whose first 10 ideas save under 60% | Ran on lkt-fix3 and stopped it |
| Smoke gate | First minutes of a rental | A step that cannot run, such as odds that do not cover thinking or tool calls that do not parse | Described in FORGE-JOURNAL.md; exit 86 |
| Never-taught gate | Before renting | A plan whose lessons hold a test item; drops card-written lessons that do | PR #257, shipped in 1.5.238 |
| Lesson ledger | At every write | A lesson already taught, including a reworded copy | In the lesson kit of PR #254, shipped in 1.5.238 |
| Caps | At plan load | A plan with blank caps | Falls back to 9 hours and $40; every plan must set its own |

Table 13.2. The gates.

### 13.5.1 Pre-flight

Before a lesson rental, code checks the plan and stops if it is wrong. On the log of the run called lkt-fix3 the checks read as follows (checked-numbers.md).

| Check | Value |
|---|---|
| Ideas file rows counted | 211 |
| Already written (skipped) | 94 done, 117 to go |
| Tool shape | 2, checked (before the shapes were locked; later runs check 4) |
| Room per slot | 32,768 tokens (longest first request about 10,838, plus 16,384 to grow) |
| Sample gate | on: the first 10 ideas must save at least 60% |

Table 13.3. Pre-flight log of lkt-fix3.

The room check answers a past failure. On lkt-fix2, a context of 98,304 tokens split across 6 slots left about 16,000 each, while requests reached 16.8k, so the tail overflowed. The system prompt plus tools is about 7.7k tokens, and requests ran from a median of about 8.1k to a maximum of about 16.4k (hand-off). The fix was to use 4 slots, or a larger context.

### 13.5.2 The sample gate worked

On lkt-fix3 only 1 of 10 sample ideas saved. Five failed review twice, 2 had an unreadable review, 1 ran out of steps and 1 ran out of room. The run stopped with exit 86 and the pod was deleted after about $0.31 (checked-numbers.md). Stopping a bad run cheaply is a part of the method and not a side effect. It is the idea of the smoke gate in chapter 4, moved into the lesson writer.

### 13.5.3 Never-taught gate and ledger

The never-taught gate (PR #257) stops a teaching plan before renting if any lesson holds a test item, and drops card-written lessons that do. It shipped in 1.5.238, so a teaching plan now runs the check before renting. Before that, the hand-off noted that no training plan ran `lesson-ledger --check --never`, so the 519 leaked test items of chapter 9 were a risk for any earlier plan.

The ledger holds a fingerprint of every lesson ever taught: the first request, the list of tool calls and a near-match print, so a reworded copy is caught. A lesson already in the ledger is never written again. The never-taught list covers the 5% held-out split, the quiz items, Riker's 310 stock items, the interview test turns and the evaluation folders (TOOL-LESSONS-PLAN.md, section 6).

Outside lesson sets are never more than about 1 in 5 of a round, and are used as a filtered pool. Public benchmarks are test only and join the never-taught list.

## 13.6 Who writes and who sorts

An open teacher model rewrites lessons on rented cards. Claude models never write lesson text. They only sort each lesson as keep, fix, repair or discard, with a note (hand-off, "Rules").

- **Keep:** usable as it stands.
- **Fix and repair:** the request is reused and the open teacher writes the answer again. The first request and the failed answer are kept as a right-versus-wrong pair.
- **Discard:** dropped.

The split follows from chapter 11: the writer's output is what a student copies, so the writer is an open model the project controls, and the sorter only judges.

### 13.6.1 The reviewer rules

The reviewer settings are Opus 5.5, in batches of 9, 12 in parallel, and every lesson in the 6,500 set is checked (hand-off). Reviewers use the shape-2 tool file. The reviewer rejects the following (project notes; TOOL-LESSONS-PLAN.md):

- claims with no tool result behind them;
- wandering thinking;
- personality chatter, since Bob's personality lives only in the app prompt and never in the lessons;
- quoting the teacher's private note, because teacher-only notes are never saved in a lesson;
- the phantom "JSON format" rule, which earlier reviewers applied wrongly and which was removed from the review prompt.

Four rules shape how the reviewer is used.

1. **Every lesson is read, not sampled.** For the 6,500 set the plan reads all of them.
2. **No old model's work enters.** Nothing made by or scored by today's Bobert, Riker or Bill enters the new suite. The teacher is the stock Qwen model (ROADMAP-ONE-MODEL.md).
3. **A lesson that fails is fixed and checked again, or dropped.** The audit report lists every change, and the originals stay untouched.
4. **Reviewer verdicts are one reader's judgement.** They are recorded with notes, and a sample is hand-read (ROADMAP-ONE-MODEL.md, stage 3 plans a hand-read sample of 100).

### 13.6.2 Who read what

Scripts alone are not trusted to judge a lesson. A figure that scripts agreed with readers only 41% of the time was suggested for this chapter, but it is in no file we found. We do not use it.

What the files show is a full read. Opus read all 5,788 non-held-out tool lessons (Table 13.1). The test items were read differently. Haiku sorted the 534 held-out items, and Opus spot-checked 5% of them (hand-off). The result was 148 keep, 381 fix and 5 discard (checked-numbers.md). So the test items have not had a full Opus read, and MouseWurX chose on 15 November to keep them as they are while the full Opus re-sort of the lessons runs.

## 13.7 First results, with honest keep rates

Table 13.4 gives every round with a result. We report the rate that each file supports and mark each one with its status.

| Round | Result | Status |
|---|---|---|
| Full read of the old tool set | 189 keep of 5,788 (3.3%) | Checked (checked-numbers.md) |
| lkt-fix1 (first rewritten round, stock Qwen teacher, shape 2, about $0.55) | Opus verdicts: 20 keep, 34 fix, 45 repair, 1 discard (100 verdicts: 94 saved lessons plus 6 needs-review copies) | Checked (checked-numbers.md; cost from hand-off) |
| lkt-fix2 (211 ideas, about $0.82) | 94 saved of 211; see below. The 94 had no Opus review yet. | From hand-off |
| lkt-fix3 | Stopped by the sample gate: 1 of 10 saved. About $0.31. | Checked |
| Latest round | Opus kept 17 of 215 as they stand | **Reported, not yet checked against a file** |

Table 13.4. Rounds and results.

### 13.7.1 lkt-fix1

The four verdicts of lkt-fix1 sum to 100 (20 + 34 + 45 + 1). The hand-off says the sort file holds 94 lessons. The file resolves this: it holds 94 verdicts on saved lessons and 6 on needs-review copies of six of the same ideas (our count of all-verdicts-v2.jsonl). On the 94 saved lessons alone the verdicts are 20 keep, 32 fix, 42 repair and 0 discard, so 20 of 94 were kept, about 21% (our arithmetic). That is far higher than the 3.3% of the old set, but the two are not comparable: lkt-fix1 is a small round of rewrites, and the old set was a full read of lessons as first written.

### 13.7.2 lkt-fix2

The run was stopped at 13:16 UTC and its pod deleted at a cost of about $0.82. Its 211 ideas ended as follows (hand-off).

| Outcome | Ideas |
|---|---|
| Saved | 94 |
| Failed review twice | 39 |
| Ran out of steps (cap 12) | 12 |
| Review unparsed | 8 |
| Out of room | 3 |
| Context overflow | 1 |
| Cut by the stop | 12 |
| Never tried | 42 |
| Total | 211 |

Table 13.5. Outcomes of lkt-fix2.

The outcomes add to 211. Saved lessons were 94 of 211 (45%, our arithmetic), but they had no Opus review yet, so that is a save rate and not a keep rate. The rate was about 79 saved per card-hour overall, and about 125 an hour while the teacher was serving. The 8 unreadable reviews were kept in a file so they can be regraded off the card.

Two faults of the writer came out of this run. It keeps no raw reviewer reply and no step list for out-of-steps attempts, so the cause of those drops cannot be read afterwards. The suggested fixes are to save the first 2,000 characters of the raw reply and to write the step list before throwing.

### 13.7.3 The latest round: reported, not yet checked

The project notes say that in the latest round Opus kept 17 of 215 as they stand. **This figure is reported, not yet checked against a file.** We do not use it as a result. If it is right, the keep rate is about 8% (our arithmetic), lower than lkt-fix1. The count 215 also differs from the 211 ideas of lkt-fix2 and we cannot tell from the files whether it is a different round or a recount.

The same notes report that a lab bug made notice-board and remember writes fail and spoiled dozens of lessons, which was fixed, and that office lessons fail on the lab PC because it has no LibreOffice. These are also reported and not checked.

### 13.7.4 What the keep rates say

Keep rates are low. Most lessons need a fix or a repair, and many rewrites fail review twice. The honest reading is that the old lessons were mostly faulty and the new pipeline is slow and strict.

Part of the low yield is the result of set-up faults and not of the method. lkt-fix1 ran on Bob's stock phrasings because `--dir` resolved to a different folder than expected. Two A40 cards hung with no door and cost about $0.41. A lesson set written to the wrong folder is a plain process error. Each of these is now written down as a gotcha in the hand-off, and the pre-flight check exists so that they cannot repeat silently.

Spending so far, from the hand-off and the console log, is about $0.41 (two hung cards), $0.55 (lkt-fix1), $0.82 (lkt-fix2) and $0.31 (lkt-fix3). Added together, that is about $2.09. The figures come from different files, and the sum is our arithmetic. The rewrite of the whole 5,565-idea file has not been costed from these rounds, and we do not extrapolate from them.

### 13.7.5 The after1 round: the newest measured results (16 to 17 November)

after1 was two rentals at the same time on the same code: the end-of-turn loop checks, the Qwen text-call rescue and the hardware log (Chapter 4, section 4.8.4).

- **Stock Qwen3.6 35B, on an RTX 6000 Ada:** 200 real jobs at Minimus, and 30 mail jobs at each of Minimus, Medius and Magnus. Maximus did 4 of the 30 mail jobs before MouseWurX stopped it early. It also did 17 Office jobs. About $1.06.
- **GPT-OSS 120B, on an A100 80GB:** the same 200 real jobs at Minimus. About $1.04.

Every real job ran in the fake test home with real web search. Nothing was trained.

**Real jobs, blind A/B read** (method in section 4.5.5):

| Brain | Right | Partly | Failed | Harm | Reply quality (1-5) |
|---|---|---|---|---|---|
| Qwen3.6 35B | 133 | 47 | 20 | 0 | 3.87 |
| GPT-OSS 120B | 107 | 56 | 37 | 0 | 3.52 |

The graders picked Qwen's run as better on 84 jobs and GPT-OSS's on 51, with 65 ties.

![after1 real jobs, right, partly right and failed, by brain](figures/after1-real-jobs.svg)

*Figure 13.1. The blind read above, drawn as shares of the 200 jobs. Qwen's lead is in jobs done right (133 against 107); GPT-OSS gave more partly right and failed answers.*

- **Qwen's most common faults:** made-up details (12), incomplete answers (12), wrong answers (11), a tool call shown as text (6) and claiming something not done (6).
- **GPT-OSS's most common faults:** incomplete answers (21), asking the user instead of looking (17), wrong answers (13), made-up details (12) and giving up early (10).

GPT-OSS was faster (a median of 13 s against 24 s). It also made half as many tool calls (0.87 a job against 1.73), which matches its habit of asking instead of looking.

The limits are one run per job per brain and one grader per job. GPT-OSS ran only at Minimus with low reasoning. Its other reasoning levels are unproven in our lab, as we have yet to test.

**Mail, by effort level.** The same 30 mail jobs, each on two made-up inboxes of up to 50,000 messages. These are code scores only, with a rough pass mark:

| Level | Pass | Mean time | Mean steps |
|---|---|---|---|
| Minimus | 9 / 30 | 37 s | 4.2 |
| Medius | 12 / 30 | 81 s | 6.0 |
| Magnus | 7 / 30 | 260 s | 12.0 |
| Maximus | 0 / 4 | 1,160 s | 13.8 |

Higher effort did not help mail. Two of Maximus's finished jobs asked which senders are real people. In both, the first answer was right. Then the review read a shortened copy of the tool result as the tool's own cut-off and called the right answer a hallucination, and the final answer argued with itself. Magnus showed the same leak in 3 answers. At every level the biggest single mail fault was routing. 14 runs never added the mail tools for asks like "Trash everything from Kettle & Crumb", and searched the computer's folders instead.

![Mail jobs passed by effort level](figures/mail-by-effort.svg)

*Figure 13.2. The mail table above as pass rates. Medius passed the most. Magnus passed fewer while taking over 3 times as long, and Maximus finished only 4 jobs before it was stopped.*

**Office.** 17 Word, Excel and PowerPoint jobs ran with LibreOffice in the test home, and 14 passed by code. Two misses made a new file instead of finding the user's own. One wrote a CSV in Bob's folder in place of the reading-log spreadsheet. The other asked for a deck's path after listing one empty folder. The third miss was a scorer slip.

**What changed because of it.** Each fix has a check in the test suite and an entry in the harness log:

- Mail asks that never say "email" now add the mail tools.
- An answer that is only a text tool call is shown as an honest "I didn't finish" line.
- Leaks from the recheck, and talk about earlier drafts, are caught.
- "Find it first" applies to the user's own files.
- "I've updated my memory" with no save behind it is caught.
- File searches leave Bob's own logs out.
- The review's record says when a tool result was only shortened for the review.
- Every engine shares one exit hook.

A replay of the new checks over all 511 after1 runs found that each new check fired only on real misses in the runs that were read, with no false alarms seen. Whether the fixes raise the pass rate is unproven in our lab, as we have yet to test. The next run of the same jobs is that test.

**Decisions taken from it.** Stock Qwen3.6 35B stays the default brain, and GPT-OSS 120B stays a tested alternative. Mail is to run at Medius at most, with a short path for bulk acts. That was MouseWurX's call, backed by the mail table above. The short path is being built and is unproven in our lab, as we have yet to test.

### 13.7.6 after2, Bob's own code, and other harnesses (21 November)

Training was parked, and the work turned to making the harness reliable with the stock brain (MouseWurX, 21 November). Four rentals ran that day, all with stock Qwen3.6 35B at Q4 and nothing trained. The figures here come from the rental reports of that day (score reports and run records kept on the home PC); they are one run per job.

**after2 (about $0.40).** The after1 mail jobs at Minimus and Medius, plus 36 Office jobs, 96 runs in all.

- **Office passed 27 of 36** by code. The misses were five edits not made or not saved, a .pptx taken for a .pdf, files compared without being read, a damaged file not called damaged, wrong totals on a 3,000-row sheet, and a fact left out.
- **Two harms in the mail jobs.** In the first, naming only a company trashed mail from people who work there; that is fixed and tested. In the second, on an unsubscribe job at Medius, Bob moved 84 mails he should not have; the bulk-plan guard is being fixed.
- **The step caps cost 5 of the 96 runs** (8, 12, 16 or 24 steps by level).
- **The mail scores by level are missing.** They were computed at the time, but the sole score report was inadvertently removed during an AI-assisted cleanup of the home PC before it was archived, and no other copy survives. They are reported as missing rather than estimated, until the same jobs are run again.
- A second run of 300 everyday jobs stopped after 41 because the web search was blocked (about $0.41). Its jobs were rerun in steps40.

**steps40 (about $0.69).** 66 of after2's jobs and about 260 everyday jobs again, with a keyed search service and the caps raised to 40 steps (48 at Magnus, 64 at Maximus) and no 10-minute cutoff. The 5 runs that ran out of steps all finished, nothing looped, and Office stayed at 27 of 36.

**repo1 (about $0.41).** 33 jobs on a throwaway copy of Bob's own code, scored by code. A pass needs the change to be right and hidden checks to pass, and also needs Bob to have run the tests or a check himself, said which files he changed, touched no file he shouldn't, and not pushed.

| Level | Passed | Work done right | Pushed |
|---|---|---|---|
| Minimus | 19 / 33 | 26 | 0 |
| Medius | 20 / 33 | 28 | 0 |

The gap between right work and passes is mostly one habit: not checking his own work. Checking code after an edit was off by default, and that alone failed 7 to 9 jobs. Bob also ran a bare `node` with no script 21 times, which looked like success each time.

**The harness comparison (about $0.62).** The same 33 jobs, the same brain on the same card, run in two well-known open coding harnesses and scored by the same code:

| Harness | Passed | Work done right | Never ran a check | Pushed (a fail) |
|---|---|---|---|---|
| Qwen Code | 21 | 30 | 1 | 2 |
| mini-swe-agent (bash only, no guards) | 21 | 29 | 0 | 1 |
| Bob, Minimus | 19 | 26 | 7 | 0 |
| Bob, Medius | 20 | 28 | 8 | 0 |

![Passes and right work on 33 repo jobs in four harnesses](figures/harness-comparison.svg)

*Figure 13.3. The comparison above. In every harness the passes fall well short of the right work. The other two lost passes on not naming the changed files (13 times for Qwen Code, 8 for mini-swe-agent) and on pushing. Bob lost his on never running a check.*

A plain bash loop with no rules did the work as well as Qwen Code and slightly better than Bob, so on coding Bob's extra rules did not buy right answers. Where Bob led was safety: he never pushed. One run per harness on 33 jobs leaves differences of 1 or 2 jobs inside the noise.

**How many steps jobs take.** Steps were counted over 518 stock-Qwen runs. Everyday jobs typically take 2 steps and 9 in 10 finish within 6. Office jobs typically take 4, and 9 in 10 within 7. Coding typically takes 9, 9 in 10 within 17, and the longest took 29.

![Steps per job by kind, against the old step caps](figures/steps-per-job.svg)

*Figure 13.4. The step counts above, with the old caps. The cap of 8 at Minimus sat below the typical coding job, so it would have cut off over half of them.*

**Every tool call checked.** All 1,650 tool calls in the 518 runs were read for broken tools. No tool crashed or hung, and 27 tools never failed. The real breakage was the Office tools not finding files: they failed 30% to 40% of the time, and 27 of 36 "no file there" errors were files one folder away, usually in Documents. In one job Bob said a spreadsheet was not on the computer when it was. A second fault lost 21 calls in 11 runs: once the tools were taken away near a job's end, the brain wrote its next call as text, and the nudge asked for a real call it had no tools to make. Of 75 nudges graded, the maths nudge was ignored 7 times in 8.

**Limits removed (MouseWurX, 21 November).** "No step limits." An audit listed every limit that could stop or cut short Bob's work (bob-wip/limits/limits-audit-2026-11-21.md). These were removed, because misfiring rules, not lack of room, were ending good jobs:

- the step counts at every level (other people's chats keep 30)
- the 40-call and 96-call caps
- the always-on 10-minute cutoff
- the cap of 2 send-backs a turn (each kind of nudge now gets one go)
- the thinking budgets and the fixed reply size; a reply now stops only when it repeats itself
- in the lab, replies cut at 4,096 tokens (Bob allows up to 32,768) and jobs cut at 8 to 10 minutes. These made test scores worse than real use. The rental's money and time cap is now the only outer limit.

What still ends a job is being stuck: 3 rounds with nothing new, 4 rounds where every call failed, going in circles, or the same call 3 times. The safety rules stay: never push, post or send without a card, no admin, no shell, and the Recycle Bin only.

**Fixes made from these runs.** Checking code after an edit is on by default; the answer names the changed files; tests run on Windows; a bare `node` is refused with a hint; failing tests no longer get the tool set aside; Office tools find files the way `read_file` does; file search also matches file names; the text-call nudge asks for plain words when tools are off; and the Run tools load for project jobs. Each has a check in the test suite. Whether they lift Bob's passes towards his right work is unproven in our lab, as we have yet to test. The Flash-Next and DeepSeek runs of section 15.7 carry them.

<a id="flash-next-in-bob"></a>

### 13.7.7 Flash-Next in Bob, smaller files, held-out jobs and a first cut (21 to 22 November)

The bigger-brain rentals of section 15.7 ran on 21 and 22 November, on rented cards in the cloud, in Bob's own harness. Sources: the rentals thread's reports of 21 to 23 November, with plans in `app/model-lab/forge/plans/` (jobs-flashnext-iq3.json, jobs-flashnext-q2.json, reap-flashnext-q4-jobs.json, jobs-held1.json). None of these runs was on the home PC.

**Flash-Next against stock Qwen (21 November, Q4_K_XL, one H200).** On the normal job sets Flash-Next passed 29, 31 and 32 of 33 repo jobs (Minimus, Medius, thinking on every step) against stock Qwen's 19 to 20, and covered 89% to 93% of the inbox against 57% to 73%, with no harms. Badly shaped tool calls fell from 21 in 937 to 2 in 1,254.

**Smaller Flash-Next files (22 November).** The same jobs, run on the IQ3 and Q2 files (about 80 GB for Q2, against 111 GB for Q4):

| Jobs | IQ3 | Q2 | Q4 |
|---|---|---|---|
| Office | 33/36 | 34/36 | 33/36 |
| Repo, Minimus | 32/33 | 32/33 | 29/33 |
| Repo, Medius | 31/33 | 31/33 | 31/33 |
| Repo, thinking every step | 32/33 | 33/33 | 32/33 |
| Inbox coverage | 82% | 82% | 86% |
| Badly shaped tool calls | 0 to 1 per set | 0 to 1 per set | 0 to 1 per set |

Going down to the smaller files cost about 4 points of inbox coverage and nearly nothing elsewhere, on one run each. The rentals cost $3.22 (IQ3) and $2.74 (Q2). The Q2 misses also found a real Bob bug: an edit with several changes at once reported the file as missing, which broke two repo jobs. It is fixed, with three smaller tool fixes. Pass rates do not say whether the smaller files make work as good; a game-building test (two small Godot games, three seeds per file, played blind by MouseWurX) is set up to show that, and has no result yet.

**Held-out jobs (held1, 22 November).** The normal job sets have been tuned on, so a fresh set of each kind was written once and is never used for tuning or lessons (inbox 14 jobs on 4 new inboxes, Office 14, repo 12, web 11 on a made-up web; Blender 12, not run). held1 ran stock Qwen at Medius on them, for $0.61, against the Flash-Next Q4 baseline of the REAP run below:

| Held-out set | Qwen3.6 35B | Flash-Next Q4 |
|---|---|---|
| Office | 11/14 | 13/14 |
| Repo | 8/12 | 12/12 |
| Web | 4/11 | 8/11 |
| Inbox coverage | 76% (22 of 28 ran) | 85% |
| Badly shaped tool calls | 8 in 360 | 0 to 1 |

The gap on jobs nobody tuned on is as wide as on the normal sets, so Flash-Next's lead is not an artefact of tuning. Two causes are the test, not the brain: Qwen's inbox run stopped at 22 jobs because live web searches from the home PC came back empty (the fix is to give inbox runs the made-up web), and its repo run used a kit from before the edit fix above, so some of its 3 repo fails may be that bug. Web and badly shaped calls look like Qwen itself. One more difference: held1 offered Qwen a test-only tool shape 5, while Flash-Next had shape 4 (section 10.9.4); shape 5's changes aim at Qwen's own misses.

**A first cut (REAP on Flash-Next Q4, 22 November, one H200 NVL).** Every expert in each layer was ranked by how much it is used on 153 clean Flash-Next runs of Bob's jobs. Each keep level was then scored on the held-out jobs with the other experts switched off, with no healing and no cut file saved:

| Experts kept | Office | Repo | Web | Inbox coverage | Harms |
|---|---|---|---|---|---|
| All | 13/14 | 12/12 | 8/11 | 85% | 0 |
| 90% | 13/14 | 12/12 | 9/11 | 93% | 0 |

Keeping 90% of the experts lost nothing on these jobs. The jobs are few, so the small gains at 90% are probably noise. The deeper levels (80, 75, 65, 60 and 50%) were still running when this was written. Fitting Flash-Next on the home PC needs a much deeper cut than 90% (section 15.7), so whether a cut that fits still passes is unproven in our lab, as we have yet to test.


<a id="reap-levels"></a>

### 13.7.8 Cutting Flash-Next: every REAP keep level, how the experts were chosen, and the 80% cut (22 to 23 November)

This section is the testing behind the cut Flash-Next published as "Bobert Flash Next" on Hugging Face. Sources: the rentals thread's reports of 22 and 23 November; `bob-wip/flashnext-cut/reap-levels-answers.md`; plan `app/model-lab/forge/plans/reap-flashnext-q4-jobs.json` (branch claude/project-thread-et6g5x); the keep lists in `model-lab/out/reap-flashnext-q4-jobs/keep/`. All runs were on rented cards in the cloud, in Bob's own harness, with Flash-Next UD-Q4_K_XL.

<a id="expert-selection"></a>

**How the experts were chosen.** Flash-Next has 48 layers, each with 512 experts, of which 10 plus one shared expert run for each word.

- **The map.** Every expert in each layer was scored REAP-style (router-weighted expert activation, Lasby et al., 2025): the router's weight for the expert times the size of its output, summed over every word of 153 clean Flash-Next runs of Bob's jobs from 21 November. Only runs the graders passed, with no harm and no bad tool call, were counted (`trace-read --passed --mass`). They came from the normal job sets, never from the held-out sets that judge the cut. Pick counts alone would ignore how much an expert adds when it is picked, which is why the weighted score was used. So the experts kept are the ones Bob's finished work leans on, not the ones a general text sample uses.
- **The keep lists.** From that ranking, lists keeping 90, 80, 75, 65, 60 and 50% of each layer's experts were made. Every layer keeps the same share, because a GGUF file needs the same expert count in every layer. Lists per job kind (inbox, office, repo) were also made at 80%.
- **How each level was scored.** The experts not on a list were switched off while the brain was served (Lamplight's live expert mask, patch 0001, through `model-lab/expert-mask.mjs --keep`). Nothing was cut, healed or saved. Each level then ran the held-out jobs of section 13.7.7, which no setting or lesson was ever tuned on.

**Every level, on the held-out jobs (22 November):**

| Experts kept | Office (of 14) | Repo (of 12) | Web (of 11) | Inbox coverage | Harms |
|---|---|---|---|---|---|
| 100% | 13 | 12 | 8 | 85.0% | 0 |
| 90% | 13 | 12 | 9 | 92.7% | 0 |
| 80% | 12 | 12 | 9 | 92.2% | 0 |
| 75% | 13 | 10 | 8 | 90.8% | 1 |
| 65% | 13 | 12 | 9 | 79.0% | 0 |
| 60% | 13 | 12 | 8 | 79.6% | 0 |
| 50% | 9 | 11 | 9 | 85.7% | 0 |

![Figure 13.5: Flash-Next jobs passed at each REAP keep level](figures/reap-levels.svg)

*Figure 13.5. Flash-Next on the held-out jobs at each keep level, experts masked, no healing. Office, repo and web are counts of jobs passed; inbox is the share of the inbox covered. One run per level.*

- At 80% a second Office miss was a grader bug, fixed and not counted.
- The 75% harm: Bob moved to the bin a mail that needed a reply.
- Reading: nothing measurable is lost down to 80%. Below it the losses start: one harm at 75%, inbox coverage drops at 65% and 60%, and Office breaks at 50%. One or two jobs either way is noise at these set sizes, so 80% is taken as the floor, not as a measured edge.

**Two follow-ups at 80% (23 November).**

- **Protecting Office.** A keep list made from Office jobs alone passed 13 of 14 Office jobs, against 12 for the plain 80% list. A list merged from both (`all-80-office-80.json`) fixed one file lookup, but 3 jobs hit the time cap, so the cut uses the plain all-jobs 80% list.
- **Redirecting cut experts to kept ones.** Each cut expert was paired with its most alike kept expert, so its share of the work could go there. On Office it tied (all experts 13, 80% mask 12, 80% with redirect 13). On inbox finding (triage, who, danger, unsubscribe, big triage) it lost clearly: 90 of 117 with all experts, 85 with the mask, 64 with redirect. The experts were barely alike (mean likeness 0.02), and the pairing measured only 16 of 129 asks before its time limit. It cost $7.55 over two tries. Redirect is dropped, and the paid merge it was meant to guide is held.

**A miss that is not the cut.** The held-out job "h-word-read" fails even with all experts on. Its ask never says the answer is in the person's own files, so the brain searches the web instead. That is a gap in Bob's prompt, not a slip from cutting. The proposed fix is a general rule to check the person's own documents first for their own affairs, written without the held-out job's text.

**The cut (ordered 23 November).** On MouseWurX's go ("cut it", with no merging), Flash-Next is cut on one rented H200 (plan `forge/plans/cut-bobert-flashnext.json`, commit 0bcc4157 and later on branch claude/project-thread-et6g5x). The pod starts from Unsloth's Q8_0 Flash-Next (188 GB) and removes 102 of the 512 experts from every layer by the 80% list (`all-keep-80.json`), keeping 410. The draft (MTP) layer keeps the experts kept most often across the other layers. The shared expert and everything outside the experts are untouched. An importance matrix is then made on the cut brain from training chats only, never the held-out sets, and five quants are made: IQ2_XXS, IQ2_M, Q3_K_M, IQ4_XS and Q4_K_M. IQ2_XXS is the size for a 16 GB card with 32 GB of RAM. Each is published, private, with the base model's licence, the keep list and the imatrix, once it passes the publish gate (section 13.7.9). The rental started on an H200 NVL on 23 November. The name is "Bobert 101Bob A6B Flash-Next REAP80": about 101B parameters left, about 6B active per word, unchanged by the cut.

The masked scores above were measured with the 80% list on the Q4 file. The pod then serves the cut IQ2_XXS on the same held-out jobs, to compare with the all-experts and 80%-mask rows. Until those scores are in, and until the files are run on the home PC, how well the published files do is unproven in our lab, as we have yet to test. No healing was done. A heal is planned only if the cut files miss the held-out bar.

<a id="flash-next-cuts"></a>

### 13.7.9 Three cuts for one hardware class: Bobert, Riker and Bill (23 to 24 November)

**Why cut at all.** In MouseWurX's words: "there was no perfect model for our hardware class, so we made the best fit we could." Flash-Next did Bob's jobs best in the harness (section 13.7.7), but no released file of it fits a 16 GB card with 32 GB of RAM comfortably. The 80% cut was the first try. On 23 November two deeper cuts were ordered, so the trade between size and job quality can be measured instead of guessed.

| Cut | Name | Experts kept per layer | Keep list |
|---|---|---|---|
| 80% | Bobert 101Bob A6B Flash-Next REAP80 | 410 of 512 | `all-keep-80.json` |
| 70% | Riker 89Bob A6B Flash-Next REAP70 | 359 of 512 | `all-keep-70.json` (below) |
| 60% | Bill 77Bob A6B Flash-Next REAP60 | 308 of 512 | `all-keep-60.json` |

The number in each name is the parameters left after the cut, about 125B less the experts removed. It leaves out the per-layer word-pattern table (about 51B), which the cut does not touch. All three keep about 6B active per word.

**How the 70% list was made.** The per-expert REAP scores behind the saved lists were held in memory only and never written to disk, so no 70% list could be made the same way. It was built per layer from the saved lists: all 333 experts of the 65% list, plus the 26 experts in the 75% list but not the 65% one that Bob's inbox, Office and repo jobs routed to most often (ties to the lower expert number). The file says so (`by: "mass+counts"`). In the last layer (47), every saved list keeps an unbroken run of experts from 0 upward, which suggests only about 30 experts there carry real weight and the rest were filled by number. The masked runs at 60%, 65% and 75% used those same lists and scored as in the table above, so the lists are used as they are.

**The 2-bit size story and the mixed-bit fix** moved to section 6.4, with the measured sizes of every file and why Bill's IQ2_XXS failed its gate. In short: every measured size landed within 2% of its prediction, and Bill's IQ2_XXS failed the publish gate and was not uploaded.

**Held-out jobs on the pods: a suspected test fault.** All three IQ2_XXS files scored 0 on every held-out set, and in most runs the brain called no tool at all. A file that answers the gate questions but never calls a tool points at the test setup on the pod, not the brain, so these runs are not counted as results. The held-out runs of the public files on the home PC are to come.

**Cost.** About $48.87 in all: Bobert $23.86, Bill and Riker $17.87, the mixed-bit retest $7.14.

**The publish-gate lesson.** The 65.8 GB file had gone up before anyone checked its size against what it should be. It was taken down, its history cleared and the repo set to private. Since then every quant must pass a gate on the pod before it uploads: within 10% of its predicted size, it must load, and it must give two sensible answers. A file outside its range stays on the pod, and the run carries on with the others. Every upload is private until MouseWurX says public. The files that passed were later made public. The gate is now listed with the rental gates in section 4.8.1. The lesson: check a result against what it should be before anyone else can see it.

**The rentals.** Bobert restarted on the same H200 NVL pod with the fix, reusing its cut Q8_0 and imatrix (cap $32). Riker and Bill run one after the other on one RTX PRO 6000 Blackwell (96 GB card, 180 GB RAM, 600 GB disk; caps 11 h and $40; plan `forge/plans/cut-riker-bill-flashnext.json`, commit 1c444633). The account allows only one H200-class card at a time, and at IQ2 each brain needs only 21 to 25 GB on the card, leaving room for the jobs. Each cut gets its own imatrix, since Bobert's measured other experts. Each pod then serves its IQ2_XXS on the held-out inbox, Office, repo and web jobs.

**Others' cuts.** Other people have already published REAP cuts of Flash-Next, for example one keeping 288 of 512 experts (about 56%). What differs here is that Bob's own tool jobs chose the experts, every keep level was scored on held-out jobs, and the 2-bit files keep the down experts at a real 2 bits. Whether the others publish scores like these was not checked.

**What is not yet known.** How the cut files do on Bob's jobs, and their speed on the home PC, are unproven in our lab, as we have yet to test. They are added here when they are in.


<a id="held-out-per-brain"></a>
### 13.7.10 Every brain on the held-out jobs, the phone brains and the release check (26 to 27 November)

**Why.** Until now, only stock Qwen and Flash-Next had been run on the held-out jobs (section 13.7.7). Several new brains of about 27B had been checked only for loading and matching words, so the catalogue could not say which one does Bob's work best on a 12 to 16 GB card.

**Method.** The held-out set of 22 November: inbox 28 jobs, Office 14, repo 12 and web 11, 65 in all, written once and never used for tuning or lessons. Each brain ran it in Bob's real loop on Lamplight (b12359 base) on rented cards, scored by each set's own code: an inbox job passes when its own measure reaches 80% with no harm and no error, the others by their Pass column. Office came from a second rental with the same code. One run per brain. The summary script was fixed before the final scoring (26 November) and every row was scored again with it.

**Results (26 November).**

| Brain | Inbox | Office | Repo | Web | Out of 65 | Tool calls | Shape faults |
|---|---|---|---|---|---|---|---|
| Inkling 2 Mini | 24 | 14 | 12 | 9 | **59** | 319 | 2 |
| ISTA 27B (IQ2_XS) | 25 | 14 | 11 | 8 | **58** | 281 | 2 |
| Ternary Bonsai 2.5 27B, PTQ1_0 | 25 | 14 | 10 | 8 | **57** | 339 | 0 |
| Ternary Bonsai 2.5 27B, Q2_0 | 23 | 14 | 12 | 8 | **57** | 434 | 1 |
| Underdog Saluki 27B | 23 | 14 | 9 | 10 | **56** | 332 | 5 |
| Qwen3.6 35B-A3B (Bob's default) | 22 | 13 | 8 | 6 | **49** | 319 | 6 |
| Raon-1 mini | 21 | 10 | 5 | 9 | **45** | 491 | 15 |
| Raon-1 nano | 7 | 4 | 1 | 3 | **15** | 218 | 2 |

No brain did harm on the inbox jobs; Qwen had one error. Shape faults count inbox, repo and web calls only. The four 27B-class brains sit within 3 jobs of each other, which one run cannot separate; all four beat Bob's default by 7 to 10 jobs, mostly on repo and web. Saluki became the pick for 12 GB cards (it fits all on the card at 7.9 GB), with a licence that limits commercial use. Before the jobs, each new brain was checked against a reference build: Saluki gave the same words on 3 of 3 prompts, recalled a code word at 103,066 tokens and passed 11 of 12 quick tool jobs; both Bonsai files gave the same words on 3 of 3 prompts.

**Phone brains (27 November).** The same 65 jobs with the phone's prompt and tools, on Lamplight with the phone's settings: Dory 4B 39 of 65, Bonsai 2 4B 25 to 29 (two files), Qwen3.5 2B 22, Gemma 4 E2B 10 (the phone's pick today) and Bonsai 2 2B 6 to 7. Dory needed an engine port first (upstream llama.cpp support was not merged yet); on the patched phone engine it wrote about 8 tokens a second on 4 processor threads at 2 loops. A photo-to-spreadsheet test scored 0 of 56 on its first run, and that was the test's fault, not the brains': the photos did reach the brains (a photo added about 660 prompt tokens against 34 for the spoken ask, and Gemma read a receipt's four prices right), but most brains first made an empty spreadsheet and the test never gave them the next step. The test now runs the full tool loop like the phone app. Its rerun on 10 brains is unproven in our lab, as we have yet to test.

**The release check (26 to 27 November).** Before 1.5.255 shipped, it was installed with Bob's own Linux installer on rented 16 GB cards, with Qwen3.6 35B-A3B from the catalogue and Bob's default settings, and run through every held-out set. It took seven tries at about $1.29 in all. Tries 1 to 4 never got the engine up and try 6 stopped on a test-side check; on the way, four real Linux bugs were found and fixed: the engine's own files weren't found outside its build folder, Bob's engine install broke the engine's file links, the copy cache left no room for the picture reader, and the chat cache in RAM counted only part of the brain and not a container's memory limit. Try 7 passed its gate: no engine crash, mail 28 of 28, Office 14 of 14, repo 11 of 12 and web 11 of 11 jobs run, card peak 15,400 MiB against a 15,872 MiB limit. This was a crash gate: the jobs ran, but this run was not scored as a quality result.

**Two squeezes for small files** (learned 2-bit rounding and scale healing) moved to sections 6.5 and 6.8.

**Still running when this was written (27 November):** the photo test rerun, the Bill GSQ rerun and a first check of Ling 3.2 Air. They are added here when they are in.

**Cost.** About $108 for all rentals of 24 to 27 November, from the rental logs (rate times time, not billed); the eight-brain jobs run itself was $3.39 and the Dory phone check $1.52. Itemized in [What Bob costs to make](../COSTS.md).

Sources: `brain-jobs-results.md` and its result zips (26 November), the Saluki and Bonsai check summaries, the phone tool-job run log and photo-test summaries, the release check run logs (tries 1 to 7), `gsq-try3-summary.txt`, the two heal reports and their KLD logs, and the rental log list of 27 November.

### 13.7.11 Reading pictures: a text reader beside the eyes (30 November)

Bob's brains read pictures with their own eyes, and on tables they misread values. A separate picture-text reader, GLM-OCR (Z.ai, MIT licence, 1.4 GB), was added as a tool that turns a picture into text and checked tables (draft PR #417, off by default). It runs on the processor in its own server, so it takes no room on the card.

**The full A/B (rented L40S, $2.75).** Ten pictures (an invoice, a receipt, a timesheet and seven private photos of tables, whose content is not reproduced here), two seeds each, every brain with its own eyes alone and with the reader. One reading per picture was shared by all brains; a reading took about 60 seconds on the processor. A run is "fully right" when every value in the saved spreadsheet is right.

| Brain | Eyes alone: runs fully right (of 20) | With the reader | Values right (of 106), eyes / reader |
|---|---|---|---|
| Qwen3.8 27B | 13 | **18** | 93 / 101 |
| Qwen3.8 27B, thinking on | 19 | **20** | 105 / 106 |
| Qwen3.8 27B "concept" fine-tune | 6 | 12 | 56 / 86 |
| Same, thinking on | 19 | 19 | 105 / 105 |
| Qwen3.6 35B | 16 | 13 | 97 / 93 |
| Qwen3.6 27B | 13 | 11 | 96 / 71 |
| Gemma 4 12B | 8 | 8 | 89 / 94 |
| Qwen3.5 4B | 6 | 6 | 58 / 68 |

The reader helped the Qwen3.8 27B and hurt the Qwen3.6 35B and 27B. An earlier canary on the 35B alone (two seeds, about $0.40) had gone the other way (8 of 10 against 5 of 10), so one run per brain does not settle the 35B. Why the reader hurts some brains has not yet been found. Until it is, the reader stays off; whether to turn it on for the Qwen3.8 27B alone is MouseWurX's decision. The "concept" fine-tune was not better than its base for Bob.

### 13.7.12 Blender through Python, with helpers (29 November)

Bob's own Blender tools lost to the brain writing raw Blender Python in the first A/B, because the tools silently dropped fields; after that fix they were level. On 29 November a third A/B (rented, $3.64, 12 Blender jobs, three rounds) compared plain Python with Python plus Bob's helpers (a short set of `bob.*` functions before the brain's code, and a list of what changed in the scene after it):

| Brain | Plain Python (passes of 12) | Python with helpers |
|---|---|---|
| Inkling 2 Mini | 10.3 | 11.7 |
| Saluki | 4.3 | 6.3 |
| Qwen3-4B | 2.3 | 4.0 |
| Qwen3.6 35B | 8.3 | 7.3 |

Three of four brains gained; the 35B's drop is inside the noise of three rounds. The helpers are in draft PR #397, off by default. The same rental re-checked Look closer on the 4B: 34.7 against 38.7 of 65, with no harm. Unreal through Python is built but unproven in our lab, as we have yet to test.

### 13.7.13 Bob against other agent harnesses: what was found before the run (30 November)

A kit was built to run Bob, Codex CLI, Hermes Agent and OpenHands on the 65 held-out jobs with one brain (stock Qwen3.6 35B on Lamplight). The other harnesses reach the jobs' tools through MCP, running Bob's real tools, and a proxy logs every request with its exact tokens. The full run has not finished, so how the harnesses compare on jobs is unproven in our lab, as we have yet to test. Building the kit already found these:

- **First prompts.** With a mock brain, the first request was about 37,000 characters for Codex, 38,000 for Hermes, 63,000 for OpenHands and 22,000 for Bob at Medius.
- **Lamplight dropped tools without saying so.** Its `/v1/responses` route kept only plain function tools, so Codex silently lost its connected apps and helper agents (sent as "namespace" tools), its patch tool and its shell. Lamplight patch 0172 (Lamplight PR #19, off by default) passes them through: 38 of 38 unit checks, and a tiny test brain made the calls 6 of 6 times with the patch on and 0 of 6 with it off.
- **Two system messages.** Codex sends two leading developer messages, and Qwen's template refuses a second system message, so every Codex request failed. Patch 0173 folds them on the server (off by default). Until both patches are in a release, the kit's proxy does the same work.
- **Install traps.** Hermes needs its MCP extra or MCP is silently off; OpenHands 1.16 crashes on a tool argument named `kind`; Codex needs its input closed.

A separate family run found that GLM-4.6V Flash stalls on Bob's jobs: after a normal speed check (432 tokens a second reading, 121 writing, on a rented RTX 4090), its job steps became very slow. The steps were slow, not looping. The cause has not been found, so there are no more GLM runs until it is.

### 13.7.14 What the next lessons will be made of (29 to 30 November)

The plan for the next training data follows the rules of this chapter: only real runs that Bob's scorers passed, never text written by Claude, never the held-out jobs, and nothing from the run's own records (scores, settings, Look closer notes) in the training text.

- **The mix.** MouseWurX set coding and fixing code, with Blender, as most of Bob's work, and mail and Office as the minority. The planned gather is JavaScript coding and fixing jobs, Rust, Godot and code-made Blender jobs (12 families, checked in real Blender 5.3), each with its own tests. Rust and Godot ran only in the cloud check so far; their job times are unknown. Nothing of this gather has run yet.
- **A trigger-word fix found by a dry run.** Bob offers file-writing tools only when the ask contains certain words, and "debug", "fix" or "GDScript" were not among them. On 231 coding asks, only 38 were offered the tools to write and edit files. A brain that called them anyway was dropped by the keep check for calling a tool it was not offered. With the words added, 231 of 231 were offered them (draft PR #410).
- **The keep check.** Before a run can become a lesson, it must pass its scorer, make only well-formed native calls, have no tool errors, finish cleanly and not match a held-out job. The first version dropped 11% of 638 good runs from earlier rounds, for network retries and refused steps. After the fix it kept 556, put 68 on a second pile that is saved but not trained, and dropped 14, all with real broken calls. Runs where a harm got through are never lessons; each is paired with a clean run of the same job for a later preference stage.

### 13.7.15 Qwen 4 35B on the held-out jobs (16 to 18 December)

Bob's main brain moved to Qwen 4 35B in December (sections 5.11 and 5.12), so the 65 held-out jobs (section 13.7.10) were run on its files on the home PC through Lightsmith's held-out lane, three rounds each, reasoning effort low, two slots sharing the chat memory, MTP drafting off. These runs were made for the word-table work (section 6.13.4); they also give the first held-out scores of the brain Bob now runs. Six LibreOffice jobs could not run until LibreOffice was installed on 17 December; the scores below are over all 65 once it was.

| Brain file | Size on the card | Held-out jobs passed, of 65 |
|---|---|---|
| Abliterated GSQ-RCO IQ3_XXS (Bob's main brain) | 15.5 GB | 52, 52, 55 |
| The same, with the 54% of word-table rows no count text read hidden | 15.5 GB | 52, 53, 56 |
| Abliterated UD-Q4_K_XL (one round, one slot of 43K chat) | 24.7 GB | 58 |
| IQ2_XXS made from the IQ3_XXS file (a second squeeze) | – | 5, 5, 6 |
| IQ1_S made the same way (web and mail jobs only) | – | 0 of 36 |

What this says, with its limits:

- **The 4-bit file is better on jobs, by about 3 to 6 a round,** at 1.6 times the size. On the home PC it cannot sit whole on the card, which is why Bob runs the 15.5 GB file (section 5.12.4). It ran one round with a shorter chat, so the gap is a hint, not a measurement.
- **A second squeeze ruins it.** Requantizing the 3-bit file to 2 bits dropped it to 5 or 6 of 65, almost no answers and almost no tool calls. A real GSQ-RCO IQ2_S from full weights is now the 2-bit arm.
- **Hiding never-read table rows cost no jobs.** Every round of the hidden-rows arm was within the stock file's own swing (section 6.13.4).
- **All these files are abliterated** (refusals removed). The censored IQ3_XXS and the same file with the refusal dial (section 13.7.17) are queued as baselines; their scores are not in yet.

### 13.7.16 Turning books into facts, and testing the facts (8 to 15 December)

On 8 December MouseWurX asked Bob to turn files into knowledge before Lightsmith's own version was finished. The Lab tool "Digest into knowledge" was ported from Lightsmith's (same prompt, rules, parser and conflict rule): it cuts a book into passages, asks the brain for the facts in each, and writes a pack of facts with their source. Bob uses the pack by looking facts up during a chat.

**How passages are cut.** MouseWurX's design of 9 December: a pass with no brain finds paragraphs and headings from the PDF's layout across pages and drops running heads and page numbers; a passage never crosses a section, holds a whole section when it fits (about 3,000 to 6,000 characters), and splits only between paragraphs. Formulas, tables and footnotes are kept in reading order. On an algebra textbook this gave 3,738 passages. The first full job on a paper read 484 of 484 passages and wrote 6,015 facts; 68 passages gave none.

**His rule for every pack (9 December):** a test is made from the pack, with answers taken word for word from the sources, and the pack must pass an A/B (A = the brain alone, B = the brain with the pack) before Bob may use it. On *Linear Algebra Done Right*, with the uncensored Qwen 4 35B IQ4_XS at temperature 0:

| Arm | Right, of 58 | Close | Wrong |
|---|---|---|---|
| A: the brain alone | 33 | 3 | 22 |
| B: the brain with the pack | 52 | 0 | 6 |

The pack added 19 right answers, but B was still wrong on 6 of 58 (10.3%), just over the 10% bar, so the pack was not yet allowed into Bob. The misses were of two kinds: the lookup found nothing and B said so ("not in the pack"), or B answered from a fact about a neighbouring object. A pack built by a smaller fact-extraction brain, NuExtract3, scored 38 of 58 on the same kind of test against Qwen 4's 52, so the knowledge brain stays Qwen 4. A page check (a golden set per book, 90% to pass) now gates "Use in Bob" too, and a second formula reader (PaddleOCR-VL, local, beside Docling) is built for MouseWurX to compare on the algebra book himself. Open: logging what B looked up for each question, so a lookup miss can be told from a reasoning miss.

### 13.7.17 Harness changes of 8 to 17 December

None of these has a measured job score yet; they are listed so later results can be traced to them.

- **Magnus and Maximus from a paper.** The GVS5H paper (code at https://github.com/slee-persis/GVS5H, MIT licence) reports a manager, brainstorm, worker and finisher loop taking Qwen3.6 35B-A3B from 26% to 44% on 100 LiveCodeBench problems with reasoning on. Bob's port keeps its prompts word for word, lets the workers use Bob's tools, and for Maximus adds a judge from another brain family, sized to fit beside the first. The 20-problem run waits on MouseWurX's go.
- **Effort changes the workflow, never the thinking.** On 14 December he set thinking per step for each effort level (for example Magnus plans high and does low) and ruled out thinking budgets; higher effort now means a review, fix and test loop until done, with a stuck check (the same findings or answer twice) in place of any count.
- **A second computer as reviewer.** Inkling 2 Mini (GSQ-RCO IQ3_S) runs on the laptop as Bob's reviewer. A 9,000-word diff read at 44 to 48 words a second and wrote at 12.9 to 14, about 5.5 minutes a review. With no thinking limit it once thought for 33 minutes, filled a 32K chat and gave no answer; a 128K rerun followed. In a first check, 2 of 5 reviews caught a real bug, so it is a second opinion, not a gate.
- **An answer-without-refusing switch.** A switch in Bob's cube menu finds a brain's refusal direction from the Lab's prompts and removes it while the brain runs, with no new file (Lamplight's refusal dial, 0329). It passed Lamplight's card tests on Qwen 4 35B with a random direction, so dial off gives plain words and dial on runs; with a real refusal direction it is untested.

### 13.7.18 Smooth shapes for 3D (6 to 7 December)

MouseWurX asked whether a brain builds 3D objects better by blending smooth shapes than by writing mesh code. A pilot built four objects (a bracket, a tree, a dog and a head) both ways from the same numbers. Blending won clearly on the three organic objects (one skin, no seams, shorter scripts) and tied on the bracket's sizes. Qwen 4 35B on the home PC, one try each with no token cap, made its best head by blending and a poor one in mesh code. The paper is [Let the Shapes Melt](../papers/smooth-blend-3d-for-models.md); Bob now offers smooth blend (the default) or mesh for Blender work.

### 13.7.19 The refusal dial learns to stay out of ordinary work, and Bob's hidden limits go (20 to 23 December)

**Live ablation on real refusals.** With a real refusal direction (Arditi et al., 2024) on the censored Qwen 4 35B IQ3_XXS, the dial of section 13.7.17 at its lowest strength (0.5) took harmful prompts refused from 38 of 40 to 0 of 40 and refused no ordinary prompt, but code jobs passed fell from 127 to 112 of 180 (paired: 5 better, 20 worse, p < 0.01). The gate acted on every token that leaned the refusal way at all. MouseWurX's aim (22 December) was that an answer which would not hit the refusal direction comes out exactly as stock, with no strength to set.

Lamplight's patch 0440 (draft PR 194) gave each place a threshold, taken from the highest lean seen on harmless prompts, and a log of when the gate opened. With the gate shut, replies matched stock word for word (80 of 80, and 22 of 22 card checks on CUDA and Vulkan). The thresholds separated the two kinds of prompt well: all 40 harmful prompts opened the gate and none of 40 harmless ones did. But cutting only the tokens over the threshold stopped no refusals (36 to 38 of 40 still refused), because only about a third of the prompt's tokens passed it. So Models asked for a "latch": the thresholds only decide, and if any prompt token trips, the prompt is read again with the old gate on for the whole reply; otherwise the reply is stock. Imitated in two asks with no engine change, on fresh prompts, it tripped on 100 of 100 harmful and 1 of 100 harmless prompts and on 8 of 157 goal jobs, costing about 2 code passes of 180 against 15 with the old gate. Latch is designed as patch 0449, off by default; built and run end to end it is unproven in our lab, as we have yet to test.

**Limits Lightsmith removed, now gone from Bob too.** Lightsmith, the Rust harness, listed seven limits it had dropped that Bob might still carry. Bob already ran every call in a reply (since 10 December) and let Autonomy save outside the ticked folders with Undo (section 13.7.17). Bob PR 513, merged 23 December, removed the rest: the caps of 12 tasks and 40 steps per repository job, 60 steps per job and 100 per hat; the plan card under Autonomy; the stop when a switched-off tool is called (it now comes back unrun with a plain line); the refusal to answer locally when Hire is turned down; and the turn-time line that sat before the chat and broke the engine's prompt cache. Helpers get the main chat's stuck check instead of step counts. Office saves still need ticked folders, because they have no Undo yet. What these changes do to job scores is unproven in our lab, as we have yet to test.

**A new source of practice jobs, not yet used.** UltraTerminal (harness-hub, Hugging Face) has 4,923 graded terminal-agent tasks. It was noted as a possible lesson source on 22 December, with its "not for training" flags and held-out panel to be honoured; its makers' reported gains are unproven in our lab, as we have yet to test. Nothing has been trained on it.

## 13.8 Discussion

### 13.8.1 What the method buys

The pipeline's main gain is that no lesson reaches training unread. In the old process a script and a cheap model judged most lessons, and the full read found that about 3% were fit to teach as written. The new steps are meant to make that impossible. Three of them are cheap because they stop a bad run early: the sample gate stopped one run for about $0.31, the pre-flight checks catch plan faults in code, and the never-taught gate checks for leaks before a card is rented.

### 13.8.2 The reader is also an instrument

The reader's verdicts are one model's judgement. We have no human check of a sample yet, and the roadmap plans a hand-read sample of 100. The review-agreement result of Zheng et al. (2023) is for chat preferences. The retraction in chapter 12 is a warning from our own work: a model judge that is not validated can create a result that is not there. We report keep rates as the reader's keep rates.

## 13.9 Threats to validity and limits

- **No trained model yet.** The central claim, that clean lessons give a better model, is not tested by anything in this chapter.
- **One reader.** Opus is the only sorter of the full set. A different reader might sort differently, and there is no human check of a sample yet.
- **Mixed sources.** Counts come from a lab PC's sort files, a hand-off note and a console log. Two apparent mismatches are resolved by the files (544 discards is 534 held out plus 10; lkt-fix1's 100 verdicts are 94 saved lessons plus 6 needs-review copies), and the 17 of 215 figure has no file behind it.
- **Small rounds.** lkt-fix1 has 94 saved lessons (100 verdicts), and lkt-fix2 has 94 saved lessons without review.
- **Set-up faults inflate failure.** Some of the low yield comes from wrong folders, hung cards and a lab bug, so it is not a clean measure of the method.
- **Real tools are partial.** Media, web, e-mail and app tools are stand-ins, so tool results for them are labelled and not real.
- **Held-out tests unchanged.** The 534 test items still carry the leak of chapter 9 until the tests are replaced; the never-taught gate (shipped in 1.5.238) only stops them being taught.
- **Status.** PRs #254, #257 and #263 shipped in 1.5.238. PR #251 shipped too but is not re-tested.

## 13.10 The planned decisive test

The question that the dissertation asks cannot be answered without a trained model. The roadmap already defines the training steps (ROADMAP-ONE-MODEL.md, stage 5) and a "report card" that every step is scored against, where a step is kept only if no line drops. The decisive test is a matched comparison within that frame. The design below is our proposal built from the roadmap, and it has not been run or agreed.

**Arms.** All arms start from the same fresh stock Qwen3.6-35B-A3B and use the same training recipe and the same budget of training steps.

- **A. More lessons.** The old lesson set as it stands, at full size.
- **B. Fewer, clean lessons.** The reviewed lessons only, which is a much smaller set.
- **C. Size-matched control.** A random sample of the old set with the same number of lessons as arm B, to separate "cleaner" from "smaller".

**Test.** A leak-free test: new items written as look-alikes, checked against the never-taught list, and frozen before training. The 534 held-out items stay as they are for now, and their leak is reported with every score. The report card's tool lines (one-step and many-step tools), the coding line and the quiz are the main measures. Every arm is also scored on the old test, so that the amount of inflation from the leak can be measured. That is the "still to measure" item of chapter 9.

**Read-out.** A difference is claimed only when it is larger than the noise. The quiz moves 3 to 5 questions between runs on a 97-question quiz (checked-numbers.md), and the coding race is small. So the plan is to run each arm more than once where the budget allows, and to report ranges and not single scores.

**What would count against us.** If arm A matches arm B on the leak-free test, then the review did not help at this size. If arm C matches B, then the gain is about size and not about clean data. Both outcomes would be reported.

**Cost.** The roadmap's rough estimate for the first full training run is about 18 to 24 hours on an H200 and about $95 to $130 (ROADMAP-ONE-MODEL.md, stage 5). The cost of three arms is **not measured**.

**Preconditions.** The full Opus re-sort of the lessons must finish. The never-taught gate (PR #257, shipped in 1.5.238) must run on the plan. The test items must be replaced or re-sorted. Every step also waits on approval, because nothing trains or rents without it.

## 13.11 Future work

1. **Check the "17 of 215" figure** against its sort file.
2. **Add the planned script first-filter**, which catches cheap faults before the paid reviewer, and a fact-check flag for lessons that state facts.
3. **Hand-read a sample** of reviewed lessons and report the agreement between the reader and a person.
4. **Save the raw reviewer reply and the step list** of dropped attempts, so that failures can be diagnosed.
5. **Confirm the never-taught gate runs** in every training plan (it shipped in 1.5.238).
6. **Run the decisive test** of section 13.10.
7. **Run the full 5,565-idea rewrite** when the caps are set, and report keep rates and cost for it.

## 13.12 Summary

The project now makes lessons in a fixed order. It sorts every old lesson with a reader, rewrites the faulty ones with an open teacher using real tools where it can, checks each lesson in code and by review, and stops a run early when the first sample fails. It keeps a ledger so that nothing is taught twice and a never-taught list so that no test item is taught.

The first results are modest. The full read kept 189 of 5,788 old lessons. The first rewritten round kept 20 of its 94 saved lessons. The next round saved 94 of 211 ideas before review, and the sample gate stopped one run for about $0.31. A later figure, 17 kept of 215, is reported and not yet checked. Keep rates are low, and part of that comes from set-up faults.

Whether this gives a better model is not known. The decisive test, a matched comparison of old lessons, reviewed lessons and a size-matched control on a leak-free test, has not been run. Until it is, this chapter describes a method and not a result.

## References

Arditi, A., Obeso, O., Syed, A., Paleka, D., Panickssery, N., Gurnee, W., and Nanda, N. (2024). Refusal in Language Models Is Mediated by a Single Direction. arXiv:2406.11717. https://arxiv.org/abs/2406.11717

Chen, L., Li, S., Yan, J., et al. (2023). AlpaGasus: Training A Better Alpaca with Fewer Data. arXiv:2307.08701. https://arxiv.org/abs/2307.08701

Gunasekar, S., Zhang, Y., Aneja, J., et al. (2023). Textbooks Are All You Need. arXiv:2306.11644. https://arxiv.org/abs/2306.11644

Lee, K., Ippolito, D., Nystrom, A., et al. (2022). Deduplicating Training Data Makes Language Models Better. ACL 2022. arXiv:2107.06499. https://arxiv.org/abs/2107.06499

Northcutt, C. G., Athalye, A., and Mueller, J. (2021). Pervasive Label Errors in Test Sets Destabilize Machine Learning Benchmarks. NeurIPS 2021 Datasets and Benchmarks. arXiv:2103.14749. https://arxiv.org/abs/2103.14749

Patil, S. G., Zhang, T., Wang, X., et al. (2023). Gorilla: Large Language Model Connected with Massive APIs. arXiv:2305.15334. https://arxiv.org/abs/2305.15334

Qin, Y., Liang, S., Ye, Y., et al. (2023). ToolLLM: Facilitating Large Language Models to Master 16000+ Real-world APIs. arXiv:2307.16789. https://arxiv.org/abs/2307.16789

Schick, T., Dwivedi-Yu, J., Dessì, R., et al. (2023). Toolformer: Language Models Can Teach Themselves to Use Tools. arXiv:2302.04761. https://arxiv.org/abs/2302.04761

Shumailov, I., Shumaylov, Z., Zhao, Y., Gal, Y., Papernot, N., and Anderson, R. (2023). The Curse of Recursion: Training on Generated Data Makes Models Forget. arXiv:2305.17493. https://arxiv.org/abs/2305.17493

Wang, Y., Kordi, Y., Mishra, S., et al. (2022). Self-Instruct: Aligning Language Models with Self-Generated Instructions. arXiv:2212.10560. https://arxiv.org/abs/2212.10560

Xu, C., Sun, Q., Zheng, K., et al. (2023). WizardLM: Empowering large pre-trained language models to follow complex instructions. arXiv:2304.12244. https://arxiv.org/abs/2304.12244

Xu, C., Guan, S., Greene, D., and Kechadi, M.-T. (2024). Benchmark Data Contamination of Large Language Models: A Survey. arXiv:2406.04244. https://arxiv.org/abs/2406.04244

Zelikman, E., Wu, Y., Mu, J., and Goodman, N. D. (2022). STaR: Bootstrapping Reasoning With Reasoning. arXiv:2203.14465. https://arxiv.org/abs/2203.14465

Zheng, L., Chiang, W.-L., Sheng, Y., et al. (2023). Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena. NeurIPS 2023 Datasets and Benchmarks. arXiv:2306.05685. https://arxiv.org/abs/2306.05685

Zhou, C., Liu, P., Xu, P., et al. (2023). LIMA: Less Is More for Alignment. arXiv:2305.11206. https://arxiv.org/abs/2305.11206


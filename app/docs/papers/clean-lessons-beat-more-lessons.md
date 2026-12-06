# Clean Lessons Beat More Lessons

### A Hypothesis the Evidence Points To: Faults, Leaks and Filters in Synthetic Agent Training Data

**MouseWurX** · Draft, 6 December 2026 · Drawn from chapters 7, 8, 9, 13 and 15 of the dissertation ([ch07](../dissertation/ch07-study1-hand-off-habit.md), [ch08](../dissertation/ch08-study2-full-read.md), [ch09](../dissertation/ch09-study3-test-leaks.md), [ch13](../dissertation/ch13-making-clean-lessons.md), [ch15](../dissertation/ch15-conclusion.md))

> **Status: draft for review.** Every number below is taken from the dissertation, the model-lab rules or the published dataset card, and Appendix A names the source of each. **The decisive test has not been run.** No fresh stock model has been trained on the clean set and scored on leak-free held-out jobs. The title is a hypothesis the evidence points to. It is not a result.

---

## Abstract

Bob's training lessons were written by a model playing the agent. We read them all. A full read of 5,788 tool lessons by a strong reviewer kept 189 as written (3%), while scripts had removed only 231 of 9,059 lessons. The faults were the kind that counting cannot see: tool results no real tool returns, calls that "succeed" with wrong arguments, and private details. A cheaper reviewer let most of them through.

One fault was found by accident. In the first 717 coding lessons, 263 (37%) answered by handing the job to a coding tool with a pretend result. A full healing pass on those lessons left coding where it was (6 of 13 on a coding race, 3 of 6 on a quick code test). A later model healed on rewritten coding lessons scored 9 of 13 and 6 of 6. **This is not evidence that the lessons alone caused the lift.** The later model also kept more experts (208 against 176), and its lesson set was larger and trained for more tokens (63.4 million against 35.5 million). We cannot separate these changes. Each score is a single run on a small test. Saved reports show the habit in the models' own tool choices: the model healed on the hand-off lessons handed off unasked 12 times in 314 turns, against 3 for the same cut without them, but the clean-lessons model also handed off 12 times, so cleaning the coding lessons alone did not remove it.

A second finding makes older scores suspect. Of 534 held-out tool items, 519 appear word for word in training-side lesson files. We have counted the leak but not measured how much it inflated any score.

From these findings we built a method: real jobs run in a sandbox, kept only if the tool calls are clean, the job was done well and the answer is right; the poisoned lesson sets of 8 to 14 November excluded; held-out jobs never used as lessons; and a deterministic sha256 split. The current inventory is 3,145 lessons (1,031 in the training third, 2,114 in the heal two-thirds), plus about 180 from 3 and 4 December proof runs not yet in the split. The test that would settle the title has not been run, and Section 7 lists what it needs.

---

## 1. Introduction

A common view of fine-tuning data is that quality matters more than volume. LIMA fine-tuned on a small curated set (Zhou et al., 2023). AlpaGasus filtered a 52,000-example set down to 9,000 and reported a better model (Chen et al., 2023). Both measured chat quality. We work on agent lessons: conversations in which a model calls tools, reads real results and answers. In that setting a lesson can be well formed and still wrong, and a script cannot tell.

Bob is a local assistant app. Its smaller models ("Bobs") are cut from a large mixture-of-experts model by removing experts, then healed: retrained so that the cut model matches the full model's next-word odds on a set of lessons. A heal copies its lessons, so whatever is wrong in them is copied too.

This paper pulls one thread through four studies and a method.

1. **Faults.** Synthetic agent lessons hold many faults that scripts and cheaper reviewers miss (Section 3).
2. **A habit.** One fault, hand-offs in coding lessons, coincided with coding not improving, and clean replacement lessons coincided with a lift. The comparison is confounded (Section 4).
3. **Leaks.** Almost every held-out tool item had a copy in a training-side file (Section 5).
4. **A method.** Real jobs, a three-part keep filter, excluded poisoned sets, held-out jobs never used as lessons, and a deterministic split (Section 6).
5. **A gap.** The decisive test has not been run (Section 7).

We keep the claims small. Counts of lessons and files are strong. The link from a lesson fault to a trained model's behaviour rests on one case and is weak to moderate. The title is the hypothesis that case supports.

## 2. Setting

**Models.** The base model is Qwen3.6-35B-A3B. Riker is a cut of it. Riker v1 and v2 keep 176 of 256 experts per layer; the later "clean lessons" Riker keeps 208. Chapter 7 gives the builds in full (Table 1).

**Lessons.** Lessons were written by the full Qwen3.6 model from Bob's real system prompt and tool list, with neutral names and no one's real chats. The main tool set had 6,322 lessons across 20 set files, of which 534 were held out as test items (ch08, section 8.3.1).

**Reviewers.** Haiku is the cheaper reviewer and Opus the stronger. Both sorted lessons into keep, fix (a small change), repair (a rewrite) or discard.

| Build | Experts kept | Lessons | Training | Source |
|---|---|---|---|---|
| Riker v1 | 176 of 256 | Bob's own lessons, 3,616 kept | stopped by the clock before the full pass | ch07, 7.4.1 |
| Riker v2 | 176 of 256, same list | Bob's lessons plus 717 coding lessons | full pass, 524 of 524 steps, 35.5M tokens | ch07, 7.4.1 |
| Riker (clean lessons) | 208 of 256 | rewritten coding lessons plus new skill sets | full pass, 929 of 929 steps, 63.4M tokens | ch07, 7.4.1 |

*Table 1. The three Riker builds.*

**Tests.** The coding race is 13 coding tasks, run with thinking on and off. The quick code test is 6 short coding tasks scored by whether the code runs. Each cell below is one run. One race task is about 8 percentage points, and the repository's own note calls 6 of 13 against 8 of 13 "within one-try noise" (ch07, section 7.3).

## 3. What a full read finds

### 3.1 Scripts find little

A script pass over the first lesson sets removed 231 of 9,059 lessons: 73 duplicates, 123 with no final answer, 28 calling unknown tools, 6 loops and 1 empty. That is 2.5% (ch08, 8.4).

### 3.2 A full read finds almost everything

Haiku sorted every tool lesson, and then Opus read all 5,788 that were not held out. Opus's verdict replaced Haiku's. The 534 held-out items were set aside up front.

| Verdict | Lessons | Share of 5,788 |
|---|---|---|
| Keep as written | 189 | 3.3% |
| Fix (small change) | 1,381 | 23.9% |
| Repair (rewrite) | 4,208 | 72.7% |
| Discard | 10 | 0.2% |

*Table 2. Opus verdicts on the 5,788 tool lessons (ch08, 8.6.1; shares are our division). Against all 6,322 tool lessons, 189 is 3.0%.*

![Figure 1: Opus verdicts on the 5,788 tool lessons](figures/clean-lessons/full-read-verdicts.svg)

Opus changed 1,922 of Haiku's verdicts. Of Haiku's keeps, Opus moved 533 to fix or repair and 23 verdicts the other way (ch08, 8.6.2). Had the project stopped at the cheaper reviewer, it would have kept 582 lessons as written. The two figures are not an exact pair (ch08, 8.7). A keep from the cheaper reviewer is weak evidence.

The published dataset card gives a second view: in the other tool sets (2,846 lessons read), Opus kept 474 (17%), asked for a fix on 1,115, a repair on 1,226 and a drop on 31. As shares of those 2,846 lessons, the faults were: made-up tool results 40%, private details picked up from the prompt 28%, a wrong tool step 23%, claims the results do not back up 20%, writer notes leaking into the reasoning 17%, and looping reasoning 14%. These add to more than 100%, so a lesson can carry several faults.

The faults share two traits. They are invisible to a script that checks form, because the call parses and the result is well formed. And they need knowledge of the real system: what a tool returns and what its limits are. A likely cause is that the writer had Bob's tool list but not Bob's real tool behaviour, so it invented plausible results (ch08, 8.6.4). The files do not test this.

The base set was also thin on real tool work. Of 8,992 base lessons, 2,903 called a tool, 954 used two or more steps, and 46 of Bob's 93 tools appeared at all. The hand-off tool `ask_specialist` was the most-called tool, with 319 calls (dataset card).

### 3.3 Mending did not work

The project tried having an open teacher rewrite the "fix" lessons. Opus kept 11 of 95 rewrites, and the teacher's own reviewer was right 36 times out of 120 (dataset card). The project stopped editing old lessons and ran fresh jobs instead (Section 6).

### 3.4 What this does not show

The full read sorts lessons. It does not show that a model trained on the rewrites is better. No person has checked a sample of either reviewer's verdicts, and the error rates of both are unknown. The read covers tool lessons only, so the 3.3% must not be applied to chat or thinking lessons (ch08, 8.9).

## 4. One fault, one habit, one confounded lift

### 4.1 The hand-off fault

After a full healing pass on the 717 coding lessons failed to improve coding, the project read the lessons (ch07, 7.4.2). It was a count and a read of the file, not a trained classifier.

| Property of the 717 coding lessons | Count |
|---|---|
| Hand the job to Bob's coding tool with a pretend result | 263 (37%) |
| Direct answer with code in it | 197 |
| Everything else, by subtraction | 257 |
| Requests under 40 characters | 171 |

*Table 3. The audit of the 717 coding lessons (ch07, 7.4.2). The 257 is our subtraction.*

The hand-off lessons were well formed. They ended in an answer and called a real tool. Counting would not have found the fault. Spotting it means knowing that the coding tool would not have returned that result, or that the user wanted the code in the chat.

### 4.2 The result

| Test | Full Qwen3.6 35B | Riker v1 | Riker v2 | Riker (clean lessons) |
|---|---|---|---|---|
| Coding race, 13 tasks, thinking on | 12 | 8 | 6 | 9 |
| Coding race, thinking off | 11 | 6 | 6 | 7 |
| Quick code test, 6 tasks | 6 | 4 | 3 | 6 |
| Facts, 20 questions | 20 | 20 | 20 | 18 |
| Tool score, held-out conversations | 67% | 66% | 66% | 65% |

*Table 4. Home-PC results (ch07, 7.5.1; BOBS-OWN-MODELS.md, "The three side by side").*

Coding went from 6 of 13 (v2) to 9 of 13, and from 3 of 6 to 6 of 6. Against v1 the race gain is one task (8 to 9), inside the noise the repository describes. The full model still scores 12. The clean Riker lost two fact answers, and tool use was not hurt.

The healing losses do not tell the builds apart. All three healed to within about 0.03 to 0.04 of the teacher on held-out lessons (ch07, 7.5.2). A set with a copied fault produces exactly this, low loss and no gain, because cross-entropy against a teacher measures how closely the student copies the lessons.

### 4.3 Why the gain is not from lessons alone

This section carries the weight of the paper's caveat. The clean Riker differed from v2 in more than the lessons.

1. **More experts.** The clean Riker kept 208 experts and v2 kept 176. At 208, coding keeps 97% of its routing on average and 92% in the worst layer. At 176 it keeps 93% and 84% (ch07, 7.7.2; BOBS-OWN-MODELS.md, ladder table). Some of the gain could be the bigger cut.
2. **A larger set.** The replacement set had 2,329 clean coding lessons against 717. It also added run-and-fix lessons, 13 other skill sets, and longer requests of two to four sentences.
3. **More training tokens.** The clean Riker saw 63.4 million tokens and v2 saw 35.5 million, about 1.8 times as many (our division).
4. **Not a clean model.** The "clean lessons" Riker was healed on the rewritten coding and skill sets on top of Bob's old base lessons (`out/lessons` in its plan, app/model-lab/forge/plans/riker-v3.json), the same base that later proved poisoned (Section 3). Only its coding lessons were clean.
5. **Single runs on small tests.** The race has 13 tasks and the quick test has 6. The project has not repeated either run.

The clean Riker is a bundle of changes, and the study cannot separate them. The re-cut also kept more experts than v1 and v2, which is why the dissertation says the gain "cannot be put on the lessons alone" (ch15, 15.2.2).

### 4.4 Was it the cut?

One alternative is that the cut, not the lessons, held coding back. At 176 experts, the old keep list kept 92.0% of coding's routing (worst layers about 82%). The per-skill rule at the same size keeps 93% on average and 84% in the worst layer. The two were within about a point and about two points (ch07, 7.6). So the corrected rule at 176 would not have protected coding much better. The journal's conclusion is that the v2 coding gap was the lessons and not the cut at that size.

This argument is supportive and not conclusive. It does not say that 32 more experts per layer gain nothing. We also note that the model-lab notes written at the time of the v2 result gave the cut as the likely limit, and a later section of the same file gave the lessons (BOBS-OWN-MODELS.md, "The three side by side" and "What went wrong with the first cut"). We follow the later section, which rests on the coverage count.

### 4.5 The habit, where the files let us see it

The dissertation counted hand-offs in the lessons only, and called the habit an inference (ch07, 7.7.2). On 6 December we mined the saved reports for the models' own choices (data/clean-lessons/README.md). Two findings matter.

**The coding race could not show a hand-off.** The race harness sends its coding tasks with no tools offered, so no model could call a tool there. Every failed race answer still ran far enough to define its function, and failed on an assertion, a type, value, key or memory error, or the token cap. None failed the way an answer with no code would. So v2's 6 of 13 was not caused by handing the race tasks off: on the race, v2 wrote code and the code was worse. The raw answer text is gone (the harness wrote it only to a temporary folder), so we cannot read it.

**The tool score can.** The tool score replays 196 held-out conversations (314 turns) and lists each turn where a model's tool choice differs from the reference. We counted the turns where a model called the hand-off tool `ask_specialist` although the reference turn did not call it.

| Model | Unasked hand-offs, of 314 turns | Lessons |
|---|---|---|
| Full Qwen3.6 35B | 4 | none (the teacher) |
| Riker v1 (176 experts) | 3 | Bob's lessons |
| Riker v2 (176 experts, same list) | 12 | Bob's lessons plus the 717 coding lessons |
| Riker, clean lessons (208 experts) | 12 (14 and 12 in two later runs) | rewritten coding lessons plus new skill sets, on top of Bob's lessons |
| Bill v1 | 5 | Bob's lessons |
| Bill v2 | 8 | Bob's lessons plus the 717 coding lessons |

*Table 4b. Turns where the model handed the job off unasked. Full, v1, v2 and Bill: our count from the misses lists in app/docs/forge-runs/benchmarks/, leaving out turns where the reference wanted `ask_specialist` together with another tool. Clean Riker: the 205/314 run cited in BOBS-OWN-MODELS.md, and two later runs at 208/314 (data/clean-lessons/README.md, section 3).*

![Figure 2: unasked hand-offs per model, of 314 held-out turns](figures/clean-lessons/unasked-handoffs.svg)

Riker v1 and v2 share a cut, a keep list and a base set; the main difference is the 717 coding lessons, and v2 hands off four times as often (12 against 3). Bill moves the same way (8 against 5). That fits the lesson count. **But the clean Riker hands off just as often as v2 (12).** Its coding lessons had the hand-offs removed, yet it still kept Bob's old base lessons, in which `ask_specialist` was the most-called tool (Section 3.2). So by this count, cleaning the coding lessons did not remove the habit. It also means that the clean Riker's coding gain did not come from handing off less in these conversations.

These counts are weak evidence. They are small, each is one run, `ask_specialist` covers every specialist and not only coding, and v1 was only partly healed. The clean Riker's run was served from a rented card, and the scoring script was reorganised between the runs, so the scoring rule is not verified to be identical. The conversations, tool text and turn counts were the same for v1, v2 and the clean Riker (196 conversations, 123 tool turns, 191 no-tool turns, one tool-text file last changed before every run).

## 5. Leaks in the test

The project held out part of its lessons as a test. The rule was a fixed 5% of lessons chosen by the MD5 hash of the lesson's idea id (ch09, 9.3.1). A script then searched every training-side lesson file for each held-out request.

| Held-out source | Items | Exact copy | Same first 60 characters only | No match |
|---|---|---|---|---|
| Riker calibration questions | 308 | 307 | 0 | 1 |
| hf-upload-folded, held-out file | 73 | 73 | 0 | 0 |
| lessons-gptoss, held-out file | 66 | 52 | 7 | 7 |
| main lessons set | 82 | 82 | 0 | 0 |
| lessons-coding-2, raw | 5 | 5 | 0 | 0 |
| **All** | **534** | **519** | **7** | **8** |

*Table 5. The leak count (ch09, 9.4.1). "No match" is our subtraction.*

519 of 534 (97.2%, our division) appear word for word. Of the 82 held-out items in the main lessons set, 81 were first found in the conversation files of one 12 November run (ch09, 9.4.2). The likely mechanism is that a hash of the id cannot see the request. The same request written again under a new id has a 95% chance of landing on the training side. That is arithmetic from the 5% rate and not a measurement (ch09, 9.6).

The held-out items were also faulty. Haiku sorted 148 as keep, 381 as fix and 5 as discard, and Opus's spot-check of 27 items agreed with Haiku on 25 (ch09, 9.5).

**Exposure per build (counted 6 December).** A per-build audit listed every copy, not only the first, inside the lesson folders each Riker build read (data/clean-lessons/README.md, section 1). Riker v1's folders held none of the 534 items, v2's held 14 and the clean Riker's held 164, all exact. Every one of those copies carries an idea id that the trainer's own 5% hash holds out, so if the builds trained through that split with unchanged ids, none of the copies reached training. The 196 tool-score conversations are a different case. None is copied in v1's or v2's folders. Six are copied in the clean Riker's folders (5 exact, 1 near) under ids the trainer does not hold out, so the clean Riker most likely trained on 6 of the 196 conversations it was scored on. Its tool score of 65% may be slightly flattered by that; v1's and v2's are not, by this check. The folders were read as they are today, not as they were on each build's date.

![Figure 3: held-out test items with a copy in each build's lesson folders](figures/clean-lessons/leak-exposure.svg)

**What this does not show.** The count shows copies in files. It does not show that any model trained on a copy, because the files do not say which model read which file. It also does not show how much any score was inflated, because no model has been re-scored. The coding race and the quick code test are not among the 534 items, and whether they leaked into lessons has not been checked (ch09, 9.7.1). Comparisons across different lesson sets, such as v2 against the clean Riker, do not cancel the exposure the way a same-lessons comparison would (ch09, 9.7.2). The tool-score differences of 1 point in Table 4 are inside the noise anyway.

The rule drawn from this is that earlier scores on those items cannot be trusted without a re-score. The dissertation does not claim that any result is wrong because of the leaks.

## 6. The method that followed

The method changed in two steps. First, the project built a pipeline that rewrote faulty lessons with an open teacher (ch13, 13.4). Its early rewrite rounds had low yields. The first round, lkt-fix1, had Opus keep 20 of its 94 saved lessons (about 21%, our arithmetic). A later sample gate stopped one round after 1 of 10 ideas saved (ch13, 13.5.2). The dataset card records that the project stopped editing old lessons after the mending result above and ran fresh real jobs instead (dataset card); the files do not say how much the pipeline rounds weighed in that choice.

### 6.1 Real jobs, not written lessons

A model does each job from scratch through Bob's real loop and real tools, in its own throwaway test world with real files and web searches that really ran. Every step is kept. Opus graded every run, and only runs it graded "keep" became lessons. No answer was written or edited by hand or by another model (dataset card). The published clean set of 16 November has 440 lessons. They came from 1,300 jobs, of which Opus kept 597. 157 of those were left out: 105 repeats, 19 not in the locked tool shape and 33 held out (dataset card).

### 6.2 The filter

The model-lab rules state the filter in one sentence: a lesson is used only if it has clean tool calls, the job was done well, and the answer is right, checked where it can be (model-lab AGENTS.md, Data). The keep check in the lesson plan spells out the pieces. A run must pass its scorer, make only well-formed native calls, have no tool errors, finish cleanly and not match a held-out job. Runs where a harm got through are never lessons (ch13, 13.7.14). The first version of this check dropped 11% of 638 good runs from earlier rounds for network retries and refused steps. After the fix it kept 556, put 68 on a second pile that is saved but not trained, and dropped 14, all with real broken calls.

### 6.3 What is excluded

- **The poisoned sets.** The lesson sets of 8 to 14 November are poisoned. Nobody should train or heal on them (model-lab AGENTS.md, Data). The published dataset card says the same of the old versions, v1 to v3.
- **Held-out jobs.** Held-out test jobs are never lessons (model-lab AGENTS.md, Data).
- **Old models' work.** Nothing made by or scored by an earlier Bob enters the new suite, and training starts from a fresh stock model (ch13, 13.4.2).
- **Test items.** A never-taught gate compares text, not ids, and stops a plan before any card is rented if a lesson holds a test item (ch09, 9.8; ch13, 13.5.3). It shipped in release 1.5.238. It looks forward and does not repair past scores.

### 6.4 The split and the current inventory

Lessons are divided by a hash of their source and id. The rule is `sha256(source:id) % 3 == 0` sends a lesson to the training third. Every other lesson goes to the heal set. New lessons from the "wl3" source added after this split go to the heal set (lesson split manifest, read 6 December 2026). Note that this is a split of lessons between two training steps. It is not a test split. Held-out jobs are kept out of both.

| Source | Heal | Train | Total |
|---|---|---|---|
| clean | 285 | 155 | 440 |
| december | 1,660 | 790 | 2,450 |
| wl3 | 164, plus 5 added at close | 86 | 255 |
| **All** | **2,114** | **1,031** | **3,145** |

*Table 6. The lesson split (lesson split manifest). Totals are our sums of the manifest's counts; the manifest gives 1,031 train ids, 2,114 heal ids and 3,145 in all.*

Two notes. First, a project handoff note gives the heal file as 2,109 lines. The manifest's 2,114 includes the 5 lessons added at close. We report the manifest. Second, the "clean" source holds the published 16 November set: all 440 lesson ids in the manifest match the 440 ids of that set (our check).

| Skill | Lessons | Train | Heal |
|---|---|---|---|
| Mail | 949 | 290 | 659 |
| Rust | 731 | 236 | 495 |
| Godot (scenes and API) | 474 | 160 | 314 |
| Clean real jobs (mixed: clarify, recover, notes, formats, research, tools and more) | 440 | 155 | 285 |
| Blender | 144 | 49 | 95 |
| Office | 128 | 31 | 97 |
| Repository jobs | 102 | 20 | 82 |
| Code puzzles and fixes | 99 | 56 | 43 |
| Python | 50 | 20 | 30 |
| JavaScript | 15 | 7 | 8 |
| Java | 13 | 7 | 6 |
| **All** | **3,145** | **1,031** | **2,114** |

*Table 6b. The split by skill (our count, from the job name in each manifest id).* Mail and Rust together are more than half of the set, and Python, JavaScript and Java together are 78 lessons.

![Figure 4: the clean set by skill, training third and heal set](figures/clean-lessons/lessons-by-skill.svg)

On top of the split, about 180 passed lessons from the 3 and 4 December speed tests are saved but not yet in it, which makes 3,325 in all (model-lab AGENTS.md, Data; project handoff, 6 December). The set is heavy on mail and Rust and light on Python, Java and JavaScript (model-lab AGENTS.md, Data). The notes turn those gaps into the next lesson priorities (model-lab AGENTS.md, Data).

### 6.5 Honest limits on the method

- The pipeline's early rounds were small and had set-up faults that inflated failure (ch13, 13.7.4, 13.9).
- Some of the pipeline's keep figures are reported but not checked against a file. One, 17 kept of 215, is not used here (ch13, 13.7.3).
- The poisoned-set rule is a decision. It is not a measurement of how much each poisoned set harmed a model. How much of each fault the models trained on the old sets carry is unproven in our lab, as we have yet to test (dataset card).
- Opus is still a single reader. No human sample has been checked.

## 7. What would settle it

The title claims that clean lessons beat more lessons. Nothing run so far tests that claim directly. The runs below would. None has been run.

1. **The decisive retrain.** Train a fresh stock Qwen3.6-35B-A3B on the clean set. Train a second on the old set at full size. Use the same recipe and the same budget of steps. Score both on a leak-free test of held-out jobs, with stock Qwen as a baseline. Report the result whichever way it falls (ch15, 15.6.1; ch13, 13.10).
2. **A size-matched control.** Add an arm that heals on a random sample of the old set with the same number of lessons as the clean set. If it matches the clean arm, the gain is about size and not about clean data. If the old set at full size matches the clean arm, the review did not help at this size (ch13, 13.10).
3. **The hand-off ablation.** Heal the old 717 coding lessons with the hand-offs removed, at 176 experts, and compare with v2. This separates the lessons from the cut. It was not run (ch07, 7.7.2).
4. **A same-cut, same-token comparison.** Heal the clean coding lessons at 176 experts, and heal the old set at 208 experts. Match the training tokens across arms. This separates the lessons from the cut and from training length, which Table 4 confounds.
5. **Re-scoring old models on leak-free items.** The free exposure audit has now been run (Section 5); it found 6 tool-score conversations in the clean Riker's training files and none in v1's or v2's. Build a leak-free item set and re-score the models that were scored on the leaked set. The gap is the measure of inflation that Section 5 lacks (ch15, 15.6.2). A free exposure audit comes first. For each past model, list the lesson files its plan used and intersect them with the leak list (ch09, 9.7.3).
6. **Measuring the hand-off habit in model outputs.** Section 4.5 counts it from saved tool-score reports. What is left is a test that offers tools during coding tasks, and a heal whose base lessons are also free of the old hand-offs, to see whether the count falls below v1's.
7. **Repeats and error bars.** Run the coding race and the quick code test more than once per model. The project has no repeat of either. The race's noise is unknown, and the 97-question quiz's noise of 3 to 5 per run cannot be carried over to it (ch15, 15.2.2).
8. **A human check of the reader.** Hand-read a sample of reviewed lessons and report the agreement between the reader and a person. The roadmap plans 100 (ch13, 13.6.1).

None of these has a measured cost in our files for the full design, so we give no estimate.

## 8. Limitations

- **The decisive test is missing.** No model has been trained on the clean set and scored on leak-free held-out jobs. The title is a hypothesis.
- **The one habit result is confounded.** Experts, set size, content and training length all differ between v2 and the clean Riker (Section 4.3).
- **One fault, one model, one family.** Only the hand-off fault has a trained-model result. Almost every result is on Qwen3.6-35B-A3B. Whether the same fault would hurt a dense model is unknown (ch07, 7.8; ch15, 15.3).
- **One reader per pass.** Haiku read once and Opus read once. There is no second Opus reading and no measured self-consistency. Both are from one model family, so shared blind spots remain (ch08, 8.7, 8.9).
- **The audit has one counter.** The 37% figure was a count by the project, with no second reader (ch07, 7.8).
- **Small, self-made tests.** The coding race and quick code test are small and designed by the project. They are not public benchmarks.
- **Leaks.** The size of the inflation is unmeasured, and the tool scores in Table 4 are subject to it.
- **Sources are mixed.** The split manifest and the project handoff are not in the repository. Their numbers were read on 6 December and are listed in Appendix A as such.
- **Untested claims.** That the method yields a better model is unproven in our lab, as we have yet to test.

## 9. Related work

**Quality over volume.** LIMA argued that a small curated set can align a pretrained model (Zhou et al., 2023). AlpaGasus trained on the 9,000 examples a model filter kept from 52,000 and reported a better model (Chen et al., 2023). "Textbooks Are All You Need" did the same for code with curated and synthetic textbook-style data (Gunasekar et al., 2023). Our full read measures how much of one project's synthetic data survives such a filter. Our trained-model evidence is much thinner than theirs.

**Synthetic data and its author.** Self-Instruct had a model write its own instruction data and filtered it (Wang et al., 2023). Gudibande et al. (2023) found that a student copies a stronger model's style faster than its facts. That is why a fault in the author's lessons matters: it is copied with the good parts.

**Tool-use data.** Toolformer, Gorilla and ToolLLM build tool-calling data at scale and mostly check whether a call is well formed and the right API is chosen (Schick et al., 2023; Patil et al., 2023; Qin et al., 2023). Several of our faults sit in the gap between a well-formed call and a correct one.

**Verified tool data and data selection.** APIGen builds function-calling data that must pass three checks in turn: format, a real execution of the call, and a semantic check that the result answers the request. Its 60,000 released entries trained a 7B model to the top of the Berkeley Function-Calling Benchmark, and a 1B model past GPT-3.5-Turbo (Liu et al., 2024a). Our keep filter (clean tool calls, a good job, a right answer) is the same idea arrived at from failure: our made-up tool results are exactly what an execution check catches. Selection work on instruction data points the same way. DEITA matched or beat strong open models with 6,000 selected training samples, over ten times fewer than its baselines (Liu et al., 2024b). LESS found that a selected 5% of the data can often beat the full set on targeted tasks (Xia et al., 2024). These are measured results on public benchmarks, which ours are not.

**Training on model output.** Shumailov et al. (2024) showed that "indiscriminate use of model-generated content in training causes irreversible defects in the resulting models." Our old lessons were written by a model, reviewed by the same kind of model, and then taught to a cut of that model. That loop is a small case of what they warn against.

**Duplicates, contamination and bad test items.** Deduplicating training data reduces memorisation and train-test overlap (Lee et al., 2022). Benchmark contamination is a known threat to evaluation (Xu et al., 2024). Test sets carry label errors that can change which model looks best (Northcutt et al., 2021). Our leak and the faults in our test items are a small, internal case of both.

**Models as reviewers.** A strong model judge agrees with human preferences more than 80% of the time, about as often as humans agree with each other, and has known biases (Zheng et al., 2023). That figure is for chat preferences, and we have no equivalent for a reader sorting tool lessons. Models also recognise and favour their own outputs (Panickssery et al., 2024).

## 10. Conclusion

A full read found that about 97 in 100 synthetic tool lessons were not fit to teach as written, and that scripts found almost none of the faults that mattered. One fault, hand-offs in coding lessons, coincided with coding not improving, and replacement lessons coincided with a lift from 6 to 9 of 13 on a race and from 3 to 6 of 6 on a quick test. That comparison also changed the cut (208 experts against 176) and the set (larger, more tokens), so it supports the direction of the title and not the size of the effect. Test leaks (519 of 534) mean older scores need a re-score before they decide anything.

The method that followed is built on real jobs, a keep filter of clean tool calls, a good job and a right answer, excluded poisoned sets, held-out jobs that are never lessons, and a deterministic split. The decisive test is the run that would turn the title from a hypothesis into a result, and Section 7 says what it needs.

---

## Appendix A. Where each number comes from

All dissertation paths are under `app/docs/dissertation/`. Other paths are repo-relative under `app/docs/`. "Our division" and "our subtraction" mean we computed the figure from the cited counts.

| Claim | Source | Notes |
|---|---|---|
| 231 of 9,059 removed by scripts: 73 duplicates, 123 no final answer, 28 unknown tools, 6 loops, 1 empty; 2.5% | ch08-study2-full-read.md, 8.4 | 2.5% is our division |
| 6,322 tool lessons, 20 set files, 534 held out, 5,788 read | ch08, 8.3.1 | |
| 189 keep, 1,381 fix, 4,208 repair, 10 discard; 3.3%, 23.9%, 72.7%, 0.2%; 3.0% of 6,322 | ch08, 8.6.1; ch13, Table 13.1 | Shares are our division |
| Opus changed 1,922 of Haiku's verdicts; 533 keeps moved worse; 23 better | ch08, 8.6.2 | 533 = 284 + 249; 23 = 19 + 4 |
| Haiku would have kept 582; not an exact pair with 533 | ch08, 8.7 | |
| No human check; one reader per pass; tool lessons only | ch08, 8.9 | |
| Other tool sets: 2,846 read, 474 keep (17%), 1,115 fix, 1,226 repair, 31 drop | Dataset card (`MouseWurX/bob-lessons`, https://huggingface.co/datasets/MouseWurX/bob-lessons), section "Why the old versions were poisoned" | Card published 16 Nov 2026 |
| Fault shares of the 2,846: 40%, 28%, 23%, 20%, 17%, 14% | Dataset card, same section | "Add to more than 100%" is our sum (142%) |
| `ask_specialist` most-called, 319 calls; 8,992 base lessons, 2,903 with a tool call, 954 two or more steps, 46 of 93 tools | Dataset card, same section | ch13, 13.3 gives 465 lessons for the hand-off tool; the two count different things (calls and lessons) and we do not reconcile them |
| Opus kept 11 of 95 rewrites; teacher's reviewer right 36 of 120 | Dataset card, "Mending them didn't work" | |
| 717 coding lessons; 263 (37%) hand-off; 197 direct; 171 under 40 characters; 257 by subtraction | ch07-study1-hand-off-habit.md, 7.1, 7.4.2; BOBS-OWN-MODELS.md, "What went wrong with the first cut" | 257 is our subtraction (717 − 263 − 197) |
| Race: full 12, v1 8, v2 6, clean 9 (thinking on); 11, 6, 6, 7 (thinking off) | ch07, 7.5.1; BOBS-OWN-MODELS.md, "The three side by side" and Riker sections | One run per cell |
| Quick code test: full 6, v1 4, v2 3, clean 6 of 6 | ch07, 7.5.1 | |
| Facts 20, 20, 20, 18; tool score 67%, 66%, 66%, 65% | ch07, 7.5.1 | |
| Loss within about 0.03 to 0.04 of teacher | ch07, 7.5.2 | |
| 208 vs 176 experts; coding keeps 97% / 92% at 208 and 93% / 84% at 176 | ch07, 7.7.2; BOBS-OWN-MODELS.md, ladder table | Table gives 97 / 92 and 93 / 84 for coding |
| 176-expert keep list: 92.0% of coding routing, worst layers about 82% | ch07, 7.6; BOBS-OWN-MODELS.md, "What the count showed afterwards" | |
| 2,329 clean coding lessons vs 717; requests of two to four sentences; 282 run-and-fix; 13 other skill sets | ch07, 7.4.3 | The journal also gives 2,898 lessons across 14 skill sets; ch07 says the two cannot be reconciled and we use neither as a sum |
| 63.4M vs 35.5M tokens; 929 of 929 and 524 of 524 steps; "about 1.8 times" | ch07, 7.4.1; FORGE-JOURNAL.md | 1.8 is our division (63.4 / 35.5) |
| v1 partly healed, stopped by the clock; Bob's lessons, 3,616 kept | ch07, 7.4.1 | v1's step counts differ between FORGE-JOURNAL.md and BOBS-OWN-MODELS.md; we give none |
| Repository note calls 6/13 vs 8/13 "within one-try noise" | ch07, 7.3, quoting BOBS-OWN-MODELS.md | |
| Later note in BOBS-OWN-MODELS.md that the cut was the likely limit, superseded by a later section | BOBS-OWN-MODELS.md, Riker v2 section and "Why v2 did not code better" | Internal disagreement in the file; we follow the later section |
| 519 of 534 exact, 7 near, 8 none; 97.2%; per-source counts | ch09-study3-test-leaks.md, 9.4.1 | 8 and 97.2% are our subtraction and division |
| 81 of 82 main-set items first found in a 12 Nov run's conversation files | ch09, 9.4.2 | |
| 5% by MD5 hash of idea id; 95% chance arithmetic | ch09, 9.3.1, 9.6 | Arithmetic, not a measurement |
| Test items: 148 keep, 381 fix, 5 discard; Opus agreed on 25 of 27 | ch09, 9.5.1, 9.5.2 | Printed rows sum to 532; ch09 flags this |
| Exposure not shown; coding tests not checked for leaks | ch09, 9.7.1, 9.10 | |
| Never-taught gate, text not ids, shipped in 1.5.238 | ch09, 9.8; ch13, 13.1, 13.5.3 | |
| Exposure audit design | ch09, 9.7.3 | Not run |
| Pipeline rounds: lkt-fix1 20 of 94 (about 21%); 1 of 10 stopped a run | ch13-making-clean-lessons.md, 13.7.1, 13.5.2 | 21% is ch13's arithmetic |
| 17 of 215 not used | ch13, 13.7.3; ch15, 15.6.1 | Reported, not checked against a file |
| Real jobs method; 1,300 jobs, 597 kept, 440 in set; 157 left out: 105, 19, 33 | Dataset card, "v4: the clean set" | Also gives 800 and 500 jobs by source; not used |
| Keep check; 638 runs; 11%; 556 kept, 68 second pile, 14 dropped | ch13, 13.7.14 | |
| Lesson filter; Nov 8 to 14 sets poisoned; held-out jobs never lessons | `app/model-lab/AGENTS.md`, Data section | Branch `claude/project-thread-5karcc`, lines 48 to 50 and 167 to 168 |
| 3,145 lessons: train 1,031, heal 2,114; plus about 180, 3,325 in all; mail and Rust heavy | `app/model-lab/AGENTS.md`, Data section | 3,325 is as stated there |
| sha256 rule; per-source and per-bucket counts (clean 285/155, december 1,660/790, wl3 164/86 plus 5); sources 440 / 2,450 / 255 | Lesson split manifest, read 6 Dec 2026 (kept outside the repository) | Totals checked by our sum: 155 + 790 + 86 = 1,031; 285 + 1,660 + 164 + 5 = 2,114 |
| Heal file has 2,109 lines | Project handoff note on the Qwen 4 train-and-reap run | Footnoted; manifest figure used |
| About 180 passed lessons from 3 to 4 Dec not in the split | Project handoff, 6 Dec | Private file: cited only by name |
| Decisive retrain; arms A, B, C; size-matched control | ch13, 13.10; ch15, 15.6.1 | Proposal, not run |
| Re-scoring on leak-free items; hand-read sample of 100 | ch15, 15.6.2; ch13, 13.6.1 | |
| Quiz noise 3 to 5 on 97 questions | ch07, 7.3; ch15, 15.3 | |
| Unasked hand-offs: full 4, v1 3, v2 12, Bill v1 5, Bill v2 8, of 314 turns | app/docs/forge-runs/benchmarks/tool-score-*.md, misses lists | Our count, added 6 Dec; turns where the reference also wanted `ask_specialist` excluded |
| Clean Riker unasked hand-offs 12 (205/314), 14 and 12 (208/314); run conditions | data/clean-lessons/README.md, section 3; script ask_specialist_misses.mjs | Mined from the lab's saved tool-score files, 6 Dec |
| Race: no tools offered; 0 of 26 hand-offs per model; failure kinds | data/clean-lessons/README.md, section 2 | From the surviving score files and logs; answer text lost |
| Leak exposure per build: v1 0, v2 14, clean 164; tool-score conversations 0, 0, 6 | data/clean-lessons/README.md, section 1; scripts leak_audit.mjs, toolscore_exposure.mjs | Folders as of 6 Dec |
| 440 clean ids match the published v4 set | Split manifest against `clean-2026-11-16/lessons.jsonl` of the dataset | Our check, added 6 Dec |
| Split by skill (Table 6b) | Split manifest ids | Our count from the job name in each id, added 6 Dec |
| APIGen, DEITA, LESS, model collapse figures | Each paper's abstract | Checked 6 Dec |
| Every figure | Drawn by `app/docs/papers/data/clean-lessons/make_charts.py` from the files named under each figure; rerun it to rebuild them | yes |

**Known error in another file (fixed in this pull request).** `app/docs/changelog/1.5.225-1.5.249.md` (line 77) and `app/docs/releases/v1.5.241.md` said "the cut brains kept 208 experts and the re-cut 176". This is the reverse of the truth. Riker v1 and v2 kept 176 and the re-cut clean Riker kept 208 (ch07, 7.4.1 and 7.7.2; BOBS-OWN-MODELS.md). This paper follows ch07 and BOBS-OWN-MODELS.md. Both lines are corrected in this pull request. The release note already published on GitHub for 1.5.241 still carries the old wording; changing it is left to the owner.

**A misleading line in the model-lab notes.** `app/model-lab/AGENTS.md` (branch `claude/project-thread-5karcc`, line 196) lists "mail 96%" under "What fails most". The skills table it draws on gives 96% as mail's pass rate over 8,310 runs, not its failure rate. This paper does not use the figure.

**Numbers left out on purpose.** Rental costs and card prices are omitted. The conflicting v1 step counts (FORGE-JOURNAL.md against BOBS-OWN-MODELS.md) and the "8,635 lessons plus 424 held out" tally in BOBS-OWN-MODELS.md are omitted because we could not reconcile them with ch07.

## References

References are those the dissertation chapters cite, plus four published studies added on 6 December (Liu et al., 2024a and 2024b; Shumailov et al., 2024; Xia et al., 2024), each checked against its abstract.

- Chen, L., Li, S., Yan, J., Wang, H., Gunaratna, K., Yadav, V., Tang, Z., Srinivasan, V., Zhou, T., Huang, H., Jin, H. (2023). AlpaGasus: Training A Better Alpaca with Fewer Data. arXiv:2307.08701. https://arxiv.org/abs/2307.08701
- Gudibande, A., Wallace, E., Snell, C., Geng, X., Liu, H., Abbeel, P., Levine, S., Song, D. (2023). The False Promise of Imitating Proprietary LLMs. arXiv:2305.15717. https://arxiv.org/abs/2305.15717
- Gunasekar, S., Zhang, Y., Aneja, J., et al. (2023). Textbooks Are All You Need. arXiv:2306.11644. https://arxiv.org/abs/2306.11644
- Lee, K., Ippolito, D., Nystrom, A., Zhang, C., Eck, D., Callison-Burch, C., Carlini, N. (2022). Deduplicating Training Data Makes Language Models Better. ACL 2022; arXiv:2107.06499. https://arxiv.org/abs/2107.06499
- Liu, Z., Hoang, T., Zhang, J., Zhu, M., Lan, T., Kokane, S., Tan, J., Yao, W., Liu, Z., Feng, Y., Murthy, R., Yang, L., Savarese, S., Niebles, J. C., Wang, H., Heinecke, S., Xiong, C. (2024a). APIGen: Automated Pipeline for Generating Verifiable and Diverse Function-Calling Datasets. NeurIPS 2024, Datasets and Benchmarks Track; arXiv:2406.18518. https://arxiv.org/abs/2406.18518
- Liu, W., Zeng, W., He, K., Jiang, Y., He, J. (2024b). What Makes Good Data for Alignment? A Comprehensive Study of Automatic Data Selection in Instruction Tuning. ICLR 2024; arXiv:2312.15685. https://arxiv.org/abs/2312.15685
- Northcutt, C. G., Athalye, A., Mueller, J. (2021). Pervasive Label Errors in Test Sets Destabilize Machine Learning Benchmarks. NeurIPS 2021, Datasets and Benchmarks Track; arXiv:2103.14749. https://arxiv.org/abs/2103.14749
- Panickssery, A., Bowman, S. R., Feng, S. (2024). LLM Evaluators Recognize and Favor Their Own Generations. arXiv:2404.13076. https://arxiv.org/abs/2404.13076
- Patil, S. G., Zhang, T., Wang, X., Gonzalez, J. E. (2023). Gorilla: Large Language Model Connected with Massive APIs. arXiv:2305.15334. https://arxiv.org/abs/2305.15334
- Qin, Y., Liang, S., Ye, Y., et al. (2023). ToolLLM: Facilitating Large Language Models to Master 16000+ Real-world APIs. arXiv:2307.16789. https://arxiv.org/abs/2307.16789
- Schick, T., Dwivedi-Yu, J., Dessì, R., Raileanu, R., Lomeli, M., Zettlemoyer, L., Cancedda, N., Scialom, T. (2023). Toolformer: Language Models Can Teach Themselves to Use Tools. arXiv:2302.04761. https://arxiv.org/abs/2302.04761
- Shumailov, I., Shumaylov, Z., Zhao, Y., Papernot, N., Anderson, R., Gal, Y. (2024). AI models collapse when trained on recursively generated data. Nature 631, 755-759. https://doi.org/10.1038/s41586-024-07566-y
- Wang, Y., Kordi, Y., Mishra, S., Liu, A., Smith, N. A., Khashabi, D., Hajishirzi, H. (2023). Self-Instruct: Aligning Language Models with Self-Generated Instructions. arXiv:2212.10560. https://arxiv.org/abs/2212.10560
- Xia, M., Malladi, S., Gururangan, S., Arora, S., Chen, D. (2024). LESS: Selecting Influential Data for Targeted Instruction Tuning. ICML 2024; arXiv:2402.04333. https://arxiv.org/abs/2402.04333
- Xu, C., Guan, S., Greene, D., and Kechadi, M.-T. (2024). Benchmark Data Contamination of Large Language Models: A Survey. arXiv:2406.04244. https://arxiv.org/abs/2406.04244
- Zheng, L., Chiang, W.-L., Sheng, Y., Zhuang, S., Wu, Z., Zhuang, Y., Lin, Z., Li, Z., Li, D., Xing, E. P., Zhang, H., Gonzalez, J. E., Stoica, I. (2023). Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena. NeurIPS 2023, Datasets and Benchmarks Track; arXiv:2306.05685. https://arxiv.org/abs/2306.05685
- Zhou, C., Liu, P., Xu, P., Iyer, S., Sun, J., Mao, Y., Ma, X., Efrat, A., Yu, P., Yu, L., Zhang, S., Ghosh, G., Lewis, M., Zettlemoyer, L., Levy, O. (2023). LIMA: Less Is More for Alignment. arXiv:2305.11206. https://arxiv.org/abs/2305.11206

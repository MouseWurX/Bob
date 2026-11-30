# Clean lessons beat more lessons

**How hidden faults in synthetic training data shape small local agent models**

*Bob's computer science dissertation, written in the open. Draft of 27 November 2026: all 13 chapters, fact-checked against their run files, with the after1 round, the home-PC speed tests to 22 November (every speed result in one table, section 4.3.4), the fNRI trace test, the 21 November harness runs (after2, Bob's own code, other harnesses), Flash-Next with held-out jobs (section 11.7.7), every REAP keep level and the 80% cut (section 11.7.8), the tools and shapes they were tested with (section 8.9.4), the engine work, Inkling 2 Mini and GUPPI on each machine of 23 November (sections 4.3.3.12 to 4.3.3.14), the three Flash-Next cuts and their size story (section 11.7.9), Bob Routines (section 13.7), every brain and the phone brains on the held-out jobs, the 1.5.255 release check, learned 2-bit rounding and scale healing (section 11.7.10), every main result in one table (section 13.2.7), where the work is heading (section 13.7) and 12 figures.*

> **Status.** The decisive test, training a fresh model on reviewed lessons and scoring it on a leak-free test, **has not been run yet**. Until it runs, the title is a claim the evidence points to, not a proven result. Each chapter ends with its limits and what is still to do.
>
> This folder is for reading only. It is research writing, not lessons: no lesson set, Forge job or training script reads it.

## Abstract

Small open models can run a useful agent on one consumer graphics card, but how well they work depends on what they were taught. We built an engine, a training pipeline and a test bench to cut, heal, steer and measure a 35-billion-parameter mixture-of-experts model, and used them to study its lessons. A full read of 5,788 synthetic tool lessons kept only 189 as written. One fault, coding lessons that handed the work to a tool (37%), held coding back until clean lessons lifted it from 6 to 9 of 13 tasks. 519 of 534 held-out test items had leaked into training files. Rewording tools barely moved results (within about 1 point), while lessons that show the exact call did. Looking inside, the habit we expected to find in a single "evil neuron" turned out to be a direction spread across many layers, held back by a group of experts that act as a brake.

## Research questions

1. How many faults does a synthetic agent lesson set really hold, and which kinds?
2. Do those faults show up as habits in the trained model, and how far does cleaning fix them?
3. How much do leaked test items distort the scores we used to make decisions?
4. Does tool shape or lesson content matter more for tool use?
5. Where does an unwanted habit sit inside the model: in a part that causes it, or in a part that holds it back?
6. Can a failure be removed by editing the weights directly, with no training (chapter 14, results pending)?

## Chapters

| | Chapter | What it covers |
|---|---|---|
| 1 | [Introduction](ch01-introduction.md) | Why small local agents, the research questions, the rules the thesis keeps, and a summary of the findings. |
| 2 | [Background and related work](ch02-background-and-related-work.md) | Mixture-of-experts and pruning, quantization, synthetic data and distillation, test contamination, tool use, preference training, interpretability, local inference. |
| 3 | [Building the instruments](ch03-building-the-instruments.md) | Lamplight's patches to llama.cpp, the Forge rental pipeline, the Lab scripts, and the bugs they caught. |
| 4 | [Method and rules](ch04-method-and-rules.md) | Held-out splits, the never-taught gate, smoke gates, full passes only, measured-only reporting, and every failure counted. |
| 5 | [Study 1: the hand-off habit](ch05-study1-hand-off-habit.md) | A fault in the coding lessons became a habit, and clean lessons fixed it. |
| 6 | [Study 2: what a full read finds](ch06-study2-full-read.md) | Scripts and a cheaper reviewer miss most faults; a full read keeps very few lessons. |
| 7 | [Study 3: leaks in the test](ch07-study3-test-leaks.md) | Test items copied into training files, and what that does to scores. |
| 8 | [Study 4: tool shape or lesson content](ch08-study4-tool-shape.md) | Rewording tools does little; showing the exact call works; thinking hurts tool steps. One working tool shape per brain family is locked (Qwen shape 4, GPT-OSS shape 3), not yet re-scored. |
| 9 | [Study 5: lessons through a cut](ch09-study5-lessons-through-a-cut.md) | What a cut keeps, what a heal copies, and why an already-cut model has no slack. |
| 10 | [The evil neuron we expected, and what we found](ch10-evil-neuron.md) | An unwanted habit runs as a direction across layers, held back by a brake, not one part. |
| 11 | [How we now make clean lessons](ch11-making-clean-lessons.md) | Fresh stock model, locked tool shapes, real tool results in a sandbox, every lesson read, and the decisive test still to run. |
| 12 | [Teaching it](ch12-curriculum.md) | A curriculum from first concepts to engineering: the Lab's Lessons course, 45 lessons in 17 units. |
| 13 | [Conclusion and future work](ch13-conclusion.md) | Answers to the research questions, what was not shown, contributions, and what comes next. |
| 14 | [Editing the weights without training](ch14-editing-weights-without-training.md) | A registered loop sweep on stock Qwen3.6 35B A3B, after MIT's weight-space programming: turn down the experts that fire on looped answers, keep only what holds right answers. Run 1: null (3 of 200 looped on GSM8K, nothing to fix); a harder retry waits on approval. |

## Where to find

- **Flash-Next cut to 80% (Bobert Flash-Next REAP80):** every keep level and how the experts were chosen in [section 11.7.8](ch11-making-clean-lessons.md#reap-levels); the tools and tool shape it was tested with in [section 8.9.4](ch08-study4-tool-shape.md#tool-shapes-tested); Flash-Next against stock Qwen on held-out jobs in [section 11.7.7](ch11-making-clean-lessons.md#flash-next-in-bob).
- **The three Flash-Next cuts (Bobert 80%, Riker 70%, Bill 60%):** why they were made, the 2-bit size story and the publish gate in [section 11.7.9](ch11-making-clean-lessons.md#flash-next-cuts).
- **Every brain on the held-out jobs (out of 65), the phone brains, the 1.5.255 release check and two squeezes for small files:** [section 11.7.10](ch11-making-clean-lessons.md#held-out-per-brain).
- **GUPPI on each machine, the temperature bug and look-ahead 0108:** [section 4.3.3.14](ch04-method-and-rules.md#engine-nov23-night).
- **Reusing chat memory between messages, and why Bob's follow-ups were slow:** [section 4.3.3.15](ch04-method-and-rules.md#prompt-cache).
- **Every speed result in one table:** [section 4.3.4](ch04-method-and-rules.md#434-speed-results-in-one-table-updated-23-november).
- **Every main result in one table, with what each means:** [section 13.2.7](ch13-conclusion.md#1327-every-result-in-one-table-and-what-each-means-added-22-november).
- **How speed is tested:** [section 4.3.3.1](ch04-method-and-rules.md#43331-how-the-speed-tests-were-run), with what was added since in [section 4.3.3.10](ch04-method-and-rules.md#433310-how-the-speed-method-carries-forward-added-22-november).
- **Speed results:** every setting in [section 4.3.3.2](ch04-method-and-rules.md#43332-every-setting-tried-oldest-first), engine features in [section 4.3.3.8](ch04-method-and-rules.md#43338-engine-features-tested-19-to-20-november-lamplight-21-and-22), the tests of 22 November in [section 4.3.3.11](ch04-method-and-rules.md#433311-engine-tests-of-22-november-lamplight-29-to-31-and-the-patch-0040-check).
- **Where the work is heading:** [section 13.7](ch13-conclusion.md#137-where-the-work-is-heading-added-22-november).

## Figures

Every figure is drawn from a measured table in its chapter.

| | Figure | Chapter |
|---|---|---|
| 4.1 | Writing speed against the reading step | 4 |
| 4.2 | How far each chat-memory type drifts from full precision | 4 |
| 4.3 | A 64K job with Bob's settings and with stock defaults | 4 |
| 4.4 | Where the 16 GB card goes at 128K | 4 |
| 4.5 | Sharing misses with the processor: the patch 0040 check | 4 |
| 6.1 | What a full read found | 6 |
| 9.1 | Experts per word: quality against speed | 9 |
| 11.1 | after1: 200 real jobs, graded blind | 11 |
| 11.2 | after1: mail by effort level | 11 |
| 11.3 | Four harnesses on 33 jobs on Bob's own code | 11 |
| 11.4 | Steps per job against the old step caps | 11 |
| 11.5 | Flash-Next at each REAP keep level | 11 |

## Keeping it clean

- **Measured results only.** Every number comes from a real run and was checked against its file. What ran, what was skipped and why are said in each chapter. Samples, mock-ups and design pictures are never evidence.
- **Failures stay in.** Failed paid attempts, lost weights and what got worse after each cut are part of the result.
- **Privacy.** No person, computer or private folder is named. The text says "the project", and the project's owner appears only as MouseWurX, the GitHub account the project is published under.

Related pages: [Bob's own models](../BOBS-OWN-MODELS.md) · [Making smaller brains](../MAKING-SMALLER-MODELS.md) · [The Forge journal](../FORGE-JOURNAL.md) · [What Bob costs to make](../COSTS.md)

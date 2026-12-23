# Clean lessons beat more lessons

**How hidden faults in synthetic training data shape small local agent models**

*Bob's computer science dissertation, written in the open. Draft of 23 December 2026: all 15 chapters and an appendix of ideas explored, fact-checked against their run files. On 29 November the results were moved so that the method comes first: every speed result is now chapter 5, and the squeezing work is chapter 6, with the prior work it builds on (GPTQ, QuIP, QuIP#, QTIP, YAQA and NariQ) and the findings to 28 November. It holds the after1 round, the home-PC speed tests (every speed result in one table, section 5.13), guessing ahead and thread counts (section 5.7), CUDA and Vulkan (section 5.8), the fNRI trace test, the 21 November harness runs, Flash-Next with held-out jobs (section 13.7.7), every REAP keep level and the 80% cut (section 13.7.8), the three Flash-Next cuts (section 13.7.9), the 2-bit size story, better rounding, trellis codes, bits by part and by word, and healing (sections 6.4 to 6.8), Bob Routines (section 15.7), every brain and the phone brains on the held-out jobs and the 1.5.255 release check (section 13.7.10), Bob's window in a lighter shell (section 5.5.3), WickTrim and the Hexalisk target (section 6.10), the picture-text reader, Blender helpers, the harness comparison and the next lessons (sections 13.7.11 to 13.7.14), the loop-first plan (section 15.7, item 7), every main result in one table (section 15.2.7), where the work is heading (section 15.7), what changed for Qwen 4 after 6 December (section 5.12), WickBook measured, folding against cutting and GSQ-RCO (section 6.13), Qwen 4 on the held-out jobs, facts packs from books and the harness changes of December (sections 13.7.15 to 13.7.18), WickTrim on standard types against GSQ-RCO (section 6.14), the refusal dial with thresholds and the limits Bob dropped (section 13.7.19), and 18 figures.*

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

## Chapters

| | Chapter | What it covers |
|---|---|---|
| 1 | [Introduction](ch01-introduction.md) | Why small local agents, the research questions, the rules the thesis keeps, and a summary of the findings. |
| 2 | [Background and related work](ch02-background-and-related-work.md) | Mixture-of-experts and pruning, quantization, synthetic data and distillation, test contamination, tool use, preference training, interpretability, local inference. |
| 3 | [Building the instruments](ch03-building-the-instruments.md) | Lamplight's patches to llama.cpp, the Forge rental pipeline, the Lab scripts, and the bugs they caught. |
| 4 | [Method and rules](ch04-method-and-rules.md) | Held-out splits, the never-taught gate, smoke gates, full passes only, measured-only reporting, and every failure counted. |
| 5 | [Running models fast](ch05-running-models-fast.md) | Every speed setting tried on the home PC and rented cards: the reading step, Lamplight's own features, GUPPI fitting, chat memory between messages, guessing ahead and thread counts, CUDA and Vulkan, and every speed result in one table. |
| 6 | [Quantization](ch06-quantization.md) | Prior work (GPTQ, QuIP and LDLQ, QuIP#, QTIP, YAQA, NariQ), then our findings: the 2-bit size story, better rounding by GPTQ and GSQ, trellis codes with LDLQ against YAQA, bits by part and by word, healing, and NariQ's packing in Lamplight. |
| 7 | [Study 1: the hand-off habit](ch07-study1-hand-off-habit.md) | A fault in the coding lessons became a habit, and clean lessons fixed it. |
| 8 | [Study 2: what a full read finds](ch08-study2-full-read.md) | Scripts and a cheaper reviewer miss most faults; a full read keeps very few lessons. |
| 9 | [Study 3: leaks in the test](ch09-study3-test-leaks.md) | Test items copied into training files, and what that does to scores. |
| 10 | [Study 4: tool shape or lesson content](ch10-study4-tool-shape.md) | Rewording tools does little; showing the exact call works; thinking hurts tool steps. One working tool shape per brain family is locked (Qwen shape 4, GPT-OSS shape 3), not yet re-scored. |
| 11 | [Study 5: lessons through a cut](ch11-study5-lessons-through-a-cut.md) | What a cut keeps, what a heal copies, and why an already-cut model has no slack. |
| 12 | [The evil neuron we expected, and what we found](ch12-evil-neuron.md) | An unwanted habit runs as a direction across layers, held back by a brake, not one part. |
| 13 | [How we now make clean lessons](ch13-making-clean-lessons.md) | Fresh stock model, locked tool shapes, real tool results in a sandbox, every lesson read, and the decisive test still to run. |
| 14 | [Teaching it](ch14-curriculum.md) | A curriculum from first concepts to engineering: the Lab's Lessons course, 45 lessons in 17 units. |
| 15 | [Conclusion and future work](ch15-conclusion.md) | Answers to the research questions, what was not shown, contributions, and what comes next. |
| A | [Concepts and ideas explored](appendix-a-ideas-explored.md) | Every speed, squeezing and training idea tried or designed, in plain words, with where it stands and its section. |

## Where to find

- **Flash-Next cut to 80% (Bobert Flash-Next REAP80):** every keep level and how the experts were chosen in [section 13.7.8](ch13-making-clean-lessons.md#reap-levels); the tools and tool shape it was tested with in [section 10.9.4](ch10-study4-tool-shape.md#tool-shapes-tested); Flash-Next against stock Qwen on held-out jobs in [section 13.7.7](ch13-making-clean-lessons.md#flash-next-in-bob).
- **The three Flash-Next cuts (Bobert 80%, Riker 70%, Bill 60%):** why they were made in [section 13.7.9](ch13-making-clean-lessons.md#flash-next-cuts); the 2-bit size story and the publish gate in [section 6.4](ch06-quantization.md#64-why-stock-2-bit-files-of-flash-next-came-out-too-big-23-to-24-november).
- **Every brain on the held-out jobs (out of 65), the phone brains, and the 1.5.255 release check:** [section 13.7.10](ch13-making-clean-lessons.md#held-out-per-brain).
- **Quantization, prior work and our findings (GPTQ, trellis codes, LDLQ against YAQA, bits by part and by word, healing, NariQ):** [chapter 6](ch06-quantization.md).
- **Guessing ahead (DSpark) and thread counts:** [section 5.7](ch05-running-models-fast.md#57-guessing-ahead-and-thread-counts-28-november); **CUDA and Vulkan:** [section 5.8](ch05-running-models-fast.md#58-graphics-back-ends-cuda-and-vulkan-23-to-28-november).
- **New on 30 November:** WickTrim and the Hexalisk target in [section 6.10](ch06-quantization.md#610-wicktrim-cutting-experts-and-bits-under-one-budget-29-to-30-november); the picture-text reader A/B in [section 13.7.11](ch13-making-clean-lessons.md#13711-reading-pictures-a-text-reader-beside-the-eyes-30-november); Bob against other harnesses and Lamplight 0172/0173 in [section 13.7.13](ch13-making-clean-lessons.md#13713-bob-against-other-agent-harnesses-what-was-found-before-the-run-30-november); the next lessons in [section 13.7.14](ch13-making-clean-lessons.md#13714-what-the-next-lessons-will-be-made-of-29-to-30-november); loop first, then train in [section 15.7](ch15-conclusion.md#loop-first); shared kit fixes in [section 4.8.5](ch04-method-and-rules.md#485-shared-kit-fixes-and-a-check-before-every-launch-added-30-november); Bob's window memory in [section 5.5.3](ch05-running-models-fast.md#553-how-much-memory-bobs-own-window-takes-30-november).
- **New on 6 December:** a dense 27B on a 16 GB card and GUPPI's whole-on-card fix in [section 5.9](ch05-running-models-fast.md#59-a-dense-27b-on-a-16-gb-card-27-to-29-november); the race against the FLYX engine and where its lead comes from in [section 5.10](ch05-running-models-fast.md#510-the-flyx-race-another-engine-and-what-it-showed-2-to-4-december); Qwen 4 35B on the home PC in [section 5.11](ch05-running-models-fast.md#511-qwen-4-35b-on-the-home-pc-3-to-4-december); the small WickTrim test and stock against trellis in [section 6.11](ch06-quantization.md#611-the-small-wicktrim-test-and-stock-against-trellis-1-to-4-december); WickBook in [section 6.12](ch06-quantization.md#612-wickbook-a-format-of-our-own-designed-4-december); every idea explored in [Appendix A](appendix-a-ideas-explored.md).
- **New on 23 December:** WickTrim on standard GGUF types, level with GSQ-RCO on Qwen 4 35B and tested on Glimmer and Cascade, from the [WickTrim technical report](https://huggingface.co/spaces/MouseWurX/WickTrim-paper), in [section 6.14](ch06-quantization.md#614-wicktrim-on-standard-types-level-with-gsq-rco-on-qwen-4-21-to-23-december); a 95B brain from the drive in [section 5.12.6](ch05-running-models-fast.md#5126-a-95b-brain-from-the-drive-on-the-home-pc-20-to-21-december); the refusal dial that leaves ordinary work as stock, and the limits Bob dropped, in [section 13.7.19](ch13-making-clean-lessons.md#13719-the-refusal-dial-learns-to-stay-out-of-ordinary-work-and-bobs-hidden-limits-go-20-to-23-december); where things stood in [section 15.7, item 9](ch15-conclusion.md#dec23).
- **New on 20 December:** Lamplight passing FLYX on Qwen 4, Qwen's new MTP head, and GUPPI learning to fit it on 16 GB in [section 5.12](ch05-running-models-fast.md#512-qwen-4-after-6-december-past-flyx-the-new-mtp-head-and-guppi-learns-to-fit-it-6-to-19-december); WickBook on a real kernel, folding experts against cutting them, GSQ-RCO as the default squeeze and Qwen 4's word-pair table in [section 6.13](ch06-quantization.md#613-after-6-december-wickbook-measured-folding-against-cutting-and-gsq-rco-7-to-18-december); Qwen 4 35B on the held-out jobs in [section 13.7.15](ch13-making-clean-lessons.md#13715-qwen-4-35b-on-the-held-out-jobs-16-to-18-december); facts packs from books in [section 13.7.16](ch13-making-clean-lessons.md#13716-turning-books-into-facts-and-testing-the-facts-8-to-15-december); harness changes in [section 13.7.17](ch13-making-clean-lessons.md#13717-harness-changes-of-8-to-17-december); smooth shapes for 3D in [section 13.7.18](ch13-making-clean-lessons.md#13718-smooth-shapes-for-3d-6-to-7-december); where things stood in [section 15.7, item 8](ch15-conclusion.md#dec20).
- **GUPPI on each machine, the temperature bug and look-ahead 0108:** [section 5.5.1](ch05-running-models-fast.md#engine-nov23-night).
- **Reusing chat memory between messages, and why Bob's follow-ups were slow:** [section 5.6.1](ch05-running-models-fast.md#prompt-cache).
- **Every speed result in one table:** [section 5.13](ch05-running-models-fast.md#speed-table).
- **Every main result in one table, with what each means:** [section 15.2.7](ch15-conclusion.md#1527-every-result-in-one-table-and-what-each-means-added-22-november).
- **How speed is tested:** [section 4.3.3.1](ch04-method-and-rules.md#speed-method), with what was added since in [section 4.3.3.2](ch04-method-and-rules.md#4332-how-the-speed-method-carries-forward-added-22-november).
- **Speed results:** every setting in [section 5.3.1](ch05-running-models-fast.md#531-every-setting-tried-oldest-first), engine features in [section 5.4.1](ch05-running-models-fast.md#541-engine-features-tested-19-to-20-november-lamplight-21-and-22), the tests of 22 November in [section 5.4.3](ch05-running-models-fast.md#543-engine-tests-of-22-november-lamplight-29-to-31-and-the-patch-0040-check).
- **Where the work is heading:** [section 15.7](ch15-conclusion.md#157-where-the-work-is-heading-added-22-november).

## Figures

Every figure is drawn from a measured table in its chapter.

| | Figure | Chapter |
|---|---|---|
| 5.1 | Writing speed against the reading step | 5 |
| 5.2 | How far each chat-memory type drifts from full precision | 5 |
| 5.3 | A 64K job with Bob's settings and with stock defaults | 5 |
| 5.4 | Where the 16 GB card goes at 128K | 5 |
| 5.5 | Sharing misses with the processor: the patch 0040 check | 5 |
| 5.6 | The FLYX race on the dense 27B | 5 |
| 5.7 | Qwen 4 35B against Qwen3.6 35B | 5 |
| 5.8 | GUPPI placing Qwen 4's experts against a hand-set placement | 5 |
| 6.1 | Bill: mixed bits against stock files | 6 |
| 6.2 | Trellis, stock and format-rule files of a 4B | 6 |
| 6.3 | Cutting, folding or keeping every expert at fewer bits | 6 |
| 8.1 | What a full read found | 8 |
| 11.1 | Experts per word: quality against speed | 11 |
| 13.1 | after1: 200 real jobs, graded blind | 13 |
| 13.2 | after1: mail by effort level | 13 |
| 13.3 | Four harnesses on 33 jobs on Bob's own code | 13 |
| 13.4 | Steps per job against the old step caps | 13 |
| 13.5 | Flash-Next at each REAP keep level | 13 |

## Keeping it clean

- **Measured results only.** Every number comes from a real run and was checked against its file. What ran, what was skipped and why are said in each chapter. Samples, mock-ups and design pictures are never evidence.
- **Failures stay in.** Failed paid attempts, lost weights and what got worse after each cut are part of the result.
- **Privacy.** No person, computer or private folder is named. The text says "the project", and the project's owner appears only as MouseWurX, the GitHub account the project is published under.

Related pages: [Bob's own models](../BOBS-OWN-MODELS.md) · [Making smaller brains](../MAKING-SMALLER-MODELS.md) · [The Forge journal](../FORGE-JOURNAL.md) · [What Bob costs to make](../COSTS.md)

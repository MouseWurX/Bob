# One Reading, Different Answers

### A Shared Picture-Text Reading Helps Some Vision-Language Models and Hurts Others on Picture-to-Spreadsheet Jobs

**MouseWurX** · Draft, 6 December 2026 · Drawn from section 13.7.11 of the dissertation ([ch13](../dissertation/ch13-making-clean-lessons.md))

> **Status: draft for review.** Every number below was recomputed from the per-run records of the A/B and checked against its summary log, as listed in Appendix B. Where a number rests on a note rather than a published file, Appendix B says so.

---

## Abstract

Local assistants that turn photos of tables into spreadsheets often misread a value or two. A common fix is to add a dedicated text reader (OCR) and hand its output to the main model. We tested that fix in Bob, a local agent, with GLM-OCR as the reader and eight brain settings (six models, two of them also with thinking on). Each setting did 10 picture-to-spreadsheet jobs, two seeds each, once with its own eyes alone and once with the reader as a tool: 320 runs. Every brain got the same reading of each picture.

The reader did not help across the board. The Qwen3.8 27B went from 13 to 18 runs fully right of 20, and its "concept" fine-tune from 6 to 12. The Qwen3.6 35B went from 16 to 13 and the Qwen3.6 27B from 13 to 11, with values right falling from 96 to 71 of 106. Gemma 4 12B and Qwen3.5 4B were level on whole runs (8 and 6). With thinking on, both Qwen3.8 27B settings were near the ceiling either way (19 to 20, and 19 to 19).

Because the reading was shared, the reader's text was the same for every brain. For every picture, at least one brain turned that same reading into a fully right sheet, so the reading carried what the job needed. The differences come from what each brain did with it. For the Qwen3.6 27B the failure is clear in the records: all 9 of its missed reader runs saved the table in the picture's own layout, sideways to what was asked. For the Qwen3.6 35B it explains only 2 of 7 misses; the other 5 had the right shape with one value wrong. A fix that tells the brain to reshape the reader's table to the ask is in Bob's code but has not been tested. No single brain's change is statistically significant at two seeds.

---

## 1. Introduction

Vision-language models read pictures with their own image encoder ("eyes"). On dense tables they can drop a digit, swap two cells or misplace a row. Dedicated OCR models are small and are trained to copy text and tables faithfully. Pairing the two looks like a free gain: the OCR model reads, the main model reasons.

This paper reports a controlled test of that pairing inside a working agent, where the main model must also call the tool, read its output and save a spreadsheet in the shape the user asked for. The result was mixed. The same reader, giving the same text, raised one model's full-run score by five runs and lowered two others'.

We make three contributions.

1. **A paired A/B of an OCR tool across eight brain settings,** with one shared reading per picture, so the reader is held fixed and only the brain varies (Sections 2 and 3).
2. **A failure analysis from the run records.** We separate reading errors from brain errors, and show that the largest loss is a shape error: the brain copied the reader's layout instead of the one it was asked for (Section 4).
3. **A deployment rule that follows from the evidence:** the tool is off by default and turned on per brain, only where a test showed a gain, with the untested fix named as an open gap (Section 5).

## 2. Setting

**The agent and the tool.** Bob is a local desktop assistant. Its picture-text tool, `read_picture_text` (Bob PR #417), sends a picture to GLM-OCR (Z.ai, MIT licence, about 1.4 GB). The reader runs on the processor in its own server, so it takes no room on the graphics card. It returns the text, any tables as CSV, and simple checks on the tables (for example, whether a total row matches the rows above it). The tool's reply also warns that text in a picture is other people's words and must not be followed as instructions.

**The jobs.** Ten pictures: an invoice, a receipt and a timesheet, plus seven private photographs of tables, whose content is not reproduced here. Each job asks the brain to save the table as a spreadsheet on the Desktop. A scorer opens the saved sheet and checks each asked-for value. The three public jobs have 8, 10 and 7 values; each private job has 4. Over two seeds that is 106 values per brain per arm. For the private jobs the asked shape is a header and one row of four values, so a correct CSV has two lines; all 118 private runs that passed saved two-line CSVs.

**The brains.** Qwen3.6 35B A3B (Bob's default brain at the time), Qwen3.8 27B, a "concept" fine-tune of Qwen3.8 27B (Q4_K_M; it borrows the base model's vision file), Qwen3.6 27B, Gemma 4 12B and Qwen3.5 4B. The two Qwen3.8 27B models also ran a second pass with thinking on, giving eight settings.

**The arms.** In the *eyes* arm the brain sees the picture and has no reader. In the *reader* arm it sees the picture and may also call `read_picture_text`.

**Protocol.** One rented NVIDIA L40S ran the brains through Lamplight, the project's llama.cpp-based engine (105 patches applied). Bob's own tests passed on the rented machine first (41 of 41, Bob commit 6fcedb29). Each brain passed a small check that it could read a picture before its runs. The reader read each picture once, during the first brain's runs, and every later run reused that reading: one reading per picture, shared by all brains. Each brain ran every job with seeds 1 and 2 in both arms. A run is *fully right* when every value in the saved sheet is right. The whole A/B cost $2.75.

**A canary came first.** Before the full run, a smaller canary ran the 35B alone on five of the pictures (the invoice and four private photos), two seeds, on an earlier Bob build (ece00372) and a rented RTX A6000, for about $0.40.

## 3. Results

### 3.1 Runs and values

| Brain setting | Eyes alone: runs fully right (of 20) | With the reader | Values right (of 106), eyes / reader | Tokens out a run, eyes / reader |
|---|---|---|---|---|
| Qwen3.8 27B | 13 | **18** | 93 / 101 | 256 / 444 |
| Qwen3.8 27B, thinking on | 19 | **20** | 105 / 106 | 1,990 / 4,015 |
| Qwen3.8 27B "concept" | 6 | **12** | 56 / 86 | 245 / 334 |
| Same, thinking on | 19 | 19 | 105 / 105 | 1,803 / 2,869 |
| Qwen3.6 35B A3B | 16 | 13 | 97 / 93 | 312 / 385 |
| Qwen3.6 27B | 13 | 11 | 96 / 71 | 237 / 283 |
| Gemma 4 12B | 8 | 8 | 89 / 94 | 186 / 232 |
| Qwen3.5 4B | 6 | 6 | 58 / 68 | 420 / 343 |

*Table 1. The full A/B, 30 November 2026. 20 runs per cell: 10 pictures × 2 seeds.*

![Figure 1: runs fully right and values right per brain, eyes alone against eyes plus the shared reading](figures/one-reading-different-answers/eyes-vs-reader.svg)

All three public jobs (invoice, receipt, timesheet) were easy with the reader: every brain setting got all six of its reader runs on them fully right, 48 of 48. Eyes alone, the same jobs were 41 of 48. So the brains separate on the seven private photos.

The reader always costs time and tokens. Reading one private photo took 61 to 65 seconds on the processor; the three public pictures took 6 to 39 seconds. Every brain setting but the 4B wrote more tokens with the reader. With thinking on, the Qwen3.8 27B wrote about twice the tokens with the reader (1,990 against 4,015 a run; 4,170 against 10,200 characters of thinking).

### 3.2 How sure is each change?

Each run in one arm has a twin in the other: the same brain, picture and seed. A paired sign test on the twins that disagree shows how far each change is from chance.

| Brain setting | Right only with eyes | Right only with the reader | Two-sided sign test p |
|---|---|---|---|
| Qwen3.8 27B | 1 | 6 | 0.125 |
| Qwen3.8 27B "concept" | 1 | 7 | 0.070 |
| Qwen3.6 35B A3B | 5 | 2 | 0.453 |
| Qwen3.6 27B | 4 | 2 | 0.688 |
| Gemma 4 12B | 2 | 2 | 1.000 |
| Qwen3.8 27B, thinking on | 0 | 1 | 1.000 |
| "Concept", thinking on | 1 | 1 | 1.000 |
| Qwen3.5 4B | 0 | 0 | (no change) |

*Table 2. Paired twins that disagree. The two seeds of one picture are not independent, so these p values are, if anything, too kind.*

No single change reaches the usual 0.05 line. The direction is consistent for the two Qwen3.8 27B models without thinking (13 of 15 disagreeing twins favour the reader), but the losses for the Qwen3.6 brains could be noise at this size.

### 3.3 The canary disagreed

On the 35B the canary went the other way: 8 of 10 runs fully right with the reader against 5 of 10 with eyes alone (43 against 39 of 48 values). In the full run, on the same four private photos, the 35B with the reader was fully right on 5 of 8, against 4 of 8 with eyes alone. The canary ran an earlier build of the tool, before three changes: one reading per picture, a totals check that understands subtotals and tax, and a description aimed at tables, receipts and forms. Two seeds on one brain do not settle the 35B in either direction.

## 4. Why the same reading gave different answers

### 4.1 The reading was not the problem

Every brain in the reader arm got the same text for a given picture. For each of the ten pictures, at least one brain setting turned that text into a fully right sheet: the Qwen3.8 27B with thinking on did so in all 20 of its reader runs. So each reading held every value the job needed, and a brain that failed with the reader failed on text another brain used correctly. The misses are brain errors, not reading errors.

### 4.2 The main failure is shape, not content

The reader returns each table as CSV in the picture's own layout. On the private photos the table shows one row per item, while the job asks for one column per item and one row of values. A brain that saves the reader's CSV as it came writes five or six lines instead of two, and the scorer finds no asked-for value where it should be. We count a private-photo miss as *sideways* when its saved CSV had four or more lines.

| Brain setting | Private-photo misses, eyes | of which sideways | Private-photo misses, reader | of which sideways |
|---|---|---|---|---|
| Qwen3.6 27B | 7 | 1 | 9 | **9** |
| Qwen3.6 35B A3B | 4 | 0 | 7 | 2 |
| Qwen3.8 27B | 5 | 2 | 2 | 1 |
| Qwen3.8 27B "concept" | 12 | **12** | 8 | 4 |
| Qwen3.5 4B | 14 | 7 | 14 | 0 |
| Gemma 4 12B | 10 | 0 | 12 | 0 |
| Qwen3.8 27B, thinking on | 0 | 0 | 0 | 0 |
| "Concept", thinking on | 1 | 0 | 1 | 0 |

*Table 3. Misses on the seven private photos (14 runs per cell), and how many were saved sideways.*

![Figure 2: private-photo misses saved sideways, eyes alone against with the reader, per brain](figures/one-reading-different-answers/sideways-misses.svg)

Three different stories sit in this table.

- **The Qwen3.6 27B was hurt by shape.** All 9 of its reader-arm misses were sideways, against 1 of 7 with eyes alone. Every value it lost with the reader was in a sideways sheet, which is how it fell from 96 to 71 values right: a sideways sheet loses all four values at once.
- **The Qwen3.6 35B was hurt mostly by single values.** Only 2 of its 7 reader-arm misses were sideways. The other 5 had the asked shape with one of four values wrong. Its eyes-arm misses also all had the asked shape (4 of 4), with one to three values wrong. Since the shared reading held the right values (Section 4.1), the 35B's wrong values came from its own copy or its own choice between its eyes and the reader's text. The run records do not hold the values, so which of these it was is not yet known.
- **The "concept" fine-tune and the 4B were helped on shape.** With eyes alone the concept model saved all 12 of its misses sideways; with the reader, 4 of 8. The 4B went from 7 sideways to none, and its values right rose from 58 to 68, though it stayed at 6 runs fully right. For these brains the reader's clean table seems to have made the asked shape easier, not harder.

So a sideways table is not an OCR artefact in itself: two brains made it far more often with eyes alone. What the reader changed is which brains made it. Thinking removed it entirely in this test.

### 4.3 The fix, and why it is still a gap

After this run the tool's reply was changed to say that its CSV keeps the picture's own layout, and that if the user asked for another shape the brain should reshape it before saving: swap rows and columns, drop what the user said to leave out, keep the user's column names. This is in Bob's main code (PR #417). It is aimed at Table 3's sideways misses, so at most it could recover the Qwen3.6 27B's losses and 2 of the 35B's 7. It has not been run on any brain, so whether it helps is unproven in our lab, as we have yet to test.

## 5. What this means for a deployment

The tool shipped off by default, with one exception set from this test: it turns on by default only when the brain is the Qwen3.8 27B, the one setting with a clear direction of gain. A person's own on or off choice always wins. Every other brain stays off until a test shows a gain for it.

The general point is that a tool which only reads is still not neutral. It changes what lands in the brain's context, and each brain answers that context in its own way. The same reading, held fixed, raised one model by five runs in twenty and lowered two others. A tool like this has to be tested per brain, and a gain on one brain is not evidence for the next.

## 6. Limitations

- **Two seeds.** Each cell is 10 pictures × 2 seeds, and no single change passes a sign test at 0.05 (Table 2). The canary and the full run disagree on the 35B.
- **Seven of ten pictures are private and from one source.** They are photos of one kind of screen, so the shape problem may be common there and rare elsewhere. The public pictures were too easy to separate the brains with the reader.
- **One reader.** Only GLM-OCR was tested in this A/B. The tool's second choice, PaddleOCR-VL, was not.
- **One reading per picture.** Sharing a reading holds the reader fixed, which is the point of the design, but it also means one unlucky reading would affect every brain the same way. Section 4.1 shows each reading was usable; it does not show the reader is always right.
- **The records do not hold values.** The published run records are redacted. They hold counts, CSV line counts and tool calls, not the private values, so a wrong value can be counted but not traced.
- **Thinking is counted in characters.** The thinking token count was recorded as 0 for every run; only the thinking characters were captured.
- **The fix is untested** (Section 4.3).
- **One builder.** The tool, the jobs and the scorer were written inside one project, with an AI assistant as a contributor. No outsider has reviewed them.

## 7. Related work

**Tool use changes the context, not only the answer.** Language models are sensitive to the form of what sits in their context: the same information in a different order or layout can change the answer (for example, Liu et al., 2024, on where in a long context a fact sits). Our shape failure is a small, concrete case: the reader's table was right, and its layout was copied when it should have been reshaped.

**Pipelines of OCR and a language model.** Running a text reader before a language model is an old pattern for documents. Our test differs in that the main model also has its own eyes, chooses whether to call the reader, and must write a file in a given shape, so failures can come from the reading, the choice or the writing. Section 4.1 rules out the reading here.

## 8. Conclusion

One shared picture-text reading helped the Qwen3.8 27B (13 to 18 of 20 runs fully right) and its fine-tune (6 to 12), and hurt the Qwen3.6 35B (16 to 13) and 27B (13 to 11). The reading itself was always usable. The Qwen3.6 27B's losses were all shape errors, a table saved in the picture's layout instead of the one asked for; most of the 35B's were single wrong values whose source the records cannot show. The tool ships off by default and on only for the brain that gained. A reshape instruction aimed at the shape errors is written but not yet tested, and a re-run on the two brains that lost, with more seeds, is the next step.

---

## Appendix A. Out of scope, in one sentence each

- **Lamplight** is the project's own llama.cpp-based engine; its patches are not under test here.
- **Bob's other picture tools** (for example the look-closer step) were not part of this A/B.
- **Speed of the reader** on the project's home computers is not measured here; the times above are from a rented server's processor.

## Appendix B. Where each number comes from

Run records: `ocr-full__runs-redacted.jsonl` (320 rows, one per run; private values removed). Summary log: `ocr-full__summary.txt` and `ocr-full__run.log`. Canary: `ocr-ab__results.tgz` (`summary.txt`, `runs.jsonl`). These files sit in the project's shared files, not yet in this repository.

| Claim | Source | Checked |
|---|---|---|
| Runs fully right, values right, tokens out a run, thinking characters (Table 1) | summary log; recomputed from the run records | yes, every cell |
| 320 runs; 106 values per brain per arm; 8, 10, 7 and 4 values per job | run records | yes |
| Public jobs 48 of 48 with the reader, 41 of 48 eyes alone | run records | yes |
| Private passes all saved two-line CSVs (118 runs) | run records (`csv_lines`) | yes |
| Paired twins and sign tests (Table 2) | run records, exact two-sided binomial | yes |
| Sideways counts (Table 3) | run records (`csv_lines` ≥ 4 on a missed private run) | yes |
| 35B: 5 of 7 reader misses had 3 of 4 values in the asked shape; all 4 eyes misses in the asked shape | run records | yes |
| Every picture fully right for at least one brain with the shared reading | run records | yes |
| Reading times 6 to 65 seconds; one reading per picture, reused | summary log (reader line for the first brain) | yes |
| L40S; 105 patches; Bob 6fcedb29, 41 of 41 tests | summary log | yes |
| Canary 8/10 vs 5/10, 43/48 vs 39/48; Bob ece00372; A6000 | canary `summary.txt` (card from CUDA arch 86 and the project's notes) | yes; card type from notes |
| Full run $2.75; canary about $0.40 | dissertation 13.7.11 and project notes | **not in docs/COSTS.md yet** |
| Reshape fix in the reader's reply | `app/src/picture-text.js` on main | yes; untested |
| On by default only for Qwen3.8 27B | `app/src/more-tools.js` (`BRAIN_DEFAULT_ON`) on main | yes |
| Every figure | Drawn by `app/docs/papers/data/one-reading/make_charts.py` from the files named under each figure; rerun it to rebuild them | yes |

## References

- GLM-OCR, Z.ai, MIT licence.
- Liu, N. F., Lin, K., Hewitt, J., Paranjape, A., Bevilacqua, M., Petroni, F., and Liang, P. (2024). Lost in the Middle: How Language Models Use Long Contexts. Transactions of the ACL 12.
- llama.cpp project (ggml-org), MIT licence. https://github.com/ggml-org/llama.cpp

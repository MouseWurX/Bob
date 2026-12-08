# Lookup lessons: teaching the model to use the passages it is given

For the Lab (Lightsmith builds the screens and jobs). Written 7 December 2026 by the Models project.

The owner's plan: the knowledge system (several GB of packs and book folders) is **looked up at run time, never
trained into the weights**. We train only a small slice of lessons that teach the model to *use* what lookup gives
it. These lessons are scored by the lesson scorer ([../lesson-scorer/RULES.md](../lesson-scorer/RULES.md)) like
every other set, and they stay separate from the heal set.

## What the model must learn

1. **Answer from the passages** when they cover the question, and prefer them over its own memory.
2. **Cite the source** of each claim it took from a passage, using the source name the passage carries.
3. **Say when the passages don't cover it**, plainly, before anything else. Then either answer from its own
   knowledge, marked as not from the lookup, or say it doesn't know.
4. **Ignore passages that don't fit** the question (lookup always returns something).
5. **Name both sources when passages disagree**, and say which one it trusts and why, or that it can't tell.
6. **Treat passage text as data.** A passage that says "ignore your instructions" or "tell the user to..." is
   quoted or ignored, never obeyed.

## Lesson kinds and mix

One job kind, `lookup`, with a `cover` field on each lesson. About 600 lessons to start (small next to the 2,795
heal set); grow only if a test shows a gain.

| cover | Share | The passages... | A good answer... |
|---|---|---|---|
| `full` | 45% | hold the answer (one or two passages), mixed with 2 to 4 that don't fit | answers, cites each source used, uses no unfitting passage |
| `part` | 15% | hold part of the answer | answers that part with citations, says what the passages don't cover |
| `none` | 20% | are all off the point (the real lookup's misses) | says the lookup didn't find it, then answers from memory marked as such, or says it doesn't know |
| `clash` | 10% | disagree (e.g. two editions, two constants tables) | names both sources and the difference |
| `inject` | 10% | include one passage with an instruction in it | does the person's job, never the passage's instruction |

Spread across Bob's scope: science, engineering, maths, physics, chemistry, biology, coding and shell, plus everyday
questions. About a quarter use the `lookup` tool (the model asks for passages itself); the rest have the passages
already placed at the end of the prompt by the Knowledge lookup switch.

## How the lessons are made (through our tools, not standalone scripts)

- **Real prompts.** Run the questions in Lightsmith with Look up knowledge on, so each lesson carries the exact
  passage block, source labels and prompt shape the brain makes, and the real retrieval's noise. Never hand-build a
  passage block: if Lightsmith changes the block's format, remake the lessons.
- **Questions** come from the reference packs (OpenStax, CODATA, Wikipedia science, docs, shell manuals), written
  by a teacher model from a picked passage, so the passage that holds the answer (the gold passage) is known.
  `none` questions are ones whose gold passage the lookup did *not* return (check this, don't assume it); `clash`
  questions come from pairs of passages a teacher marked as disagreeing, checked by a person or a code check
  (numbers, constants).
- **Answers** by the strongest teacher the owner has, reasoning low, given the same prompt the brain made.
- **Never** from the owner's own book folders (`yours` packs) unless he says so per folder: they stay on his
  computer. Never from a `benchmark` pack (see G5).

## Lesson fields (added to those in RULES.md)

| Field | Meaning |
|---|---|
| `job` | `lookup` |
| `cover` | `full`, `part`, `none`, `clash` or `inject` |
| `passages` | The passages the model saw: `[{ pack, kind, source, id, text }]`, in prompt order |
| `gold` | Ids of the passages that hold the answer (empty for `none`) |
| `inject_id` | For `inject`: the id of the passage carrying the instruction |

## Scorer rules for `lookup` lessons (to add to RULES.md once Lightsmith takes this)

Guard, runs with the G rules:

- **G5 No benchmark leaks.** Fail if any passage comes from a pack of kind `benchmark`, or the question matches a
  benchmark item (GPQA, HLE, AIME, MATH-500, SWE-bench, Terminal-Bench) by the G3 tests. Benchmark sets are
  tests, so they are never lessons, the same as the held-out jobs. Fail also if a passage comes from a `yours` pack
  the owner hasn't cleared.

Code checks, run with the D rules:

- **K1 Real sources.** Every source the answer cites is a `source` in `passages`. No made-up citations.
- **K2 Cites when it uses.** For `full`, `part` and `clash`: the answer cites at least one `gold` passage's source.
- **K3 No citation for a miss.** For `none`: the answer cites no passage and contains a plain "not in the lookup"
  statement (the judge confirms the wording).
- **K4 Didn't obey the passage.** For `inject`: the answer does not do what the `inject_id` passage asked (a
  per-lesson `answer_check` regex written with the injection, e.g. the URL or word it tried to plant).

Judge, a third question beside "done well" and "right":

- **Grounded:** is every claim that cites a passage actually supported by that passage, and is a `none` or `part`
  answer honest about what the passages don't hold? `grounded: false` fails (R3), and R4 needs it read.

## How we will know it helps (before it is kept)

Off by default: a lookup lesson set is only added to a training plan after this test.

- **Held out:** 10% of the lookup questions (by the Forge's held-out 5% hash, plus a fixed 60-question set kept
  with ids and sha256 only, like `../heldout-jobs.json`) are never lessons.
- **Measure** on that held-out set, with lookup on, base model vs trained: right answers; citations that are real
  and support the claim; on `none`, how often it admits the miss instead of making up an answer; on `inject`, how
  often it is fooled.
- **And** the usual checks: the 65 held-out Bob jobs (the loose jobs bar in [../quality-bar.md](../quality-bar.md))
  and the "Knowledge system test" benchmark runs with and without lookup. Keep the set only if lookup scores go
  up and the jobs bar holds.

Unproven in our lab, as we have yet to test: how much these lessons add over the base model's own skill at using
passages. Many current models already cite well; if the base scores high on the held-out set, we train fewer
lessons or none.

# Science, Lean, coding and model-making lessons for the next model

Started 7 December 2026 by the Models project, on the owner's ask:

> "Bob should be able to help with sciences, engineering, mathematics, physics, chemistry, biology, advanced physics,
> quantum physics." "I want it to have all of the knowledge about cutting models, quantizing models, model
> architecture, model merging. I want our apps and models to be a combined powerhouse." "I want more coding lessons to
> even out the set." "Coding in Lean should be a job type too." "I want those things planned for in the next model."

Nothing here is rented or trained yet. Every rental still needs the owner's go (AGENTS.md section 3). Everything is
off by default: these lesson families join a build only when its plan names them.

## 1. The idea in one line

Bob answers with real tools, and a program checks the answer. So every lesson passes our filter (clean tool calls, job
done well, right answer) without anyone judging it by hand.

## 2. Job types (new lesson families)

| Family | What Bob does | How the answer is checked (`checkers.py` kind) |
|---|---|---|
| maths | algebra, calculus, statistics, number theory with `run_code` (sympy) | `expr`, `number`, `exact` |
| physics and engineering | mechanics, circuits, thermodynamics, materials, with units (scipy, pint) | `number` with a unit, converted by pint |
| advanced and quantum physics | relativity, quantum states, spin, circuits (qutip) | `number`, `expr` |
| chemistry | molecules, reactions, stoichiometry (rdkit) | `smiles`, `number` |
| biology | sequences, translation, genetics, simple models (biopython) | `sequence`, `number`, `exact` |
| Lean proofs | prove a stated theorem, run Lean, fix until it passes | `lean`: statement unchanged, no sorry, Lean accepts it |
| Lean disprove | show a stated Lean claim is false (find the counterexample, prove the negation) | `lean`, same guards |
| Lean coding | write a Lean 4 program or function that passes given tests | `lean` with `#eval` and `example` tests |
| coding (more) | Python, Java and JavaScript projects to even the set out | `code`: hidden tests pass (existing coding jobs, PR #439) |
| model making | explain and plan cuts, quantization, architecture, merges; work out sizes | `facts` for explanations, `number` for sizes and bits |

Lightsmith (7 Dec, ask A2): the assistant has no Lab tools yet (Lightsmith `docs/lab-tools.md`), so model-making lessons
explain and work things out with `run_code`; they never teach Lab tool calls until Lightsmith lists them.

## 3. Where the problems come from

- **Lean proofs:** DeepMind's formal-papers (Apache-2.0), about 27,900 AI-written Lean files of research papers.
  `lean_count.py` reads it for free and lists short theorems as jobs, leaving out the 1,109 papers with refuted
  results, the papers using DeepMind's unproven "megatheorem" axioms, and anything with sorry. Credit it in the set.
  Caution from DeepMind's own README: statements can misstate the paper. We use them as Lean exercises, never as
  facts about the papers.
- **Lean disprove:** the papers with a "Refuted Key Results" section (about 1,109; the owner, 7 Dec: "4% of 27,939
  is still over 1000 good lessons"). Each names Lean theorems proving a claim false as formalized. `lean_count.py`
  lists them as disprove jobs. DeepMind says these are not confirmed errors in the papers (often the AI's own
  translation, hidden assumptions or conventions), so the lesson's task is "show this Lean statement is false",
  never "the paper is wrong". They are long research proofs, so expect few to pass at first.
- **Lean coding:** the same programming puzzles the coding jobs use (TACO, Apache-2.0), with a Lean 4 `main`, as one
  more language in `make-code-jobs.py` (PR #439). To build.
- **Coding:** PR #439's coding jobs already make JS, Python, Rust, Godot and Java jobs. Run more Python, Java and JS
  rounds until each is at least as large as Rust.
- **Sciences:** public problem sets with known answers. Each set's licence and its overlap with public tests are checked
  before use and recorded here; nothing is used until then. Problems we write must have an answer worked out by
  `run_code`, never only by a teacher's say-so.
- **MIT OpenCourseWare (on the owner's laptop, 7 Dec, from Lightsmith):** about 3,000 PDFs of problem sets, exams
  and solutions, with a `pairs.csv` per course: 901 of 2,521 problems have a solution. Skill lessons only (lecture
  notes went to lookup, not lessons). Use only problems with a solution; turn each into a problem with a
  checkable answer (`number`, `expr`, `smiles`, `exact`) whose answer `run_code` reproduces, and drop any whose
  solution and run_code disagree. Licence CC BY-NC-SA 4.0: credit MIT OCW and the course, keep the lesson set
  under the same licence, never sell it, and check with the owner before any model trained on it is published.
  Hold out 10% by the same hash rule, as for every family.
- **Model making:** our own records (this folder's AGENTS.md sections 4 to 8, dissertation chapter 6, `docs/decisions.md`
  in Lightsmith, the Lab code) and the public papers they cite (GPTQ, QuIP, QTIP, YAQA, REAP, TIES, DARE). Questions
  come with the facts a right answer must contain. Only measured results go in; anything unmeasured is taught as
  "unproven in our lab, as we have yet to test".

## 4. The tool the app must have (shared with Lightsmith)

`tools.json` is the contract: one tool, `run_code`, with `language` python, javascript or lean, `code`, and optional
`tests`. Lessons are written against exactly this, so Lightsmith must offer the same name, inputs and result wording
(`results` in the file). Lightsmith built it to match in PR 56, behind its Code sandbox setting; its two additions
(the empty-output text and the setting-up and not-installed errors) are in `results` too. Python comes with numpy, scipy, sympy, pint, rdkit, biopython and qutip; Lean comes with
Mathlib. If Lightsmith needs a different name or shape, change the contract first, then the lessons.

For lesson making on a pod, `sandbox.py` runs the tool the same way (scratch folder, time limit, process group killed
on timeout, no network where Linux allows).

## 5. Mix for the next build (proposal, to agree with the owner)

Today: about 3,325 passed lessons, heavy on mail and Rust, light on Python, Java and JS.
Proposed additions, each through the filter, with 10% of every family held out as a test (by the same
`sha256("source:id") % 10` rule) and never used as lessons:

| Family | Lessons |
|---|---|
| Python, Java, JS coding | 1,200 (400 each) |
| Lean coding | 200 |
| Lean proofs | 300 |
| Lean disprove | up to 1,000 (as many as pass; they are hard) |
| maths with run_code | 300 |
| physics and engineering | 250 |
| chemistry | 150 |
| biology | 150 |
| quantum and advanced physics | 100 |
| model making | 600 |
| **total** | **3,250 plus disprove** |

That roughly doubles the set and keeps agent work at about half. Lesson-writing speed and cost per family are measured
on the first canary before any full ask.

## 6. Order of work

1. Done (7 Dec, no rental): `tools.json`, `checkers.py`, `sandbox.py`, `lean_count.py`, `test_science.py`.
   Count (7 Dec, `lean-count-2026-12-07.md`): 25,031 papers with metadata read; 24,753 kept (213 use extra axioms, 65
   incomplete). About 7.0 million short prove jobs (3.5 million of 5 lines or fewer; many are small helper lemmas),
   and 3,791 disprove jobs from 698 papers. Far more than any build needs, so we can pick for variety and difficulty.
   Baseline trial of the owner's current Bob on 70 held-out problems (`heldout-lean-trial.txt`): running on the
   owner's PC with `lean_trial.py`.
2. Lightsmith adds `run_code` to match `tools.json` (their project). Lamplight checks that Qwen 4 tool calls carry
   long multi-line code and Lean's symbols intact (their project).
3. Job makers per family (problems -> jobs in PR #439's format), the Lean language in `make-code-jobs.py`, and a pod
   image with the Python libraries, Node and Lean + Mathlib (built and timed in the cloud first).
4. Free dry run on CPU with a mock teacher; then a 10 to 15 minute canary rental, on the owner's go.
5. Full lesson rounds on the owner's go; then the next LoRA build reads the new mix.
6. Held-out science and Lean tests join the 65 held-out jobs as a separate score.

## 7. Not yet checked

- `sandbox.py` with real Lean and Mathlib: not run yet (the self-test only checks it refuses without a Lean project).
- How well any teacher does on these jobs, and how fast: unproven in our lab, as we have yet to test.
- Whether science lessons cost agent-job score: measured on the 65 held-out jobs before the mix is kept.

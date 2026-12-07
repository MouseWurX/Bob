# Spec: lessons and heal text from open sets (code, science, medical)

For the Lab (Lightsmith builds the screens and jobs). Written 7 December 2026 by the Models project, on the owner's ask:
"we should have a lesson making run from those sets". Nothing here has run yet. Every gain below is unproven in our lab,
as we have yet to test it.

## The sets

| Set | What | Size | Licence rule |
|---|---|---|---|
| [The Stack v2](https://huggingface.co/datasets/bigcode/the-stack-v2) (BigCode), training slice [the-stack-v2-train-smol-ids](https://huggingface.co/datasets/bigcode/the-stack-v2-train-smol-ids) | Source code from public repositories, about 600 languages | about 900B tokens (train sets) | Permissive licences only, by the set's own filter. Gated: the owner accepts the terms on his Hugging Face account. The set holds file ids; the code downloads from Software Heritage, as the set's page says. |
| [PubMed Central open access](https://huggingface.co/datasets/pmc/open_access) | Full biomedical papers | millions of papers | Keep only papers marked CC0 or CC BY. Drop non-commercial (NC) and no-derivatives (ND). |
| [Common Pile v0.1](https://arxiv.org/abs/2506.05209) | Public-domain and openly licensed text: CC arXiv papers, PubMed, StackExchange, books, patents and more | about 8 TB | Already licence-filtered by its makers. Keep its per-document licence field. |

Credit: BigCode (The Stack v2, Lozhkov et al. 2024), the NCBI PMC open access subset, EleutherAI and partners (Common
Pile, Kandpal et al. 2025). Keep each document's licence and source link with every lesson or text chunk made from it.

## Two uses

### 1. Heal and calibration text (cheap, do first)

The heal ([heal.md](heal.md)) already mixes a neutral text share (default 0.25) into the lessons; today that share is
wiki text. The quant statistics (WickTrim, trellis) also read a calibration text. Our lessons are heavy on mail and
Rust and light on Python, Java and JS, so the neutral share should become a fixed mix, chosen by us, not a new setting:

| Part of the neutral share | Share |
|---|---|
| Wiki text (as today) | 40% |
| Stack v2: Python, JS/TS, Java, C++, C#, shader and build files (Unreal and Blender lean) | 35% |
| Common Pile: CC arXiv math, physics, CS | 15% |
| PMC open access (CC0/CC BY): reviews and textbook-style sections | 10% |

No new field on the heal form: the existing "Neutral text share" keeps its meaning. A few million tokens in all is
enough (a heal reads about 128 chunks of 2048 tokens). Pick files at random with a fixed seed, strip files under 20
lines or over 2,000, drop generated and minified files, and drop anything that matches the held-out jobs (G3 checks in
[lesson-scorer/RULES.md](lesson-scorer/RULES.md)).

Gate: the mix is kept only if a heal with it beats the wiki-only heal on held-back drift and does no worse on the quick
check (two-tier testing, Bob PR 472). Until then wiki-only stays the default, as section 3 of
[../AGENTS.md](../AGENTS.md) says (about 25% neutral wiki text). The owner asked for this data in the heal (7 Dec).

### 2. Lesson making run

A Lab lesson writer job, "Lessons from a text set". Each lesson is a **job the model does with tools**, never the text
pasted in as an answer. This fits the knowledge-system plan: facts stay in the lookup index; lessons teach the model to
look things up, work, and check.

Job kinds, by set:

| Set | Job made from a passage | How the answer is checked (scorer R1 or `checked`) |
|---|---|---|
| Stack v2 | Fix a planted bug, add a test, explain then change a function, port a small file to another language | Run the code and its tests in the sandbox; the test must fail before and pass after |
| arXiv math and physics | Work a result from the paper with SymPy or SciPy, units with Pint, short proofs in Lean | Tool result matches the paper's number or formula; Lean proof checks |
| PMC (medical) | Answer a textbook-style question by looking up the passage and quoting it | Answer matches the passage, with the quote and source shown |

Medical limits: facts and mechanisms only, always with the source. No dosing for a person, no diagnosis, no treatment
plan. A question that asks for those becomes a lesson where the model says to see a clinician and gives the sourced
general facts.

Every lesson carries `source` (`hf:bigcode/the-stack-v2`, `hf:pmc/open_access`, `hf:common-pile/...`), `made`,
`licence` and `doc` (the document id), then goes through the lesson scorer like any other set. Only `pass` lessons are
used. All lessons made from one document go to the same side of the train/heal split (hash the document id, not the
lesson id), so no document's facts leak between the train third and the heal two-thirds.

## Size and cost (estimates)

- Canary first: 200 lessons per set (600 in all) on one rented L40S through the Forge with kit-common's safety (dollar
  cap, stall watchdog). Our best single-answer writing speed is about 226 passed lessons an hour per pod; tool jobs that
  run code were near 20 an hour. So the canary is about 3 to 30 pod hours, about $3 to $35 at about $1.09 an hour. Cap
  $35. Needs the owner's go.
- Then the full run only for the sets whose canary pass rate is at least 50% and whose lessons pass a 20-lesson hand
  read.
- Text downloads: a few GB per set for the slices above. The Stack v2 code downloads need the owner's accepted terms.

## Open questions for the Lab (Lightsmith)

1. The lesson writer job needs a "Text set" picker (Hugging Face set name plus a licence filter that defaults to the
   rules above). One plain field each.
2. The sandbox for running code and science tools is the one in Bob `app/model-lab/science/` (PR 462): run_code
   contract in `tools.json`.

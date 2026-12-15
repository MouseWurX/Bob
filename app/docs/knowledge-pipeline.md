# How the knowledge pipeline works

For builders. The steps a person follows are in [Digest into knowledge, step by step](KNOWLEDGE-BUILD.md).

## 1. Reading files into passages (`src/knowledge-build.js`)

- **PDFs** go to Docling first (`src/docling-read.py`, run with the computer's Python). Docling handles tables,
  formulas, matrices and overlines.
  - The versions are pinned in `src/docling-requirements.txt`. A different version still reads, but says so.
  - A page is read again by OCR (RapidOCR, on a pypdfium2 picture of the page) when its text is empty or garbled. The
    same happens when it is damaged in a way that still reads cleanly:
    - **stripped maths**: words about a formula, but no formula
    - **orphan fragment**: a line cut off just before a heading
    - **superscript soup**: two or more superscript digits in a row, except a power of ten
  - Without Docling, Bob's own PDF reader is used, and the job lists the file as possibly garbled.
- **Formulas** are read by Docling's formula model, or, when **Formulas read by** gives a Python with PaddleOCR-VL set up,
  by PaddleOCR-VL (`src/formula-paddle.py`, "Formula Recognition:" on each formula box cropped from a pypdfium2
  picture of the page). Docling's reading is kept for any it can't read. Both readings go in the job's `formulas.jsonl`.
- **Passages** are cut on the page layout:
  - They never cross a section heading, and they keep whole paragraphs and whole tables (as Markdown rows).
  - Each carries `head` ("Book > Chapter > Section"), `file` and `stamp`.
  - Each also carries `quality`, from 1 = clean down to 0. It is `passageQuality()` in `src/knowledge-worker.js`, the
    same checks as the Python side.
- **Contents pages, indexes, reference lists, licences and exercises** are skipped before any brain sees them.
  `skipKind()` does this. An exercise list that defines something keeps only those items.

## 2. Reading passages into facts (`src/knowledge-worker.js`)

- The job runs from its own folder: `knowledge-worker.mjs` with `pack-db.mjs` beside it. It runs either here or
  through a job queue.
- **The prompt** is `FORMAT` + `RULES` + the passage.
  - Rules v2 (Dec 13 2026): every condition goes in `scope`, physical ("at 25 C") or logical ("for finite groups").
  - A damaged number or formula is skipped, never guessed.
  - Copy exactly, and never fill anything in from memory.
- **Checks on every fact** (`checkFact()`):
  - It must stand alone (`standaloneCheck()`).
  - Every number and name in it must be in the passage (`quoteCheck()`).
  - A fact that fails is kept, with its reason, in the job's `rejects.jsonl`. `quoteCheckLogged()` does this.
- There are no caps on answer length or on any field.

## 3. Writing the pack (`writePack()`)

The pack is written to `<knowledge>/<pack>/` and `<pack>-facts/`, in Lightsmith's format:

| File | What's in it |
|---|---|
| `facts.jsonl` | One fact per line: thing, property, value, unit, scope, piece, source and `quality` (the passage's). |
| `conflicts.jsonl` | Facts whose (thing, property, scope) disagree across different files. |
| `pieces.jsonl` | One line per fact for lookup. A fact under quality 0.7 (`LOW_QUALITY`) says "low confidence". |
| `rejects.jsonl` | Every fact left out, with its passage and why (the reader's and `writePack()`'s own). |
| `pack.db` | `src/pack-db.js`, SQLite (`node:sqlite` `DatabaseSync`), schema 2. |

The `pack.db` tables:

- `sources`
- `things` (one per normalised name)
- `facts` (with `quality REAL DEFAULT 1.0`)
- `things_fts` and `facts_fts` (FTS5)

## 4. Looking facts up (`lookupPackDb()`, `lookupFacts()`)

**Stage 1** finds things:
- FTS5 BM25 on `things_fts`.
- Plus the optional thing-level embedding.
- Plus FTS5 on `facts_fts`, which adds to the score of the thing the fact belongs to.

**Stage 2** loads each winning thing's facts as one card. A card line says "(sources disagree)" or "(low confidence:
read from text that may be damaged)" where that applies, so the brain can say it isn't sure.

The query is cut into words by `queryTokens()`:
- lower case and NFKC
- stop words dropped
- capitals and maths letters (𝐑, ℤ) kept, in both forms

Thing names are normalised by `normThing()`:
- lower case
- a leading "the" dropped
- spaces collapsed

Plurals are not stemmed. They stay separate names.

## 5. Before Bob uses a pack (the definition of done)

A pack is used in chat (`lookupActivePacks()`) only when every one of these holds:

1. **Every book passed the golden-set check** (`goldenSample()`, `goldenScore()`, `src/golden-pages.py`).
   - About 30 passages per book are checked, damaged ones on purpose, with up to 3 facts each.
   - Each comes with a picture of its printed page.
   - A person marks each fact true, false or can't tell.
   - A book passes with at least 90% of its true-or-false marks true, over at least 30 checked facts (or all of them).
   - The check also counts the sampled passages whose maths was lost in reading. That shows a book whose formulas
     never survived, from 30 passages instead of the whole library.
2. **The A/B test passed**: the brain alone (A) against the brain with the pack (B), on questions made from the pack.
3. **The person pressed Use in Bob.**

Reading the pack again (files added or changed) makes both checks out of date.

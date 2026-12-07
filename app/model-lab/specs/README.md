# Specs for the Lab (from the Models project)

Model-side specs for Lab screens and jobs that Lightsmith builds. Lightsmith picks them up from this folder. Specs only:
no Lab code here.

| Spec | Lab gap ([../tutorials/gaps.md](../tutorials/gaps.md)) |
|---|---|
| [heldout-jobs-pack.md](heldout-jobs-pack.md) and [heldout-jobs.json](heldout-jobs.json): the 65 held-out Bob jobs as one test, three rounds, swing shown, never lessons | 16, part of 9 |
| [quality-bar.md](quality-bar.md): the 3% / 5% Surprise rule with worked numbers | 17 |
| [lesson-scorer/RULES.md](lesson-scorer/RULES.md): the lesson filter (clean tool calls, job done well, right answer) and its guards (never-train list, held-out jobs), with 30 pass/fail examples. Reference scorer `../lesson-scorer.mjs`, test `../../test/run-lesson-scorer-test.js` | 7, 9 |

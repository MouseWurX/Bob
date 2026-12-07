# Specs for the Lab

Model-side specs from the Models project for the Lab's screens and jobs (built in Lightsmith). Each folder is one
spec: the rules in plain words, test examples a build must agree with, and, where code can check a rule, a reference
version in `app/model-lab/` with a test in `app/test/`.

| Spec | For | Reference and test |
|---|---|---|
| [lesson-scorer](lesson-scorer/RULES.md) | The lesson filter (clean tool calls, job done well, right answer) and its guards: never-train list, held-out jobs | `lesson-scorer.mjs`, `test/run-lesson-scorer-test.js` |

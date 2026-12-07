// The lesson scorer (7 Dec 2026): the reference version in model-lab/lesson-scorer.mjs must give the verdict and rule
// written beside every lesson in model-lab/specs/lesson-scorer/examples.jsonl. Nothing here reads the real computer:
// the lessons, held-out jobs and never-train list are the spec's own files.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scoreLesson, scoreSet, loadNeverTrain, heldoutIndex, neverTrainHit, answerCheck } from '../model-lab/lesson-scorer.mjs';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' ' + extra : ''}`); };
const spec = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'model-lab', 'specs', 'lesson-scorer');
const rows = (f) => fs.readFileSync(path.join(spec, f), 'utf8').replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
const examples = rows('examples.jsonl');
const ctx = { never: loadNeverTrain(path.join(spec, 'never-train.json')), heldout: heldoutIndex(rows('examples-heldout.jsonl')) };

check('the spec has its 30 examples', examples.length === 30, String(examples.length));
for (const e of examples) {
  const got = scoreLesson(e.lesson, ctx);
  check(e.name, got.verdict === e.expect.verdict && got.rule === e.expect.rule, `(got ${got.verdict} ${got.rule}: ${got.why})`);
}
const every = new Set(examples.map((e) => e.expect.rule).filter(Boolean));
for (const r of ['G1', 'G2', 'G3', 'G4', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'R1', 'R2', 'R3', 'R4']) check(`an example fails rule ${r}`, every.has(r));

// ---- the never-train list itself ----
check('bob-lessons v1 and v3 are never trained', Boolean(neverTrainHit({ source: 'hf:MouseWurX/bob-lessons', version: 'v1' }, ctx.never)) && Boolean(neverTrainHit({ source: 'hf:mousewurx/bob-lessons', version: 'V3' }, ctx.never)));
check('the window is 8 to 14 November, both days in', Boolean(neverTrainHit({ made: '2026-11-08' }, ctx.never)) && Boolean(neverTrainHit({ made: '2026-11-14T23:00' }, ctx.never)) && !neverTrainHit({ made: '2026-11-07' }, ctx.never) && !neverTrainHit({ made: '2026-11-15' }, ctx.never));
check('a set marked never_train is refused whatever its date', Boolean(neverTrainHit({ never_train: true, made: '2026-12-01' }, ctx.never)));

// ---- the 65 held-out Bob jobs (kept as request hashes in specs/heldout-jobs.json) ----
const jobs = JSON.parse(fs.readFileSync(path.join(spec, '..', 'heldout-jobs.json'), 'utf8').replace(/\r\n/g, '\n')).jobs;
const jidx = heldoutIndex(jobs);
check('the held-out job list loads as hashes', jobs.length === 65 && jidx.hashes.size > 0 && jidx.hashes.size <= 65, String(jidx.hashes.size));

// ---- answer checks ----
check('number: thousands commas and a tolerance', answerCheck({ kind: 'number', want: 1234.5, tol: 0.01 }, 'It comes to 1,234.5 in all.') && !answerCheck({ kind: 'number', want: 42 }, 'About 41.'));
check('exact: whole words only', answerCheck({ kind: 'exact', want: 'Paris' }, 'The capital is Paris.') && !answerCheck({ kind: 'exact', want: 'Paris' }, 'Parisian food'));
check('choice: the picked letter', answerCheck({ kind: 'choice', want: 'B' }, 'Answer: B') && !answerCheck({ kind: 'choice', want: 'B' }, 'Answer: C'));
check('a kind only an outside checker can run gives no verdict here', answerCheck({ kind: 'lean' }, 'proof') === null);

// ---- set counts ----
const s = scoreSet(examples.map((e) => e.lesson), ctx);
check('set counts add up and are split by rule', s.counts.pass + s.counts.fail + s.counts.unchecked === 30 && s.counts.pass === 5 && s.counts.unchecked === 1 && s.byRule.G3 === 4, JSON.stringify(s.counts));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

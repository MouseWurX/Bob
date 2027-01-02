// Milestone 7: run_command output cap (src/hands.js capOutput): 25,000-char cap. Jan 2 2027 (handoffs #214): over it,
// the whole output is saved to a file (named on the first line), both ends are kept (5K head, 15K tail) and the
// error lines from the cut middle are shown with their line numbers.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { capOutput, saveRunOutput, OUT_CAP, HEAD_KEEP, TAIL_KEEP, ERR_KEEP } from '../src/hands.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra && !ok ? ' -> ' + extra : ''}`); };

check('the cap is 25,000 with 5K head, 15K tail and 5K of error lines', OUT_CAP === 25000 && HEAD_KEEP === 5000 && TAIL_KEEP === 15000 && ERR_KEEP === 5000);
const under = 'x'.repeat(24999);
check('output under the cap passes through unchanged', capOutput(under) === under);
const exact = 'y'.repeat(25000);
check('output exactly at the cap passes through unchanged', capOutput(exact) === exact);
const big = 'abcdef'.repeat(10000); // 60,000 chars, no lines
const out = capOutput(big);
const marker = '\n... [truncated 40000 chars] ...\n';
check('over the cap keeps the first 5,000 chars', out.startsWith(big.slice(0, HEAD_KEEP)));
check('...with the marker and the dropped count', out.includes(marker));
check('...and the last 15,000 chars', out.endsWith(big.slice(-TAIL_KEEP)));
check('total length is head + marker + tail', out.length === HEAD_KEEP + marker.length + TAIL_KEEP);
check('empty and missing output are safe', capOutput('') === '' && capOutput(undefined) === '');

// Error lines in the cut middle survive, with their real line numbers.
const lines = [];
for (let i = 1; i <= 3000; i++) lines.push(i === 1500 ? 'FAIL test/math.test.js > adds: expected 3, got 4' : i === 1700 ? 'AssertionError: values differ' : `ok ${i} some passing test line here`);
const log = lines.join('\n');
const cut = capOutput(log);
check('a failing test in the middle is kept', cut.includes('1500: FAIL test/math.test.js > adds: expected 3, got 4'), cut.slice(5000, 5400));
check('...and an assertion line too', cut.includes('1700: AssertionError: values differ'));
check('...both ends still there', cut.startsWith(log.slice(0, HEAD_KEEP)) && cut.endsWith(log.slice(-TAIL_KEEP)));
check('...and passing lines from the middle are not', !cut.includes('ok 1499 some'));
const noisy = Array.from({ length: 4000 }, (_, i) => `error ${i} ${'x'.repeat(40)}`).join('\n');
const n = capOutput(noisy);
check('error lines never take more than their share', n.length <= OUT_CAP + 500, String(n.length));

// The saved copy: named on the first line, and the whole output is in it.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-runout-'));
try {
  const file = saveRunOutput({ dataDir: dir }, 'abc123', log);
  check('the whole output is saved to a file', file && fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') === log);
  const shown = capOutput(log, { saved: file });
  check('...and the first line says where', shown.startsWith('[Long output: ') && shown.split('\n')[0].includes(file));
  check('no data folder: nothing saved, nothing breaks', saveRunOutput({}, 'x', log) === '');
  for (let i = 0; i < 35; i++) saveRunOutput({ dataDir: dir }, `r${i}`, 'x');
  check('at most 30 saved outputs are kept', fs.readdirSync(path.join(dir, 'run-output')).length <= 30);
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
check('run_command saves long output before cutting it', /capOutput\(res\.out, \{ saved: .*saveRunOutput\(cfg, id, res\.out\)/.test(fs.readFileSync(new URL('../src/hands.js', import.meta.url), 'utf8')));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

// read_file in one turn (src/tools.js): the same piece of an unchanged file isn't sent twice, but every other piece
// still reads. Dec 13 2026: the first version of this test only filled a Map by hand and was never run, so it passed
// while read_file answered "already read" to part 2 and to a find after part 1. This one calls the real tool.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildTools } from '../src/tools.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra && !ok ? ' -> ' + extra : ''}`); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-read-dedup-'));
const file = path.join(tmp, 'big.txt');
fs.writeFileSync(file, Array.from({ length: 3000 }, (_, i) => `line ${i} ${'x'.repeat(80)}`).join('\n'));
const cfg = { readRoots: [tmp], readOnlyRoots: [], innDir: path.join(tmp, 'inn'), dataDir: path.join(tmp, 'inn', 'bob'), agentDir: tmp };
const read = buildTools(cfg).read_file;
const SAME = /^Already read above this turn/;

const turn = { sessionId: 's1' };
const p1 = await read.run({ path: file }, turn);
check('the first read reads', /^line 0 /.test(p1));
const p2 = await read.run({ path: file, part: 2 }, turn);
check('part 2 after part 1 still reads', !SAME.test(p2) && /line \d+ x/.test(p2), p2.slice(0, 80));
const f = await read.run({ path: file, find: 'line 2900' }, turn);
check('a find after part 1 still reads', !SAME.test(f) && /line 2900/.test(f), f.slice(0, 80));
const l = await read.run({ path: file, line: 1500 }, turn);
check('lines around a line number still read', !SAME.test(l) && /line 1499/.test(l), l.slice(0, 80));
const again = await read.run({ path: file, part: 2 }, turn);
check('the same piece again, unchanged: a short note, no lines', SAME.test(again) && /part 2/.test(again) && !/line \d+ x/.test(again), again);
check('the note never says NaN', !/NaN/.test(await read.run({ path: file }, turn)));
fs.appendFileSync(file, '\nnew last line');
const changed = await read.run({ path: file, part: 2 }, turn);
check('after the file changes, the same piece reads again', !SAME.test(changed), changed.slice(0, 80));
const next = await read.run({ path: file }, { sessionId: 's1' });
check('a new turn reads again', /^line 0 /.test(next));

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

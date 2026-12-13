// Milestone 7: run_command output cap (src/hands.js capOutput): 25,000-char cap, 5K head + 20K tail over it.
import { capOutput, OUT_CAP, HEAD_KEEP, TAIL_KEEP } from '../src/hands.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra && !ok ? ' -> ' + extra : ''}`); };

check('the cap is 25,000 with 5K head and 20K tail', OUT_CAP === 25000 && HEAD_KEEP === 5000 && TAIL_KEEP === 20000);
const under = 'x'.repeat(24999);
check('output under the cap passes through unchanged', capOutput(under) === under);
const exact = 'y'.repeat(25000);
check('output exactly at the cap passes through unchanged', capOutput(exact) === exact);
const big = 'abcdef'.repeat(10000); // 60,000 chars
const out = capOutput(big);
const marker = '\n... [truncated 35000 chars] ...\n';
check('over the cap keeps the first 5,000 chars', out.startsWith(big.slice(0, HEAD_KEEP)));
check('...with the marker and the dropped count', out.includes(marker));
check('...and the last 20,000 chars', out.endsWith(big.slice(-TAIL_KEEP)));
check('total length is head + marker + tail', out.length === HEAD_KEEP + marker.length + TAIL_KEEP);
check('empty and missing output are safe', capOutput('') === '' && capOutput(undefined) === '');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

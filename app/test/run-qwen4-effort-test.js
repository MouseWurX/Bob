// Dec 16 2026 (handoffs #66): do-jobs sends Qwen 4 an explicit reasoning_effort its template takes, on every step.
import fs from 'node:fs';
import { qwen4Effort, QWEN4_LEVELS } from '../model-lab/qwen4-effort.mjs';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' ' + extra : ''}`); };
const all = [];
for (const e of ['low', 'medium', 'high', 'extreme', 'bogus']) for (const a of [undefined, true, false, 'high', 'extreme', 'medium', 'low', 'xhigh', 'off']) for (const every of [false, true]) all.push(qwen4Effort(e, a, { every }));
check('every step gets a level the template takes (xhigh, high, low or off), never medium, max or nothing', all.every((l) => QWEN4_LEVELS.includes(l)), [...new Set(all)].join(','));
check('the owner\'s table: Minimus off/off, Medius low/off, Magnus high/low, Maximus xhigh/high', ['low', 'medium', 'high', 'extreme'].map((e) => `${qwen4Effort(e, undefined)}/${qwen4Effort(e, false)}`).join(' ') === 'off/off low/off high/low xhigh/high');
check('a level Bob\'s loop already names is kept; "high" from an old loop is kept, "extreme" and "medium" map by the table', qwen4Effort('medium', 'xhigh') === 'xhigh' && qwen4Effort('low', 'high') === 'high' && qwen4Effort('extreme', 'extreme') === 'xhigh' && qwen4Effort('medium', 'medium') === 'low');
check('--think-every-step never sends off', ['low', 'medium', 'high', 'extreme'].every((e) => qwen4Effort(e, false, { every: true }) !== 'off'));
const src = fs.readFileSync(new URL('../model-lab/do-jobs.mjs', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
check('do-jobs picks family qwen4 by itself from a qwen4 brain name, and sends reasoning_effort, not enable_thinking, for it', /QWEN4_NAME\.test\(/.test(src) && /family === 'qwen4' \? \{ reasoning_effort: think \}/.test(src) && /qwen4Effort\(effort, asked, \{ every: thinkAll \}\)/.test(src));
check('the scene writer asks Qwen 4 for off', /thinkBody\(family === 'qwen4' \? 'off' : false\)/.test(src));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

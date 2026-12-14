// Milestone 8: the loop guard keys on tool name + normalized full args, never a command prefix.
import { callKey } from '../src/brain-words.js';
import { repeatCheck } from '../src/brain.js';

let pass = 0, fail = 0;
const check = (name, ok) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); ok ? pass++ : fail++; };

// 3 distinct node/python script calls: 3 distinct keys, no false trigger.
const a = callKey('run_command', { cmd: 'node', args: ['a.js'] });
const b = callKey('run_command', { cmd: 'node', args: ['b.js'] });
const c = callKey('run_command', { cmd: 'python', args: ['c.py'] });
check('3 distinct calls give 3 distinct keys', new Set([a, b, c]).size === 3);

const seen = new Map();
const r1 = repeatCheck(seen, a), r2 = repeatCheck(seen, b), r3 = repeatCheck(seen, c);
check('3 distinct calls never repeat-trigger (all "new")', [r1, r2, r3].every((r) => r === 'new'));

// 3 genuinely identical calls: one key, third one stops the turn.
const seen2 = new Map();
const k = callKey('run_command', { cmd: 'node', args: ['x.js'] });
const s1 = repeatCheck(seen2, k), s2 = repeatCheck(seen2, k), s3 = repeatCheck(seen2, k);
check('3 identical calls: new, repeat, stop', s1 === 'new' && s2 === 'repeat' && s3 === 'stop');

// Same args, different key order or spacing: one key.
const k1 = callKey('read_file', '{"path":"a.txt","line":10}');
const k2 = callKey('read_file', '{"line": 10, "path": "a.txt"}');
check('key order and spacing normalize to one key', k1 === k2);

// String args and object args of the same call: one key.
const k3 = callKey('run_command', '{"cmd":"node","args":["x.js"]}');
const k4 = callKey('run_command', { cmd: 'node', args: ['x.js'] });
check('string args and parsed object args give one key', k3 === k4);

// Dec 13 2026: whitespace inside a value is part of the call (indentation in an edit is real).
check('two edits that differ only in indentation are two calls', callKey('edit_file', { path: 'a.py', find: '  x = 1', replace: '    x = 1' }) !== callKey('edit_file', { path: 'a.py', find: '    x = 1', replace: '  x = 1' }));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
// Blender Python help (src/blender-python.js), off by default: which tools it wraps, that his code goes in whole and
// can't break out of the wrapper, that the helpers and the change list are there, and Help, glossary, FAQ and Settings.
// The real-Blender check is test/blender-python-real-check.mjs (needs bpy, so it isn't part of npm test).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { blenderPyOn, isBlenderCode, wrapBlenderCode, HELP_LINE } from '../src/blender-python.js';
import { HELP } from '../public/help-content.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra && !ok ? ' -> ' + extra : ''}`); };
const here = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => fs.readFileSync(path.join(here, '..', f), 'utf8').replace(/\r\n/g, '\n');

check('off unless switched on', !blenderPyOn({}) && !blenderPyOn(undefined) && !blenderPyOn({ blenderPyHelp: 'yes' }) && blenderPyOn({ blenderPyHelp: true }));

// ---- which tools ----
check('the Blender MCP code tool is wrapped', isBlenderCode('Blender', 'execute_blender_code', { code: 'x = 1' }));
check('so is it under any app name', isBlenderCode('my 3d app', 'execute_blender_code', { code: 'x = 1' }));
check('a Blender app\'s other code tools are too', isBlenderCode('Blender', 'run_code', { code: 'x' }) && isBlenderCode('blender-mcp', 'run_python', { code: 'x' }));
check('a Blender tool that runs no code is not', !isBlenderCode('Blender', 'get_scene_info', { code: 'x' }) && !isBlenderCode('Blender', 'add_object', { name: 'Cube' }));
check('code tools in other apps are not', !isBlenderCode('Unreal', 'run_code', { code: 'x' }) && !isBlenderCode('Godot', 'execute_code', { code: 'x' }));
check('no code text, no wrap', !isBlenderCode('Blender', 'execute_blender_code', {}) && !isBlenderCode('Blender', 'execute_blender_code', { code: 5 }) && !isBlenderCode('Blender', 'execute_blender_code', null));

// ---- the wrap ----
const nasty = `print("a") \n'''\n"""\nx = "\\n\\t" # é ✓ 🐭\nraise SystemExit`;
const w = wrapBlenderCode(nasty);
const lit = /exec\(compile\((".*?"), '<your code>', 'exec'\), globals\(\)\)/.exec(w);
check('his code goes in as one quoted string, compiled as its own block', Boolean(lit) && JSON.parse(lit[1]) === nasty, lit?.[1]);
check('quotes and triple quotes in his code stay inside the string', w.split('\n').every((l) => !/^'''$|^"""$/.test(l)));
check('his code is never pasted in bare', !w.includes('\nraise SystemExit'));
check('the helpers come first, the change list after (even when his code fails)', w.indexOf('class _BobHelp') < w.indexOf('exec(compile(') && /try:\n\s+exec\(compile[\s\S]*finally:[\s\S]*\[Bob: scene changes\]/.test(w));
check('it says when nothing changed', /nothing in the scene changed\./.test(w));
for (const h of ['box', 'material', 'apply_scale', 'aim', 'array', 'animate', 'light', 'find', 'color']) check(`helper bob.${h} is there`, new RegExp(`def ${h}\\(`).test(w));
check('the helpers run no outside code', !/subprocess|os\.system|urllib|socket|__import__\(|\beval\(/.test(w.replace(/exec\(compile\(".*?", '<your code>'/, '')));
check('the tool list line names the helpers', /bob\.box/.test(HELP_LINE) && /bob\.aim/.test(HELP_LINE) && /what changed/.test(HELP_LINE) && HELP_LINE.length < 700, String(HELP_LINE.length));

// ---- the wiring ----
const mcp = read('src/mcp.js');
check('mcp_use wraps only when switched on and only the Blender code tool', /blenderPyOn\(cfg\) && isBlenderCode\(s\.name, name, inputs\) \? \{ \.\.\.inputs, code: wrapBlenderCode\(inputs\.code\) \} : inputs/.test(mcp));
check('the hard limits still check his own code', mcp.indexOf('inputsProblem(cfg, inputs, brief(') < mcp.indexOf('wrapBlenderCode(inputs.code)'));

// ---- Help and Settings ----
const ids = new Set(HELP.map((e) => e.id));
check('Help has its page and FAQ', ids.has('blender-python') && ids.has('faq-blender-python'));
check('the glossary has it', /<dt>Blender Python help<\/dt>/.test(HELP.find((e) => e.id === 'glossary')?.html || ''));
check('the switch is on the Settings page, off by default', /sswitch\('blenderPyHelp', settings\.blenderPyHelp === true, 'Blender Python help'/.test(read('public/cellar-pages.js')));
check('Settings saves it', /typeof b\.blenderPyHelp === 'boolean'/.test(read('src/server.js')) && read('src/config.js').includes("'blenderPyHelp'"));
check('a crash report lists it', read('src/crash-catch.js').includes("'blenderPyHelp'"));
check('the page says where it is unproven', /unproven in our lab, as we have yet to test/.test(HELP.find((e) => e.id === 'blender-python')?.html || ''));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);

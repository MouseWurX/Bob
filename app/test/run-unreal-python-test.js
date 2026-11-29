// Unreal Python (unreal_python in src/unreal-tools.js, wrapper in src/unreal-python.js), part of Unreal tools, off by
// default and unproven with a real editor. With a fake editor link: the card shows all of his code and always asks,
// the hard limits refuse a blocked command before and right before it runs, his code goes in whole inside the wrapper,
// what came back reaches him, and Help, FAQ and glossary know it. The wrapper's Python runs against a stand-in
// "unreal" module in test/unreal-python-stub-check.mjs (needs python3).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unrealTools } from '../src/unreal-tools.js';
import { wrapUnrealCode, readRun, HELP_LINE, CHANGES } from '../src/unreal-python.js';
import { TOOL_KINDS } from '../src/tool-kinds.js';
import { HELP } from '../public/help-content.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra && !ok ? ' -> ' + String(extra).slice(0, 400) : ''}`); };
const throws = (f, re) => { try { f(); return ''; } catch (e) { return re.test(e.message) ? 'ok' : e.message; } };
const here = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => fs.readFileSync(path.join(here, '..', f), 'utf8').replace(/\r\n/g, '\n');

// ---- the wrapper ----
const nasty = `print("a")\n'''\n"""\nx = "\\n" # é 🐭\nraise SystemExit`;
const w = wrapUnrealCode(nasty);
const lit = /exec\(compile\((".*?"), '<your code>', 'exec'\), globals\(\)\)/.exec(w);
check('his code goes in as one quoted string, compiled as its own block', Boolean(lit) && JSON.parse(lit[1]) === nasty);
check('it runs in one editor transaction (Ctrl+Z undoes it all)', /with unreal\.ScopedEditorTransaction\('Bob: Python'\):\n\s+exec\(compile\(/.test(w));
check('the change list prints even when his code fails', /finally:[\s\S]*\[Bob: level changes\]/.test(w) && /nothing in the level changed\./.test(w));
for (const h of ['spawn', 'find', 'move', 'size', 'material', 'light', 'aim', 'folder', 'save']) check(`helper bob.${h} is there`, new RegExp(`def ${h}\\(`).test(w));
check('the helpers run nothing from outside', !/subprocess|os\.system|urllib|socket|__import__\(|\beval\(/.test(w));
check('the help line is short and names the helpers and the units', HELP_LINE.length < 800 && /centimetres/.test(HELP_LINE) && /bob\.spawn/.test(HELP_LINE) && /what changed/.test(HELP_LINE));

// ---- what comes back ----
check('his prints and the change list come back', readRun({ ok: true, output: `hi\n${CHANGES} 1:\n+ "Crate"` }) === `hi\n${CHANGES} 1:\n+ "Crate"`);
check('an error in his code says it stopped part way', /^Error: your code stopped part way\. Error in your code:/.test(readRun({ ok: true, output: `Error in your code:\nValueError: no\n${CHANGES} nothing in the level changed.` })));
check('no editor: the link error comes back', /^Error: No Unreal/.test(readRun({ ok: false, error: 'No Unreal Editor answered on this computer.' })));

// ---- the tool ----
{
  const sent = [];
  const exec = async (code) => { sent.push(code); return { ok: true, output: `made it\n${CHANGES} 1:\n+ "Crate" (StaticMeshActor) at [0.0, 0.0, 50.0]` }; };
  const cfg = { dataDir: '/tmp/bob-uepy-none', settingsFile: '/tmp/bob-uepy-none/settings.json', unrealTools: true };
  const t = unrealTools({ cfg, log: () => {} }, { exec });
  check('a tool that changes things, and its toolbox group has it', t.unreal_python && TOOL_KINDS.unreal_python?.risk === 'change' && /'unreal_python'/.test(read('src/toolbox.js')));
  check('hidden while Unreal tools are off', /unrealOn\(this\.cfg\) \? \[\] : \['unreal_look', 'unreal_edit', 'unreal_python'\]/.test(read('src/brain-prompting.js')));
  const code = 'bob.spawn("cube", "Crate", at=(0, 0, 50))\nprint("made it")';
  const card = t.unreal_python.check({ code, why: 'add the crate' });
  check('the card shows all his code and always asks', card.command === code && card.mcp.code === code && card.mcp.always === true && t.unreal_python.approvalGroup({}) === null && /Ctrl\+Z/.test(card.text));
  check('no code: says how to send it', throws(() => t.unreal_python.check({ code: '  ' }), /needs code/) === 'ok');
  check('a blocked command is refused on the card', throws(() => t.unreal_python.check({ code: 'import os\nos.system("shutdown /s")' }), /refused/) === 'ok');
  check('and again right before it runs', /^Error: That's refused/.test(await t.unreal_python.run({ code: 'import os\nos.system("shutdown /s")' }, {})) && !sent.length);
  const out = await t.unreal_python.run({ code }, {});
  check('it runs his code wrapped, once', sent.length === 1 && sent[0].includes(JSON.stringify(code)) && sent[0].includes('class _BobHelp'));
  check('and gives back what he printed and what changed', /^made it\n\[Bob: level changes\] 1:\n\+ "Crate"/.test(out), out);
  const lookT = unrealTools({ cfg, log: () => {} }, { exec: async () => ({ ok: true, output: 'BOBJSON:{"level": "Main", "count": 0, "actors": []}' }) });
  check('the look tells him how to call the helpers', /For unreal_python: Helpers/.test(await lookT.unreal_look.run({}, {})));
  check('the schema stays under the size limits', JSON.stringify(t.unreal_python.schema).length < 2000 && t.unreal_python.schema.function.description.length < 420);
}

// ---- Help ----
const ids = new Set(HELP.map((e) => e.id));
check('Help has it on the Unreal tools page, with an FAQ', /<strong>Python:<\/strong>/.test(HELP.find((e) => e.id === 'unreal-tools')?.html || '') && ids.has('faq-unreal-python'));
check('the glossary has it', /<dt>Unreal Python<\/dt>/.test(HELP.find((e) => e.id === 'glossary')?.html || ''));
check('it says it is unproven', /unproven in our lab, as we have yet to test/.test(HELP.find((e) => e.id === 'faq-unreal-python')?.html || ''));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);

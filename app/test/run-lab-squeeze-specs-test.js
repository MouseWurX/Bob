// The Lab's squeeze recipes (7 Dec 2026): model-lab/specs/gptq.json and trellis.json follow Lightsmith's recipe contract
// (Lightsmith docs/lab-recipes.md), and every program file they name is in model-lab/specs/squeeze/. Nothing here reads
// the real computer or runs Python: only the spec files and the program folder's own files are read.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' ' + extra : ''}`); };
const specs = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'model-lab', 'specs');
const read = (f) => fs.readFileSync(path.join(specs, f), 'utf8').replace(/\r\n/g, '\n');
// the fields the Lab gives a squeeze program (specs/squeeze.md, "Fields the Lab gives")
const LAB = ['model', 'lessons', 'quantize', 'llamacpp', 'out', 'report', 'work', 'name'];
const KINDS = ['number', 'share', 'choice', 'switch'];

for (const id of ['gptq', 'trellis', 'wickbook']) {
  const s = JSON.parse(read(`${id}.json`));
  check(`${id}: id matches the file`, s.id === id);
  check(`${id}: says ready, a version, waiting words and a step label`, typeof s.ready === 'boolean' && /^\d{4}-\d\d-\d\d$/.test(s.version) && s.waiting.length > 0 && s.stepLabel.length > 0);
  check(`${id}: needs a lesson set and the card`, s.lessons === 'required' && s.card === true);
  check(`${id}: its program is a Python file beside the spec`, s.program && s.program.with === 'python' && fs.existsSync(path.join(specs, s.program.path)), s.program && s.program.path);
  const ids = new Set();
  for (const st of s.settings) {
    check(`${id}: setting ${st.id} has a label, a known kind and a hint`, st.label && KINDS.includes(st.kind) && st.hint);
    if (st.kind === 'choice') check(`${id}: setting ${st.id}'s default is one of its choices`, st.choices.some((c) => c.id === st.default));
    if (st.kind === 'number') check(`${id}: setting ${st.id}'s default is in range`, st.default >= st.min && st.default <= st.max);
    ids.add(st.id);
  }
  const fields = JSON.stringify(s.args).match(/\{(\w+)\}/g).map((f) => f.slice(1, -1));
  const unknown = fields.filter((f) => !LAB.includes(f) && !ids.has(f));
  check(`${id}: every {field} is one the Lab gives or a setting`, unknown.length === 0, unknown.join(', '));
  for (const need of ['model', 'lessons', 'quantize', 'out', 'report', 'work']) check(`${id}: passes {${need}}`, fields.includes(need));
  check(`${id}: only the optional llama.cpp folder sits in a group`, s.args.filter(Array.isArray).every((g) => g.join(' ').includes('{llamacpp}')));
  // each --flag the spec passes is one the program reads
  const prog = read(s.program.path) + read('squeeze/lab_common.py');
  const flags = s.args.flat().filter((a) => /^--/.test(a));
  const missing = flags.filter((f) => !prog.includes(`"${f}"`));
  check(`${id}: the program reads every flag the spec passes`, missing.length === 0, missing.join(', '));
  // each choice is one the program accepts
  for (const st of s.settings.filter((x) => x.kind === 'choice' && ['target', 'parts'].includes(x.id))) {
    for (const c of st.choices) check(`${id}: the program knows ${st.id} ${c.id}`, prog.includes(`"${c.id}"`));
  }
  check(`${id}: notes say what is unproven`, s.notes.some((n) => n.includes('unproven in our lab, as we have yet to test')));
}

// the program folder: the coder files the trellis program imports are there, and the programs print the contract's lines
for (const f of ['lab_common.py', 'lab_gptq.py', 'lab_trellis.py', 'trl_quant.py', 'trl_codec.py', 'trl_cuda.py', 'lab_wickbook.py', 'wickbook_quant.py', 'bits_pick.py', 'wb_format.py']) check(`squeeze/${f} is there`, fs.existsSync(path.join(specs, 'squeeze', f)));
const common = read('squeeze/lab_common.py');
check('the programs print step and progress lines', common.includes('print(f"step {words}"') && common.includes('print(f"progress '));
check('the report is written whole or not at all', common.includes('os.replace(path + ".part", path)'));
check('held-out jobs and failed lessons are left out of the text', /mail\|office\|repo\|web\)-h-/.test(common) && common.includes('"passed") is False'));
check('the trellis file marks itself for Lamplight', read('squeeze/lab_trellis.py').includes('add_uint32("trellis.version", 1)'));
check('the WickBook file marks itself and keeps no plain weight for a coded part', read('squeeze/wb_format.py').includes('add_uint32("wickbook.version", VERSION)') && read('squeeze/wb_format.py').includes('".wb_idx"'));
check('the WickBook format page and its test file are there', fs.existsSync(path.join(specs, 'wickbook', 'FORMAT.md')) && fs.existsSync(path.join(specs, 'wickbook', 'test', 'tiny-wb.gguf')));
check('the specs README lists both recipes', read('README.md').includes('gptq.json') && read('README.md').includes('trellis.json'));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

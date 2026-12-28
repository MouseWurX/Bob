// Dec 28 2026 (handoffs #188, found in Lightsmith's copy of office-uno.py): a brain writes sheet formulas the way Excel
// shows them (commas between arguments) and dates as 2026-12-28. LibreOffice's setFormula reads ';' between arguments,
// so IF and ROUND came out wrong, and dates went in as text. These check the two helpers that fix it, in Python with
// LibreOffice's own modules stubbed (nothing here starts LibreOffice or reads the real computer). Without a Python on
// this machine the checks are skipped, and say so.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra && !ok ? ' -> ' + extra : ''}`); };
const here = path.dirname(fileURLToPath(import.meta.url));
const file = path.join(here, '..', 'src', 'office-uno.py');
const src = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
check('formulas go through LibreOffice\'s own parser in Excel\'s English first (Sheet!A1 and commas), the LibreOffice way after', /put_formula\(cell, s\)/.test(src) && /FormulaLanguage\.XL_ENGLISH/.test(src) && /AddressConvention\.XL_A1/.test(src) && /cell\.setFormula\(api_formula\(s\)\)/.test(src));
check('every sheet is made before any is filled, so a formula can name a later sheet', /made\.append\(\(sh, s\)\)/.test(src) && src.indexOf('for sh, s in made:') > src.indexOf('made.append'));
check('a date cell reads back as the sheet shows it', /shown_date\(doc, sh, j, i, c, seen\)/.test(src));
check('ISO dates go in as real dates', /dt = date_serial\(s\)/.test(src) && /'YYYY-MM-DD'/.test(src));

const py = ['python3', 'python'].find((p) => spawnSync(p, ['-c', 'print(1)'], { encoding: 'utf8' }).stdout?.trim() === '1');
if (!py) console.log('SKIP no Python here, so the helpers themselves were not run');
else {
  const code = `
import sys, types, json, importlib.util
uno = types.ModuleType('uno'); sys.modules['uno'] = uno
for name in ['com', 'com.sun', 'com.sun.star', 'com.sun.star.beans']:
    sys.modules[name] = types.ModuleType(name)
sys.modules['com.sun.star.beans'].PropertyValue = object
spec = importlib.util.spec_from_file_location('ou', sys.argv[1]); ou = importlib.util.module_from_spec(spec); spec.loader.exec_module(ou)
f = ou.api_formula
print(json.dumps({
  'if': f('=IF(A2>1,"big","small")'), 'round': f('=ROUND(A2/B2, 2)'), 'quote': f('=TEXT(A1,"0,00")'),
  'arr': f('=SUM({1,2;3,4})'), 'semi': f('=SUM(A1;B1)'), 'range': f('=SUM(A1:B9)'), 'sheet': f("=SUM('a,b'!A1,2)"),
  'd': ou.date_serial('2026-12-28'), 'dt': ou.date_serial('2026-12-28 14:30'), 'bad': ou.date_serial('2026-02-30'), 'txt': ou.date_serial('28/12/2026')
}))`;
  const r = spawnSync(py, ['-I', '-c', code, file], { encoding: 'utf8' });
  let o = null; try { o = JSON.parse(r.stdout.trim().split('\n').pop()); } catch {}
  check('the helpers load without LibreOffice', Boolean(o), r.stderr.slice(-400));
  if (o) {
    check('commas between arguments become ;', o.if === '=IF(A2>1;"big";"small")' && o.round === '=ROUND(A2/B2; 2)', JSON.stringify(o));
    check('a comma inside quotes stays', o.quote === '=TEXT(A1;"0,00")' && o.sheet === "=SUM('a,b'!A1;2)", JSON.stringify(o));
    check('an array constant: rows | and columns ;', o.arr === '=SUM({1;2|3;4})', o.arr);
    check('a formula already in the API way, or with no commas, stays', o.semi === '=SUM(A1;B1)' && o.range === '=SUM(A1:B9)');
    check('2026-12-28 is day 46384, with its time as part of the day', o.d[0] === 46384 && o.d[1] === false && Math.abs(o.dt[0] - 46384.6041666) < 1e-6 && o.dt[1] === true, JSON.stringify([o.d, o.dt]));
    check('not a real date, or not ISO: left as text', o.bad === null && o.txt === null);
  }
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

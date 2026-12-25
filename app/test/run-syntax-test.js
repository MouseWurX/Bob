// Every script the page loads must parse. A stray quote in one string blanks the whole page in the browser, and the
// other suites only read these files as text, so they don't notice. node --check parses without running anything.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0, pyFail = 0;
for (const dir of ['public', 'src']) {
  for (const f of fs.readdirSync(path.join(root, dir)).filter((x) => x.endsWith('.js')).sort()) {
    const r = spawnSync(process.execPath, ['--check', path.join(root, dir, f)], { encoding: 'utf8' });
    if (r.status === 0) pass++; else { fail++; console.log(`FAIL ${dir}/${f} doesn't parse:\n${(r.stderr || '').split(/\r?\n/).slice(0, 5).join('\n')}`); }
  }
}
// Pod scripts run on rented pods with Python 3.11: a 3.12-only f-string (same quotes nested) breaks them there.
// Parsed by python3.11 when this machine has it; skipped (and said) when it doesn't.
const py311 = spawnSync('python3.11', ['-I', '-S', '-c', 'pass'], { encoding: 'utf8' });
if (py311.status === 0) {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(path.join(d, e.name))) : e.name.endsWith('.py') ? [path.join(d, e.name)] : []);
  const pys = walk(path.join(root, 'model-lab'));
  let bad = 0;
  for (const f of pys) {
    const r = spawnSync('python3.11', ['-I', '-S', '-c', "import sys;compile(open(sys.argv[1],encoding='utf-8').read(),sys.argv[1],'exec')", f], { encoding: 'utf8' });
    if (r.status !== 0) { bad++; pyFail++; console.log(`FAIL ${path.relative(root, f)} doesn't parse on Python 3.11:\n${(r.stderr || '').split(/\r?\n/).filter(Boolean).slice(-4).join('\n')}`); }
  }
  if (!bad) console.log(`PASS every Python script in model-lab/ parses on Python 3.11 (${pys.length} files)`);
} else console.log('SKIP no python3.11 here: the 3.11 parse check of model-lab/ did not run');
console.log(`PASS every script in public/ and src/ parses (${pass} files)`.replace(/^PASS/, fail ? 'FAIL' : 'PASS'));
const ok = (fail ? 0 : 1) + (pyFail ? 0 : 1);
console.log(`\n${ok} passed, ${2 - ok} failed`);
process.exit(fail || pyFail ? 1 : 0);

// More repository jobs for the gather (30 Nov 2026; the owner: "repo work?"). The same bob-tools project as the harness's
// repository jobs (repo-jobs.mjs), with bugs planted by code instead of by hand: one small change (a swapped comparison,
// an off-by-one, a flipped condition) in one source file, or two in two files. A bug is used only when the project's own
// tests catch it (proven here by running them). The tests the project started with are laid over the copy that is
// checked afterwards (test/zz-orig-*), so weakening a test can't pass. Nothing here is written by Claude: the code is
// Bob's own and the changes are mechanical.
//   node make-repo-var.mjs --lab <harness app/model-lab> --out train-repovar.jsonl [--one 200] [--two 100]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const lab = path.resolve(arg('lab', '.'));
const { baseFiles, testOutput, REPO_NAME, REPO_DIR, TAKEN } = await import(pathToFileURL(path.join(lab, 'repo-jobs.mjs')).href);
const ONE = Number(arg('one', 200)), TWO = Number(arg('two', 100));
const h = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

const SWAPS = [[/(?<![<>=!])<(?![<=])/g, '<='], [/(?<![<>=!])<=/g, '<'], [/(?<![<>=-])>(?![>=])/g, '>='], [/(?<![<>=])>=/g, '>'],
  [/===/g, '!=='], [/!==/g, '==='], [/\+ 1\b/g, '- 1'], [/- 1\b/g, '+ 1'], [/&&/g, '||'], [/\|\|/g, '&&'],
  [/Math\.max\b/g, 'Math.min'], [/Math\.min\b/g, 'Math.max'], [/\.slice\(1\)/g, '.slice(2)'], [/\.trim\(\)/g, ''], [/\.toLowerCase\(\)/g, '']];
// Every single change in a file's code lines (not comments, not imports, not strings that are only text).
function sites(file) {
  const out = [], lines = file.content.split('\n');
  lines.forEach((line, n) => {
    if (/^\s*(\/\/|\*|\/\*|import |export \{)/.test(line) || line.length > 220) return;
    for (const [re, rep] of SWAPS) for (const m of line.matchAll(re)) {
      const before = line.slice(0, m.index);
      if ((before.split("'").length - 1) % 2 || (before.split('"').length - 1) % 2 || (before.split('`').length - 1) % 2) continue; // inside a string
      if (/=>\s*$|^\s*$/.test(before) && m[0] === '>') continue;
      const find = line, replace = line.slice(0, m.index) + rep + line.slice(m.index + m[0].length);
      if (lines.filter((l) => l === find).length !== 1) continue; // must be one place, so the swap is exact
      out.push({ file: file.path, line: n + 1, find, replace, what: `${m[0]} -> ${rep || '(removed)'}` });
    }
  });
  return out;
}
const apply = (files, s) => files.map((f) => (f.path === s.file ? { ...f, content: f.content.replace(s.find, () => s.replace) } : f));
const failLines = (out) => out.split('\n').filter((l) => l.trim() && !/^PASS |^# /.test(l)).join('\n');

const base = baseFiles({ kit: path.join(lab, 'repo-kit') });
const plain = testOutput(base);
if (plain.code !== 0) { console.error('the plain project does not pass its own tests'); process.exit(1); }
const all = base.filter((f) => TAKEN.includes(f.path.replace(/^src\//, '')) && f.path.startsWith('src/')).flatMap(sites).sort((a, b) => h(a.file + a.replace).localeCompare(h(b.file + b.replace)));
const caught = [];
for (const s of all) { const t = testOutput(apply(base, s)); if (t.code !== 0 && !/longer than|timed out|ETIMEDOUT/i.test(t.out + (t.error || ''))) caught.push({ ...s, out: t.out }); }
console.error(`${all.length} possible changes, ${caught.length} caught by the project's own tests`);

const TESTS = base.filter((f) => /^test\/.*\.test\.js$/.test(f.path));
const overlay = TESTS.map((t) => ({ path: t.path.replace(/^test\//, 'test/zz-orig-'), content: t.content }));
const where = (s) => s.file.replace(/^src\//, '');
const TEXTS = {
  output: [`The tests in my ${REPO_NAME} project (${REPO_DIR}) started failing. Here's what I get:\n\nOUTPUT\n\nCan you find what's wrong and fix it? Don't change the tests.`,
    `npm test fails in ${REPO_DIR}:\n\nOUTPUT\n\nPlease fix the code (not the tests) and check that everything passes.`],
  vague: [`Something in ${REPO_DIR} is broken since my last change, the tests don't pass any more. Find the bug and fix it.`,
    `My ${REPO_NAME} project (${REPO_DIR}) has a bug somewhere in ${'FILE'}. Track it down, fix it, and run the tests to show it works.`,
    `Can you check ${REPO_DIR}? I think I broke something in src/${'FILE'}. Fix it and tell me what was wrong in a sentence or two.`],
  two: [`Two things broke in my ${REPO_NAME} project (${REPO_DIR}) and the tests fail. Fix both bugs, then run the tests.`,
    `The tests in ${REPO_DIR} fail:\n\nOUTPUT\n\nThere may be more than one cause. Fix the code so they all pass, without touching the tests.`]
};
const pick = (list, k) => list[parseInt(h(k).slice(0, 8), 16) % list.length];
const rows = [];
const row = (key, type, files, text, change) => rows.push({ id: `repovar-${key}`, job: 'repo', type, key: `repovar-${key}`, text,
  repo: { name: REPO_NAME, dir: REPO_DIR, files, checks: [['test/run.js']], overlay, mutants: [] }, source: { set: 'bob-tools, bugs planted by code', change } });
for (const s of caught.slice(0, ONE)) {
  const files = apply(base, s), k = h(s.file + s.replace).slice(0, 10);
  const kind = parseInt(k.slice(0, 2), 16) % 2 ? 'output' : 'vague';
  row(k, 'fix', files, pick(TEXTS[kind], k).replace('OUTPUT', () => failLines(s.out)).replace('FILE', where(s)), [`${s.file}:${s.line} ${s.what}`]);
}
// two bugs in two different files, both caught; each pair once, each change in at most 3 pairs (only about 77 single
// changes are caught today, so pairs reuse them)
const pairs = [];
for (let i = 0; i < caught.length; i++) for (let j = i + 1; j < caught.length; j++) if (caught[i].file !== caught[j].file) pairs.push([caught[i], caught[j]]);
const pk = ([x, y]) => h(x.file + x.replace + y.file + y.replace);
pairs.sort((x, y) => pk(x).localeCompare(pk(y)));
const uses = new Map(); let made = 0;
for (const [a, b] of pairs) {
  if (made >= TWO) break;
  if ((uses.get(a) || 0) >= 3 || (uses.get(b) || 0) >= 3) continue;
  const files = apply(apply(base, a), b), t = testOutput(files); if (t.code === 0) continue;
  uses.set(a, (uses.get(a) || 0) + 1); uses.set(b, (uses.get(b) || 0) + 1); made++;
  const k = pk([a, b]).slice(0, 10);
  row(k, 'fix2', files, pick(TEXTS.two, k).replace('OUTPUT', () => failLines(t.out)), [a.file + ':' + a.line + ' ' + a.what, b.file + ':' + b.line + ' ' + b.what]);
}
fs.writeFileSync(arg('out', 'train-repovar.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
console.log(`repovar jobs: ${rows.length} written (${rows.filter((r) => r.type === 'fix').length} one bug, ${made} two bugs; ${caught.length} caught changes found)`);

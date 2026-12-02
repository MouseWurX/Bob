#!/usr/bin/env node
// Release check (run in CI before a release, and by hand before tagging): every GitHub Action is pinned to
// a full 40-character commit SHA, and the version, licence and signing-policy pieces are in place.
// To pin: git ls-remote https://github.com/<owner>/<action> refs/tags/<tag>  (use the commit the tag points to)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Bob's files are in the app folder; README, CHANGELOG, LICENSE and .github stay at the top of the repository.
const repo = path.dirname(root);
const problems = [];
const wfDir = path.join(repo, '.github', 'workflows');
for (const f of fs.existsSync(wfDir) ? fs.readdirSync(wfDir) : []) {
  fs.readFileSync(path.join(wfDir, f), 'utf8').split(/\r?\n/).forEach((l, i) => {
    const m = l.match(/uses:\s*([^\s#]+)/);
    if (m && !/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/.test(m[1])) problems.push(`${f}:${i + 1} ${m[1]} is not pinned to a full commit SHA`);
  });
}
// 1.5.162: fewer failed-build e-mails. Branch work is built through its pull request, and a draft pull request runs nothing.
for (const f of ['build.yml', 'linux.yml', 'android.yml']) {
  const p = path.join(wfDir, f);
  if (!fs.existsSync(p)) continue;
  const y = fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
  if (/branches:\s*\[[^\]]*claude/.test(y)) problems.push(`${f} builds every push to work branches: build them through their pull request instead`);
  if (/^\s*pull_request:/m.test(y) && !/github\.event\.pull_request\.draft/.test(y)) problems.push(`${f} runs on draft pull requests: skip them (if: github.event_name != 'pull_request' || !github.event.pull_request.draft)`);
}
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
if (pkg.license !== 'GPL-3.0-or-later') problems.push('package.json license should be GPL-3.0-or-later');
if (!/^\d+\.\d+\.\d+$/.test(pkg.devDependencies?.electron || '')) problems.push('devDependencies.electron must be an exact version');
// 1.5.178: every test file runs in npm test. Two suites shipped in 1.5.177 without being in the list (they passed on
// their own, but npm test never ran them), so a test file that isn't listed fails the check.
// 1.5.211b: the list is package.json's "testSuites", run by test/run-all.js; the test script itself stays one short
// command, since a long one passed Windows' 8,191-character limit and the release build ran no tests.
const suites = Array.isArray(pkg.testSuites) ? pkg.testSuites : [];
for (const t of fs.readdirSync(path.join(root, 'test')).filter((n) => /^run-.*\.js$/.test(n) && n !== 'run-all.js')) {
  if (!suites.includes(`test/${t}`)) problems.push(`test/${t} isn't in package.json's testSuites, so npm test never runs it`);
}
for (const t of suites) if (!fs.existsSync(path.join(root, t))) problems.push(`package.json's testSuites names ${t}, which isn't there`);
if ((pkg.scripts?.test || '') !== 'node test/run-all.js') problems.push('package.json\'s test script should be "node test/run-all.js" (the list goes in testSuites)');
for (const [k, v] of Object.entries(pkg.scripts || {})) if (String(v).length > 2000) problems.push(`package.json script "${k}" is ${String(v).length} characters: keep scripts short (Windows stops at 8,191)`);
if (!/## Code signing policy/.test(fs.readFileSync(path.join(repo, 'README.md'), 'utf8'))) problems.push('README is missing "## Code signing policy"');
// CHANGELOG.md is made from docs/releases (node installer/make-changelog.js) and must be current.
{
  const { buildChangelog, buildOlder } = await import('./make-changelog.js');
  const file = path.join(repo, 'CHANGELOG.md');
  const have = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : '';
  if (!fs.existsSync(path.join(root, 'docs', 'releases', `v${pkg.version}.md`))) problems.push(`docs/releases/v${pkg.version}.md is missing`);
  if (have !== buildChangelog()) problems.push('CHANGELOG.md is out of date: run node installer/make-changelog.js');
  for (const [f, text] of Object.entries(buildOlder())) { const at = path.join(root, f); if (!fs.existsSync(at) || fs.readFileSync(at, 'utf8').replace(/\r\n/g, '\n') !== text) problems.push(`${f} is out of date: run node installer/make-changelog.js`); }
  if (Buffer.byteLength(have) > 150000) problems.push(`CHANGELOG.md is ${Math.round(Buffer.byteLength(have) / 1000)} KB: GitHub can't show a page that big (keep RECENT smaller)`);
}
// 1.5.126: the README's download row names the files of the latest release (Bob-<version>-win-x64.zip and the rest), so
// every link must carry pkg.version; a stale row sends people to a file that isn't in the newest release.
{
  const readme = fs.readFileSync(path.join(repo, 'README.md'), 'utf8');
  const stale = [...readme.matchAll(/Bob-(\d+\.\d+\.\d+)-[\w.-]+/g)].map((m) => m[1]).filter((v) => v !== pkg.version);
  if (stale.length) problems.push(`README download links name Bob-${stale[0]}-… but the version is ${pkg.version}: bump the download row`);
  if (!new RegExp(`Bob-${pkg.version.replace(/\./g, '\\.')}-win-x64\\.zip`).test(readme)) problems.push(`README download row is missing Bob-${pkg.version}-win-x64.zip`);
}
// 1.5.119: merge leftovers (*.orig, *.rej, *.bak) never ship.
{
  const skip = new Set(['node_modules', '.git', 'models', 'dist', 'out']);
  const walk = (dir, rel = '') => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { if (skip.has(e.name)) continue; const r = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) walk(path.join(dir, e.name), r); else if (/\.(orig|rej|bak)$/.test(e.name)) problems.push(`leftover file ${r} (remove it)`); } };
  walk(root);
}
// The top of the repository stays short: everything of Bob's lives in app/.
{
  const allowed = new Set(['.git', '.github', '.gitignore', 'app', 'CHANGELOG.md', 'CLAUDE.md', 'LICENSE', 'README.md',
    // left behind on a PC from before the app-folder move (all ignored by git): fine on disk, never committed
    'node_modules', 'dist', 'engines', 'config.json', 'inn', 'models', 'legacy',
    // a coding assistant's own folder (its worktrees are ignored by git)
    '.claude']);
  for (const e of fs.readdirSync(repo)) if (!allowed.has(e) && !/\.(log|part)$/.test(e)) problems.push(`${e} is at the top of the repository: Bob's files go in app/ (README, CHANGELOG, CLAUDE.md, LICENSE and .github stay at the top)`);
  if (!fs.existsSync(path.join(repo, 'LICENSE'))) problems.push('LICENSE must stay at the top of the repository (GitHub shows the licence from there)');
}
if (problems.length) { console.log(problems.map((p) => `FAIL ${p}`).join('\n')); process.exit(1); }
console.log('PASS release check');

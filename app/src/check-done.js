// "Check the work before done" (Jan 2 2027, handoffs #214 from the Models project's check-loop trials; on by default,
// Settings, Agent). After a code change, Bob isn't done until the project's tests pass on the latest version of the
// code. Plain code at the end of a turn, nothing added to what the brain reads at the start:
//   - a code change is a write_file or edit_file that worked, on a code file, and not only in comments
//     (a Markdown, text or data file, or an edit that only touches comments, needs no tests);
//   - a test run counts only when it ran after the last code change and finished with exit code 0
//     (a failed command, a refused card or one that never started doesn't count);
//   - the project's tests are found from the changed file's folder up (package.json's test script, pytest, cargo,
//     go, make test/check). A project with no tests to find is left alone.
// It never asks the owner anything and never traps a job (the owner: autonomy never asks, no re-hobbling): Bob is sent
// back to run them at most twice (TRIES). If he still stops without a pass, or the owner said No to the test command,
// or running programs is off, it gives way, and the chat says plainly what still fails.
import fs from 'node:fs';
import path from 'node:path';

export const TRIES = 2;
export const checkDoneOn = (cfg) => cfg?.checkBeforeDone !== false;

const CODE_EXT = /\.(?:[cm]?[jt]sx?|py|pyw|rs|go|java|kts?|scala|groovy|c|cc|cpp|cxx|h|hh|hpp|hxx|cs|fs|vb|rb|php|swift|m|mm|lua|sh|bash|zsh|ps1|psm1|bat|cmd|vue|svelte|dart|zig|nim|ex|exs|erl|hs|ml|clj|r|jl|pl|pm|gd|gdscript|glsl|hlsl|shader|wgsl|sql|cmake|gradle|uproject|uplugin|build\.cs)$/i;
const FILE_TOOLS = new Set(['write_file', 'edit_file']);
const NOT_RUN = /^(?:declined|no answer)$/i;
export const isCode = (p) => CODE_EXT.test(String(p || '').trim());

// The clipped JSON the ledger keeps (2,000 characters): parsed when whole, otherwise the path is read from its start.
export function argsOf(a) {
  if (a && typeof a.args === 'object') return a.args || {};
  const s = String(a?.args ?? '');
  try { return JSON.parse(s) || {}; } catch {}
  const p = s.match(/"path"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  return p ? { path: JSON.parse(`"${p[1]}"`), clipped: true } : { clipped: true };
}

// Comments out, spaces squeezed: what the code is. Line comments (// # -- ;) and block comments (/* */ <!-- --> """ ''').
const HASH = /\.(?:py|pyw|rb|sh|bash|zsh|ps1|psm1|r|jl|pl|pm|ex|exs|gd|gdscript|cmake|nim)$/i;
const DASH = /\.(?:lua|sql|hs|elm)$/i;
export function codeOnly(text, file = '') {
  let t = String(text ?? '');
  t = t.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
  if (HASH.test(file)) t = t.replace(/("""|''')[\s\S]*?\1/g, ' ').replace(/(^|[^\S\n]|;)#.*$/gm, '$1');
  else if (DASH.test(file)) t = t.replace(/--.*$/gm, '');
  else t = t.replace(/(^|[^:"'`\\])\/\/.*$/gm, '$1');
  return t.replace(/\s+/g, ' ').trim();
}
// An edit whose every change only touched comments (or spaces).
export function commentOnly(a) {
  if (a.name !== 'edit_file') return false;
  const x = argsOf(a);
  if (x.clipped || typeof x.find !== 'string') return false;
  const pairs = [{ find: x.find, replace: x.replace }, ...(Array.isArray(x.more) ? x.more : [])];
  return pairs.every((p) => codeOnly(p.find, x.path) === codeOnly(p.replace, x.path));
}

const lineOf = (a) => { const x = argsOf(a); return [x.cmd, ...[].concat(x.args || [])].filter(Boolean).join(' '); };
const TESTISH = /(?:^|[\s\\/])(?:(?:npm|pnpm|yarn|bun)(?:\.cmd)?\s+(?:run\s+)?(?:test|t|check)\b|npx(?:\.cmd)?\s+(?:vitest|jest|mocha|ava|tap|playwright\s+test)\b|(?:python3?|py)(?:\.exe)?\s+-m\s+(?:pytest|unittest|tox|nox)\b|pytest\b|tox\b|cargo\s+(?:test|nextest)\b|go\s+test\b|(?:make|mingw32-make|nmake)\s+(?:test|check)\b|ctest\b|dotnet\s+test\b|(?:mvn|mvnw|gradle|gradlew)(?:\.bat|\.cmd)?\s+(?:\S+\s+)*(?:test|check)\b|node\s+--test\b|deno\s+test\b|rspec\b|phpunit\b|bundle\s+exec\s+rspec\b|godot.*--test\b)/i;
export const isTestRun = (a) => (a.name === 'run_command' || a.name === 'run_recipe') && TESTISH.test(` ${lineOf(a)}`);
const passed = (a) => /^(?:\[Long output[^\n]*\n)?Finished with exit code 0\b/.test(String(a.text || ''));

// Where the turn stands. changed: code files changed; pass: a test run passed after the last change.
export function checkState(actions = []) {
  const acts = actions.filter(Boolean);
  let last = -1; const changed = [];
  acts.forEach((a, i) => {
    if (!FILE_TOOLS.has(a.name) || a.ok === false || a.declined || NOT_RUN.test(String(a.text || '')) || /^Error:/.test(String(a.text || ''))) return;
    const p = argsOf(a).path;
    if (!isCode(p) || commentOnly(a)) return;
    last = i; if (!changed.includes(p)) changed.push(p);
  });
  if (last < 0) return { changed, pass: true };
  const runs = acts.slice(last + 1).filter(isTestRun);
  const pass = runs.some(passed);
  const refused = runs.some((a) => a.declined || NOT_RUN.test(String(a.text || '')));
  const failedRun = [...runs].reverse().find((a) => !passed(a) && !NOT_RUN.test(String(a.text || '')));
  return { changed, pass, refused, ran: runs.length > 0, lastFail: failedRun ? { line: lineOf(failedRun), text: String(failedRun.text || '') } : null };
}

// The project's tests, from a changed file's folder up to the project's top (.git) or 12 folders.
// fsx: { exists, read } (tests pass fakes).
const realFs = { exists: (p) => fs.existsSync(p), read: (p) => fs.readFileSync(p, 'utf8') };
const NO_TEST = /no test specified/i;
export function projectTests(files = [], fsx = realFs) {
  const has = (p) => { try { return fsx.exists(p); } catch { return false; } };
  const read = (p) => { try { return String(fsx.read(p)).replace(/\r\n/g, '\n'); } catch { return ''; } };
  for (const f of files) {
    if (!f || !path.isAbsolute(String(f))) continue;
    let dir = path.dirname(String(f));
    for (let up = 0; up < 12; up++) {
      const at = (n) => path.join(dir, n);
      if (has(at('package.json'))) {
        let pkg = {}; try { pkg = JSON.parse(read(at('package.json'))); } catch {}
        const t = pkg?.scripts?.test;
        if (t && !NO_TEST.test(t)) return { cwd: dir, cmd: 'npm', args: ['test'] };
      }
      if (has(at('Cargo.toml'))) return { cwd: dir, cmd: 'cargo', args: ['test'] };
      if (has(at('go.mod'))) return { cwd: dir, cmd: 'go', args: ['test', './...'] };
      if (has(at('pytest.ini')) || has(at('tox.ini')) || has(at('conftest.py')) || /\[tool\.pytest|pytest/.test(read(at('pyproject.toml'))) || /\[tool:pytest\]/.test(read(at('setup.cfg')))
        || ((has(at('pyproject.toml')) || has(at('setup.py'))) && has(at('tests')))) return { cwd: dir, cmd: 'python', args: ['-m', 'pytest'] };
      for (const mk of ['Makefile', 'makefile', 'GNUmakefile']) {
        const m = read(at(mk)).match(/^(test|check)\s*:/m);
        if (m) return { cwd: dir, cmd: 'make', args: [m[1]] };
      }
      if (has(at('.git'))) break;
      const upDir = path.dirname(dir);
      if (upDir === dir) break;
      dir = upDir;
    }
  }
  return null;
}

const names = (files) => files.slice(0, 4).map((f) => path.basename(String(f))).join(', ') + (files.length > 4 ? ` and ${files.length - 4} more` : '');
const failBit = (f) => {
  if (!f) return '';
  const lines = f.text.split('\n').filter((l) => l.trim() && !/^Output \(end\):$/.test(l));
  const bad = lines.filter((l) => /\b(?:fail|failed|failing|error|assert|expected|traceback|panic)\b|\w+Error\b|✗|✖|❌/i.test(l)).slice(-4);
  const show = (bad.length ? bad : lines.slice(-3)).map((l) => l.trim().slice(0, 200));
  return show.join(' | ');
};

// At the end of a turn. ledger: the turn's ledger (tries are counted on it). usable: can Bob run commands now.
// noGo: this stop can't have another go (a helper's answer, a second empty reply): only the note.
// Returns null (done, or nothing to check), { nudge, groups } (one more go to run the tests), or { note } (gave way).
export function checkDone({ cfg, ledger, usable = () => true, fsx, noGo = false } = {}) {
  if (!checkDoneOn(cfg) || !ledger) return null;
  const st = checkState(ledger.actions || []);
  if (st.pass) return null;
  const tests = projectTests(st.changed, fsx);
  if (!tests && !st.ran) return null; // nothing to check against: left alone
  const how = tests ? `run_command with cmd "${tests.cmd}", args ${JSON.stringify(tests.args)}, cwd "${tests.cwd}"` : 'the same test command again';
  const what = st.lastFail ? `The tests failed on the last run (${st.lastFail.line}): ${failBit(st.lastFail) || 'see its output'}` : 'The tests haven\'t been run since the last change';
  const giveWay = (why) => ({ note: `⚠️ **Not checked as done.** I changed ${names(st.changed)}, but ${why}. ${st.lastFail ? `Still failing: ${failBit(st.lastFail) || st.lastFail.line}.` : `The tests weren't run after the last change${tests ? ` (${[tests.cmd, ...tests.args].join(' ')} in ${tests.cwd})` : ''}.`}`, gaveWay: true });
  if (st.refused) return giveWay('the test command was turned down, so I stopped there');
  if (!usable('run_command')) return giveWay('I can\'t run programs right now (Run programs and scripts is off)');
  if (noGo) return giveWay('the job ended before they passed');
  const tries = Number(ledger.checkTries || 0);
  if (tries >= TRIES) return giveWay(`the tests still didn't pass after ${TRIES} more goes`);
  ledger.checkTries = tries + 1;
  return {
    nudge: `You changed code (${names(st.changed)}), so you aren't done until the project's tests pass on the latest version. ${what}. Run them now: ${how}. If they fail, fix the code (not the tests, unless the test itself is wrong) and run them again. Only say it's done once they pass; a failed run doesn't count.`,
    groups: ['run'],
  };
}

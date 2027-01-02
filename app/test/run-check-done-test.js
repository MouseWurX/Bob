// Jan 2 2027 (handoffs #214): Check the work before done (src/check-done.js), the closest-lines hint after a missed
// edit (src/tools.js missHint), and the wiring. Fakes only: no real folders are read.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDone, checkState, projectTests, commentOnly, codeOnly, isTestRun, TRIES, checkDoneOn } from '../src/check-done.js';
import { applyEdits, closestLines } from '../src/tools.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra && !ok ? ' -> ' + extra : ''}`); };
const here = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => fs.readFileSync(path.join(here, '..', f), 'utf8').replace(/\r\n/g, '\n');

const root = path.resolve('/work/app');
const file = path.join(root, 'src', 'add.js');
const fakeFs = (files) => ({ exists: (p) => p in files, read: (p) => { if (!(p in files)) throw new Error('none'); return files[p]; } });
const npmProject = fakeFs({ [path.join(root, 'package.json')]: JSON.stringify({ scripts: { test: 'node test.js' } }), [path.join(root, '.git')]: '' });
const edit = (p, find, replace, extra = {}) => ({ name: 'edit_file', args: JSON.stringify({ path: p, find, replace }), ok: true, text: 'Changed.', ...extra });
const run = (cmd, args, text) => ({ name: 'run_command', args: JSON.stringify({ cmd, args, cwd: root }), ok: true, text });
const OK = 'Finished with exit code 0 (success).\nOutput (end):\n3 passed';
const BAD = 'Finished with exit code 1.\nOutput (end):\nFAIL add.test.js\nexpected 3, got 4\n1 failed';

check('on by default, off only when switched off', checkDoneOn({}) && checkDoneOn({ checkBeforeDone: true }) && !checkDoneOn({ checkBeforeDone: false }));
check('test commands are known', isTestRun(run('npm', ['test'], '')) && isTestRun(run('npm.cmd', ['run', 'test:unit'], '')) && isTestRun(run('python', ['-m', 'pytest', '-q'], '')) && isTestRun(run('cargo', ['test'], '')) && isTestRun(run('go', ['test', './...'], '')) && isTestRun(run('make', ['check'], '')));
check('...other commands are not', !isTestRun(run('git', ['status'], '')) && !isTestRun(run('npm', ['install'], '')) && !isTestRun(run('node', ['build.js'], '')));

// Comment-only and text-only changes need no tests.
check('codeOnly drops // and /* */ comments', codeOnly('let a = 1; // one\n/* two */ let b = 2;', 'x.js') === 'let a = 1; let b = 2;');
check('codeOnly drops # comments in Python', codeOnly('x = 1  # one\n# two\ny = 2', 'x.py') === 'x = 1 y = 2');
check('codeOnly keeps a URL in a string', codeOnly('const u = "http://x.y/z";', 'x.js') === 'const u = "http://x.y/z";');
check('an edit that only changes a comment is comment-only', commentOnly(edit(file, '// old note\nreturn a + b;', '// new note\nreturn a + b;')));
check('an edit that changes code is not', !commentOnly(edit(file, 'return a + b;', 'return a - b;')));
check('comment-only edit: nothing to check', checkState([edit(file, '// a', '// b')]).pass === true);
check('a Markdown file: nothing to check', checkState([{ name: 'write_file', args: JSON.stringify({ path: path.join(root, 'README.md'), content: 'x' }), ok: true, text: 'Saved.' }]).pass === true);
check('a refused edit is no change', checkState([edit(file, 'a', 'b', { text: 'declined' })]).pass === true);
check('a failed edit is no change', checkState([edit(file, 'a', 'b', { ok: false, text: 'Error: The find text isn\'t in the file.' })]).pass === true);

// What counts as a pass.
check('code change with no test run: not done', checkState([edit(file, 'a', 'b')]).pass === false);
check('a failed test run does not count', checkState([edit(file, 'a', 'b'), run('npm', ['test'], BAD)]).pass === false);
check('a passing run after the change counts', checkState([edit(file, 'a', 'b'), run('npm', ['test'], OK)]).pass === true);
check('a pass before the last change does not count', checkState([edit(file, 'a', 'b'), run('npm', ['test'], OK), edit(file, 'c', 'd')]).pass === false);
check('a pass with the long-output line first still counts', checkState([edit(file, 'a', 'b'), run('npm', ['test'], `[Long output: 40,000 characters. The whole of it is saved at x.txt: ...]\n${OK}`)]).pass === true);
check('a passing non-test command does not count', checkState([edit(file, 'a', 'b'), run('node', ['build.js'], OK)]).pass === false);
check('a clipped edit record still counts as a change', checkState([{ name: 'edit_file', args: `{"path":${JSON.stringify(file)},"find":"${'x'.repeat(3000)}`.slice(0, 2000), ok: true, text: 'Changed.' }]).pass === false);

// The project's tests, from the file's folder up.
const t = projectTests([file], npmProject);
check('package.json test script -> npm test in its folder', t && t.cmd === 'npm' && t.args.join(' ') === 'test' && t.cwd === root, JSON.stringify(t));
check('npm\'s "no test specified" is no test', projectTests([file], fakeFs({ [path.join(root, 'package.json')]: JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1' } }), [path.join(root, '.git')]: '' })) === null);
check('pytest project', projectTests([path.join(root, 'pkg', 'm.py')], fakeFs({ [path.join(root, 'pyproject.toml')]: '[tool.pytest.ini_options]\n' }))?.args.join(' ') === '-m pytest');
check('Cargo project', projectTests([path.join(root, 'src', 'main.rs')], fakeFs({ [path.join(root, 'Cargo.toml')]: '' }))?.cmd === 'cargo');
check('Makefile with a check target', projectTests([path.join(root, 'a.c')], fakeFs({ [path.join(root, 'Makefile')]: 'all:\n\tcc a.c\ncheck:\n\t./t\n' }))?.args[0] === 'check');
check('no tests anywhere: null', projectTests([file], fakeFs({})) === null);

// The gate itself: a nudge, at most TRIES times, then it gives way with a note.
const ledger = { actions: [edit(file, 'return a + b;', 'return a - b;')] };
const cfg = {};
const n1 = checkDone({ cfg, ledger, fsx: npmProject });
check('code changed, tests not run: sent back to run them', n1?.nudge && /npm/.test(n1.nudge) && /"test"/.test(n1.nudge) && n1.groups.includes('run'), JSON.stringify(n1));
check('...the nudge never asks the owner anything', !/\?/.test(n1.nudge) && !/ask/i.test(n1.nudge));
ledger.actions.push(run('npm', ['test'], BAD));
const n2 = checkDone({ cfg, ledger, fsx: npmProject });
check('after a failed run: sent back again, with what failed', n2?.nudge && /failed on the last run/.test(n2.nudge) && /expected 3, got 4/.test(n2.nudge));
const n3 = checkDone({ cfg, ledger, fsx: npmProject });
check(`after ${TRIES} goes it gives way, never traps the job`, TRIES === 2 && !n3?.nudge && n3?.note && /Not checked as done/.test(n3.note));
check('...and says what still fails', /expected 3, got 4/.test(n3.note) && /add\.js/.test(n3.note));
ledger.actions.push(run('npm', ['test'], OK));
check('once the tests pass it is done', checkDone({ cfg, ledger, fsx: npmProject }) === null);
check('switched off: no check', checkDone({ cfg: { checkBeforeDone: false }, ledger: { actions: [edit(file, 'a', 'b')] }, fsx: npmProject }) === null);
check('no tests in the project and none run: left alone', checkDone({ cfg, ledger: { actions: [edit(file, 'a', 'b')] }, fsx: fakeFs({}) }) === null);
const refused = checkDone({ cfg, ledger: { actions: [edit(file, 'a', 'b'), { ...run('npm', ['test'], 'declined'), declined: true }] }, fsx: npmProject });
check('the owner said No to the test command: gives way at once', !refused?.nudge && /turned down/.test(refused?.note || ''));
const noRun = checkDone({ cfg, ledger: { actions: [edit(file, 'a', 'b')] }, fsx: npmProject, usable: () => false });
check('running programs is off: gives way at once', !noRun?.nudge && /Run programs and scripts is off/.test(noRun?.note || ''));
const noGo = checkDone({ cfg, ledger: { actions: [edit(file, 'a', 'b')] }, fsx: npmProject, noGo: true });
check('a stop with no second go: only the note', !noGo?.nudge && /Not checked as done/.test(noGo?.note || ''));

// Wiring.
const runs = read('src/brain-tool-runs.js');
check('checkTurn runs the check before done after the end-of-turn check', /afterTurn\(ctx, reply\?\.content[\s\S]{0,600}checkDone\(\{ cfg: this\.cfg, ledger: ctx\.ledger/.test(runs));
check('...and sends him back with the Run tools loaded', /cd\?\.nudge && again[\s\S]{0,200}ctx\.loaded\.add\(g\)[\s\S]{0,200}role: 'system', content: cd\.nudge, hidden: true/.test(runs));
check('the setting is saved and shown', /checkBeforeDone/.test(read('src/config.js')) && /b\.checkBeforeDone/.test(read('src/server.js')) && /sswitch\('checkBeforeDone'/.test(read('public/cellar-pages.js')) && /'checkBeforeDone'/.test(read('public/cellar.js')));
const help = read('public/help-content.js');
check('Help: setting, glossary and FAQ', /set\('Check the work before done', 'On'/.test(help) && /<dt>Check the work before done<\/dt>/.test(help) && /id: 'faq-check-done'/.test(help));

// Missed edits show the closest real lines, word for word.
let msg = ''; try { applyEdits('function a() {\n  return 1;\n}\nfunction b() {\n  return 2;\n}\n', [{ find: 'function b() {\n  retrun 2;\n}', replace: 'x' }]); } catch (e) { msg = e.message; }
check('a miss quotes the closest lines word for word', /lines 4 to 6, word for word:\nfunction b\(\) \{\n {2}return 2;\n\}/.test(msg), msg);
let none = ''; try { applyEdits('alpha\nbeta\n', [{ find: 'zzzz qqqq', replace: 'z' }]); } catch (e) { none = e.message; }
check('nothing close: no lines quoted', !/word for word/.test(none) && /read the file again/.test(none));
let tie = ''; try { applyEdits('x = 1\ny = 2\nx = 1\ny = 2\n', [{ find: 'x = 1\ny = 3', replace: 'z' }]); } catch (e) { tie = e.message; }
check('two places fit equally: nothing added', !/word for word/.test(tie) && /line 1/.test(tie), tie);
const near = closestLines('a\r\nconst total = price * qty;\r\nb\r\n', 'const total = price * quantity;');
check('Windows line breaks: the quoted line has no \\r', near && near.from === 2 && near.text === 'const total = price * qty;', JSON.stringify(near));
const bigFile = Array.from({ length: 50000 }, (_, i) => `line number ${i}`).join('\n');
const t0 = Date.now(); closestLines(bigFile, Array.from({ length: 30 }, (_, i) => `line numbr ${i + 100}`).join('\n'));
check('a big file stays quick', Date.now() - t0 < 5000, `${Date.now() - t0} ms`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

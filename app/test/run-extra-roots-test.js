// extraWriteRoots and the scoped .py allowlist: write_file, edit_file, read_file and the Files Hand may reach
// Bob's own install folder and the Lamplight project (the two base folders in src/config.js), plus any folder
// added as "extraWriteRoots" in inn\bob\settings.json. A .py may also be made in work\ and in app\model-lab.
// Every path is compared as its real path, so ".." and a symlink cannot walk out of a folder, and
// .exe, .dll, .bat, .ps1 and .cmd stay blocked everywhere outside a project. Nothing here writes outside a temp
// folder: the checks that pass on the real folders are checks, which never create a file.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildTools, readableRoots, writeRoots, pyRoots, workRoots } from '../src/tools.js';
import { BASE_EXTRA_WRITE_ROOTS, SETTING_KEYS, cleanExtraWriteRoots, extraWriteRoots, isInside, mergeSettings, sourceRoot } from '../src/config.js';
import { guardPath, handsRoots } from '../src/hands-files.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' ' + extra : ''}`); };
const tries = (f) => { try { return { ok: true, out: f() }; } catch (e) { return { ok: false, err: e.message }; } };
const triesA = async (f) => { try { return { ok: true, out: await f() }; } catch (e) { return { ok: false, err: e.message }; } };

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-extraroots-'));
const inn = path.join(root, 'inn');
const data = path.join(inn, 'bob');
const extra = path.join(root, 'extra');
const outside = path.join(root, 'outside');
for (const d of [inn, data, extra, outside]) fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(path.join(extra, 'note.txt'), 'in the extra folder\n');
fs.writeFileSync(path.join(outside, 'note.txt'), 'nowhere allowed\n');
fs.writeFileSync(path.join(extra, 'thing.py'), 'print("hi")\n');

const cfg = {
  agentDir: root, innDir: inn, dataDir: data,
  settingsFile: path.join(data, 'settings.json'),
  configFile: path.join(inn, 'config.json'),
  readRoots: [inn], readOnlyRoots: [], projects: {},
  // The same folder written twice, once with ".." in it: it must come out as one folder.
  extraWriteRoots: [extra, path.join(extra, '..', 'extra')],
  hands: { enabled: true, files: { on: true }, folders: [] }
};

// ---------- The roots themselves ----------
{
  const roots = extraWriteRoots(cfg);
  check('both base folders are always allowed', BASE_EXTRA_WRITE_ROOTS.every((b) => roots.some((r) => isInside(r, path.resolve(b)) || isInside(path.resolve(b), r))), JSON.stringify(roots));
  check('a folder from settings.json is allowed too', roots.some((r) => isInside(r, extra)), JSON.stringify(roots));
  check('".." in a settings.json folder resolves to the same folder, not a second one', cleanExtraWriteRoots([extra, path.join(extra, '..', 'extra')]).length === 1);
  check('junk in extraWriteRoots is dropped', cleanExtraWriteRoots(['relative\\x', 5, '', path.join(root, 'ok')]).length === 1);
  check('extraWriteRoots is a setting that can be saved', SETTING_KEYS.includes('extraWriteRoots'));
  const c = { settingsFile: '', agentDir: '' };
  mergeSettings(c, { extraWriteRoots: 'junk' });
  check('mergeSettings cleans it to a list of folders', Array.isArray(c.extraWriteRoots) && c.extraWriteRoots.length === 0, JSON.stringify(c.extraWriteRoots));
  const c2 = { settingsFile: '', agentDir: '' };
  mergeSettings(c2, { extraWriteRoots: [path.join(root, 'keep')] });
  check('and keeps a full path', c2.extraWriteRoots.length === 1 && isInside(c2.extraWriteRoots[0], path.join(root, 'keep')), JSON.stringify(c2.extraWriteRoots));
  check('readableRoots reaches all of them', readableRoots(cfg).includes(inn) && readableRoots(cfg).some((r) => isInside(r, extra)) && BASE_EXTRA_WRITE_ROOTS.every((b) => readableRoots(cfg).some((r) => isInside(r, path.resolve(b)))), readableRoots(cfg).join(' | '));
  check('writeRoots reaches them as well', writeRoots(cfg).includes(inn) && writeRoots(cfg).some((r) => isInside(r, extra)));
  check('pyRoots is work + model-lab + the extra folders', workRoots().length === 2 && pyRoots(cfg).length === workRoots().length + extraWriteRoots(cfg).length && pyRoots(cfg).some((r) => isInside(r, extra)) && pyRoots(cfg).every((r) => workRoots().includes(r) || extraWriteRoots(cfg).includes(r)));
}

const t = buildTools(cfg);

// ---------- Reading ----------
{
  const inExtra = await triesA(() => t.read_file.run({ path: path.join(extra, 'note.txt') }));
  check('read_file reads a file in an extraWriteRoots folder', inExtra.ok && /in the extra folder/.test(String(inExtra.out)), inExtra.err || '');
  const inBase = await triesA(() => t.read_file.run({ path: path.join(BASE_EXTRA_WRITE_ROOTS[0], 'this-file-does-not-exist.txt') }));
  check('read_file gets past the folder check in Bob\'s own install folder', !inBase.ok && !/not allowed/.test(inBase.err), inBase.err || '');
  const nope = await triesA(() => t.read_file.run({ path: path.join(outside, 'note.txt') }));
  check('read_file still refuses a folder nowhere near them', !nope.ok && /not allowed/.test(nope.err), nope.err || '');
  const settings = await triesA(() => t.read_file.run({ path: cfg.settingsFile }));
  check('Bob\'s own settings.json stays off-limits even though its folder is readable', !settings.ok && /keys or passwords/.test(settings.err), settings.err || '');
  const conf = await triesA(() => t.read_file.run({ path: cfg.configFile }));
  check('and so does his config.json', !conf.ok && /keys or passwords/.test(conf.err), conf.err || '');
}

// ---------- Writing ----------
{
  const base1 = tries(() => t.write_file.check({ path: path.join(BASE_EXTRA_WRITE_ROOTS[0], 'bob-extra-roots-test.txt'), content: 'x' }));
  check('write_file allows Bob\'s own install folder', base1.ok, base1.err || '');
  const base2 = tries(() => t.write_file.check({ path: path.join(BASE_EXTRA_WRITE_ROOTS[1], 'bob-extra-roots-test.txt'), content: 'x' }));
  check('write_file allows the Lamplight project folder', base2.ok, base2.err || '');
  const inExtra = tries(() => t.write_file.check({ path: path.join(extra, 'new-note.txt'), content: 'x' }));
  check('write_file allows an extraWriteRoots folder', inExtra.ok, inExtra.err || '');
  const inInn = tries(() => t.write_file.check({ path: path.join(inn, 'new-note.txt'), content: 'x' }));
  check('and still allows the inn folder', inInn.ok, inInn.err || '');
  const nope = tries(() => t.write_file.check({ path: path.join(outside, 'new-note.txt'), content: 'x' }));
  check('write_file refuses a folder nowhere near them', !nope.ok && /not allowed to write/.test(nope.err), nope.err || '');
  const climb = tries(() => t.write_file.check({ path: path.join(BASE_EXTRA_WRITE_ROOTS[0], '..', 'somewhere-else', 'x.txt'), content: 'x' }));
  check('".." out of a base folder is refused', !climb.ok && /not allowed to write/.test(climb.err), climb.err || '');
  const climbExtra = tries(() => t.write_file.check({ path: path.join(extra, '..', 'outside', 'note.txt'), content: 'x' }));
  check('".." out of an extraWriteRoots folder is refused', !climbExtra.ok && /not allowed to write/.test(climbExtra.err), climbExtra.err || '');
  const edit = tries(() => t.edit_file.check({ path: path.join(outside, 'note.txt'), find: 'nowhere', replace: 'allowed' }));
  check('edit_file refuses the same folders', !edit.ok && /not allowed to edit/.test(edit.err), edit.err || '');
}

// ---------- .py: allowed only in work\, app\model-lab and the extra folders ----------
{
  for (const [where, dir] of [['work folder', workRoots()[0]], ['model-lab folder', workRoots()[1]], ['extraWriteRoots folder', extra]]) {
    const made = tries(() => t.write_file.check({ path: path.join(dir, 'bob-py-test.py'), content: 'print(1)\n' }));
    check(`write_file allows a new .py in the ${where}`, made.ok, made.err || '');
    const edited = tries(() => t.edit_file.check({ path: path.join(dir, 'bob-py-test.py'), find: 'print(1)', replace: 'print(2)' }));
    // Nothing is written outside the temp folder, so the real folders have no such file: "doesn't exist" means
    // the extension and the folder were both allowed and only the file itself is missing.
    check(`edit_file allows a .py in the ${where}`, !edited.ok && /doesn't exist/.test(edited.err), edited.err || '');
  }
  const outsidePy = tries(() => t.write_file.check({ path: path.join(outside, 'thing.py'), content: 'print(1)\n' }));
  check('a .py outside those folders is refused', !outsidePy.ok && /program or script/.test(outsidePy.err), outsidePy.err || '');
  const outsideEdit = tries(() => t.edit_file.check({ path: path.join(outside, 'thing.py'), find: 'print', replace: 'run' }));
  check('and so is editing one', !outsideEdit.ok && /program or script/.test(outsideEdit.err), outsideEdit.err || '');
  const innPy = tries(() => t.write_file.check({ path: path.join(inn, 'thing.py'), content: 'print(1)\n' }));
  check('the inn folder is not a .py folder either', !innPy.ok && /program or script/.test(innPy.err), innPy.err || '');
  for (const ext of ['.exe', '.dll', '.bat', '.ps1', '.cmd']) {
    const inExtra = tries(() => t.write_file.check({ path: path.join(extra, `bob-test${ext}`), content: 'x' }));
    check(`${ext} stays blocked in an extraWriteRoots folder`, !inExtra.ok && /program or script/.test(inExtra.err), inExtra.err || '');
    const inWork = tries(() => t.write_file.check({ path: path.join(workRoots()[0], `bob-test${ext}`), content: 'x' }));
    check(`${ext} stays blocked in work\\`, !inWork.ok && /program or script/.test(inWork.err), inWork.err || '');
    const inLab = tries(() => t.write_file.check({ path: path.join(workRoots()[1], `bob-test${ext}`), content: 'x' }));
    check(`${ext} stays blocked in app\\model-lab`, !inLab.ok && /program or script/.test(inLab.err), inLab.err || '');
  }
}

// ---------- A symlink out of a folder does not count as being inside it ----------
{
  const link = path.join(extra, 'link');
  let made = false;
  try { fs.symlinkSync(outside, link, 'junction'); made = fs.existsSync(link); } catch {}
  if (made) {
    const out = tries(() => t.write_file.check({ path: path.join(link, 'x.txt'), content: 'x' }));
    check('a symlink out of an extraWriteRoots folder is refused', !out.ok && /not allowed to write/.test(out.err), out.err || '');
    const read = await triesA(() => t.read_file.run({ path: path.join(link, 'note.txt') }));
    check('and so is reading through it', !read.ok && /not allowed/.test(read.err), read.err || '');
    const hand = tries(() => guardPath(cfg, path.join(link, 'note.txt')));
    check('the Files Hand refuses it too', !hand.ok && /No folders are ticked|only work with files in/.test(hand.err), hand.err || '');
    fs.rmSync(link, { recursive: true, force: true });
  } else {
    check('a symlink out of an extraWriteRoots folder is refused (skipped: this PC would not make one)', true);
  }
}

// ---------- The Files Hand ----------
{
  const inExtra = tries(() => guardPath(cfg, path.join(extra, 'note.txt')));
  check('the Files Hand works in an extraWriteRoots folder', inExtra.ok && inExtra.out === path.join(extra, 'note.txt'), inExtra.err || '');
  const climb = tries(() => guardPath(cfg, path.join(extra, '..', 'outside', 'note.txt')));
  check('".." out of an extraWriteRoots folder is refused', !climb.ok && /No folders are ticked|only work with files in/.test(climb.err), climb.err || '');
  const nope = tries(() => guardPath(cfg, path.join(outside, 'note.txt')));
  check('and a folder nowhere near them is still refused', !nope.ok && /No folders are ticked|only work with files in/.test(nope.err), nope.err || '');
  const own = tries(() => guardPath(cfg, path.join(sourceRoot(), 'README.md')));
  check('Bob\'s own code folder stays read-only for the Files Hand', !own.ok && /read-only/.test(own.err), own.err || '');
  const settings = tries(() => guardPath(cfg, path.join(data, 'settings.json'), { mustExist: false }));
  check('and his settings.json stays off-limits', !settings.ok && /keys or passwords|own settings/.test(settings.err), settings.err || '');
  check('handsRoots does not grow by itself (only ticked folders)', handsRoots(cfg).length === 0, handsRoots(cfg).join('; '));
}

fs.rmSync(root, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

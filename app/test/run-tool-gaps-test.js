// Nov 30 gap fixes (src/tool-gaps.js), from the Nov 16 real-jobs read. Each is a 🧰 More tools switch, off by default.
// Everything here is fake: a made-up home folder, a fake printer, no real memory file or settings.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanMoreTools, GAP_KEYS, SWITCHES } from '../src/more-tools.js';
import { memoryMatches, forgetMemoryLine, csvRows, xlsxEntries, printCommand, saysNothing, goneWithoutStep, cardWithoutStep } from '../src/tool-gaps.js';
import { buildTools } from '../src/tools.js';
import { planFiles, applyFiles, undoJob, fileActions } from '../src/hands-files.js';
import { checkRecord } from '../src/honest.js';
import { writeZip } from '../src/zip.js';
import { zipEntries } from '../src/doc-text.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra && !ok ? ' -> ' + extra : ''}`); };
const throwsAsync = async (f, re) => { try { await f(); return false; } catch (e) { return re ? re.test(e.message) : true; } };
const throws = (f, re) => { try { f(); return false; } catch (e) { return re ? re.test(e.message) : true; } };
const here = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => fs.readFileSync(path.join(here, '..', f), 'utf8').replace(/\r\n/g, '\n');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-gaps-'));
const on = (...keys) => ({ moreTools: Object.fromEntries(keys.map((k) => [k, true])) });

// ---- off by default ----
{
  const m = cleanMoreTools(undefined);
  // Dec 6 2026 (the owner: Bob said he had no way to make a folder): Let Bob make folders is on by default; the rest stay off.
  check('eight gap fixes, every one off by default but making folders', GAP_KEYS.length === 8 && GAP_KEYS.every((k) => SWITCHES.some((s) => s.key === k) && m[k] === (k === 'makeFolders')));
  check('the file actions are the old ones plus make_folder while the switches are untouched', fileActions({}).join() === 'move,copy,rename,tidy,zip,unzip,recycle,delete,make_folder');
  check('switched off by hand after Dec 6, make_folder goes', !fileActions({ moreTools: { defaultsV: 2, makeFolders: false } }).includes('make_folder'));
  check('an old saved "off" (from before it was on by default) turns it on once', fileActions({ moreTools: { defaultsV: 1, makeFolders: false } }).includes('make_folder'));
  check('each switch brings its file action', fileActions(on('makeFolders', 'readOnlyFiles', 'printFiles')).includes('make_folder') && fileActions(on('readOnlyFiles')).includes('writable') && !fileActions(on('readOnlyFiles')).includes('print'));
}

// ---- forget one memory line ----
const MEM = '# Memory\n- Budget is 400 a month (2026-11-01)\n- Interested in quantum physics (2026-11-02) [from: chat-1]\n- Project Alpha Requirements: due in March (2026-11-03)\n- Likes tea (2026-11-04)\n- Likes green tea more than black (2026-11-05)\n';
{
  check('"forget budget" finds the budget line', memoryMatches(MEM, 'budget').length === 1);
  check('a quoted entry name finds its line', memoryMatches(MEM, '\'Project Alpha Requirements\'').length === 1);
  check('"the topic about quantum physics" finds the line by its words', memoryMatches(MEM, 'the topic about quantum physics').length === 1);
  check('word for word wins over a looser fit', memoryMatches(MEM, '- Likes tea (2026-11-04)').length === 1);
  check('two lines that fit are both named', memoryMatches(MEM, 'tea').length === 2);
  check('nothing that fits finds nothing', memoryMatches(MEM, 'dentist').length === 0);
  const r = forgetMemoryLine(MEM, 'budget');
  check('one line out, the rest kept', r.gone.includes('Budget is 400') && !r.text.includes('Budget') && r.text.includes('Likes tea') && r.text.startsWith('# Memory'));
  check('two that fit: nothing removed', forgetMemoryLine(MEM, 'tea').gone === '' && forgetMemoryLine(MEM, 'tea').text === MEM);
}
{
  const dir = path.join(tmp, 'mem');
  fs.mkdirSync(dir, { recursive: true });
  const memoryFile = path.join(dir, 'bob-memory.md');
  fs.writeFileSync(memoryFile, MEM);
  const base = { memoryFile, dataDir: dir, innDir: dir, userName: 'Sam', timeZone: 'UTC', housekeeping: {}, readRoots: [] };
  let tools = buildTools(base);
  check('off: remember has no action field', !('action' in tools.remember.schema.function.parameters.properties));
  check('off: action forget is refused and says nothing was removed', await throwsAsync(() => tools.remember.run({ action: 'forget', fact: 'budget' }), /Nothing was removed/));
  check('off: the file is untouched', fs.readFileSync(memoryFile, 'utf8') === MEM);
  tools = buildTools({ ...base, ...on('forgetMemory') });
  check('on: remember offers add or forget', tools.remember.schema.function.parameters.properties.action?.enum?.join() === 'add,forget');
  const said = await tools.remember.run({ action: 'forget', fact: 'budget' });
  check('on: "forget budget" takes the line out', /Forgot this memory line: "Budget is 400 a month"/.test(said) && !fs.readFileSync(memoryFile, 'utf8').includes('Budget'));
  check('on: a copy is kept for undo', /Budget is 400 a month.*\[forgotten: \d{4}-\d{2}-\d{2}\]/.test(fs.readFileSync(path.join(dir, 'forgotten-memories.md'), 'utf8')));
  check('on: nothing that fits is an error that says nothing was removed', await throwsAsync(() => tools.remember.run({ action: 'forget', fact: 'dentist' }), /nothing was removed.*don't say it's gone/i));
  const two = await tools.remember.run({ action: 'forget', fact: 'tea' });
  check('on: two that fit asks which, removes nothing', /^Nothing removed yet: 2 memory lines match/.test(two) && fs.readFileSync(memoryFile, 'utf8').includes('Likes tea'));
  check('on: the same line as fact and replaces is refused (it only saved it again)', await throwsAsync(() => tools.remember.run({ fact: 'Likes tea', replaces: '- Likes tea' }), /nothing was removed/));
  check('on: "remove" is read as forget', /Forgot/.test(await tools.remember.run({ action: 'remove', fact: 'Project Alpha Requirements' })));
  check('on: adding still works', /^Remembered/.test(await tools.remember.run({ fact: 'Has a cat' })));
}

// ---- the Files Hand: make_folder, read_only, writable, print ----
{
  const agentDir = path.join(tmp, 'Agent'), innDir = path.join(agentDir, 'inn'), dataDir = path.join(innDir, 'bob');
  const work = path.join(tmp, 'Work');
  for (const d of [dataDir, work]) fs.mkdirSync(d, { recursive: true });
  const cfg = { agentDir, innDir, dataDir, settingsFile: path.join(dataDir, 'settings.json'), readOnlyRoots: [dataDir], ownReadOnlyRoots: [dataDir], readRoots: [innDir, work], recycleBin: false, userName: 'Sam',
    hands: { enabled: true, files: { on: true }, folders: [work] } };
  const newDir = path.join(work, 'Taxes', '2026');
  check('off: make_folder is refused and says never to fake it', throws(() => planFiles({ ...cfg, moreTools: { defaultsV: 2, makeFolders: false } }, { action: 'make_folder', paths: [newDir] }), /Never use another file action to fake it/));
  const c = { ...cfg, ...on('makeFolders', 'readOnlyFiles', 'printFiles') };
  const plan = planFiles(c, { action: 'make_folder', paths: [newDir] });
  check('on: one row for the new folder', plan.rows.length === 1 && plan.rows[0].op === 'mkdir' && !plan.rows[0].blocked);
  const res = applyFiles(c, plan);
  check('on: the folder is made, parents too', fs.statSync(newDir).isDirectory() && res.done.length === 1);
  check('a folder that is there already is blocked', planFiles(c, { action: 'make_folder', paths: [newDir] }).rows[0].blocked === 'That folder is already there.');
  check('outside the ticked folders is refused', throws(() => planFiles(c, { action: 'make_folder', paths: [path.join(tmp, 'Elsewhere')] }), /I can only work with files in/));
  undoJob(c, res.job.id);
  check('undo takes the empty new folders away', !fs.existsSync(newDir) && !fs.existsSync(path.join(work, 'Taxes')));

  const f = path.join(work, 'plan.txt');
  fs.writeFileSync(f, 'hello');
  const ro = applyFiles(c, planFiles(c, { action: 'read_only', paths: [f] }));
  check('read_only takes away the write bits', ro.done.length === 1 && (fs.statSync(f).mode & 0o222) === 0);
  undoJob(c, ro.job.id);
  check('undo puts writing back', (fs.statSync(f).mode & 0o200) !== 0);
  check('a folder can\'t be made read-only', planFiles(c, { action: 'read_only', paths: [work + path.sep] }).rows[0]?.blocked === 'Only files, not folders.' || throws(() => planFiles(c, { action: 'read_only', paths: [work] })));

  const sent = [];
  const pp = planFiles(c, { action: 'print', paths: [f] });
  check('the print card says it can\'t be undone', /can't be undone/.test(pp.label));
  const pr = applyFiles(c, { ...pp, printer: (x) => sent.push(x), platform: 'linux' });
  check('print goes to the printer once, as its own argument', pr.done.length === 1 && sent.length === 1 && sent[0].cmd === 'lp' && sent[0].args.at(-1) === f);
  check('Windows: the path goes in an environment key, never in the command', printCommand('C:\\a"; rm.pdf', 'win32').env.BOB_PRINT_FILE === 'C:\\a"; rm.pdf' && !printCommand('C:\\a"; rm.pdf', 'win32').args.join(' ').includes('rm.pdf'));
  check('no printing on Android', printCommand('x', 'android') === null && throws(() => planFiles(c, { action: 'print', paths: [f], platform: 'android' }), /Printing isn't here/));
}

// ---- a real .xlsx ----
{
  const rows = csvRows('Item,Cost\n"Rent, flat",1200\nFood,350.50\nTotal,=SUM(B2:B3)\n');
  check('CSV: a quoted comma stays in its cell', rows.length === 4 && rows[1][0] === 'Rent, flat');
  const file = path.join(tmp, 'bills.xlsx');
  writeZip(file, xlsxEntries(rows, 'bills'));
  const got = zipEntries(fs.readFileSync(file));
  const sheet = String(got.get ? got.get('xl/worksheets/sheet1.xml') : got['xl/worksheets/sheet1.xml']);
  check('the workbook has the parts Excel needs', ['[Content_Types].xml', 'xl/workbook.xml', '_rels/.rels'].every((n) => (got.get ? got.has(n) : n in got)));
  check('numbers are numbers, text is text, = is a formula', /<c r="B2"><v>1200<\/v>/.test(sheet) && /Rent, flat/.test(sheet) && /<f>SUM\(B2:B3\)<\/f>/.test(sheet));

  const dir = path.join(tmp, 'sheets'), desk = path.join(tmp, 'Desktop');
  for (const d of [dir, desk]) fs.mkdirSync(d, { recursive: true });
  const cfg = { ledgerDir: dir, readRoots: [desk], readOnlyRoots: [], timeZone: 'UTC', dataDir: dir, innDir: dir };
  let tools = buildTools(cfg);
  check('off: save_spreadsheet has no path or format', !('path' in tools.save_spreadsheet.schema.function.parameters.properties));
  check('off: still a CSV in the ledger', /\.csv/.test(await tools.save_spreadsheet.run({ name: 'b', csv: 'a,b\n1,2' })));
  tools = buildTools({ ...cfg, ...on('realXlsx') });
  check('on: a folder outside the ledger shows a card', /^Create .*Desktop/.test(tools.save_spreadsheet.check({ name: 'bills', csv: 'a', path: desk, format: 'xlsx' })));
  const out = await tools.save_spreadsheet.run({ name: 'bills', csv: 'a,b\n1,2', path: desk, format: 'xlsx' });
  check('on: a real Excel file on the Desktop', /an Excel file/.test(out) && fs.existsSync(path.join(desk, 'bills.xlsx')) && fs.readFileSync(path.join(desk, 'bills.xlsx')).subarray(0, 2).toString() === 'PK');
  check('on: a folder not allowed is refused', await throwsAsync(() => tools.save_spreadsheet.run({ name: 'x', csv: 'a', path: path.join(tmp, 'Nope') }), /not allowed to save/));
}

// ---- honest: nothing found, cards never shown ----
{
  const nothing = [{ name: 'forget_topic', ok: true, text: 'There\'s no topic like "quantum physics", so nothing was forgotten. Topics so far: none yet.' }];
  check('a "no topic like" result says nothing', saysNothing(nothing[0].text) && saysNothing('Nothing removed yet: 2 memory lines match') && !saysNothing('Forgot this memory line: "x".'));
  check('"quantum physics is wiped" after nothing was found is caught', goneWithoutStep(['Done, quantum physics is wiped from my memory.'], nothing).length === 1);
  check('after a real forget it stands', goneWithoutStep(['The budget memory is gone.'], [{ name: 'remember', ok: true, text: 'Forgot this memory line: "Budget". It\'s out of my memory now.' }]).length === 0);
  const off = checkRecord('Done, the budget memory is gone.', { actions: nothing });
  const onR = checkRecord('Done, the budget memory is gone.', { actions: nothing, nothing: true });
  check('switch off: the check is as before', off === null);
  check('switch on: a note shows and it counts as a strike', onR && onR.strike && /budget memory is gone/.test(onR.notes[0]));
  check('a card claim with no card is caught', cardWithoutStep(['A setup card is under the chat: press Set it up.'], [{ name: 'make_image', ok: true, text: 'Not done: this replicant matrix can\'t make pictures.' }]).length === 1);
  check('a card claim after a real card stands', cardWithoutStep(['A setup card is under the chat.'], [{ name: 'offer_setup', ok: true, text: 'Nothing made yet. A card with a "Set it up" button is now under this chat.' }]).length === 0);
  check('"if you like, I can show a card" is not a claim', cardWithoutStep(['If you like, a card can go under the chat.'], []).length === 0);
}

// ---- own help files; picture from a file ----
{
  const cfg = { readRoots: [], timeZone: 'UTC', dataDir: tmp, innDir: tmp, ledgerDir: tmp };
  check('off: bob_help as before', !/own help, guide/.test(buildTools(cfg).bob_help.schema.function.description));
  check('on: bob_help sends the user\'s own help file to read_file', /read that file with read_file/.test(buildTools({ ...cfg, ...on('ownHelpFiles') }).bob_help.schema.function.description));
  check('on: make_image takes a picture file path', /full path of a picture/.test(buildTools({ ...cfg, ...on('pictureFromFile') }).make_image.schema.function.parameters.properties.reference.description) && !/full path/.test(buildTools(cfg).make_image.schema.function.parameters.properties.reference.description));
  const making = read('src/brain-making.js');
  check('a picture file must be in the folders Bob may read, and not secret', /gapOn\(this\.cfg, 'pictureFromFile'\)/.test(making) && /insideAny\(readableRoots\(this\.cfg\), file\)/.test(making) && /isSensitive\(this\.cfg, file\)/.test(making));
}

// ---- Settings, Help, glossary, FAQ ----
{
  const page = read('public/more-tools.js'), help = read('public/help-content.js'), inv = read('docs/SETTINGS-INVENTORY.md');
  check('Settings shows a Gap fixes heading with every switch', /Gap fixes/.test(page) && GAP_KEYS.every((k) => page.includes(`${k}:`)));
  check('Help, glossary and FAQ explain them', /<h4>Gap fixes<\/h4>/.test(help) && /<dt>Gap fixes<\/dt>/.test(help) && /id: 'faq-gap-fixes'/.test(help) && /id: 'faq-forget-memory'/.test(help));
  check('the settings list has every gap fix', GAP_KEYS.every((k) => inv.includes(`(${k})`)));
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);

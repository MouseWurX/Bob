// Models already on the drives, linked into Bob's models folder (src/model-find.js, Dec 14 2026), and the install
// window's quick check (installer/quick-check.js). Everything runs in a temp folder; Everything's es.exe and the
// drives are fakes, so nothing of the real computer is read.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { walkDrives, linkFiles, findAndLink, askEverything, readLinks, foundPlaces, findSummary, foundDir } from '../src/model-find.js';

let pass = 0, fail = 0;
const check = (name, ok, more = '') => { if (ok) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, more); } };
const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(app, f), 'utf8').replace(/\r\n/g, '\n');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-model-find-'));
const drive = path.join(tmp, 'drive');
const big = (p, mb = 21) => { fs.mkdirSync(path.dirname(p), { recursive: true }); const fd = fs.openSync(p, 'w'); fs.ftruncateSync(fd, mb * 1e6); fs.closeSync(fd); };
big(path.join(drive, 'Models', 'qwen4.gguf'));
big(path.join(drive, 'Models', 'flux.safetensors'));
big(path.join(drive, 'Models', 'tiny.gguf'), 1); // too small
big(path.join(drive, 'Models', 'half.gguf.part'));
big(path.join(drive, 'Windows', 'sys.gguf')); // Windows' own folder: skipped
big(path.join(drive, 'proj', 'node_modules', 'x.gguf')); // a code library: skipped
big(path.join(drive, '.secret', 'hidden.gguf')); // a dot folder: skipped
big(path.join(drive, '.lmstudio', 'models', 'a', 'lm.gguf')); // LM Studio's: found
const cfg = { agentDir: path.join(drive, 'Bob home'), bobModelsDir: path.join(drive, 'Bob home', 'models', 'bob') };
big(path.join(cfg.bobModelsDir, 'chat', 'mine.gguf')); // already Bob's: never linked

// ---- the walk ----
const w = await walkDrives({ roots: [drive], skipUnder: [cfg.bobModelsDir] });
const names = w.files.map((f) => f.name).sort();
check('the walk finds .gguf and .safetensors over 20 MB, LM Studio\'s too', names.join(',') === 'flux.safetensors,lm.gguf,qwen4.gguf', names.join(','));
check('it skips Windows, code libraries, other dot folders, half downloads, small files and Bob\'s own folder', !names.some((n) => /sys|x\.gguf|hidden|half|tiny|mine/.test(n)));
let t = 0; const slow = await walkDrives({ roots: [drive], budgetMs: 5, now: () => (t += 10) });
check('a walk past its time limit stops and says so', slow.cut === true);

// ---- Everything's index ----
check('Everything is asked only on Windows', (await askEverything({ platform: 'linux', run: async () => 'x.gguf' })) === null);
check('no es.exe, or Everything not running: null, so the drives are walked', (await askEverything({ platform: 'win32', run: async () => { throw new Error('IPC not found'); } })) === null);
let asked = null;
const es = await askEverything({ platform: 'win32', esPaths: ['es.exe'], run: async (f, a) => { asked = a; return 'C:\\M\\a.gguf\r\nC:\\M\\b.safetensors\r\nC:\\M\\c.txt\r\n'; } });
check('es.exe is asked for both kinds over 20 MB, and only model files come back', es.join('|') === 'C:\\M\\a.gguf|C:\\M\\b.safetensors' && asked.includes('ext:gguf;safetensors') && asked.includes('size:>20mb'));

// ---- the links ----
const into = foundDir(cfg);
const done = await findAndLink(cfg, { askEverything: async () => null, walk: { roots: [drive] } });
const how = Object.fromEntries(done.links.map((l) => [path.basename(l.from), l.how]));
check('same drive: hard links', how['qwen4.gguf'] === 'hard' && how['flux.safetensors'] === 'hard' && how['lm.gguf'] === 'hard', JSON.stringify(how));
const a = fs.statSync(path.join(drive, 'Models', 'qwen4.gguf')), b = fs.statSync(path.join(into, 'qwen4.gguf'));
check('the link is the same file (nothing copied)', a.ino === b.ino && a.dev === b.dev);
check('Bob\'s own file is not linked again', !('mine.gguf' in how));
fs.unlinkSync(path.join(into, 'qwen4.gguf'));
check('deleting the link leaves the real file', fs.existsSync(path.join(drive, 'Models', 'qwen4.gguf')));
check('found\\links.json says what was done', readLinks(cfg)?.links?.length === 3 && readLinks(cfg).via === 'walk');
const again = await findAndLink(cfg, { askEverything: async () => null, walk: { roots: [drive] } });
const how2 = Object.fromEntries(again.links.map((l) => [path.basename(l.from), l.how]));
check('looking again links what is missing and leaves the rest', how2['qwen4.gguf'] === 'hard' && how2['flux.safetensors'] === 'already');

// another drive: no hard link; a file link, or when that is refused too, read where it is
const other = path.join(tmp, 'other'); big(path.join(other, 'far.gguf')); const st = fs.statSync(path.join(other, 'far.gguf'));
const fake = { ...fs, statSync: (p) => { const s = fs.statSync(p); return path.resolve(p).startsWith(other) ? Object.assign(Object.create(Object.getPrototypeOf(s)), s, { dev: 999 }) : s; }, linkSync: () => { throw new Error('EXDEV'); } };
const sym = linkFiles([{ path: path.join(other, 'far.gguf') }], into, { fsx: fake });
check('another drive: a file link', sym[0].how === 'symlink' && fs.lstatSync(path.join(into, 'far.gguf')).isSymbolicLink());
const noSym = linkFiles([{ path: path.join(other, 'far2.gguf') }].map((x) => { big(x.path); return x; }), into, { fsx: { ...fake, symlinkSync: () => { const e = new Error('EPERM'); e.code = 'EPERM'; throw e; } } });
check('file links refused (no Developer Mode): read where it is, no folder junction', noSym[0].how === 'place' && !fs.existsSync(path.join(into, 'far2.gguf')));
big(path.join(other, 'dupe', 'qwen4.gguf'), 22);
const taken = linkFiles([{ path: path.join(other, 'dupe', 'qwen4.gguf') }], into);
check('a different file with a taken name is left out, never replaced', taken[0].how === 'name-taken' && fs.statSync(path.join(into, 'qwen4.gguf')).size === 21e6);
fs.writeFileSync(path.join(into, 'links.json'), JSON.stringify({ links: [...readLinks(cfg).links, ...noSym] }));
check('the folders of files that couldn\'t be linked are walked by Bob\'s model scan', foundPlaces(cfg).includes(other) && /foundPlaces\(this\.cfg\)/.test(read('src/models.js')));
check('Bob\'s model scan counts a file link like the file', /e\.isFile\(\) \|\| e\.isSymbolicLink\(\)/.test(read('src/models.js')) && /st\.isFile\(\) && st\.size >= MIN_BYTES/.test(read('src/models.js')));
check('the summary is plain', /^Found 3 model files on your drives\. Linked 3 into Bob's models folder \(nothing copied\)\.$/.test(findSummary(done)), findSummary(done));

// ---- wiring ----
const server = read('src/server.js');
check('Bob looks once by himself at his first start, never in tests or a temp folder', /!IN_TEST && process\.env\.BOB_TEST !== '1' && cfg\.findModelsAtStart !== false && !readLinks\(cfg\)/.test(server) && /os\.tmpdir\(\)/.test(server));
check('Find on my drives on the Found tab, through /api/models/find-on-drives (this computer only)', /data-find-drives/.test(read('public/cellar.js')) && /p === '\/api\/models\/find-on-drives'/.test(server) && server.indexOf("'/api/models/find-on-drives'") > server.indexOf("if (!isLocal) return send(res, 403, { error: 'Downloads and settings"));
const help = read('public/help-content.js');
check('Help: a glossary entry and an FAQ', /<dt>Find on my drives<\/dt>/.test(help) && /id: 'faq-find-drives'/.test(help));

// ---- the install window's quick check ----
const qc = read('installer/quick-check.js'), win = read('installer/bob-build-window.ps1');
check('the install window runs the quick check, and the full suites only with -FullTests', /\$Commands = @\{ tests = \$\(if \(\$FullTests\) \{ 'npm test' \} else \{ 'node installer\/quick-check\.js' \}\) \}/.test(win) && /\[switch\] \$FullTests/.test(win));
check('the quick check reads nothing outside the app folder: temp config, temp home, a free port, test mode', /BOB_TEST: '1'/.test(qc) && /BOB_CONFIG: cfgFile/.test(qc) && /BOB_AGENT_DIR: path\.join\(tmp/.test(qc) && /listen\(0/.test(qc) && !/README|CHANGELOG|\.github/.test(qc));
check('it cleans up after itself', /bob\.kill\(\)/.test(qc) && /rmSync\(tmp/.test(qc));

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

// Nov 30 2026: Bob Light (off by default), Bob's window without Electron (light/README.md). These check the Node side,
// light/start-core.mjs: finding Bob's home the same way Bob.exe does, and the helpers lent to the brain asking the
// window program as tagged JSON lines. Nothing on the real computer is read: every file is a fake passed in.
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { appDataDir, findNearbyHome, findHome, makeBridge, bridgeUi } from '../light/start-core.mjs';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' ' + extra : ''}`); };
const P = (...a) => path.join(path.sep, ...a);

// ---------- where Electron's appData is ----------
check('Windows: %APPDATA%', appDataDir({ APPDATA: 'C:\\U\\AppData\\Roaming' }, 'win32', 'C:\\U') === 'C:\\U\\AppData\\Roaming');
check('Mac: Application Support', appDataDir({}, 'darwin', P('Users', 'u')) === P('Users', 'u', 'Library', 'Application Support'));
check('Linux: XDG_CONFIG_HOME, else ~/.config', appDataDir({ XDG_CONFIG_HOME: P('x') }, 'linux', P('h')) === P('x') && appDataDir({}, 'linux', P('h')) === P('h', '.config'));

// ---------- finding Bob's home ----------
const fakeFs = (files) => ({ exists: (f) => Object.hasOwn(files, f), read: (f) => files[f] });
const exeDir = P('Bob home', 'Bob app');
{
  const files = { [path.join(exeDir, 'home.json')]: '\ufeff{"agentDir":"' + P('D', 'Bob').replace(/\\/g, '\\\\') + '","source":"' + P('src').replace(/\\/g, '\\\\') + '"}' };
  const r = findHome({ exeDir, env: {}, platform: 'linux', ...fakeFs(files) });
  check('home.json beside the program (with a byte-order mark) is used', r.agentDir === P('D', 'Bob') && r.config === path.join(P('D', 'Bob'), 'config.json') && r.source === P('src'), JSON.stringify(r));
}
{
  const r = findHome({ exeDir, env: {}, platform: 'linux', ...fakeFs({ [path.join(exeDir, 'home.json')]: '{not json' }) });
  check('an unreadable home.json stops Bob with plain words, never a guess', /can't read/.test(r.problem || '') && !r.agentDir);
}
{
  const r = findHome({ exeDir, env: {}, platform: 'linux', ...fakeFs({ [P('Bob home', 'inn')]: '' }) });
  check('a Bob folder above the program (it has an inn) is used', r.agentDir === P('Bob home'), JSON.stringify(r));
}
{
  const r = findHome({ exeDir, env: { BOB_AGENT_DIR: P('t') }, platform: 'linux', ...fakeFs({}) });
  check('BOB_AGENT_DIR is used when nothing else says', r.agentDir === P('t'));
}
{
  const r = findHome({ exeDir, env: {}, platform: 'linux', defaultHome: P('old'), ...fakeFs({ [path.join(P('old'), 'inn')]: '' }) });
  check('the old default home is used when it has Bob\'s things', r.agentDir === P('old'));
}
{
  const r = findHome({ exeDir, env: {}, platform: 'linux', defaultHome: P('old'), ...fakeFs({}) });
  check('a fresh computer: Bob Light asks where, like Bob.exe (never guesses)', r.ask === true && !r.agentDir && !r.problem);
}
{
  const r = findHome({ exeDir, env: {}, platform: 'linux', ...fakeFs({ [path.join(exeDir, 'home.json')]: '{"agentDir":"/a","moveTo":"/b"}' }) });
  check('a waiting move is finished at start, like Bob.exe', r.move === true && r.home.moveTo === '/b' && r.file.endsWith('home.json'));
}
check('findNearbyHome stops at the top', JSON.stringify(findNearbyHome(P('a'), { exists: () => false })) === '{}');

// ---------- the helpers lent to the brain ----------
{
  const lines = [];
  let exited = null;
  const b = makeBridge({ write: (s) => lines.push(s), exit: (c) => { exited = c; } });
  const last = () => JSON.parse(lines.at(-1).replace(/^\u0001bob /, ''));
  check('every line is tagged so a log line is never taken for one', lines.length === 0 && (b.globals.bobShow(), lines[0].startsWith('\u0001bob ') && lines[0].endsWith('\n')));
  b.globals.bobShell.showItemInFolder(P('inn', 'a.txt'));
  check('Show in folder asks the window program', last().do === 'reveal' && last().path === P('inn', 'a.txt'));
  b.globals.bobShell.copy('hi');
  check('Copy asks the window program', last().do === 'copy' && last().text === 'hi');
  check('only an editor\'s own address may be opened', b.globals.bobShell.openUrl('https://evil.example') === null && (b.globals.bobShell.openUrl('vscode://file/a.js:3'), last().do === 'url'));
  const picked = b.globals.bobPick({ title: 'Pick a brain', filters: [{ name: 'GGUF', extensions: ['gguf'] }] });
  const ask = last();
  check('the picker asks with its title and filters', ask.do === 'pick' && ask.title === 'Pick a brain' && ask.filters[0].extensions[0] === 'gguf' && typeof ask.id === 'number');
  b.answer('not json');
  b.answer(JSON.stringify({ id: 999, value: 'x' }));
  b.answer(JSON.stringify({ id: ask.id, value: P('m', 'a.gguf') }));
  check('the picked path comes back; stray lines are ignored', (await picked) === P('m', 'a.gguf'));
  const folder = b.globals.bobPick({ folder: true, filters: [{ name: 'x', extensions: ['y'] }] });
  check('a folder pick sends no file filters', last().folder === true && last().filters.length === 0);
  b.answer(JSON.stringify({ id: last().id, value: '' }));
  check('Cancel comes back as an empty path', (await folder) === '');
  check('the window\'s front asks to show', b.globals.bobWindow.front('settings') === true && last().do === 'show');
  b.globals.bobWindow.apply({ tray: true });
  check('Minimise to tray is passed on', last().do === 'window' && last().tray === true);
  b.globals.bobQuit();
  check('Quit tells the window program', last().do === 'quit');
  await new Promise((r) => setTimeout(r, 350));
  check('then the brain ends', exited === 0);
}

// ---------- the first-run question and the move, shown by the window program ----------
{
  const lines = [];
  const b = makeBridge({ write: (x) => lines.push(JSON.parse(x.replace(/^\u0001bob /, ''))), exit: () => {} });
  const ui = bridgeUi(b);
  const asked = ui.message({ type: 'question', title: 'Where should Bob keep his things?', message: 'Where?', detail: 'd', buttons: ['Use /x', 'Pick another folder…', 'extra'] });
  const m = lines.at(-1);
  check('a question goes to the window with at most two buttons', m.do === 'message' && m.buttons.length === 2 && m.kind === 'question' && m.title.startsWith('Where should'));
  b.answer(JSON.stringify({ id: m.id, value: 1 }));
  check('the button pressed comes back as its number', (await asked) === 1);
  const pf = ui.pickFolder({ title: 'Pick a folder for Bob\'s things' });
  check('picking a folder asks for a folder', lines.at(-1).do === 'pick' && lines.at(-1).folder === true);
  b.answer(JSON.stringify({ id: lines.at(-1).id, value: '/home/me/Bob' }));
  check('the folder comes back', (await pf) === '/home/me/Bob');
  const close = ui.busy('<b>Moving</b>');
  check('the please-wait window opens and closes', lines.at(-1).do === 'busy' && (close(), lines.at(-1).do === 'busy-done'));
  b.globals.bobGlobalAsk({ on: true, key: 'Alt+Space' }, 7777);
  check('the global Ask key goes to the window program', lines.at(-1).do === 'ask-key' && lines.at(-1).key === 'Alt+Space' && lines.at(-1).port === 7777);
  b.globals.bobGlobalAsk({ on: false, key: 'Alt+Space' }, 7777);
  check('switching it off lets the key go', lines.at(-1).key === '');
  b.globals.bobLoginItem.set(true);
  check('Launch at start-up is passed on and remembered', lines.at(-1).do === 'login' && lines.at(-1).on === true && b.globals.bobLoginItem.get() === true);
}
{
  const { homeFileFor } = await import('../electron/home-setup.cjs');
  check('home.json goes next to the program when it can be written (not on a Mac)', homeFileFor({ exeDir: P('b'), appData: P('ad'), mac: false, exists: () => false, writable: () => true }) === P('b', 'home.json'));
  check('else to appData\\Bob', homeFileFor({ exeDir: P('b'), appData: P('ad'), mac: false, exists: () => false, writable: () => { throw new Error('read-only'); } }) === P('ad', 'Bob', 'home.json') && homeFileFor({ exeDir: P('b'), appData: P('ad'), mac: true, exists: () => false, writable: () => true }) === P('ad', 'Bob', 'home.json'));
}

// ---------- the shell's own files ----------
{
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const main = fs.readFileSync(path.join(root, 'light', 'shell', 'src', 'main.rs'), 'utf8').replace(/\r\n/g, '\n');
  check('the window program reads the same tag', main.includes('const TAG: &str = "\\u{1}bob ";'));
  check('the window program handles every ask the brain sends', ['"open"', '"reveal"', '"url"', '"copy"', '"show"', '"window"', '"quit"', '"restart"', '"problem"', '"pick"', '"message"', '"busy"', '"busy-done"', '"login-get"', '"login"', '"ask-key"'].every((k) => main.includes(k)));
  check('only Bob\'s own pages show in his windows', /on_navigation/.test(main) && /is_bob\(u, &c1\)/.test(main));
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  check('Bob.exe still starts with Electron (Bob Light is off by default)', pkg.main === 'electron/main.cjs' && pkg.scripts.start === 'electron .');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

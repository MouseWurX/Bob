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
  check('Minimise to tray is passed on', last().do === 'window' && last().tray === true && last().lightWindow === false);
  b.globals.bobWindow.apply({ tray: true, lightWindow: true });
  check('Light window is passed on (the page rests in the tray)', last().lightWindow === true);
  check('Quick view is off unless switched on', last().quickView === false && b.globals.bobWindow.quick === true);
  b.globals.bobWindow.apply({ tray: true, quickView: true });
  check('Quick view is passed on', last().quickView === true);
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

// ---------- the Browser hand's window (light/browser.mjs), with a fake window program ----------
{
  const { makeLightBrowser, trackerPatterns, JS_CLICK, JS_TYPE, JS_KEY } = await import('../light/browser.mjs');
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const fakeShell = (platform) => {
    const asked = [];
    let url = '';
    const ask = async (m) => {
      asked.push(m);
      if (m.op === 'open') { url = m.url; return { ok: true }; }
      if (m.op === 'state') return { open: true, url, title: 'T', loading: false };
      if (m.op === 'eval') {
        if (m.js.includes('getBoundingClientRect')) return { value: { x: 10.4, y: 20.6, name: 'Go' } };
        if (m.js.includes('document.activeElement === el')) return { value: true };
        if (m.js.includes('el.value != null')) return { value: 'hello' };
        return { value: true };
      }
      if (m.op === 'cdp') return m.method === 'Page.captureScreenshot' ? { value: { data: Buffer.from('png!').toString('base64') } } : { value: {} };
      if (m.op === 'shot') return { ok: true };
      return { ok: true };
    };
    const written = {};
    const b = makeLightBrowser({ ask, base: 'http://127.0.0.1:7777', platform, root, writeFile: (f, d) => { written[f] = d; } });
    return { b, asked, written };
  };
  {
    const { b, asked, written } = fakeShell('win32');
    let refused = '';
    try { await b.open('http://127.0.0.1:7777/settings.html'); } catch (e) { refused = e.message; }
    check('Bob\'s own pages are never opened in his browser window', /never Bob's own/.test(refused) && asked.length === 0);
    let closed = '';
    try { await b.snapshot({}); } catch (e) { closed = e.message; }
    check('reading before a page is open says how to start', /Open a page first/.test(closed));
    b.setPrivacy({ on: true, route: 'socks5h://127.0.0.1:9050' });
    const h = await b.open('https://example.com/');
    const o = asked.find((m) => m.op === 'open');
    check('Private web\'s route and throwaway profile go to the window', o.private === true && o.route === 'socks5h://127.0.0.1:9050' && h.url === 'https://example.com/');
    check('Windows with Private web on: trackers are blocked', asked.some((m) => m.method === 'Network.setBlockedURLs' && m.params.urls.length > 10));
    const c = await b.act({ action: 'click', n: 3 });
    const mouse = asked.filter((m) => m.method === 'Input.dispatchMouseEvent');
    check('Windows: a click is real input at the thing\'s middle', mouse.length === 3 && mouse[1].params.x === 10 && mouse[1].params.y === 21 && c.did === 'clicked "Go"');
    await b.act({ action: 'type', n: 2, text: 'hello' });
    check('Windows: typing is real input', asked.some((m) => m.method === 'Input.insertText' && m.params.text === 'hello'));
    await b.act({ action: 'keys', key: 'enter' });
    check('Windows: Enter is a real key press', asked.filter((m) => m.method === 'Input.dispatchKeyEvent').map((m) => m.params.type).join() === 'keyDown,keyUp');
    await b.picture('/x/shot.png');
    check('Windows: the picture comes from WebView2 and is saved', String(written['/x/shot.png']) === 'png!');
  }
  {
    const { b, asked } = fakeShell('linux');
    await b.open('https://example.com/');
    await b.act({ action: 'click', n: 3 });
    await b.act({ action: 'type', n: 2, text: 'hello' });
    check('elsewhere: no DevTools; the page\'s own script clicks and types', !asked.some((m) => m.op === 'cdp') && asked.some((m) => m.js === JS_CLICK(3)) && asked.some((m) => m.js === JS_TYPE(2, 'hello')));
    await b.picture('/x/s.png');
    check('Linux: the window program takes the picture', asked.some((m) => m.op === 'shot' && m.file === '/x/s.png'));
    let bad = '';
    try { await b.act({ action: 'keys', key: 'f13' }); } catch (e) { bad = e.message; }
    check('an unknown key is refused in plain words', /doesn't press "f13"/.test(bad));
    await b.forget();
    check('forget closes the window and clears its folder', asked.at(-1).op === 'forget' && !b.isOpen());
  }
  { const { okUrlFor } = await import('../electron/browser-scripts.cjs'); const ok = okUrlFor('http://127.0.0.1:1777');
    check('Bob\'s own address is told apart by its port, not its first letters', !ok('http://127.0.0.1:1777/lab.html') && ok('http://127.0.0.1:17770/') && !ok('file:///etc/passwd')); }
  check('tracker block patterns cover the site and its subdomains', trackerPatterns(['ads.example', 'x.com/track']).join() === '*://ads.example/*,*://*.ads.example/*,*://x.com/track*,*://*.x.com/track*');
  check('typed text is passed as data, never as script', JS_TYPE(1, '"); alert(1); ("').includes(JSON.stringify('"); alert(1); ("')) && JS_KEY(null, 'Enter').includes('document.activeElement'));
}

// ---------- the shell's own files ----------
{
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const main = fs.readFileSync(path.join(root, 'light', 'shell', 'src', 'main.rs'), 'utf8').replace(/\r\n/g, '\n');
  check('the window program reads the same tag', main.includes('const TAG: &str = "\\u{1}bob ";'));
  check('the window program handles every ask the brain sends', ['"open"', '"reveal"', '"url"', '"copy"', '"show"', '"window"', '"quit"', '"restart"', '"problem"', '"pick"', '"message"', '"busy"', '"busy-done"', '"login-get"', '"login"', '"ask-key"', '"browser"'].every((k) => main.includes(k)));
  check('only Bob\'s own pages show in his windows', /on_navigation/.test(main) && /is_bob\(u, &c1\)/.test(main));
  check('quick view is read once, when Bob opens', /!core\.window_said\.swap\(true/.test(main) && /core\.quick\.load\(Ordering::SeqCst\) && \(hidden \|\| quick_open/.test(main));
  check('the brain\'s show opens full Bob; the tray shows quick view', main.includes('"show" => { let a = app.clone(); let _ = app.run_on_main_thread(move || show_full(&a)); }') && /fn show_main[\s\S]{0,300}quick_open\(app, &core, false\)/.test(main));
  check('quick view closes with Bob Light (--owned)', main.includes('cmd.arg("--owned");'));
  check('the ask key opens quick view\'s ask box when it\'s on', /fn toggle_ask[^\n]*\n    if core\.quick\.load\(Ordering::SeqCst\) && quick_open\(app, core, true\)/.test(main));
  check('--headless starts only the brain (Terminal Bob)', /if std::env::args\(\)\.any\(\|a\| a == "--headless"\) \{\n\s+if let Err\(e\) = start_core/.test(main));
  const term = fs.readFileSync(path.join(root, 'light', 'term', 'src', 'main.rs'), 'utf8').replace(/\r\n/g, '\n');
  check('Terminal Bob starts Bob with no window when none answers, and closes him on leaving', term.includes('.arg("--headless")') && /fn leave|let leave = /.test(term) && term.includes('c.kill()'));
  const talk = fs.readFileSync(path.join(root, 'light', 'talk', 'src', 'chat.rs'), 'utf8').replace(/\r\n/g, '\n');
  check('no picture emoji in quick view or Terminal Bob', talk.includes('0x1F000..=0x1FAFF'));
  const quick = fs.readFileSync(path.join(root, 'light', 'quick', 'src', 'main.rs'), 'utf8').replace(/\r\n/g, '\n');
  check('quick view exits when Bob Light has gone', /if owned \{ std::process::exit\(0\); \}/.test(quick));
  check('quick view has no console window on Windows', /^#!\[cfg_attr\(not\(debug_assertions\), windows_subsystem = "windows"\)\]$/m.test(quick));
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  check('Bob.exe still starts with Electron (Bob Light is off by default)', pkg.main === 'electron/main.cjs' && pkg.scripts.start === 'electron .');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

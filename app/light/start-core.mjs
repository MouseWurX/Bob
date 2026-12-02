// Bob Light (off by default; see light/README.md): Bob's brain (src/server.js) in plain Node, started by the small
// Tauri window program (light/shell). It does what electron/main.cjs does before the brain loads (find Bob's home,
// set BOB_AGENT_DIR, BOB_CONFIG, BOB_APP_DIR), and lends the brain the same globalThis.bob* helpers, but each one
// asks the window program over this process's stdin and stdout instead of calling Electron.
//
// The talk is one JSON object per line. Lines Bob's brain prints itself pass through untouched; ours start with
// "\u0001bob " so they can never be confused with a log line. The window program answers on stdin: {"id":n,"value":...}.
//
// Lent here: bobShell, bobPick, bobQuit, bobShow, bobWindow, bobHome (the first-run question and Move Bob's things,
// electron/home-setup.cjs), bobRoute (src/route-fetch.js), bobGlobalAsk, bobLoginItem and bobBrowser (light/browser.mjs).
// Still missing, and the
// brain copes as it does for `npm run server`: picture thumbnails (bobImage: FFmpeg or plain files instead).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

// Bob's files: BOB_APP_ROOT (set by the window program, which may sit beside Bob.exe with this file in its own
// light folder), else the app folder this file is in.
const root = process.env.BOB_APP_ROOT || path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'package.json'));
const { readHomeFrom, badHomeLine, stripBom } = require('./electron/home-json.cjs');

const TAG = '\u0001bob ';

// The same folder Electron calls appData: %APPDATA%, ~/Library/Application Support, or ~/.config.
export function appDataDir(env = process.env, platform = process.platform, home = os.homedir()) {
  if (platform === 'win32') return env.APPDATA || path.join(home, 'AppData', 'Roaming');
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support');
  return env.XDG_CONFIG_HOME || path.join(home, '.config');
}

// Same rule as electron/main.cjs findNearbyHome: a folder above the program with an "inn" folder in it.
export function findNearbyHome(exeDir, { exists = fs.existsSync, isDir = (d) => fs.statSync(d).isDirectory() } = {}) {
  let dir = exeDir;
  for (let i = 0; i < 5; i++) {
    const inn = path.join(dir, 'inn');
    if (exists(inn) && isDir(inn)) {
      const cfgFile = [path.join(dir, 'bob', 'config.json'), path.join(dir, 'config.json')].find((f) => exists(f));
      return { agentDir: dir, ...(cfgFile ? { config: cfgFile } : {}) };
    }
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return {};
}

// Where Bob's things are, the same way Bob.exe finds them (electron/main.cjs setUpHome). Returns one of:
//   { agentDir, config, source, home }   found
//   { ask: true, home }                  a fresh computer: ask where (electron/home-setup.cjs askForHome)
//   { move: true, home, file }           a move of Bob's things is waiting (electron/home-setup.cjs finishMove)
//   { problem }                          home.json can't be read: stop, never guess
export function findHome({ exeDir, env = process.env, platform = process.platform, exists = fs.existsSync, read, defaultHome } = {}) {
  const files = [path.join(exeDir, 'home.json'), path.join(appDataDir(env, platform), 'Bob', 'home.json')];
  const r = readHomeFrom(files, { exists, ...(read ? { read } : {}) });
  if (r.bad) return { problem: badHomeLine(r) };
  let home = r.home;
  if (!home.agentDir) home = { ...findNearbyHome(exeDir, { exists, isDir: () => true }), ...home };
  if (home.agentDir && home.moveTo) return { move: true, home, file: r.file || '' };
  let agentDir = home.agentDir || env.BOB_AGENT_DIR || '';
  if (!agentDir && defaultHome && exists(path.join(defaultHome, 'inn'))) agentDir = defaultHome;
  if (!agentDir) return { ask: true, home };
  return { agentDir, config: home.config || path.join(agentDir, 'config.json'), source: home.source || '', home };
}

// The questions electron/home-setup.cjs asks, shown by the window program.
export function bridgeUi(bridge) {
  return {
    message: async ({ type = 'info', title = 'Bob', message = '', detail = '', buttons = ['OK'] } = {}) => Number(await bridge.ask({ do: 'message', kind: String(type), title: String(title), message: String(message), detail: String(detail), buttons: buttons.slice(0, 2).map(String) })) || 0,
    pickFolder: async ({ title = '' } = {}) => String(await bridge.ask({ do: 'pick', folder: true, title: String(title), filters: [] }) || ''),
    busy: (html) => { bridge.tell({ do: 'busy', html: String(html) }); return () => bridge.tell({ do: 'busy-done' }); },
    error: (text) => bridge.ask({ do: 'message', kind: 'error', title: 'Bob', message: String(text), detail: '', buttons: ['OK'] })
  };
}

// The helpers the brain borrows from Bob's window, sent to the window program. `write` is where the lines go.
export function makeBridge({ write = (s) => process.stdout.write(s), exit = (c) => process.exit(c) } = {}) {
  let next = 0;
  const waiting = new Map();
  const tell = (msg) => write(TAG + JSON.stringify(msg) + '\n');
  const ask = (msg, ms = 10 * 60 * 1000) => new Promise((resolve) => {
    const id = ++next;
    const t = setTimeout(() => { waiting.delete(id); resolve(''); }, ms);
    waiting.set(id, (v) => { clearTimeout(t); resolve(v); });
    tell({ ...msg, id });
  });
  const answer = (line) => {
    let m; try { m = JSON.parse(line); } catch { return; }
    if (m && typeof m.id === 'number' && waiting.has(m.id)) { const f = waiting.get(m.id); waiting.delete(m.id); f(m.value ?? ''); }
  };
  const quit = () => { tell({ do: 'quit' }); setTimeout(() => exit(0), 300); };
  const restart = () => { tell({ do: 'restart' }); setTimeout(() => exit(0), 300); };
  const globals = {
    bobShell: {
      openPath: (f) => { tell({ do: 'open', path: String(f) }); return Promise.resolve(''); },
      showItemInFolder: (f) => tell({ do: 'reveal', path: String(f) }),
      copy: (text) => tell({ do: 'copy', text: String(text).slice(0, 2e6) }),
      openUrl: (url) => (/^(?:vscode|cursor|vscodium):\/\/file\//.test(String(url)) ? tell({ do: 'url', url: String(url) }) : null)
    },
    bobPick: async ({ title = '', filters, folder = false } = {}) => String(await ask({ do: 'pick', title: String(title), folder: Boolean(folder), filters: !folder && Array.isArray(filters) ? filters : [] }) || ''),
    bobQuit: quit,
    // Settings, Quiet hours and shortcut: the window program takes the key and opens the ask box (public/ask.html).
    bobGlobalAsk: (g, port) => {
      const key = g && g.on === true && typeof g.key === 'string' ? g.key.slice(0, 60) : '';
      tell({ do: 'ask-key', key, port: Number(port) || 7777 });
      return { ok: true, key };
    },
    // Launch at start-up (src/autostart.js reads it at once, so the window program's answer is kept here).
    bobLoginItem: { on: false, get() { return this.on; }, set(on) { this.on = Boolean(on); tell({ do: 'login', on: this.on }); } },
    bobShow: () => tell({ do: 'show' }),
    bobWindow: {
      apply: (s) => tell({ do: 'window', tray: Boolean(s?.tray), lightWindow: s?.lightWindow === true, quickView: s?.quickView === true }),
      quick: true, // Bob Light can show quick view (light/quick); Settings shows its switch only here
      front: (which) => { tell({ do: 'show', which: String(which || '') }); return true; },
      bar: () => {} // Bob Light keeps the system title bar: the page's bar colours have nothing to paint
    }
  };
  return { globals, answer, tell, ask, quit, restart };
}

async function main() {
  const exeDir = process.env.BOB_APP_DIR || root;
  const { defaultHome } = await import(pathToFileURL(path.join(root, 'src', 'platform.js')).href);
  const homeSetup = require('./electron/home-setup.cjs');
  const bridge = makeBridge();
  const ui = bridgeUi(bridge);
  // Answers from the window program come in on stdin from the very start (the first-run question needs them).
  let line = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => { line += d; let i; while ((i = line.indexOf('\n')) >= 0) { bridge.answer(line.slice(0, i)); line = line.slice(i + 1); } });
  process.stdin.on('end', () => { try { globalThis.bobCleanExit?.(); } catch {} process.exit(0); }); // the window program is gone: so is Bob

  const appData = appDataDir();
  const homeFile = () => homeSetup.homeFileFor({ exeDir, appData });
  const writeHome = (h) => { const f = homeFile(); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(h, null, 1)); return f; };
  let found = findHome({ exeDir, defaultHome: defaultHome() });
  if (found.problem) { await ui.error(found.problem); bridge.quit(); return; }
  if (found.move) {
    await homeSetup.finishMove(found.home, found.file || homeFile(), ui);
    found = findHome({ exeDir, defaultHome: defaultHome() });
  }
  if (found.ask) {
    const { suggestedHome, homeProblem, synced, cloudWarning } = await import(pathToFileURL(path.join(root, 'src', 'home.js')).href);
    const agentDir = await homeSetup.askForHome(suggestedHome(), (d) => homeProblem(d), { synced, cloudWarning }, ui);
    try { writeHome({ ...found.home, agentDir }); } catch (e) { await ui.error(`I couldn't note where my things are (${e.message}). I'll use ${agentDir} this time.`); }
    found = { agentDir, config: found.home.config || path.join(agentDir, 'config.json'), source: found.home.source || '', home: found.home };
  }
  if (found.problem || !found.agentDir) { await ui.error(found.problem || 'I couldn\'t work out where my things are.'); bridge.quit(); return; }
  const agentDir = found.agentDir;
  fs.mkdirSync(agentDir, { recursive: true });
  if (!fs.existsSync(found.config)) fs.copyFileSync(path.join(root, 'config.example.json'), found.config);
  process.env.BOB_AGENT_DIR = agentDir;
  process.env.BOB_CONFIG = found.config;
  process.env.BOB_APP_DIR = exeDir;
  if (found.source) process.env.BOB_SOURCE = found.source;
  let port = 7777;
  try { port = Number(JSON.parse(stripBom(fs.readFileSync(found.config, 'utf8'))).port) || 7777; } catch {}

  Object.assign(globalThis, bridge.globals);
  globalThis.bobLoginItem.on = (await bridge.ask({ do: 'login-get' }, 5000)) === true;
  // "Bob's home folder" in Settings: the move is noted in home.json and done at the next start (above), as in Bob.exe.
  globalThis.bobHome = {
    file: homeFile(),
    move: (to) => { writeHome({ ...(readHomeFrom([homeFile()]).home || {}), agentDir, moveTo: to }); bridge.restart(); },
    restart: bridge.restart
  };
  // Private web's route without Chromium: Bob's own SOCKS5 / http proxy code (src/route-fetch.js).
  globalThis.bobRoute = (await import(pathToFileURL(path.join(root, 'src', 'route-fetch.js')).href)).makeNodeRoute();

  // The Browser hand's window: a second web view in Bob Light (light/browser.mjs, light/shell/src/browser.rs).
  // An older Bob beside the kit may lack its page scripts: then the Browser hand says it's unavailable, as without one.
  try {
    const { makeLightBrowser } = await import('./browser.mjs');
    globalThis.bobBrowser = makeLightBrowser({ ask: bridge.ask, base: `http://127.0.0.1:${port}`, root });
  } catch (e) { console.error(`Bob Light: no browser window for the Browser hand (${e.message}).`); }

  bridge.tell({ do: 'starting', port });
  await import(pathToFileURL(path.join(root, 'src', 'server.js')).href);
  bridge.tell({ do: 'ready', port });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { process.stdout.write(TAG + JSON.stringify({ do: 'problem', text: `I couldn't start: ${e.message}` }) + '\n'); setTimeout(() => process.exit(1), 300); });
}

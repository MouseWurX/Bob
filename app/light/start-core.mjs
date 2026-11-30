// Bob Light (off by default; see light/README.md): Bob's brain (src/server.js) in plain Node, started by the small
// Tauri window program (light/shell). It does what electron/main.cjs does before the brain loads (find Bob's home,
// set BOB_AGENT_DIR, BOB_CONFIG, BOB_APP_DIR), and lends the brain the same globalThis.bob* helpers, but each one
// asks the window program over this process's stdin and stdout instead of calling Electron.
//
// The talk is one JSON object per line. Lines Bob's brain prints itself pass through untouched; ours start with
// "\u0001bob " so they can never be confused with a log line. The window program answers on stdin: {"id":n,"value":...}.
//
// What isn't lent stays missing, and the brain already copes, exactly as it does for `npm run server`:
// the Browser hand (bobBrowser), Private web's route (bobRoute), picture thumbnails (bobImage, FFmpeg/plain
// files instead), the global Ask shortcut (bobGlobalAsk) and Launch at start-up (bobLoginItem).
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

// Where Bob's things are. Bob Light never asks the first-run question: a home has to exist already (opened once
// with Bob.exe, or BOB_AGENT_DIR set). Returns { agentDir, config, source } or { problem }.
export function findHome({ exeDir, env = process.env, platform = process.platform, exists = fs.existsSync, read, defaultHome } = {}) {
  const files = [path.join(exeDir, 'home.json'), path.join(appDataDir(env, platform), 'Bob', 'home.json')];
  const r = readHomeFrom(files, { exists, ...(read ? { read } : {}) });
  if (r.bad) return { problem: badHomeLine(r) };
  let home = r.home;
  if (!home.agentDir) home = { ...findNearbyHome(exeDir, { exists, isDir: () => true }), ...home };
  if (home.moveTo) return { problem: 'A move of my things is waiting. Open me once with Bob.exe to finish it, then Bob Light works again.' };
  let agentDir = home.agentDir || env.BOB_AGENT_DIR || '';
  if (!agentDir && defaultHome && exists(path.join(defaultHome, 'inn'))) agentDir = defaultHome;
  if (!agentDir) return { problem: 'I don\'t know where my things are yet. Open me once with Bob.exe, pick my home folder there, and Bob Light can use it after that.' };
  return { agentDir, config: home.config || path.join(agentDir, 'config.json'), source: home.source || '' };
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
    bobShow: () => tell({ do: 'show' }),
    bobWindow: {
      apply: (s) => tell({ do: 'window', tray: Boolean(s?.tray) }),
      front: (which) => { tell({ do: 'show', which: String(which || '') }); return true; },
      bar: () => {} // Bob Light keeps the system title bar: the page's bar colours have nothing to paint
    }
  };
  return { globals, answer, tell, ask, quit, restart };
}

async function main() {
  const exeDir = process.env.BOB_APP_DIR || root;
  const { defaultHome } = await import(pathToFileURL(path.join(root, 'src', 'platform.js')).href);
  const found = findHome({ exeDir, defaultHome: defaultHome() });
  const bridge = makeBridge();
  if (found.problem) { bridge.tell({ do: 'problem', text: found.problem }); setTimeout(() => process.exit(2), 300); return; }
  fs.mkdirSync(found.agentDir, { recursive: true });
  if (!fs.existsSync(found.config)) fs.copyFileSync(path.join(root, 'config.example.json'), found.config);
  process.env.BOB_AGENT_DIR = found.agentDir;
  process.env.BOB_CONFIG = found.config;
  process.env.BOB_APP_DIR = exeDir;
  if (found.source) process.env.BOB_SOURCE = found.source;
  let port = 7777;
  try { port = Number(JSON.parse(stripBom(fs.readFileSync(found.config, 'utf8'))).port) || 7777; } catch {}

  Object.assign(globalThis, bridge.globals);
  // Moving Bob's things is finished by Bob.exe at its next start, so Bob Light only notes it and says so.
  globalThis.bobHome = { file: '', restart: bridge.restart };
  let line = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => { line += d; let i; while ((i = line.indexOf('\n')) >= 0) { bridge.answer(line.slice(0, i)); line = line.slice(i + 1); } });
  process.stdin.on('end', () => { try { globalThis.bobCleanExit?.(); } catch {} process.exit(0); }); // the window program is gone: so is Bob

  bridge.tell({ do: 'starting', port });
  await import(pathToFileURL(path.join(root, 'src', 'server.js')).href);
  bridge.tell({ do: 'ready', port });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { process.stdout.write(TAG + JSON.stringify({ do: 'problem', text: `I couldn't start: ${e.message}` }) + '\n'); setTimeout(() => process.exit(1), 300); });
}

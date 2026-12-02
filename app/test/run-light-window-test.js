// Nov 30 2026: "Light window" (off unless switched on; electron/light-window.cjs). Sound inside Bob's main program,
// read from config.json before Electron is ready, and Bob's page resting while he's in the tray. Nothing on the real
// computer is read: files and timers are fakes passed in.
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { earlyConfigPath, lightWindowOn, oldDefaultHome, makePageRest, BLANK, REST_AFTER_MS } = require('../electron/light-window.cjs');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' ' + extra : ''}`); };
const P = (...a) => path.join(path.sep, ...a);

// ---------- which config.json, before Electron is ready ----------
check('BOB_CONFIG wins', earlyConfigPath({ env: { BOB_CONFIG: P('c.json') } }) === P('c.json'));
check('home.json config', earlyConfigPath({ home: { agentDir: P('h'), config: P('x', 'c.json') }, env: {} }) === P('x', 'c.json'));
check('home.json folder', earlyConfigPath({ home: { agentDir: P('h') }, env: {} }) === path.join(P('h'), 'config.json'));
check('a Bob folder above the program', earlyConfigPath({ nearby: { agentDir: P('n') }, env: {} }) === path.join(P('n'), 'config.json'));
check('BOB_AGENT_DIR', earlyConfigPath({ env: { BOB_AGENT_DIR: P('a') } }) === path.join(P('a'), 'config.json'));
check('the old default, only when it has an inn', earlyConfigPath({ env: {}, oldDefault: P('o'), exists: (f) => f === path.join(P('o'), 'inn') }) === path.join(P('o'), 'config.json') && earlyConfigPath({ env: {}, oldDefault: P('o'), exists: () => false }) === '');
check('old default home, as src/platform.js says', oldDefaultHome({ LOCALAPPDATA: 'L' }, 'win32', 'H') === path.join('L', 'Bob') && oldDefaultHome({}, 'linux', P('h')) === P('h', '.local', 'share', 'bob'));

// ---------- the switch ----------
check('on only when true', lightWindowOn('c', { read: () => '﻿{"lightWindow":true}' }) === true && lightWindowOn('c', { read: () => '{"lightWindow":"yes"}' }) === false);
check('off by default, and when unreadable or unknown', lightWindowOn('c', { read: () => '{}' }) === false && lightWindowOn('c', { read: () => '{bad' }) === false && lightWindowOn('', {}) === false);

// ---------- resting the page ----------
const fakeWin = () => {
  const w = { visible: true, destroyed: false, loads: [], isVisible: () => w.visible, isDestroyed: () => w.destroyed, webContents: { loadURL: (u) => w.loads.push(u) } };
  return w;
};
const fakeTimers = () => { const t = { list: [] }; t.set = (f, ms) => { const h = { f, ms, live: true }; t.list.push(h); return h; }; t.clear = (h) => { h.live = false; }; t.fire = () => { for (const h of t.list.splice(0)) if (h.live) h.f(); }; return t; };
{
  const w = fakeWin(), t = fakeTimers();
  let on = false;
  const r = makePageRest({ win: w, base: 'http://127.0.0.1:7777', on: () => on, setTimer: t.set, clearTimer: t.clear });
  w.visible = false; r.hidden(); t.fire();
  check('switch off: the page never rests', w.loads.length === 0 && !r.resting());
  on = true; r.hidden();
  check('waits two minutes in the tray first', t.list[0]?.ms === REST_AFTER_MS && REST_AFTER_MS === 120000);
  t.fire();
  check('then the page is swapped for a blank one', r.resting() && w.loads[0] === BLANK && BLANK.startsWith('data:text/html'));
  r.shown();
  check('opening Bob loads his page again', !r.resting() && w.loads[1] === 'http://127.0.0.1:7777/');
  r.shown();
  check('opening again while awake loads nothing more', w.loads.length === 2);
}
{
  const w = fakeWin(), t = fakeTimers();
  const r = makePageRest({ win: w, base: 'b', on: () => true, setTimer: t.set, clearTimer: t.clear });
  w.visible = false; r.hidden(); w.visible = true; r.shown(); t.fire();
  check('opened within two minutes: no rest, nothing reloaded', w.loads.length === 0 && !r.resting());
  w.visible = false; r.hidden(); w.visible = true; t.fire();
  check('visible when the time comes: no rest', w.loads.length === 0);
  w.visible = false; w.destroyed = true; r.hidden(); t.fire();
  check('a closed window is left alone', w.loads.length === 0);
}

// ---------- wired in ----------
{
  const main = fs.readFileSync(path.join(root, 'electron', 'main.cjs'), 'utf8').replace(/\r\n/g, '\n');
  check('sound moves inside Bob only with the switch on', /if \(lightWin\.lightWindowOn\(early\)\) app\.commandLine\.appendSwitch\('disable-features', 'AudioServiceOutOfProcess'\)/.test(main));
  check('the switch is read before the window exists', main.indexOf('lightWindowOn(early)') < main.indexOf('app.whenReady()'));
  check('tucking into the tray starts the rest; showing ends it', /pageRest\?\.hidden\(\)/.test(main) && /win\.on\('show', \(\) => pageRest\?\.shown\(\)\)/.test(main));
  const cfg = fs.readFileSync(path.join(root, 'src', 'config.js'), 'utf8');
  check('lightWindow is a saved setting', /'lightWindow'/.test(cfg));
  const { windowState } = await import('../src/app-icon.js');
  check('the window hears about it, off by default', windowState({}).lightWindow === false && windowState({ lightWindow: true }).lightWindow === true);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

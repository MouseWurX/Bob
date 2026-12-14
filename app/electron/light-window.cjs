// "Light window" (Settings, Bob himself; off unless switched on). Two ways Bob's own window gives memory back to the
// brain, which matters most where the graphics share the computer's memory (a Legion Go, a laptop without its own card):
//   1. Sound runs inside Bob's main program instead of a helper program of its own (Chromium's audio service). The
//      helper stays open for good once anything has played; on the laptop it held 94 MB. Read before Bob's window
//      exists, since Chromium decides this at start-up: a change shows the next time Bob opens.
//   2. Resting the page: when Bob has been tucked into the tray for REST_AFTER_MS, his page is swapped for a blank one,
//      so Chromium closes the page's program and the graphics it held. Opening him again loads his page fresh (his
//      chats, jobs and settings live in his brain, so nothing is lost but an unsent message being typed, and "Hey Bob"
//      listening stops while he rests).
const fs = require('node:fs');
const path = require('node:path');

const REST_AFTER_MS = 2 * 60 * 1000;
const BLANK = 'data:text/html;charset=utf-8,' + encodeURIComponent('<!doctype html><title>Bob</title><body style="background:#121212"></body>');
const stripBom = (t) => String(t ?? '').replace(/^﻿/, '');

// Where Bob's config.json is, worked out without waiting (before Electron is ready). home: what home.json says (or {}).
// Only the cases that need no question: home.json, a Bob folder above the program, BOB_CONFIG/BOB_AGENT_DIR, the old default.
function earlyConfigPath({ home = {}, nearby = {}, env = process.env, oldDefault = '', exists = fs.existsSync } = {}) {
  if (env.BOB_CONFIG) return env.BOB_CONFIG;
  const h = home.agentDir ? home : { ...nearby, ...home };
  if (h.config) return h.config;
  const dir = h.agentDir || env.BOB_AGENT_DIR || (oldDefault && exists(path.join(oldDefault, 'inn')) ? oldDefault : '');
  return dir ? path.join(dir, 'config.json') : '';
}

// Is the switch on? Anything unreadable counts as off.
function lightWindowOn(configFile, { read = (f) => fs.readFileSync(f, 'utf8') } = {}) {
  if (!configFile) return false;
  try { return JSON.parse(stripBom(read(configFile))).lightWindow === true; } catch { return false; }
}

// The old default home (src/platform.js defaultHome), for before Electron and the brain are loaded.
function oldDefaultHome(env = process.env, platform = process.platform, home = require('node:os').homedir()) {
  if (platform === 'win32') return path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Bob');
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Bob', 'home');
  return path.join(env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'bob');
}

// Resting the page. win: Bob's main window (only webContents.loadURL, getURL, isVisible, isDestroyed are used).
// on(): is the switch on right now. Timers are passed in so tests run without waiting.
function makePageRest({ win, base, on = () => false, after = REST_AFTER_MS, setTimer = setTimeout, clearTimer = clearTimeout, log = () => {} }) {
  let timer = null, resting = false;
  const alive = () => win && !win.isDestroyed();
  return {
    hidden() {
      if (!on() || resting || !alive()) return;
      if (timer) clearTimer(timer);
      timer = setTimer(() => {
        timer = null;
        if (!on() || !alive() || win.isVisible()) return;
        resting = true;
        log('light window: resting the page while Bob is in the tray');
        win.webContents.loadURL(BLANK);
      }, after);
    },
    shown() {
      if (timer) { clearTimer(timer); timer = null; }
      if (!resting || !alive()) return;
      resting = false;
      log('light window: waking the page');
      win.webContents.loadURL(base + '/');
    },
    resting: () => resting
  };
}

module.exports = { REST_AFTER_MS, BLANK, earlyConfigPath, lightWindowOn, oldDefaultHome, makePageRest };

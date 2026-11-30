// Harness extras (items 62 to 72 of "100 more ways to make Bob better"). Every switch here is off unless the owner
// turns it on. This file only names and cleans the settings; each feature lives in its own file:
//   crashCatcher  "Catch crashes"                         src/crash-catch.js   (a short report, no chat words)
//   safeStart     "Safe start after two crashes"  src/crash-catch.js   (every opt-in switch off, one button back)
//   settingsUndo  "Settings undo (last 20)"     src/settings-undo.js (each with Put it back)
//   (no switch)   the Health page                         src/health.js        (a page you open; it only looks)
//   quietHours    "Quiet hours"                           src/quiet-hours.js   (no pop-ups, sounds or check-ins)
//   chatPlaces    "Per-chat engine cache" src/chat-places.js (engine memory saved per chat)
//   contextNoReload "Resize chat memory without reloading" src/llamacpp.js resizeInPlace (Brain Engine 0035)
//   quickFollowUps   "Quick follow-ups in long chats"                src/toolbox.js quickFollowUpsOn (the engine keeps its reading)
//   weeklyReport  "Weekly stats"          src/weekly.js        (counts only, never words)
//   globalAsk     "Global shortcut"              electron/main.cjs + public/ask.html
//   tryFromHere   "Try from here"                         src/try-from-here.js (a copy of the chat up to a message)
//   pinMessages   "Pin messages"                          src/pins.js          (kept in mind however long the chat)
//   guestChat     "Guest chats"                           src/guest-chat.js    (nothing saved, no memory)
//   fadeChat      "Fade old messages"                     src/fade-chat.js     (old turns leave the chat; hide or delete)
//   amnesiaOffer  "Amnesia mode"                    src/amnesia.js       (turning it off forgets the stretch)
//   amnesiaMade, amnesiaAutoOff: Amnesia mode's two choices (keep or delete what he made; turn off by itself)

import { cleanFade, fadeWords, FADE_PICKS } from './fade-chat.js';
import { cleanAmnesiaAuto, AMNESIA_AUTO } from './amnesia.js';

export const HARNESS_KEYS = ['crashCatcher', 'safeStart', 'settingsUndo', 'weeklyReport', 'quietHours', 'globalAsk', 'chatPlaces', 'contextNoReload', 'quickFollowUps', 'tryFromHere', 'pinMessages', 'guestChat', 'fadeChat', 'amnesiaOffer', 'amnesiaMade', 'amnesiaAutoOff'];
const SWITCHES = ['crashCatcher', 'safeStart', 'settingsUndo', 'weeklyReport', 'chatPlaces', 'contextNoReload', 'quickFollowUps', 'tryFromHere', 'pinMessages', 'guestChat', 'amnesiaOffer'];

// The keys a person can pick for "Global shortcut", as Electron names them, and as Help shows them.
export const ASK_KEYS = [
  ['CommandOrControl+Shift+Space', 'Ctrl+Shift+Space'],
  ['CommandOrControl+Space', 'Ctrl+Space'],
  ['CommandOrControl+Alt+B', 'Ctrl+Alt+B'],
  ['Alt+Shift+B', 'Alt+Shift+B']
];
export const ASK_DEFAULT = ASK_KEYS[0][0];
export const QUIET_DEFAULT = { on: false, from: '22:00', to: '07:00' };

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const cleanTime = (v, d) => (typeof v === 'string' && TIME.test(v.trim()) ? v.trim() : d);

export function cleanHarness(key, v) {
  if (key === 'chatPlaces') return v !== false; // Nov 24: on unless turned off (lossless)
  if (SWITCHES.includes(key)) return v === true;
  if (key === 'quietHours') {
    const q = v && typeof v === 'object' ? v : {};
    return { on: q.on === true, from: cleanTime(q.from, QUIET_DEFAULT.from), to: cleanTime(q.to, QUIET_DEFAULT.to) };
  }
  if (key === 'fadeChat') return cleanFade(v);
  if (key === 'amnesiaMade') return v === 'delete' ? 'delete' : 'keep';
  if (key === 'amnesiaAutoOff') return cleanAmnesiaAuto(v);
  if (key === 'globalAsk') {
    const g = v && typeof v === 'object' ? v : {};
    return { on: g.on === true, key: ASK_KEYS.some(([k]) => k === g.key) ? g.key : ASK_DEFAULT };
  }
  return undefined;
}

// What the Settings panels show (public/harness.js). Nothing here is a secret.
export function harnessView(cfg = {}) {
  const out = {};
  for (const k of HARNESS_KEYS) out[k] = cleanHarness(k, cfg[k]);
  out.askKeys = ASK_KEYS.map(([key, label]) => ({ key, label }));
  out.fadePicks = FADE_PICKS.map(([minutes, label]) => ({ minutes, label }));
  out.amnesiaAuto = AMNESIA_AUTO.map(([minutes, label]) => ({ minutes, label }));
  return out;
}

// Plain names for the Settings undo list and Bob's own settings readout.
export const HARNESS_LABELS = {
  crashCatcher: 'Catch crashes', safeStart: 'Safe start after two crashes', settingsUndo: 'Settings undo (last 20)',
  weeklyReport: 'Weekly stats', quietHours: 'Quiet hours', globalAsk: 'Global shortcut',
  chatPlaces: 'Per-chat engine cache', contextNoReload: 'Resize chat memory without reloading', quickFollowUps: 'Quick follow-ups in long chats', tryFromHere: 'Try from here', pinMessages: 'Pin messages', guestChat: 'Guest chats',
  fadeChat: 'Fade old messages', amnesiaOffer: 'Amnesia mode', amnesiaMade: 'Things he made while Amnesia mode was on', amnesiaAutoOff: 'Turn Amnesia mode off by itself after'
};

export function harnessNow(cfg = {}) {
  const v = harnessView(cfg);
  const on = (x) => (x ? 'on' : 'off');
  return [
    `${HARNESS_LABELS.crashCatcher}: ${on(v.crashCatcher)}`, `${HARNESS_LABELS.safeStart}: ${on(v.safeStart)}`, `${HARNESS_LABELS.settingsUndo}: ${on(v.settingsUndo)}`,
    `${HARNESS_LABELS.quietHours}: ${v.quietHours.on ? `${v.quietHours.from} to ${v.quietHours.to}` : 'off'}`,
    `${HARNESS_LABELS.weeklyReport}: ${on(v.weeklyReport)}`,
    `${HARNESS_LABELS.globalAsk}: ${v.globalAsk.on ? (ASK_KEYS.find(([k]) => k === v.globalAsk.key) || ASK_KEYS[0])[1] : 'off'}`,
    `${HARNESS_LABELS.chatPlaces}: ${on(v.chatPlaces)}`, `${HARNESS_LABELS.contextNoReload}: ${on(v.contextNoReload)}`, `${HARNESS_LABELS.quickFollowUps}: ${on(v.quickFollowUps)}`, `${HARNESS_LABELS.tryFromHere}: ${on(v.tryFromHere)}`,
    `${HARNESS_LABELS.pinMessages}: ${on(v.pinMessages)}`, `${HARNESS_LABELS.guestChat}: ${on(v.guestChat)}`,
    `${HARNESS_LABELS.fadeChat}: ${v.fadeChat.on ? `after ${fadeWords(v.fadeChat.minutes)}, ${v.fadeChat.mode === 'delete' ? 'deleted' : 'hidden'}` : 'off'}`,
    `${HARNESS_LABELS.amnesiaOffer}: ${on(v.amnesiaOffer)}`
  ].join('; ');
}

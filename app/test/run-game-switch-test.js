// Dec 6 (the owner: "If a game launches he should gracefully switch to gaming mode"): src/game-switch.js. Nothing here
// reads the real computer: the card reading and Bob are fakes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gameStep, gameSwitchOn, startGameSwitch, GAME_GONE_READS, enterLine } from '../src/game-switch.js';
import { HELP } from '../public/help-content.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra && !ok ? ' -> ' + extra : ''}`); };
const here = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => fs.readFileSync(path.join(here, '..', f), 'utf8').replace(/\r\n/g, '\n');

check('on unless switched off', gameSwitchOn({}) && !gameSwitchOn({ gameSwitch: false }));
let r = gameStep({}, 'StarCitizen, 9.1 GB', {});
check('a game on the card: into Gaming', r.act === 'enter' && r.state.inGame);
r = gameStep({}, 'StarCitizen, 9.1 GB', r.state);
check('still playing: nothing more', r.act === null && r.state.inGame);
r = gameStep({}, '', r.state);
check('one reading without the game is not enough (a loading screen)', r.act === null && r.state.inGame && GAME_GONE_READS === 2);
r = gameStep({}, '', r.state);
check('gone two readings in a row: back to Normal', r.act === 'leave' && !r.state.inGame);
check('switched off: never acts', gameStep({ gameSwitch: false }, 'Game, 8 GB', {}).act === null);
check('the 🎮 button pressed by hand: left alone', gameStep({ gamingLock: true }, 'Game, 8 GB', {}).act === null);
check('the chat line says what happened and that jobs wait', /Gaming/.test(enterLine('X, 1 GB')) && /Tasks/.test(enterLine('X, 1 GB')));

// the watcher against a fake Bob
{ const said = [], modes = []; let held = 'Game, 8 GB', fn = null;
  const brain = { cfg: {}, gameBusy: async () => held, gameMode: async (on) => modes.push(on), broadcast: (m) => said.push(m.text), log: () => {} };
  const w = startGameSwitch(brain, { timers: { setInterval: (f) => { fn = f; return { unref() {} }; }, clearInterval: () => {} } });
  await w.tick(); held = ''; await w.tick(); await w.tick();
  check('the watcher puts Bob in Gaming, then back, saying so each time', JSON.stringify(modes) === '[true,false]' && said.length === 2, JSON.stringify(modes));
  check('it runs on a timer', typeof fn === 'function'); w.stop(); }

const bl = read('src/brain-loading.js');
check('Gaming by itself parks the running job, stops the reply and clears the card', /async gameMode\(on\)[\s\S]{0,600}j\.parked = true[\s\S]{0,200}this\.stop\(\)[\s\S]{0,700}unloadAll/.test(bl));
check('it never undoes a session the person picked', /currentSession\(this\.cfg\)\.id !== 'light'\) return; \/\/ the person took over/.test(bl));
check('tests never start the watcher (it reads the card)', /if \(!IN_TEST\) startGameSwitch\(brain\)/.test(read('src/server.js')));
check('Settings has the switch', /sswitch\('gameSwitch'/.test(read('public/cellar-pages.js')));
check('Help, glossary and FAQ', HELP.some((h) => h.id === 'faq-game-switch') && /<dt>Game switch<\/dt>/.test(read('public/help-content.js')));
{ const { sessionBrains, gamingBrainWanted } = await import('../src/sessions.js');
  const cfg = { oneBrain: true, models: { bob: 'big', small: 'q4b' }, sessionBrains: { gaming: 'q4b' } };
  check('One brain: no Gaming brain unless a game plugin asks for one', typeof sessionBrains === 'function' ? sessionBrains(cfg).gaming === '' && sessionBrains({ ...cfg, gamingBrainFor: { 'star-citizen': true } }).gaming !== '' : gamingBrainWanted({ gamingBrainFor: { x: true } }) && !gamingBrainWanted({}));
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

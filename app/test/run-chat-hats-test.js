// Who answers in a chat (src/chat-hats.js) and Bob's own chats as chat heads (src/chat-heads.js), Dec 13 2026:
// the pick is kept per chat, a real turn in a chat wearing a hat goes straight to that copy (no front-desk turn),
// guests and chat heads' own chats never wear one, the heads list the newest chats with their hat and whether Bob is
// working there, the pages show both, and Help, the glossary and the FAQ explain them.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Brain } from '../src/brain.js';
import { hatFor, setHat, hatsView, ownChat, isHat, hatLabel, hatChoices, hatsFile } from '../src/chat-hats.js';
import { chatHeads, chatHue, CHAT_HEADS, testChat } from '../src/chat-heads.js';
import { markCleared } from '../src/fade-chat.js';
import { chatFile } from '../src/chats.js';
import { HATS } from '../src/persona.js';
import { HELP } from '../public/help-content.js';
import { hatTip } from '../public/chat-hat.js';
import { mineSub, mineWords } from '../public/net-overlay.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra && !ok ? ' -> ' + extra : ''}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 3000) => { for (let i = 0; i < ms / 20; i++) { if (f()) return true; await wait(20); } return false; };
const here = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => fs.readFileSync(path.join(here, '..', f), 'utf8').replace(/\r\n/g, '\n');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-chat-hats-'));
const agentDir = path.join(tmp, 'Agent'), innDir = path.join(agentDir, 'inn'), dataDir = path.join(innDir, 'bob');
fs.mkdirSync(dataDir, { recursive: true });

// ---------- The pick, per chat ----------
{
  const cfg = { dataDir };
  check('the choices are plain Bob and every hat Bob has', hatChoices()[0].id === '' && hatChoices()[0].label === 'Bob' && hatChoices().slice(1).map((c) => c.id).join() === Object.keys(HATS).join());
  check('hats have plain names', hatLabel('tinker') === 'Coding' && hatLabel('scout') === 'Research' && hatLabel('') === 'Bob' && hatLabel('bobcat') === 'Bob');
  check('only real hats count (no made-up ones)', isHat('tinker') && !isHat('bobcat') && !isHat('reader') && !isHat('toString') && !isHat(''));
  check('no pick: Bob answers', hatFor(cfg, 'chat-1') === '');
  check('picking a hat keeps it for that chat only', setHat(cfg, 'chat-1', 'tinker') === 'tinker' && hatFor(cfg, 'chat-1') === 'tinker' && hatFor(cfg, 'chat-2') === '');
  setHat(cfg, 'chat-2', 'scout');
  check('each chat keeps its own', hatFor(cfg, 'chat-1') === 'tinker' && hatFor(cfg, 'chat-2') === 'scout');
  check('Bob again clears it', setHat(cfg, 'chat-1', '') === '' && hatFor(cfg, 'chat-1') === '' && !('chat-1' in JSON.parse(fs.readFileSync(hatsFile(cfg), 'utf8'))));
  let err = '';
  try { setHat(cfg, 'chat-3', 'bobcat'); } catch (e) { err = e.message; }
  check('an unknown hat is refused', /don't have that hat/.test(err) && hatFor(cfg, 'chat-3') === '');
  check('guests, Bob-Net guests, chat heads and Telegram never wear one', !ownChat('guest-net-0123456789ab') && !ownChat('guest-discord-x') && !ownChat('head-claude') && !ownChat('telegram') && ownChat('main') && ownChat('chat-1'));
  err = ''; try { setHat(cfg, 'head-gemini', 'tinker'); } catch (e) { err = e.message; }
  check('a chat head\'s chat can\'t pick one', /Someone else answers/.test(err));
  fs.writeFileSync(hatsFile(cfg), JSON.stringify({ 'head-claude': 'tinker', 'chat-9': 'gone' }));
  check('a stray pick in the file is ignored', hatFor(cfg, 'head-claude') === '' && hatFor(cfg, 'chat-9') === '');
  check('a chat id is made safe', (() => { setHat(cfg, '../../x', 'ledger'); return Object.keys(JSON.parse(fs.readFileSync(hatsFile(cfg), 'utf8'))).every((k) => /^[a-zA-Z0-9-]+$/.test(k)); })());
  setHat(cfg, 'chat-2', 'scout');
  const v = hatsView(cfg, 'chat-2');
  check('the page sees the pick and the choices', v.hat === 'scout' && v.canWear === true && v.choices.length === hatChoices().length);
  check('the page hides the menu where someone else answers', hatsView(cfg, 'head-claude').canWear === false);
  fs.rmSync(hatsFile(cfg), { force: true });
}

// ---------- A real turn ----------
{
  const cfg = { agentDir, innDir, dataDir, settingsFile: path.join(dataDir, 'settings.json'), readRoots: [innDir], readOnlyRoots: [], recycleBin: false, userName: 'Sam',
    models: { bob: 'big:latest', quick: 'small:latest', tinker: 'coder:latest' }, engine: 'ollama', ollamaUrl: 'http://127.0.0.1:1', session: 'normal', autoSession: false };
  const brain = new Brain(cfg, () => {});
  clearInterval(brain.reminderTimer);
  brain.ensureModel = async (m) => m; brain.fitCtx = async () => 8192; brain.recall = async () => '';
  const seen = [];
  brain.engine = { chat: async (opts) => { seen.push({ model: opts.model, sys: opts.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n'), names: (opts.tools || []).map((t) => t.function.name) }); return { role: 'assistant', content: 'done' }; },
    unloadAll: async () => [], loaded: async () => [], unload: async () => [], isLoaded: async () => true };
  const run = async (chat, text, extra = {}) => { const before = seen.length; const { jobId } = brain.enqueue(chat, text, [], 'low', extra); await until(() => ['done', 'failed'].includes(brain.queue.find((j) => j.id === jobId)?.state)); return seen.slice(before); };

  let calls = await run('plain', 'fix the bug in my login page');
  check('no hat: Bob\'s front desk answers first, with his copies at hand', calls[0]?.model === 'big:latest' && calls[0].names.includes('ask_specialist'), JSON.stringify(calls.map((c) => c.model)));
  setHat(cfg, 'coding', 'tinker');
  calls = await run('coding', 'fix the bug in my login page');
  check('wearing Coding: the workbench copy answers straight away, no front-desk turn', calls.length >= 1 && calls.every((c) => c.model === 'coder:latest') && /workbench copy/.test(calls[0].sys), JSON.stringify(calls.map((c) => c.model)));
  const kept = brain.session('coding');
  check('its answer is kept as Bob\'s words in that chat', kept.at(-1)?.role === 'assistant' || kept.some((m) => m.role === 'assistant' && /done/.test(String(m.content))));
  calls = await run('plain', 'hello again');
  check('other chats stay plain Bob', calls[0]?.model === 'big:latest');
  setHat(cfg, 'coding', '');
  calls = await run('coding', 'hello');
  check('Bob again: plain Bob answers in that chat', calls[0]?.model === 'big:latest');
}

// ---------- Bob's own chats as chat heads ----------
{
  const sessionsDir = path.join(tmp, 'sessions');
  fs.mkdirSync(sessionsDir, { recursive: true });
  const cfg = { dataDir, sessionsDir };
  const chat = (id, text, at) => { fs.writeFileSync(chatFile(cfg, id), JSON.stringify([{ role: 'user', content: text, at }, { role: 'assistant', content: 'ok', at }])); };
  const ats = {};
  ['main', 'chat-1', 'chat-2', 'chat-3', 'chat-4', 'head-claude', 'guest-net-0123456789ab', 'ask-box', 'telegram'].forEach((id, i) => { chat(id, `talk about ${id}`, 1000 + i); ats[id] = 1000 + i; });
  setHat(cfg, 'chat-3', 'ledger');
  const stat = (f) => ats[path.basename(f, '.json')] ?? 0;
  const heads = chatHeads(cfg, { stat, busy: (id) => id === 'chat-4' });
  check(`the newest ${CHAT_HEADS} of your own chats, newest first`, heads.map((h) => h.id).join() === 'chat-4,chat-3,chat-2,chat-1', heads.map((h) => h.id).join());
  check('never a chat head\'s, a guest\'s, the Ask box\'s or Telegram\'s chat', !heads.some((h) => /^(head-|guest-)|^ask-box$|^telegram$/.test(h.id)));
  check('each has its title, its colour and its hat', heads.find((h) => h.id === 'chat-3').title === 'talk about chat-3' && heads.find((h) => h.id === 'chat-3').hat === 'ledger' && heads.find((h) => h.id === 'chat-3').hatLabel === 'Spreadsheets' && heads.every((h) => h.hue === chatHue(h.id)));
  check('busy while Bob works there', heads.find((h) => h.id === 'chat-4').busy === true && heads.find((h) => h.id === 'chat-1').busy === false);
  const withMain = chatHeads(cfg, { stat, now: 'main' });
  check('the chat you\'re in always has a head', withMain.some((h) => h.id === 'main') && withMain.length === CHAT_HEADS);
  check('a colour of its own, the same every time', chatHue('chat-1') === chatHue('chat-1') && chatHue('chat-1') !== chatHue('chat-2') && chatHue('x') >= 0 && chatHue('x') < 360);
  // Dec 14: old test chats, empty chats and cleared chats take no head; the chat you're in always keeps its own.
  ['test-1', 'lab-run', 'guppi-test', 'trial-D5b-050629'].forEach((id, i) => { chat(id, `test ${id}`, 2000 + i); ats[id] = 2000 + i; });
  fs.writeFileSync(chatFile(cfg, 'chat-5'), '[]'); ats['chat-5'] = 3000;
  chat('chat-6', 'old talk', 1); ats['chat-6'] = 3001; markCleared(cfg, 'chat-6', 3001);
  const clean = chatHeads(cfg, { stat });
  check('test chats are passed over', !clean.some((h) => testChat(h.id)) && clean.map((h) => h.id).join() === 'chat-4,chat-3,chat-2,chat-1', clean.map((h) => h.id).join());
  check('a test chat is known by its id, a real one isn\'t mistaken for it', ['test', 'test2', 'test-1', 'lab-run', 'guppi-test', 'trial-D5b-050629', 'retest-3', 'bench-x'].every(testChat) && !['main', 'chat-1', 'latest', 'latest-news', 'testing-ideas', 'contest', 'label', 'labrador'].some(testChat));
  check('empty and cleared chats are passed over', !clean.some((h) => h.id === 'chat-5' || h.id === 'chat-6'));
  chat('chat-7', 'new after clear', 4000); ats['chat-7'] = 4000; markCleared(cfg, 'chat-7', 10);
  check('a chat talked in after Clear chat comes back', chatHeads(cfg, { stat })[0]?.id === 'chat-7');
  for (const open of ['test-1', 'chat-5', 'chat-6']) {
    const h = chatHeads(cfg, { stat, now: open });
    check(`the chat you're in keeps its head even when it's ${open === 'test-1' ? 'a test chat' : open === 'chat-5' ? 'empty' : 'cleared'}`, h.some((x) => x.id === open) && h.length === CHAT_HEADS, h.map((x) => x.id).join());
  }
  check('the tip says who answers and whether he\'s working', mineSub({ busy: true, hat: 'tinker', hatLabel: 'Coding' }) === 'Bob is working here · Coding answers here' && mineWords({ title: 'Tea', busy: false }) === 'Tea: Your chat with Bob');
}

// ---------- Pages and Help ----------
{
  const html = read('public/index.html');
  check('the 🎩 Answers menu sits next to Effort', /id="hatPick"[^>]*hidden><span class="lbl">🎩 Answers<\/span> <select id="hatSel" aria-label="Who answers in this chat">/.test(html));
  const app = read('public/app.js');
  check('the menu follows the chat you open', (app.match(/hatPicker\.load\(\)/g) || []).length >= 3);
  check('the tip says what a pick does', /every message in this chat/.test(hatTip('Coding', 'tinker')) && /hands jobs to his hats/.test(hatTip('Bob', '')));
  const server = read('src/server.js');
  check('the server reads and sets the pick, and sends the heads', /p === '\/api\/chat-hat'/.test(server) && /setHat\(cfg,/.test(server) && /chatHeads\(cfg,/.test(server) && /\{ \.\.\.view, mine \}/.test(server));
  const overlay = read('public/net-overlay.js');
  check('the heads show with Bob-Net icons off, and open their chat', /const heads = \(\) => \[\.\.\.\(view\.mine \|\| \[\]\)/.test(overlay) && /if \(s\.kind === 'mine'\) \{ if \(session\(\) !== s\.it\.id\) open\(s\.it\.id\)/.test(overlay));
  check('no dangling "Milestone 14" notes that promise what isn\'t there', !/Milestone 14/.test(read('src/brain-hats.js') + read('src/brain-run-on.js')));
  const page = HELP.find((e) => e.id === 'chat-hat');
  check('Help explains it in Bob\'s voice, with every hat and where it doesn\'t reach', page && ['🎩 Answers', 'Coding', 'Spreadsheets', 'Research', 'Images &amp; video', 'Review', 'Android', 'guest chat'].every((w) => page.html.includes(w)) && /\bI\b|\bme\b/.test(page.html));
  check('the FAQ has it', HELP.some((e) => e.id === 'faq-chat-hat' && e.group === 'FAQ'));
  const glossary = HELP.map((e) => e.html).join('\n');
  check('the glossary has Hat, and Chat head names your chats', /<dt>Hat<\/dt>/.test(glossary) && /<dt>Chat head<\/dt><dd>[^<]*your newest chats with me/.test(glossary));
  check('the chat heads Help names your own chats, and which don\'t get a head', /Your chats with me/.test(HELP.find((e) => e.id === 'net-overlay').html) && /old test chats don't get one/.test(HELP.find((e) => e.id === 'net-overlay').html));
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

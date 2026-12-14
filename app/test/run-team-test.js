// Helpers in their own chats (src/team.js, Dec 13 2026): a hat job goes to a helper chat of its own (a chat the owner
// gave that hat, else a new one), runs on the main brain, helpers and Bob share a team board, and when the round's
// last helper finishes the answers come back to the main chat as one job. On unless switched off; Help, glossary, FAQ.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { teamOn, readTeams, pickHelperChat, sendToHelper, helperFinished, teamBoard, teamNotes, helperFits, cleanTo, boardText, notesFor, teamOf, memberName, backText, BOB } from '../src/team.js';
import { hatFor, setHat } from '../src/chat-hats.js';
import { midJobFits } from '../src/mid-job.js';
import { awayPlan } from '../src/share-jobs.js';
import { GUEST_BLOCKED } from '../src/guest-chat.js';
import { NEVER } from '../src/claude-door.js';
import { TOOL_KINDS } from '../src/tool-kinds.js';
import { SETTING_KEYS } from '../src/config.js';
import { HELP } from '../public/help-content.js';
import { buildTools } from '../src/tools.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra && !ok ? ' -> ' + extra : ''}`); };
const throws = (f, re) => { try { f(); return false; } catch (e) { return re.test(e.message); } };

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-team-'));
const cfg = { dataDir, userName: 'Sam' };
const sessions = new Map();
const queued = [];
const brain = {
  cfg, logs: [],
  log(k, t) { this.logs.push(`${k}: ${t}`); },
  session(id) { if (!sessions.has(id)) sessions.set(id, []); return sessions.get(id); },
  enqueue(sessionId, text, attach, effort, extra) { const j = { id: `j${queued.length + 1}`, sessionId, text, effort, ...extra, at: Date.now() }; queued.push(j); return { jobId: j.id }; }
};
const said = [];
const ctxFor = (sessionId, job = { id: 'main1', effort: 'low' }) => ({ sessionId, job, emit: (e) => said.push(e) });
brain.session('main').push({ role: 'user', content: 'Build me a scraper and find the docs' });

// ---------- Switch ----------
check('on unless switched off', teamOn({}) && teamOn({ helperChats: true }) && !teamOn({ helperChats: false }));
check('it is a saved setting', SETTING_KEYS.includes('helperChats'));

// ---------- When the handoff goes to a helper ----------
check('a normal chat job sends to a helper', helperFits(cfg, ctxFor('main')));
check('never from a helper (one level), a guest, a side job or a head', !helperFits(cfg, ctxFor('main', { id: 'x', helper: { team: 'm' } })) && !helperFits(cfg, ctxFor('guest-1')) && !helperFits(cfg, ctxFor('main', { id: 'x', side: true })) && !helperFits(cfg, ctxFor('head-claude')) && !helperFits(cfg, ctxFor('main', null)));
check('off: runs inline as before', !helperFits({ ...cfg, helperChats: false }, ctxFor('main')));

// ---------- Picking the chat ----------
setHat(cfg, 'mine-old', 'tinker'); setHat(cfg, 'mine-new', 'tinker');
const touched = (id) => ({ 'mine-old': 1, 'mine-new': 2 })[id] || 0;
const p1 = pickHelperChat(cfg, 'main', 'tinker', { touched });
check('a chat the owner gave that hat is used first, newest first', p1.chat === 'mine-new' && p1.yours === true, JSON.stringify(p1));
const p2 = pickHelperChat(cfg, 'main', 'scout', { touched });
check('no chat with that hat: a new helper chat', p2.made && /^helper-scout-[a-f0-9]{6}$/.test(p2.chat), JSON.stringify(p2));

// ---------- Sending ----------
const c1 = ctxFor('main');
const r1 = sendToHelper(brain, { hat: 'tinker', task: 'Write scraper.py' }, c1);
check('the job is queued in the helper chat, marked as a helper job', queued[0].sessionId === 'mine-new' && queued[0].helper.team === 'main' && queued[0].helper.hat === 'tinker' && /Write scraper\.py/.test(queued[0].text) && /Coding helper/.test(queued[0].text));
check('Bob is told to carry on, not to do it himself, and the turn does not end', /Don't do the sent parts yourself/.test(r1) && c1.sentToHelper === true);
check('the chat says where it went', said.some((e) => e.type === 'announce' && /Coding helper/.test(e.text)));
check('the owner\'s own chat keeps its hat', hatFor(cfg, 'mine-new') === 'tinker');
const r2 = sendToHelper(brain, { hat: 'scout', task: 'Find the API docs' }, ctxFor('main'));
const scoutChat = queued[1].sessionId;
check('a new helper chat wears its hat', /^helper-scout-/.test(scoutChat) && hatFor(cfg, scoutChat) === 'scout');
check('the second send says who else is working', /Coding is also working/.test(r2), r2);
check('the same hat again reuses the team\'s helper', pickHelperChat(cfg, 'main', 'tinker').chat === 'mine-new');
check('another main chat can\'t take this team\'s helper', pickHelperChat(cfg, 'other', 'tinker', { touched }).chat === 'mine-old');
check('teams: main and members known', teamOf(cfg, scoutChat) === 'main' && teamOf(cfg, 'main') === 'main' && memberName(cfg, 'main') === BOB && memberName(cfg, scoutChat) === 'Research');
check('bad hat or empty task refused', throws(() => sendToHelper(brain, { hat: 'chef', task: 'x' }, ctxFor('main')), /Unknown hat/) && throws(() => sendToHelper(brain, { hat: 'tinker', task: ' ' }, ctxFor('main')), /Say what/));

// ---------- The board ----------
const helperJob = { id: queued[0].id, helper: queued[0].helper, at: Date.now() - 1000, effort: 'low' };
const hctx = { sessionId: 'mine-new', job: helperJob };
const b1 = teamBoard(brain, { say: 'Which site should the scraper target?', to: 'Research' }, hctx);
check('a helper leaves a note for another by name', /Note left for Research/.test(b1) && readTeams(cfg).teams.main.board.at(-1).from === 'Coding');
const sctx = { sessionId: scoutChat, job: { id: queued[1].id, helper: queued[1].helper, at: Date.now() - 5000 } };
const n1 = teamNotes(cfg, sctx);
check('the note reaches Research between its steps, once', /Coding: Which site/.test(n1) && teamNotes(cfg, sctx) === '');
check('Coding doesn\'t get its own note back', teamNotes(cfg, { ...hctx, teamSeen: 0 }) === '');
check('names: Bob, a hat by name or id, else everyone', cleanTo('bob', { helpers: { tinker: 'a' } }) === 'Bob' && cleanTo('coding', { helpers: { tinker: 'a' } }) === 'Coding' && cleanTo('tinker', { helpers: { tinker: 'a' } }) === 'Coding' && cleanTo('', {}) === 'all');
check('the board shows notes for that member and to all', /Coding to Research/.test(boardText(readTeams(cfg).teams.main.board, 'Research')) && !/Coding to Research/.test(boardText([{ from: 'Coding', to: 'Research', text: 'x' }], 'Spreadsheets')));
check('notesFor skips old and own notes', notesFor([{ from: 'A', at: 1, text: 'x' }, { from: 'B', at: 5, text: 'y' }], 'A', 2).length === 1);
check('no team: the board says how to start one', throws(() => teamBoard(brain, {}, { sessionId: 'lonely' }), /no team yet/));

// ---------- Answers come back ----------
brain.session('mine-new').push({ role: 'assistant', content: 'Wrote C:\\work\\scraper.py and ran it: 40 rows.' });
const back1 = helperFinished(brain, { ...helperJob, state: 'done' });
check('one helper done, one still working: nothing goes back yet', back1 === null && queued.length === 2);
brain.session(scoutChat).push({ role: 'assistant', content: 'Docs at https://example.org/api, rate limit 10/s.' });
helperFinished(brain, { id: queued[1].id, helper: queued[1].helper, state: 'done', effort: 'low' });
const back = queued[2];
check('the last one done: one job back to the main chat with every answer', back?.sessionId === 'main' && back.fromHelpers === true && /scraper\.py/.test(back.text) && /rate limit/.test(back.text) && /not from Sam/.test(back.text));
check('a finished round starts clean', readTeams(cfg).teams.main.open.length === 0 && readTeams(cfg).teams.main.back.length === 0);
check('a failed helper is said plainly', /did not finish|failed/.test(backText([{ hat: 'tinker', task: 't', answer: '', ok: false, state: 'failed' }], [])));
check('a job that isn\'t a helper\'s does nothing', helperFinished(brain, { id: 'zz', state: 'done' }) === null);

// ---------- The queue and Bob-Net ----------
check('helper jobs and answers back are never taken mid-job', !midJobFits({}, { id: 'm' }, { helper: { team: 'main' } }) && !midJobFits({}, { id: 'm' }, { fromHelpers: true }));
const netBrain = { cfg: { share: { borrow: { jobs: true, bobs: [{ name: 'Laptop' }], when: 'never' } } }, guestBigBrain: () => true };
const research = { id: 'r', kind: 'research', text: 'find docs', helper: { team: 'main', hat: 'scout' } };
const plan = awayPlan(netBrain, research, { can: { web: true, chat: true, research: true }, webOn: true, laneBusy: true });
check('a helper that can leave goes to a free Bob before it waits here', plan?.why === 'busy', JSON.stringify(plan));
check('the same job not from a helper waits here as before', awayPlan(netBrain, { ...research, helper: undefined }, { can: {}, webOn: true, laneBusy: true }) === null);

// ---------- Tool wiring ----------
const tools = buildTools(cfg);
check('team_board is a tool, its kind is known', Boolean(tools.team_board?.schema) && TOOL_KINDS.team_board?.risk === 'change');
check('ask_specialist ends the turn only when it ran inline', tools.ask_specialist.endsTurn({}, { sentToHelper: true }) === false && tools.ask_specialist.endsTurn({}, {}) === true);
check('never for guests or the Claude door', GUEST_BLOCKED.has('team_board') && NEVER.has('team_board'));

// ---------- Help ----------
const help = (id) => HELP.find((h) => h.id === id);
check('Help, FAQ and glossary explain it', Boolean(help('helper-chats')) && Boolean(help('faq-helper-chats')) && /<dt>Helper<\/dt>/.test(help('glossary').html));
check('Help says where the switch is and what platforms', /Helpers in their own chats/.test(help('helper-chats').html) && /Windows, Mac, Linux and Android/.test(help('helper-chats').html));

fs.rmSync(dataDir, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);

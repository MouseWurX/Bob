// Helpers in their own chats (src/team.js, Dec 13 2026): a hat job goes to a helper chat of its own (a chat the owner
// gave that hat, else a new one), runs on the main brain, helpers and Bob share a team board, and when the round's
// last helper finishes the answers come back to the main chat as one job. On unless switched off; Help, glossary, FAQ.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { helperState, hasTeams, freeHelperSlot, helperSlots, HELPER_SLOTS, teamOn, readTeams, pickHelperChat, sendToHelper, helperFinished, teamBoard, teamNotes, helperFits, cleanTo, boardText, notesFor, teamOf, memberName, backText, BOB } from '../src/team.js';
import { hatFor, setHat } from '../src/chat-hats.js';
import { midJobFits } from '../src/mid-job.js';
import { awayPlan } from '../src/share-jobs.js';
import { GUEST_BLOCKED } from '../src/guest-chat.js';
import { NEVER } from '../src/claude-door.js';
import { TOOL_KINDS } from '../src/tool-kinds.js';
import { SETTING_KEYS } from '../src/config.js';
import { HELP } from '../public/help-content.js';
import { buildTools } from '../src/tools.js';
import { mineSub } from '../public/net-overlay.js';
import { pathsIn, repoOf, repoIn, openCopy, closeCopy, copyWords } from '../src/helper-copy.js';
import { sendToHelperWithCopy, closeHelperCopyFor } from '../src/team.js';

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
check('no team yet: the team board tool is not handed over', hasTeams(cfg) === false);
const r1 = sendToHelper(brain, { hat: 'tinker', task: 'Write scraper.py' }, c1);
check('the job is queued in the helper chat, marked as a helper job', queued[0].sessionId === 'mine-new' && queued[0].helper.team === 'main' && queued[0].helper.hat === 'tinker' && /Write scraper\.py/.test(queued[0].text) && /Coding helper/.test(queued[0].text));
check('Bob is told to carry on, not to do it himself, and the turn does not end', /Don't do the sent parts yourself/.test(r1) && c1.sentToHelper === true);
check('the chat says where it went', said.some((e) => e.type === 'announce' && /Coding helper/.test(e.text)));
check('the owner\'s own chat keeps its hat', hatFor(cfg, 'mine-new') === 'tinker');
check('once a helper has a job, there is a team (the board tool is handed over)', hasTeams(cfg) === true);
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
const before = queued.length;
const b0 = teamBoard(brain, { say: 'Which folder should scraper.py go in?', to: 'bob' }, hctx);
check('a helper\'s note for Bob wakes Bob in the main chat (once), when he isn\'t busy there', queued.length === before + 1 && queued.at(-1).sessionId === 'main' && queued.at(-1).fromHelpers && /Which folder/.test(queued.at(-1).text) && /team_board \(to: Coding\)/.test(queued.at(-1).text) && /Bob answers on the board|he answers on the board/.test(b0));
queued.pop(); // (that wake isn't part of the rest of this test)
brain.queue = [{ sessionId: 'main', state: 'working' }];
teamBoard(brain, { say: 'Also, CSV or JSON?', to: 'Bob' }, hctx);
check('Bob busy in the main chat: the note waits on the board, no second job', queued.length === before);
brain.queue = [];
const bob = teamBoard(brain, { say: 'Use C:\\work. CSV.', to: 'Coding' }, { sessionId: 'main', job: { id: 'w1' } });
check('Bob\'s answer goes on the board and wakes nobody', /Note left for Coding/.test(bob) && queued.length === before);
check('a helper leaves a note for another by name', /Note left for Research/.test(b1) && readTeams(cfg).teams.main.board.some((x) => x.from === 'Coding' && x.to === 'Research'));
const sctx = { sessionId: scoutChat, job: { id: queued[1].id, helper: queued[1].helper, at: Date.now() - 5000 } };
const n1 = teamNotes(cfg, sctx);
check('the note reaches Research between its steps, once', /Coding: Which site/.test(n1) && teamNotes(cfg, sctx) === '');
{ const mine = teamNotes(cfg, { ...hctx, teamSeen: 0 }); check('Coding gets Bob\'s answer but never its own notes back', /Bob: Use C:/.test(mine) && !/- Coding:/.test(mine), mine); }
check('names: Bob, a hat by name or id, else everyone', cleanTo('bob', { helpers: { tinker: 'a' } }) === 'Bob' && cleanTo('coding', { helpers: { tinker: 'a' } }) === 'Coding' && cleanTo('tinker', { helpers: { tinker: 'a' } }) === 'Coding' && cleanTo('', {}) === 'all');
check('the board shows notes for that member and to all', /Coding to Research/.test(boardText(readTeams(cfg).teams.main.board, 'Research')) && !/Coding to Research/.test(boardText([{ from: 'Coding', to: 'Research', text: 'x' }], 'Spreadsheets')));
check('notesFor skips old and own notes', notesFor([{ from: 'A', at: 1, text: 'x' }, { from: 'B', at: 5, text: 'y' }], 'A', 2).length === 1);
check('no team: the board says how to start one', throws(() => teamBoard(brain, {}, { sessionId: 'lonely' }), /no team yet/));

// ---------- Answers come back ----------
brain.session('mine-new').push({ role: 'assistant', content: 'Wrote C:\\work\\scraper.py and ran it: 40 rows.' });
const back1 = helperFinished(brain, { ...helperJob, state: 'done' });
check('one helper done, one still working: nothing goes back yet', back1 === null && queued.length === 2);
check('head status: the finished helper is done, the other still at work, Bob\'s own chat is no helper', helperState(cfg, 'mine-new')?.done === true && helperState(cfg, scoutChat)?.done === false && helperState(cfg, 'main') === null);
check('a helper\'s head says working, waiting or done', mineSub({ helper: { done: false }, hatLabel: 'Coding', busy: true, state: 'working' }) === 'Coding helper · Working' && mineSub({ helper: { done: false }, hatLabel: 'Research', busy: true, state: 'waiting' }) === 'Research helper · Waiting its turn' && mineSub({ helper: { done: true }, hatLabel: 'Coding' }) === 'Coding helper · Done');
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

// ---------- Side by side: helper slots ----------
check('four slots with helpers on Bob\'s engine (Bob + 3), none elsewhere or off', HELPER_SLOTS === 3 && helperSlots({ engine: 'llamacpp' }) === 3 && helperSlots({ engine: 'ollama' }) === 0 && helperSlots({ engine: 'llamacpp', helperChats: false }) === 0);
const slotBrain = (n, busy = []) => ({ engine: { helperSlotsLoaded: () => n }, turns: new Map(busy.map((l) => [l, {}])) });
check('a helper takes the first free slot', freeHelperSlot(slotBrain(3)) === 1 && freeHelperSlot(slotBrain(3, ['helper-1'])) === 2 && freeHelperSlot(slotBrain(3), new Set(['helper-1', 'helper-2'])) === 3);
check('all busy, or no slots loaded: it waits its turn', freeHelperSlot(slotBrain(3, ['helper-1', 'helper-2', 'helper-3'])) === 0 && freeHelperSlot(slotBrain(0)) === 0 && freeHelperSlot({ turns: new Map() }) === 0);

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
// ---------- A coding helper's own copy (helper-copy.js) ----------
{
  check('paths in the job\'s words, Windows (with spaces) and others', JSON.stringify(pathsIn('Fix C:\\Work Stuff\\Game\\app\\src\\a.js, and /home/sam/web/x.py.')) === JSON.stringify(['C:\\Work Stuff\\Game\\app\\src\\a.js', '/home/sam/web/x.py']));
  const gits = new Set([path.resolve('/home/sam/web'), path.resolve('/data/bob')]);
  const exists = (p) => gits.has(path.dirname(p)) && path.basename(p) === '.git';
  check('the repository is the nearest folder up holding .git', repoOf('/home/sam/web/src/x.py', { exists }) === path.resolve('/home/sam/web') && repoOf('/tmp/none/x', { exists }) === '');
  check('the copies\' own folder never counts', repoIn({ dataDir: '/data/bob' }, 'look at /data/bob/helper-copies/x/a.json', { exists: (p) => p === path.resolve('/data/bob/helper-copies/x/.git') }) === '' && repoIn({ dataDir: '/data/bob' }, 'edit /home/sam/web/a.js', { exists }) === path.resolve('/home/sam/web'));
  const calls = [];
  const run = (code = 0, out = '') => async (g, args) => { calls.push(args.join(' ')); return { code, out }; };
  const c = await openCopy({ dataDir: '/data/inn/bob', innDir: '/data/inn' }, { repo: '/home/sam/web', chat: 'helper-tinker-ab12' }, { run: run(), mkdir: () => {} });
  check('its copy: a worktree on a branch of its own, in Bob\'s inn, where his file tools may write', c.branch === 'bob-helper-helper-tinker-ab12' && c.copy === path.join('/data/inn', 'helper-copies', 'helper-tinker-ab12') && calls.some((a) => /worktree add -B bob-helper-helper-tinker-ab12/.test(a)));
  check('the helper is told to work only in its copy', /never in \/home\/sam\/web/.test(copyWords(c)) && copyWords(c).includes(c.copy));
  let failed = ''; try { await openCopy({ dataDir: '/d' }, { repo: '/r', chat: 'x' }, { run: async (g, a) => ({ code: a.includes('add') ? 128 : 0, out: 'fatal: no HEAD' }), mkdir: () => {} }); } catch (e) { failed = e.message; }
  check('no copy possible: says why', /couldn't make its copy \(fatal: no HEAD\)/.test(failed));
  calls.length = 0;
  const merged = await closeCopy(c, 'Coding helper: fix', { run: run() });
  check('done: committed, merged back, copy and branch removed', /merged into/.test(merged) && calls.some((a) => /merge --no-ff/.test(a)) && calls.some((a) => /worktree remove/.test(a)) && calls.some((a) => /branch -D/.test(a)));
  calls.length = 0;
  const clash = await closeCopy(c, 'x', { run: async (g, a) => { calls.push(a.join(' ')); return { code: a.includes('merge') && !a.includes('--abort') ? 1 : 0, out: '' }; } });
  check('a clash: the merge is undone and the branch keeps the work', /on branch bob-helper-helper-tinker-ab12/.test(clash) && calls.some((a) => /merge --abort/.test(a)) && !calls.some((a) => /branch -D/.test(a)));
  const none = await closeCopy(c, 'x', { run: async (g, a) => ({ code: a.includes('commit') ? 1 : 0, out: 'nothing to commit, working tree clean' }) });
  check('no changes: says so', /changed no files/.test(none));
  // Through the team: a Coding part naming a repository gets a copy; the line rides back with its answer.
  const before = queued.length;
  const cx = ctxFor('copy-main');
  await sendToHelperWithCopy(brain, { hat: 'tinker', task: 'Fix /home/sam/web/a.js' }, cx, { repoIn: () => '/home/sam/web', openCopy: async (cf, o) => ({ repo: o.repo, copy: '/data/bob/helper-copies/x', branch: 'bob-helper-x' }) });
  const cj = queued[before];
  check('the Coding helper\'s job starts with where its copy is', cj && /^## Your own copy/.test(cj.text) && cx.sentToHelper === true);
  await sendToHelperWithCopy(brain, { hat: 'scout', task: 'Read /home/sam/web/README.md' }, cx, { repoIn: () => '/home/sam/web', openCopy: async () => { throw new Error('never'); } });
  check('only Coding gets a copy', !/Your own copy/.test(queued[before + 1].text));
  const job = { id: cj.jobId || cj.id, helper: cj.helper, state: 'done' };
  const line = await closeHelperCopyFor(brain, job, { closeCopy: async () => 'Its changes are merged into /home/sam/web.' });
  check('its work is merged back first, and the line goes on the job', /merged into/.test(line) && job.copyLine === line);
  check('a helper without a copy: nothing to merge', await closeHelperCopyFor(brain, { id: 'zz', helper: { team: 'copy-main' } }) === '');
}
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);

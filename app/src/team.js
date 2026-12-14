// Helpers in their own chats (Dec 13 2026, the owner: "the main chat is kind of the coordinator. The chat heads we spawn
// ... would act as his sub agents. Those would carry the hats. The subagents do the main work, Bob and all subagents
// communicate between each other to coordinate on tasks, and complete in the fastest way possible." Local first.)
//
// With "Helpers in their own chats" on (on unless switched off, the owner's ask), a job Bob hands to one of his hats
// (ask_specialist) no longer runs inside the chat it came from. It goes to a helper chat wearing that hat:
//   - a chat you made and gave that hat yourself (🎩 Answers), the newest one not already busy for another team, else
//   - a new chat of its own ("helper-<hat>-..."), which shows as a chat head under Bob's cube like any other chat.
// The helper works there with all of that hat's tools, in its own chat with its own memory (chat places keep its
// reading, so going back to it doesn't read it all again). The main chat is the coordinator: Bob can send several parts
// to several helpers in one go, and tells you what's underway.
// When the last helper of a round finishes, its answers come back to the main chat as one message, and Bob puts them
// together for you. Helpers never send work on to other helpers (one level, like subagents elsewhere).
//
// The team board: Bob and the helpers of one main chat share a short board (team_board). Any of them can leave a note
// for one member ("Bob", "Coding", "Research"...) or for everyone. A helper reads notes for it between its steps,
// and Bob reads the board when the answers come back. That is how they ask each other things and split the work.
//
// Where the work runs: helper jobs go through Tasks like any job. With Bob-Net "Send jobs" on, a helper job that can
// leave this computer (research, pictures, music...) goes to a free Bob first; work on this computer's files stays
// here. On one PC the jobs take turns on the one loaded brain (same brain, so nothing is swapped).
// Kept in inn\bob\team.json. Works on Windows, Mac, Linux and Android alike (it's chats and the queue only).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { HATS } from './persona.js';
import { PLAIN_HATS } from './brain-words.js';
import { readHats, setHat, ownChat, isHat } from './chat-hats.js';
import { lastTouched, readChat, chatTitle } from './chats.js';
import { isGuestId } from './guest-chat.js';

export const teamOn = (cfg) => cfg?.helperChats !== false;
export const teamFile = (cfg) => path.join(cfg.dataDir, 'team.json');
export const BOARD_MAX = 60; // notes kept per team (oldest go first)
export const NOTE_MAX = 1200; // characters per note
export const ANSWER_MAX = 6000; // characters of a helper's answer carried back to the main chat
export const MAX_TEAMS = 200;
export const HELPER_PREFIX = 'helper-';
export const BOB = 'Bob';

export const hatName = (hat) => (isHat(hat) ? PLAIN_HATS[hat] || HATS[hat].label : '');
const clip = (s, n) => { const t = String(s || '').trim(); return t.length > n ? t.slice(0, n) + ' ...' : t; };

export function readTeams(cfg) {
  try {
    const v = JSON.parse(fs.readFileSync(teamFile(cfg), 'utf8'));
    return v && typeof v === 'object' && !Array.isArray(v) && v.teams && typeof v.teams === 'object' ? v : { teams: {} };
  } catch { return { teams: {} }; }
}
export function writeTeams(cfg, all) {
  const ids = Object.keys(all.teams);
  for (const id of ids.slice(0, Math.max(0, ids.length - MAX_TEAMS))) delete all.teams[id]; // oldest first
  fs.mkdirSync(path.dirname(teamFile(cfg)), { recursive: true });
  fs.writeFileSync(teamFile(cfg) + '.part', JSON.stringify(all));
  fs.renameSync(teamFile(cfg) + '.part', teamFile(cfg));
}
const blank = () => ({ helpers: {}, open: [], back: [], board: [], at: Date.now() });

// The main chat a chat belongs to: itself when it leads a team, its main chat when it's a helper, else ''.
export function teamOf(cfg, chatId, all = readTeams(cfg)) {
  if (all.teams[chatId]) return chatId;
  for (const [main, t] of Object.entries(all.teams)) if (Object.values(t.helpers || {}).includes(chatId)) return main;
  return '';
}
// Who a chat is on its team: "Bob" for the main chat, the hat's name for a helper.
export function memberName(cfg, chatId, all = readTeams(cfg)) {
  const main = teamOf(cfg, chatId, all);
  if (!main) return '';
  if (main === chatId) return BOB;
  const hat = Object.entries(all.teams[main].helpers).find(([, c]) => c === chatId)?.[0];
  return hatName(hat) || 'Helper';
}

// The chat that does this hat's part for this main chat. Order: the team's own helper for that hat; a chat you gave
// that hat yourself that isn't on another team (newest first); a new one.
export function pickHelperChat(cfg, main, hat, { all = readTeams(cfg), hats = readHats(cfg), touched = (id) => lastTouched(cfg, id), newId = () => `${HELPER_PREFIX}${hat}-${crypto.randomBytes(3).toString('hex')}` } = {}) {
  const own = all.teams[main]?.helpers?.[hat];
  if (own) return { chat: own, made: false };
  const taken = new Set(Object.entries(all.teams).flatMap(([m, t]) => [m, ...Object.values(t.helpers || {})]));
  const yours = Object.entries(hats).filter(([id, h]) => h === hat && id !== main && ownChat(id) && !taken.has(id)).map(([id]) => id).reverse(); // the hat picked last first when times tie
  yours.sort((a, b) => touched(b) - touched(a));
  if (yours.length) return { chat: yours[0], made: false, yours: true };
  return { chat: newId(), made: true };
}

// The board as text for one member: notes to them or to everyone, newest last.
export function boardText(board, who = '', { n = 20 } = {}) {
  const mine = (board || []).filter((x) => !who || !x.to || x.to === 'all' || x.to === who || x.from === who).slice(-n);
  if (!mine.length) return '(The team board is empty.)';
  return mine.map((x) => `- ${x.from}${x.to && x.to !== 'all' ? ` to ${x.to}` : ''}: ${x.text}`).join('\n');
}
export function boardPost(cfg, main, { from, to = 'all', text }, all = readTeams(cfg)) {
  const t = all.teams[main];
  if (!t) throw new Error('This chat has no team yet. Send a part of the job to a helper first (ask_specialist).');
  const say = clip(text, NOTE_MAX);
  if (!say) throw new Error('Say what the note is.');
  const note = { from, to: cleanTo(to, t), text: say, at: Date.now(), id: crypto.randomBytes(3).toString('hex') };
  t.board.push(note);
  t.board = t.board.slice(-BOARD_MAX);
  writeTeams(cfg, all);
  return note;
}
// "Bob", "all", or a hat on this team, by its name or id ("coding", "tinker", "Research"...).
export function cleanTo(to, t) {
  const s = String(to || '').trim().toLowerCase();
  if (!s || s === 'all' || s === 'everyone' || s === 'team') return 'all';
  if (s === 'bob' || s === 'main') return BOB;
  for (const hat of Object.keys(t?.helpers || {})) if (s === hat || s === hatName(hat).toLowerCase() || hatName(hat).toLowerCase().startsWith(s)) return hatName(hat);
  return 'all';
}
// Notes for this member newer than `since`, from someone else.
export const notesFor = (board, who, since = 0) => (board || []).filter((x) => x.at > since && x.from !== who && (!x.to || x.to === 'all' || x.to === who));

// The job text a helper gets.
export function helperJobText({ hat, task, mainTitle, board, user = 'the user' }) {
  const name = hatName(hat);
  return [
    `[From Bob, your coordinator, in the main chat "${mainTitle}". You are the ${name} helper on Bob's team, working in your own chat.]`,
    '',
    String(task || '').trim(),
    '',
    `Do this part fully yourself with your tools. Your last reply goes back to Bob, who puts the team's work together for ${user}, so end with what you did, what you found or made (with file paths), and anything left open.`,
    `team_board: leave a note for Bob or another helper when you need something from them or have something they need. Notes for you show up between your steps. You don't send work to other helpers.`,
    '',
    '## Team board so far',
    boardText(board, name)
  ].join('\n');
}

// The message that brings a round's answers back to the main chat.
export function backText(back, board, user = 'the user') {
  const parts = back.map((b) => `### ${hatName(b.hat)} helper${b.ok ? '' : ` (${b.state || 'did not finish'})`}\nAsked: ${clip(b.task, 300)}\n\n${clip(b.answer, ANSWER_MAX) || '(No answer.)'}`);
  return [
    `[Your helpers have finished. This message is from the app, not from ${user}.]`,
    '',
    ...parts,
    '',
    '## Team board',
    boardText(board, BOB),
    '',
    `Put it together for ${user} now: check what the helpers say they did where you can, fix or finish what's missing (send a part back to a helper if it needs more), and answer ${user}.`
  ].join('\n');
}

// Whether ask_specialist goes to a helper chat for this turn.
export function helperFits(cfg, ctx) {
  if (!teamOn(cfg) || !ctx?.sessionId) return false;
  const job = ctx.job;
  if (!job || job.side || job.guest || job.head || job.helper || isGuestId(ctx.sessionId) || !ownChat(ctx.sessionId)) return false;
  return true;
}

// ask_specialist with helpers on: the part goes to that hat's helper chat as a job of its own. Returns the tool's text.
export function sendToHelper(brain, { hat, task }, ctx) {
  const cfg = brain.cfg;
  if (!isHat(hat)) throw new Error(`Unknown hat ${hat}.`);
  const job = String(task || '').trim();
  if (!job) throw new Error('Say what the helper should do.');
  const main = ctx.sessionId;
  const all = readTeams(cfg);
  const pick = pickHelperChat(cfg, main, hat, { all });
  const t = (all.teams[main] ||= blank());
  t.helpers[hat] = pick.chat;
  t.at = Date.now();
  if (!pick.yours) setHat(cfg, pick.chat, hat); // a chat you gave that hat keeps it; a new one wears it so it answers itself
  let mainTitle = 'main chat';
  try { mainTitle = chatTitle(brain.session ? brain.session(main) : readChat(cfg, main)); } catch {}
  const text = helperJobText({ hat, task: job, mainTitle, board: t.board, user: cfg.userName || 'the user' });
  const r = brain.enqueue(pick.chat, text, [], ctx.job?.effort || 'low', { helper: { team: main, hat } });
  if (!r?.jobId) throw new Error(`The ${hatName(hat)} helper couldn't take it: ${r?.answered || 'it was not queued'}.`);
  t.open.push({ job: r.jobId, chat: pick.chat, hat, task: clip(job, 600), at: Date.now() });
  writeTeams(cfg, all);
  ctx.sentToHelper = true;
  const label = hatName(hat);
  brain.log?.('team', `${label} helper (${pick.made ? 'new chat' : pick.yours ? 'your chat with that hat' : 'its chat'}) took a part of the job`);
  ctx.emit?.({ type: 'announce', text: `🧢 Sent to the ${label} helper, in its own chat. Its answer comes back here.` });
  ctx.emit?.({ type: 'helper', chat: pick.chat, hat, label });
  const others = t.open.filter((o) => o.job !== r.jobId).map((o) => hatName(o.hat));
  return `Sent to the ${label} helper. It works in its own chat with its own tools; ${others.length ? `${others.join(', ')} ${others.length === 1 ? 'is' : 'are'} also working. ` : ''}every helper's answer comes back to this chat as one message when they've all finished, and you put it together then. Send any other separate parts to other helpers now (one call each), tell ${cfg.userName || 'the user'} in a line or two what's underway, and stop. Don't do the sent parts yourself.`;
}

// A helper's job ended (done, failed or stopped). When it was the round's last, the answers go back to the main chat.
export function helperFinished(brain, job) {
  const cfg = brain.cfg;
  const main = job?.helper?.team;
  if (!main) return null;
  const all = readTeams(cfg);
  const t = all.teams[main];
  if (!t) return null;
  const open = t.open.find((o) => o.job === job.id);
  if (!open) return null;
  t.open = t.open.filter((o) => o.job !== job.id);
  let answer = '';
  try { const s = brain.session ? brain.session(open.chat) : readChat(cfg, open.chat); answer = String([...s].reverse().find((m) => m.role === 'assistant' && !m.tool_calls?.length && m.content)?.content || ''); } catch {}
  const ok = job.state === 'done';
  t.back.push({ hat: open.hat, chat: open.chat, task: open.task, answer: clip(answer, ANSWER_MAX), ok, state: job.state });
  t.board.push({ from: hatName(open.hat), to: BOB, text: ok ? `Finished: ${clip(answer.replace(/\s+/g, ' '), 300)}` : `Stopped (${job.state}${job.error ? `: ${clip(job.error, 160)}` : ''}).`, at: Date.now(), id: crypto.randomBytes(3).toString('hex') });
  t.board = t.board.slice(-BOARD_MAX);
  let sent = null;
  if (!t.open.length && t.back.length) {
    const text = backText(t.back, t.board, cfg.userName || 'the user');
    t.back = [];
    writeTeams(cfg, all);
    sent = brain.enqueue(main, text, [], job.effort || 'low', { fromHelpers: true });
    brain.log?.('team', 'every helper finished; their answers went back to the main chat');
  } else writeTeams(cfg, all);
  return sent;
}

// Notes on the board for a helper, newer than the last it read: one system note, or ''. ctx.teamSeen remembers.
export function teamNotes(cfg, ctx) {
  const main = ctx?.job?.helper?.team;
  if (!main) return '';
  const all = readTeams(cfg);
  const t = all.teams[main];
  if (!t) return '';
  const who = hatName(ctx.job.helper.hat);
  const fresh = notesFor(t.board, who, ctx.teamSeen || ctx.job.at || 0);
  if (!fresh.length) return '';
  ctx.teamSeen = Math.max(...fresh.map((x) => x.at));
  return `[New on the team board, for you (${who}):\n${fresh.map((x) => `- ${x.from}: ${x.text}`).join('\n')}\nTake these into account and carry on.]`;
}

// team_board: read the board, and leave a note when `say` is given.
export function teamBoard(brain, { say = '', to = 'all' } = {}, ctx) {
  const cfg = brain.cfg;
  if (!teamOn(cfg)) throw new Error('Helpers in their own chats is off (Settings, Brains).');
  const all = readTeams(cfg);
  const main = teamOf(cfg, ctx?.sessionId, all);
  if (!main) throw new Error('This chat has no team yet. Send a part of the job to a helper first (ask_specialist).');
  const who = memberName(cfg, ctx.sessionId, all) || BOB;
  let line = '';
  if (String(say || '').trim()) { const n = boardPost(cfg, main, { from: who, to, text: say }, all); line = `Note left for ${n.to === 'all' ? 'everyone' : n.to}.\n\n`; }
  const t = all.teams[main];
  const working = t.open.map((o) => hatName(o.hat));
  return `${line}Team: Bob (main chat)${Object.keys(t.helpers).length ? `, ${Object.keys(t.helpers).map(hatName).join(', ')}` : ''}. ${working.length ? `Working now: ${working.join(', ')}.` : 'Nobody is working right now.'}\n\n${boardText(t.board, who)}`;
}

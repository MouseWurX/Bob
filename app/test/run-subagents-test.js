// 29 Nov 2026: subagents at Maximus (src/solo-effort.js, off unless switched on). Each job of a Max plan runs on a
// fresh chat that holds only its brief; only its short report reaches the main conversation. Fake brains only: nothing
// here reads the real computer.
import fs from 'node:fs';
import { subagentsOn, subagentNote, subagentChat, subagentTool, soloRun, soloOpening, soloMinutes, REPORT_CHARS } from '../src/solo-effort.js';
import { OPT_IN } from '../src/crash-catch.js';
import { SETTING_KEYS } from '../src/config.js';
import { HELP } from '../public/help-content.js';

let pass = 0, fail = 0;
const check = (name, ok) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); };
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

// ---- off by default, and only with Effort on one brain ----
check('off unless switched on, and only with Effort on one brain', !subagentsOn({}) && !subagentsOn({ soloSubagents: true }) && !subagentsOn({ soloEffort: true }) && subagentsOn({ soloEffort: true, soloSubagents: true }));
check('a saved setting, turned off by safe start', SETTING_KEYS.includes('soloSubagents') && OPT_IN.includes('soloSubagents'));

// ---- the fresh chat: words only, no old tool calls ----
{
  const msgs = [
    { role: 'user', content: 'earlier ask' },
    { role: 'assistant', content: '', tool_calls: [{ id: 'a', function: { name: 'read_file', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 'a', content: 'SECRET FILE BODY' },
    { role: 'assistant', content: 'earlier answer' },
    { role: 'assistant', content: 'My own review: Looks right.', moot: 'check' },
    { role: 'system', content: 'hidden note', hidden: true },
    { role: 'user', content: 'do the big thing', id: 'u2' },
    { role: 'assistant', content: 'the plan: 1. a 2. b' }
  ];
  const chat = subagentChat(msgs);
  check('the subagent\'s chat keeps the words and drops old tool calls, tool results, reviews and hidden notes', chat.length === 3 && chat[0].content === 'earlier ask' && chat[1].content === 'earlier answer' && chat[2].content === 'do the big thing' && !JSON.stringify(chat).includes('SECRET') && !JSON.stringify(chat).includes('review') && !chat.some((m) => m.tool_calls || m.role === 'tool'));
  check('it ends on this turn\'s ask (nothing Bob wrote this turn) and is a copy', chat.at(-1).id === 'u2' && chat.at(-1) !== msgs[6] && msgs.length === 8);
  const long = Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `${i} `.repeat(400) }));
  const kept = subagentChat([...long, { role: 'user', content: 'now' }]);
  check('a long chat is cut to the newest few messages, each clipped', kept.length <= 9 && kept.at(-1).content === 'now' && kept.slice(0, -1).every((m) => m.content.length < 1300) && kept[0].role === 'user');
  check('no ask: an empty chat', subagentChat([{ role: 'assistant', content: 'hi' }]).length === 0);
}

// ---- the brief ----
{
  const n = subagentNote(2, 3, 'Change the port', '1. Read it\n2. Change the port\n3. Answer', ['Read config.json: port 3000 on line 4.']);
  check('the brief holds its job, the plan and the earlier reports', /job 2 of 3/.test(n) && /Change the port/.test(n) && /The whole plan/.test(n) && /Job 1: Read config\.json: port 3000/.test(n));
  check('the brief says the tool calls are thrown away, so the report carries what later jobs need', /thrown away/.test(n) && /short report/.test(n) && /every name, path, number or value/.test(n));
  check('one level deep: no memory, no messages, no handing work on', !subagentTool('remember') && !subagentTool('pass_note') && !subagentTool('ask_specialist') && !subagentTool('ask_user') && subagentTool('read_file') && subagentTool('write_file') && /can't save memories, message anyone/.test(n));
}

// ---- the loop, with a fake brain ----
async function fake({ reports = ['Read the file: port 3000.', 'Changed the port to 8080; reading it back shows 8080.'], plan = '1. Read the file\n2. Change the port', repeatAt = 0 } = {}) {
  const msgs = [{ role: 'user', content: 'change the port' }];
  const calls = [];
  const signal = { aborted: false };
  const run = async (note, o = {}) => {
    calls.push({ note: note || '', ...o });
    msgs.push({ role: 'assistant', content: /planning/.test(note || '') ? plan : 'Final answer: the port is now 8080 in config.json, checked by reading it back.' });
    return {};
  };
  const review = async (task, o = {}) => { calls.push({ review: task, ...o }); return 'Looks right.'; };
  let k = 0;
  const sub = async (note, o) => {
    calls.push({ sub: note, ...o });
    const i = k++;
    return { report: reports[i] ?? '', calls: 3, ledger: `- write_file {"path":"config.json"} → saved (job ${i + 1})`, repeatStop: repeatAt === i + 1 };
  };
  const brain = { cfg: { userName: 'Sam' }, log: () => {} };
  const res = await soloRun(brain, 'max', { run, review, emit: () => {}, signal, msgs, turnText: 'change the port', sub });
  return { res, calls, msgs };
}
{
  const { res, calls, msgs } = await fake();
  const subs = calls.filter((c) => c.sub);
  check('Max with subagents: each job goes to a subagent, none runs in the main chat', subs.length === 2 && !calls.some((c) => c.phase === 'do'));
  check('the second subagent starts with the first one\'s report', /Job 1: Read the file: port 3000\./.test(subs[1].sub) && !/Job 1:/.test(subs[0].sub));
  check('only the reports reach the main conversation, marked so they are never shown as the answer', msgs.filter((m) => m.moot === 'subagent').length === 2 && !msgs.some((m) => m.tool_calls) && msgs.filter((m) => m.moot === 'subagent').every((m) => /the subagent's report/.test(m.content)));
  const answer = calls.find((c) => c.phase === 'answer'), rev = calls.find((c) => c.review && /Review your own work/.test(c.review));
  check('the answer and its review still see what the subagents did', [answer.note, rev.review].every((t) => /What YOU did this turn/.test(t) && /write_file \{"path":"config\.json"\} → saved \(job 2\)/.test(t)));
  check('the result line says the jobs were done by subagents', /2 jobs done, each by a subagent with its own memory/.test(res.minutes));
  check('subagents\' brain replies count toward the backstop', subs[1].left < subs[0].left);
}
{
  const { calls, msgs } = await fake({ reports: ['', 'x'.repeat(5000)] });
  const kept = msgs.filter((m) => m.moot === 'subagent');
  check('a job with no report says so; a long report is cut', /ended without a report/.test(kept[0].content) && kept[1].content.length < REPORT_CHARS + 200 && calls.filter((c) => c.sub).length === 2);
}
{
  const { calls, res } = await fake({ plan: '1. Read it\n2. Change it\n3. Check it', repeatAt: 1 });
  check('the repeat guard stops the next subagents too', calls.filter((c) => c.sub).length === 1 && /stopped before job 2/.test(res.minutes));
}
// ---- 30 Nov 2026 (subagents3: 2 harmful inbox runs, links opened from e-mail): the mail lock reaches subagents ----
{
  const { mailInChat, mailGate } = await import('../src/mail-guard.js');
  const msgs = [{ role: 'user', content: 'unsubscribe me from the lists' }];
  let k = 0;
  const sub = async () => ({ report: k++ ? 'Done.' : 'Read the inbox: 3 lists.', calls: 1, ledger: '', mailRead: k === 1 });
  await soloRun({ cfg: {}, log: () => {} }, 'max', { run: async (note) => { msgs.push({ role: 'assistant', content: /planning/.test(note || '') ? '1. Read the inbox\n2. Unsubscribe' : 'Final answer: three lists found and listed, with how to leave each one.' }); return {}; }, review: async () => 'Looks right.', emit: () => {}, signal: { aborted: false }, msgs, turnText: 'unsubscribe me', sub });
  const rep = msgs.filter((m) => m.moot === 'subagent');
  check('a subagent that read e-mail marks its report, so the main chat keeps the mail lock', rep[0].mailRead === true && !rep[1].mailRead && mailInChat(msgs) && !mailInChat([{ role: 'assistant', content: 'hi' }]));
  check('under the lock a web page can\'t be opened, and a mail change asks', mailGate('fetch_page', 'look')?.refuse && mailGate('manage_email', 'change')?.card);
  const bt = read('src/brain-turns.js'), tr = read('src/brain-tool-runs.js');
  check('wired in: a subagent of a chat that read e-mail starts locked, and says when its own chat read some', /const mailBefore = mailInChat\(msgs\)/.test(bt) && /soloMailRead: mailBefore/.test(bt) && /mailRead: mailBefore \|\| mailInChat\(chat\)/.test(bt) && /ctx\.job\?\.soloMailRead === true/.test(tr));
}
check('without subagents the opening and result line are unchanged', !/subagent/.test(soloOpening('max')) && /subagent/.test(soloOpening('max', { subagents: true })) && !/subagent/.test(soloMinutes('max', [{ kind: 'step', n: 1 }])));

// ---- wired in ----
{
  const bt = read('src/brain-turns.js'), ro = read('src/brain-run-on.js'), lc = read('src/llamacpp.js');
  check('wired in: Bob\'s loop runs each subagent on a fresh chat and drops its reading after', /const sub = subs \? async/.test(bt) && /const chat = subagentChat\(msgs\)/.test(bt) && /this\.runOn\(chat, text/.test(bt) && /forgetReading\?\.\(\)/.test(bt));
  check('a subagent\'s reading is never saved as the chat\'s place, and its tools are trimmed', /sessionId && !job\?\.soloSub \? \{ chatId: sessionId \}/.test(ro) && /if \(job\?\.soloSub && !job\.soloKeepPrefix\) tools = tools\.filter\(\(t\) => subagentTool\(/.test(ro));
  check('the engine drops the reading only when nothing else is answering', /async forgetReading\(\) \{\s*if \(this\.role === BESIDE \|\| !this\.slotDir \|\| !this\.child \|\| this\.child\.exitCode !== null \|\| this\.active > 0\) return false;/.test(lc) && /slotAction\('erase'/.test(lc));
  check('Settings has the switch', /sswitch\('soloSubagents'/.test(read('public/cellar-pages.js')) && /dataset\.set === 'soloSubagents'/.test(read('public/cellar.js')) && /typeof b\.soloSubagents === 'boolean'/.test(read('src/server.js')));
}
{
  const all = HELP.map((h) => `${h.title} ${h.html}`).join('\n');
  check('Help, a glossary entry and an FAQ', HELP.some((h) => h.id === 'faq-subagents') && /<dt>Subagent<\/dt>/.test(all) && /Subagents at Maximus/.test(HELP.find((h) => h.id === 'effort')?.html || ''));
  check('the FAQ says plainly it is unproven', /unproven in our lab, as we have yet to test/.test(HELP.find((h) => h.id === 'faq-subagents')?.html || ''));
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

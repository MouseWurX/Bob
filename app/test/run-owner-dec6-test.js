// The owner's Dec 6 2026 Bob bugs (Bob on Qwen 4 on his 16 GB PC). Everything runs in a temp folder with fakes; nothing
// reads the real computer (drives are passed in, the brain never loads).
//   Autonomy ON still asked: after a file or page was read, every write and command showed a card anyway.
//   Autonomy ON couldn't read or list folders outside the ones in Settings.
//   "Save as lesson" saved a test: the chat now has both, kept apart both ways.
//   Chat memory: Bob stopped with "more than this brain can hold" instead of leaving old chat out.
//   One brain: a hand-off to the Coding copy reloaded the same brain at another size.
//   Qwen 4 asks for its native 1M, and steps down to what fits.
//   No folder-making tool: on by default now.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Brain } from '../src/brain.js';
import { readableRoots, driveRoots } from '../src/read-roots.js';
import { fitContext, dropOld } from '../src/brain-words.js';
import { lessonFor, saveChatLesson, isChatLesson, CHAT_SET } from '../src/chat-lessons.js';
import { saveTest, caseFor } from '../src/my-tests.js';
import { brainDefaults, modelFor, QWEN4_CTX } from '../src/sessions.js';
import { fileActions } from '../src/hands-files.js';
import { launchPlan, splitLine } from '../src/hands-run.js';
import { planGate } from '../src/plan.js';
import { textCalls, noRpcBuild } from '../src/llamacpp.js';
import { NO_THIS_TIME } from '../src/brain-tool-runs.js';
import { applyEdits } from '../src/tools.js';
import { skillsFor, skillsPrompt, SKILL_LIST, skillsOn } from '../src/skills.js';
import { saveCloudKey } from '../src/cloud.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' ' + extra : ''}`); };
const read = (f) => fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', f), 'utf8').replace(/\r\n/g, '\n');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-dec6-'));

// ---- where Bob may read ----
{
  const inn = path.join(tmp, 'inn');
  const base = { innDir: inn, readRoots: [inn] };
  const free = { ...base, hands: { enabled: true, free: true, files: { on: true }, folders: [] } };
  const fake = () => ['C:\\', 'D:\\'];
  check('Autonomy off: only the folders in Settings', readableRoots(base, { drives: fake }).join() === inn);
  check('Autonomy on: every drive too', readableRoots(free, { drives: fake }).includes('C:\\') && readableRoots(free, { drives: fake }).includes('D:\\'));
  check('Autonomy on but Hands stopped (✋): back to the Settings folders', !readableRoots({ ...free, hands: { ...free.hands, held: true } }, { drives: fake }).includes('C:\\'));
  check('drives: every letter there is on Windows, / elsewhere', driveRoots('win32', (p) => p === 'C:\\' || p === 'S:\\').join() === 'C:\\,S:\\' && driveRoots('linux').join() === '/');
}

// ---- Autonomy on the real tool loop ----
{
  const agentDir = path.join(tmp, 'Agent'), innDir = path.join(agentDir, 'inn'), dataDir = path.join(innDir, 'bob');
  fs.mkdirSync(dataDir, { recursive: true });
  const mk = (hands) => ({ agentDir, innDir, dataDir, settingsFile: path.join(dataDir, 'settings.json'), memoryFile: path.join(innDir, 'memory.md'), readRoots: [innDir], readOnlyRoots: [], userName: 'Sam', models: { bob: 'x' }, engine: 'ollama', ollamaUrl: 'http://127.0.0.1:1', webSearch: true, projects: {}, hands });
  fs.writeFileSync(path.join(innDir, 'memory.md'), '');
  for (const [label, hands, wantCard] of [['Autonomy on', { enabled: true, free: true }, false], ['Autonomy off', { enabled: true, free: false }, true]]) {
    const brain = new Brain(mk(hands), () => {});
    clearInterval(brain.reminderTimer);
    const events = [];
    const ctx = { brain, emit: (e) => events.push(e), signal: new AbortController().signal, allowAll: new Set() };
    brain.tools.web_search = { ...brain.tools.web_search, run: async () => 'some page text' };
    await brain.runTool('web_search', { query: 'x' }, ctx);
    const pending = brain.runTool('remember', { fact: 'Sam likes tea' }, ctx);
    await new Promise((r) => setTimeout(r, 40));
    const card = events.find((e) => e.type === 'approval');
    check(`${label}: after reading a page, ${wantCard ? 'remembering still asks' : 'remembering goes ahead without a card'}`, Boolean(card) === wantCard, JSON.stringify(card || null));
    if (card) brain.answerApproval(card.id, false);
    await pending;
  }
  check('the mail lock still asks under Autonomy', /!freeOn\(this\.cfg\)\) \|\| Boolean\(mailGo\?\.card\)/.test(read('src/brain-tool-runs.js')));
}

// ---- leaving old chat out ----
{
  const big = 'x'.repeat(3000);
  const m = [{ role: 'system', content: 'sys' }];
  for (let i = 0; i < 20; i++) m.push({ role: 'user', content: `q${i}${big}` }, { role: 'assistant', content: `a${i}${big}` });
  m.push({ role: 'user', content: 'the latest ask' });
  for (let i = 0; i < 10; i++) m.push({ role: 'assistant', content: '', tool_calls: [{ function: { name: 'read_file', arguments: {} } }] }, { role: 'tool', content: big });
  check('without leave-out, user messages are never dropped (the first try)', fitContext(m, 8192, null).length === m.length);
  const out = fitContext(m, 8192, null, 0.4, 3, { dropShare: 0.6 });
  check('after "too long": older messages left out, the latest ask kept', out.length < m.length && out.some((x) => x.content === 'the latest ask'));
  check('the instructions say some was left out', /older messages? (was|were) left out/.test(out[0].content));
  check('it starts on one of the person\'s messages', out[1].role === 'user');
  check('no tool result without its call', out.every((x, i) => x.role !== 'tool' || (out[i - 1] && (out[i - 1].role === 'tool' || out[i - 1].tool_calls))));
  check('dropOld leaves a chat that fits alone', dropOld([{ role: 'user', content: 'hi' }], 100, (x) => x.content.length) .length === 1);
}

// ---- lessons and tests stay apart ----
{
  const cfg = { dataDir: path.join(tmp, 'data') }, lessons = path.join(tmp, 'data', 'lab', 'lessons');
  fs.mkdirSync(cfg.dataDir, { recursive: true });
  const chat = [{ role: 'user', content: 'make a folder called Taxes' }, { role: 'assistant', id: 'a0', content: '', tool_calls: [{ id: 'c1', function: { name: 'file_hands', arguments: { action: 'make_folder', paths: ['C:\\Taxes'] } } }] }, { role: 'tool', name: 'file_hands', content: 'Done.' }, { role: 'assistant', id: 'a1', content: 'Made C:\\Taxes.' },
    { role: 'user', content: 'what is 2+2' }, { role: 'assistant', id: 'a2', content: '5' }];
  const l = lessonFor(chat, 'a1');
  check('a lesson keeps the ask, the call, its result and the answer', l && l.messages.map((x) => x.role).join() === 'user,assistant,tool,assistant' && l.messages[1].tool_calls[0].function.arguments.includes('make_folder'));
  const r = saveChatLesson(cfg, lessons, l);
  check('saved in its own lesson set', r.count === 1 && fs.existsSync(path.join(lessons, CHAT_SET, 'lessons.jsonl')) && fs.existsSync(path.join(lessons, CHAT_SET, 'write.json')));
  check('the same question saved again replaces, not doubles', saveChatLesson(cfg, lessons, lessonFor(chat, 'a1')).count === 1);
  check('a lesson\'s question is known, so it can\'t become a test', isChatLesson(lessons, 'make a folder called  Taxes'));
  saveTest(cfg, caseFor(chat, 'a2'));
  let refused = '';
  try { saveChatLesson(cfg, lessons, lessonFor(chat, 'a2')); } catch (e) { refused = e.message; }
  check('a saved test can\'t become a lesson', /saved as a test/.test(refused));
  check('the chat has two plainly named buttons', /data-save-lesson[^>]*>👍 Save as a lesson/.test(read('public/app-redo.js')) && /data-save-test[^>]*>👎 Save as a test/.test(read('public/app-redo.js')));
  check('the server refuses a test that is one of the lessons', /isChatLesson\(/.test(read('src/server.js')));
}

// ---- context sizes and one brain ----
{
  check('Qwen 4 asks for its native 1M, the biggest that fits', brainDefaults('qwen4-35b-a3b', 'bob').ctx === QWEN4_CTX && QWEN4_CTX === 1048576 && brainDefaults('Qwen4-35B-A3B-UD-Q4_K_XL', 'tinker').biggest === true);
  check('other brains are as before', !brainDefaults('qwen3-4b', 'bob').ctx);
  const cfg = { session: 'normal', oneBrain: true, models: { bob: 'gemma4-26b', tinker: 'other' } };
  check('one brain: the Coding copy loads at the main brain\'s size (no reload on a hand-off)', modelFor(cfg, 'tinker').ctx === modelFor(cfg, 'bob').ctx && modelFor(cfg, 'tinker').model === 'gemma4-26b');
  check('one menu sets the size: the server takes chatMemory', /'chatMemory' in b/.test(read('src/server.js')) && /id="chatMemSize"/.test(read('public/index.html')));
}

// ---- making folders ----
check('make_folder is there by default', fileActions({}).includes('make_folder'));

// ---- from the owner's saved debug (Dec 4-5) ----
{
  const p = launchPlan('mkdir', ['C:\\My Stuff'], { win: true, comspec: 'cmd.exe' });
  check('Windows: mkdir goes through the command window (it is not a program)', p.file === 'cmd.exe' && p.args.at(-1) === '"mkdir "C:\\My Stuff""' && p.verbatim);
  check('Windows: npm (a .cmd file) starts too', launchPlan('npm', ['install'], { win: true, comspec: 'cmd.exe' }).file === 'cmd.exe');
  let refused = false; try { launchPlan('npm', ['i', 'a & del *'], { win: true }); } catch { refused = true; }
  check('…but a word that would start another command there is refused', refused);
  check('elsewhere mkdir is a program, as before', launchPlan('mkdir', ['x'], { win: false }).file === 'mkdir');
  const src = read('src/hands-run.js');
  const gitRe = new RegExp(src.match(/\[\/(\\bgit\(\?:[^\n]*?)\/i, 'pushes or sends code/)[1], 'i');
  check('git stash push is not "sending code out"; git push still is', !gitRe.test('git stash push -m wip') && !gitRe.test('git commit -m push') && gitRe.test('git push origin main') && gitRe.test('git -C repo push') && gitRe.test('git stash && git push'));
  const r = textCalls('Building it now.\n<tool_call>\n<function=run_command>\n<parameter=command>\ndotnet\n</parameter>\n<parameter=args>\n["build"]\n</parameter>\n</function>\n</tool_call>', new Set(['run_command']));
  check('a Qwen 4 tool call written as text runs instead of showing', r && r.calls[0].function.name === 'run_command' && r.calls[0].function.arguments.command === 'dotnet' && r.calls[0].function.arguments.args[0] === 'build' && r.text === 'Building it now.');
  check('…only for a tool Bob offered', textCalls('<function=format_disk></function>', new Set(['run_command'])) === null);
  check('an engine built without card sharing is spotted, so the spread is not tried again', noRpcBuild('error while handling argument "--rpc": RPC not supported in this build') && !noRpcBuild('loaded fine'));
  check('a No covers that one step, not the whole chat', /only this one step/.test(NO_THIS_TIME) && /mistake/.test(NO_THIS_TIME));
}

// ---- edit_file on Windows files, and skills only where Bob was shown to struggle ----
{
  const win = 'a\r\nint x = 1;  \r\nint y = 2;\r\nend\r\n';
  check('edit_file: plain line breaks match a Windows file, and the new text keeps Windows line breaks', applyEdits(win, [{ find: 'int x = 1;\nint y = 2;', replace: 'int x = 3;\nint y = 4;' }]) === 'a\r\nint x = 3;\r\nint y = 4;\r\nend\r\n');
  check('edit_file: spaces at line ends don\'t stop a match', applyEdits('one\ntwo   \nthree\n', [{ find: 'two\nthree', replace: '2\n3' }]) === 'one\n2\n3\n');
  let msg = ''; try { applyEdits('one\ntwo\nthree\n', [{ find: 'two\nfour', replace: 'x' }]); } catch (e) { msg = e.message; }
  check('edit_file: a miss says where the first line is', /line 2/.test(msg));
  let twice = ''; try { applyEdits('x\r\ny\r\nx\r\ny\r\n', [{ find: 'x\ny', replace: 'z' }]); } catch (e) { twice = e.message; }
  check('edit_file: a loose match in two places still refuses', /2 times/.test(twice));
  check('skills: one for each kind of job the graded runs show failing, none for mail (96%), plus the two asked-for workflows', SKILL_LIST.map((x) => x.id).join() === 'code,web,office,blender,godot,grill,unslop,wizard,wait-what,grill-docs,workspace,pages');
  // Dec 10 2026 (the owner): grilling and plain writing, only when asked in words; no build-and-test line for them.
  check('skills: "grill me" and "what am I missing" bring grilling', skillsFor('grill me on this save system plan')[0]?.id === 'grill' && skillsFor('what am I missing in this design?')[0]?.id === 'grill');
  check('skills: rewriting an email brings plain writing, writing code does not', skillsFor('rewrite this email so it doesnt sound like AI')[0]?.id === 'unslop' && !skillsFor('write a function to sort a list').some((x) => x.id === 'unslop'));
  check('skills: talk-only skills get no run_command line', !/run_command|build and test/.test(skillsPrompt(skillsFor('grill me'))) && /run_command/.test(skillsPrompt(skillsFor('rewrite this and fix the bug in a.js'))));
  check('skills: each request gets only its own sheets', skillsFor('make a platformer in Godot 4').map((x) => x.id).join() === 'godot' && skillsFor('add a slide to my powerpoint').map((x) => x.id).join() === 'office' && skillsFor('sort my inbox').length === 0 && skillsFor('hi there').length === 0);
  check('skills: the code sheet says run the check before saying done', /Never say it's fixed or done until you have run it/.test(skillsPrompt(skillsFor('fix the bug in my repo'))));
  check('skills: the Blender sheet says Blender works in metres', /metres: 45 cm is 0.45/.test(skillsPrompt(skillsFor('make a chair in blender'))));
  check('skills: the sheet says to make the scene run first and check before saying done', /runnable part FIRST/.test(skillsPrompt(skillsFor('godot'))) && /Don't say it works/.test(skillsPrompt(skillsFor('godot'))));
  check('skills: on unless switched off', skillsOn({}) && !skillsOn({ skills: false }));
}

// ---- API keys pasted in Settings (Claude, Gemini, OpenAI, OpenRouter) ----
{
  const saved = {}, cfg = {};
  const opts = { save: (c, n, v) => { saved[n] = v; }, settings: (c, p) => Object.assign(c, p) };
  const r = saveCloudKey(cfg, 'gemini', 'test-key-1234567890', opts);
  check('a pasted Gemini key goes to the locked store under GEMINI_API_KEY and switches the helper on', r.saved && saved.GEMINI_API_KEY === 'test-key-1234567890' && cfg.cloudHelpers.gemini.enabled === true);
  saveCloudKey(cfg, 'gemini', '', opts);
  check('removing it empties it and switches the helper off', saved.GEMINI_API_KEY === '' && cfg.cloudHelpers.gemini.enabled === false);
  check('a key with spaces is refused, and nothing is saved', saveCloudKey(cfg, 'anthropic', 'not a key', opts).error && !('ANTHROPIC_API_KEY' in saved));
  check('a key saved after a miss counts at once (no one-minute wait)', /return hit\.value \|\| savedKey\(k\)/.test(read('src/cloud.js')));
}

// ---- Dec 6 real-app check on npc: what still failed ----
{
  const calls = [1, 2, 3].map((i) => ({ function: { name: 'run_command', arguments: { cmd: 'echo', args: [String(i)] } } }));
  const logs = [];
  const fakeBrain = (hands) => ({ cfg: { planFirst: true, hands }, log: (...a) => logs.push(a.join(' ')), tools: { run_command: { check: () => true } }, usable: () => true });
  check('Plan before big jobs still asks for a plan with Autonomy off', (await planGate(fakeBrain({ enabled: true, free: false }), calls, {}))?.hold);
  logs.length = 0;
  check('Plan before big jobs doesn\'t stop Bob when Autonomy is on', (await planGate(fakeBrain({ enabled: true, free: true }), calls, {})) === null && !logs.some((l) => /without a plan/.test(l)));
  check('splitLine: a whole command line becomes program and arguments, quotes kept together', JSON.stringify(splitLine('mkdir "C:\\My Projects\\made by mkdir"')) === JSON.stringify(['mkdir', 'C:\\My Projects\\made by mkdir']) && JSON.stringify(splitLine("git commit -m 'two words'")) === JSON.stringify(['git', 'commit', '-m', 'two words']));
  check('run_command splits a whole line given as the program', /splitLine\(cmd\)/.test(read('src/hands-run.js')));
  check('the skills line is a plain chat line (announce), not a hidden step', /type: 'announce', text: skillsLine\(sk\)/.test(read('src/brain-run-on.js')));
  check('the web sheet says web_search then fetch_page, not curl', /Use web_search, then fetch_page/.test(skillsPrompt(skillsFor('look up the price of a 5070 Ti online'))));
  check('Save as a lesson/test sends the answer\'s last id (an answer of several messages carries them all)', (read('public/app.js').match(/split\(\/\\s\+\/\)\.pop\(\); if \(!mid\)/g) || []).length === 2 && (read('src/server.js').match(/String\(b\.id \|\| ''\)\.trim\(\)\.split\(\/\\s\+\/\)\.pop\(\)/g) || []).length === 2);
  check('the opened report bubble covers most of the window', /\.think\.open \{ position: fixed; inset: 5vh 5vw/.test(read('public/style.css')));
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

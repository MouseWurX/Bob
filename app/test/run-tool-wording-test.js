// Tool wording (Nov 11): Bob's tool descriptions are short and plain, and say what the tool does. "Less is more":
// every word here is read by the brain on every turn it has the tool. This keeps them from growing back.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Brain } from '../src/brain.js';
import { CORE } from '../src/toolbox.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra && !ok ? ' -> ' + extra : ''}`); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-wording-'));
const agentDir = path.join(tmp, 'Agent'), innDir = path.join(agentDir, 'inn'), dataDir = path.join(innDir, 'bob');
fs.mkdirSync(dataDir, { recursive: true });
const cfg = { agentDir, innDir, dataDir, settingsFile: path.join(dataDir, 'settings.json'), readRoots: [innDir], readOnlyRoots: [], userName: 'Sam', models: { bob: 'x' }, engine: 'ollama', ollamaUrl: 'http://127.0.0.1:1' };
const brain = new Brain(cfg, () => {});
clearInterval(brain.reminderTimer);

const all = Object.values(brain.tools).map((t) => t.schema.function);
const size = (list) => list.reduce((n, f) => n + JSON.stringify(f).length, 0);
const long = all.filter((f) => f.description.length > 420).map((f) => `${f.name} ${f.description.length}`);
check('every tool says what it does in at most 420 characters', !long.length, long.join(', '));
const params = all.flatMap((f) => Object.entries(f.parameters?.properties || {}).map(([k, v]) => [`${f.name}.${k}`, String(v.description || '')]));
// Dec 28 2026: 250, for Lightsmith's lookup action words (version 2), copied word for word
const longP = params.filter(([, d]) => d.length > 250).map(([n, d]) => `${n} ${d.length}`);
check('every input is described in at most 250 characters', !longP.length, longP.join(', '));
check('every tool has a description', all.every((f) => f.description.trim().length > 10), all.filter((f) => f.description.trim().length <= 10).map((f) => f.name).join(', '));
// Before the wording pass: all tools ~47,500 characters, the starting core ~8,800.
// 1.5.204: seven new tools (3D model and part, tool packs x3, look_at_job, pass_note), all off until switched on,
// took the total from 39,000 to about 42,800. Each one is still under the per-tool limits above.
// Nov 11 (the 50 improvements): git_look and ask_user are new, and edit_file, search_files, list_folder and remember
// each gained an optional input, so the cap moved from 43,000 to 45,000. Sort and rename (sort_files, off until
// switched on) adds about 430 more, and the Everyday helpers' spending_sheet (off until switched on, and hidden
// while off) about 640. 1.5.208: eleven 🧰 More tools (calculator, passwords, email, calendar, page watch, web
// services, data, charts, spelling, meeting notes, compare) add about 7,100. All start off and are taken out while
// off, and once on each comes in only when a message needs it (toolbox groups), so a normal turn doesn't carry them.
// Nov 13: manage_email ("Let Bob tidy my email", off until switched on) and tool_record (in the memory group, only
// when a message asks why) add about 1,000; the cap moved to 54,000. 1.5.224: discord_mod (Discord Keep order, off
// until switched on, hidden while off, and in its own group) adds about 450; the cap moved to 54,500. Nov 15: save_to
// on make_image, make_sound, save_as and make_diagram, and a new name on convert_file (the save path behind 62 traced
// misreports), all in groups added only when a job needs them, add about 480; the cap moved to 55,000. Nov 23: routines
// (the Routines Hand, off until switched on, hidden while off, and in its own group) adds about 260; the cap moved to 55,500. Nov 30: read_picture_text ("Let Bob read text and tables in pictures", off
// until switched on, hidden while off, and in its own scan group) adds about 450; the cap moved to 56,000. Dec 8:
// build_knowledge (Digest into knowledge from chat, off until ticked in the Lab, hidden while off, and in its own group)
// adds about 330; the cap moved to 56,500.
// Dec 10 2026: walk_me_through (the Wizard card, on, in its own walk group so it isn't in every chat's start) adds about 520; the cap moved to 57,100.
// Dec 13 2026: ask_head (chat heads talk to each other; hidden until a head has its key) adds about 200; the cap moved to 57,400.
// Dec 26 2026: lookup (the knowledge tree, handoffs #153-#156; hidden until a knowledge pack is in use) adds about 650; the cap moved to 58,100.
// Dec 26 2026, later: lookup's arguments now carry Lightsmith's own words (cb73b42), about 80 more; the cap moved to 58,200.
check('all tools together stay under 58,200 characters', size(all) < 58200, String(size(all)));
const core = all.filter((f) => CORE.includes(f.name));
// 1.5.207: reminders gained urgent (quiet hours) and offer_setup's list grew with the new opt-in switches; the
// descriptions were trimmed to make room, and the cap moved from 8,000 to 8,100.
// Dec 26 2026: lookup is in the start list, but only while a knowledge pack is in use (hidden otherwise, so most chats
// don't carry it); it adds about 650, and the cap moved to 8,800.
// Dec 28 2026: 8,850, for the lookup tool's version 2 words (Lightsmith, word for word; about 40 more)
check('the tools every chat starts with stay under 8,850 characters', size(core) < 8850, String(size(core)));
check('no tool talks about GPU plumbing the brain can\'t act on', !all.some((f) => /steps out of the GPU/.test(f.description)));

// "Learn from tool errors": the line he kept is on the tool he is handed, and runTool keeps it.
cfg.toolLearning = true;
const job = { emit: () => {}, signal: new AbortController().signal };
await brain.runTool('read_file', { path: 'notes.txt' }, job);
fs.writeFileSync(path.join(innDir, 'notes.txt'), 'hi');
await brain.runTool('read_file', { path: path.join(innDir, 'notes.txt') }, job);
const rf = brain.toolSchemas(['read_file'])[0].function.description;
check('with the switch on, read_file carries what fixed it last time', /Last time: .* was fixed by: path/.test(rf), rf);
cfg.toolLearning = false;
check('with it off, the description is the plain one', !/Last time/.test(brain.toolSchemas(['read_file'])[0].function.description));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

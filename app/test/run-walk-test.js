// Dec 10 2026 Wizard card (src/walk.js, the walk_me_through tool, /api/walk-key): steps only the person can do.
import { cleanWalk, walkResult, WALK_MAX_STEPS } from '../src/walk.js';
import { skillsFor } from '../src/skills.js';
import { isReadOnly, kindOf } from '../src/tool-kinds.js';
import { CORE } from '../src/toolbox.js';
import { GROUP_TOOLS, GROUP_WORDS } from '../src/more-tools.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Brain } from '../src/brain.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra && !ok ? ' -> ' + extra : ''}`); };

const w = cleanWalk({ title: 'Get your OpenAI key', steps: [
  { title: 'Sign in', do: 'Sign in at the page.', url: 'https://platform.openai.com/' },
  { title: 'Make a key', do: 'Press Create new secret key and copy it.', secret: 'openai_api_key' },
  { title: 'Project id', do: 'Copy the project id.', ask: 'Project id' },
  { do: 'Delete the old key.', final: true },
  { title: 'nothing to do' }
] });
check('steps without words to do are dropped', w.steps.length === 4, String(w.steps.length));
check('a key name is made capitals and gets its own box', w.steps[1].secret === 'OPENAI_API_KEY' && /Paste OPENAI_API_KEY/.test(w.steps[1].ask));
check('only web pages (and ms-settings) can be opened', cleanWalk({ title: 't', steps: [{ do: 'x', url: 'javascript:alert(1)' }, { do: 'y', url: 'file:///c:/x' }, { do: 'z', url: 'ms-settings:privacy' }] }).steps.map((s) => s.url).join('|') === '||ms-settings:privacy');
check('a bad key name is ignored', cleanWalk({ title: 't', steps: [{ do: 'x', secret: 'my key!' }] }).steps[0].secret === '');
check(`at most ${WALK_MAX_STEPS} steps`, cleanWalk({ title: 't', steps: Array.from({ length: 30 }, (_, i) => ({ do: `s${i}` })) }).steps.length === WALK_MAX_STEPS);
let threw = false; try { cleanWalk({ title: 't', steps: [] }); } catch { threw = true; }
check('no steps is an error the brain sees', threw);

const all = walkResult(w, JSON.stringify({ done: 4, values: { 2: 'sk-should-never-be-here', 3: 'proj_123' }, saved: ['OPENAI_API_KEY'] }), 'Sam');
check('the brain hears what was done and the plain value', /Sam did all 4 steps/.test(all) && /proj_123/.test(all) && /carry on/i.test(all), all);
check('a key step says saved, never the value, even if one slipped into values', /saved as OPENAI_API_KEY/.test(all) && !/sk-should-never/.test(all), all);
const stopped = walkResult(w, JSON.stringify({ done: 1, stopped: true, values: {} }), 'Sam');
check('Stop says how far they got', /stopped after 1 of 4/.test(stopped), stopped);
const wr = cleanWalk({ title: 't', steps: [{ title: 'Install', do: 'Install the tool.', run: 'winget install Git.Git', cwd: 'C:\\Users\\Sam' }, { title: 'Check', do: 'Check it.', run: 'git --version' }] });
check('a step keeps its command and folder', wr.steps[0].run === 'winget install Git.Git' && wr.steps[0].cwd === 'C:\\Users\\Sam');
const rr = walkResult(wr, JSON.stringify({ done: 2, values: {}, runs: { 1: 'Finished with exit code 0' } }), 'Sam');
check('the brain hears a command ran from the card, and which one they did themselves', /the command ran: Finished with exit code 0/.test(rr) && /they did it themselves/.test(rr), rr);
check('no answer says so', /didn't finish/.test(walkResult(w, '', 'Sam')));

check('the tool waits on a person and changes nothing', isReadOnly('walk_me_through') && kindOf('walk_me_through').waits === true);
check('the tool comes in its own group when a message is about signing in, keys or setup, not in every chat', !CORE.includes('walk_me_through') && GROUP_TOOLS.walk?.includes('walk_me_through') && GROUP_WORDS.walk.test('walk me through getting an api key') && !GROUP_WORDS.walk.test('what is the capital of France'));
check('"walk me through getting an API key" brings the walk-through skill', skillsFor('walk me through getting an api key')[0]?.id === 'wizard');
check('writing code does not', !skillsFor('write a python function').some((s) => s.id === 'wizard'));

// A real turn: the brain calls walk_me_through, the card answers, the brain reads the result.
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-walk-'));
  const agentDir = path.join(tmp, 'Agent'), innDir = path.join(agentDir, 'inn'), dataDir = path.join(innDir, 'bob');
  fs.mkdirSync(dataDir, { recursive: true });
  const cfg = { agentDir, innDir, dataDir, settingsFile: path.join(dataDir, 'settings.json'), readRoots: [innDir], readOnlyRoots: [], recycleBin: false, userName: 'Sam', models: { bob: 'small:latest' }, engine: 'ollama', ollamaUrl: 'http://127.0.0.1:1', session: 'normal', autoSession: false };
  let card = null;
  const brain = new Brain(cfg, (ev) => { if (ev?.type === 'approval' && ev.walk) { card = ev; setTimeout(() => { brain.walks.get(ev.id).saved.add('HF_TOKEN'); brain.answerApproval(ev.id, true, null, null, JSON.stringify({ done: 2, values: { 2: 'sk-leak' } })); }, 0); } });
  clearInterval(brain.reminderTimer);
  brain.ensureModel = async () => {}; brain.fitCtx = async () => 8192; brain.recall = async () => '';
  const seen = [];
  const script = [{ role: 'assistant', content: '', tool_calls: [{ function: { name: 'walk_me_through', arguments: { title: 'Get a Hugging Face token', steps: [{ title: 'Sign in', do: 'Sign in.', url: 'https://huggingface.co/login' }, { title: 'Token', do: 'Make a read token and paste it.', secret: 'HF_TOKEN' }] } } }] }, { role: 'assistant', content: 'Saved, carrying on.' }];
  brain.engine = { chat: async (o) => { seen.push(o.messages); return script.shift() || { role: 'assistant', content: 'ok' }; } };
  const until = async (f, ms = 20000) => { const t = Date.now(); while (!f() && Date.now() - t < ms) await new Promise((r) => setTimeout(r, 20)); };
  const { jobId } = brain.enqueue('main', 'walk me through getting a hugging face token');
  await until(() => ['done', 'failed', 'cancelled'].includes(brain.queue.find((j) => j.id === jobId)?.state));
  const toolMsg = (seen[1] || []).find((m) => m.role === 'tool');
  check('turn: the card was shown with its steps', card?.walk?.steps?.length === 2, JSON.stringify(card?.walk || null).slice(0, 200));
  check('turn: the brain read what was done and that the key was saved', /did all 2 steps/.test(toolMsg?.content || '') && /saved as HF_TOKEN/.test(toolMsg?.content || ''), toolMsg?.content);
  check('turn: the key value never reached the brain', !JSON.stringify(seen).includes('sk-leak'));
  check('turn: the card is forgotten afterwards', brain.walks.size === 0);
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;

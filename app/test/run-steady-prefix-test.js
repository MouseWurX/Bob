// 1 Dec (harness comparison, "i thought we made it so it didnt reread on every step"): within one turn, every request
// Bob sends starts with the whole of the request before it, so the engine keeps what it already read. The only
// thing allowed to change is the short note at the very end (the "Where we are" line), and the tool list only when a
// tool group is added. A turn of 4 tool steps is run against a fake engine that keeps every request, byte for byte.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Brain } from '../src/brain.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra && !ok ? ' -> ' + extra : ''}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 3000) => { for (let i = 0; i < ms / 20; i++) { if (f()) return true; await wait(20); } return false; };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-prefix-'));
const agentDir = path.join(tmp, 'Agent'), innDir = path.join(agentDir, 'inn'), dataDir = path.join(innDir, 'bob');
fs.mkdirSync(dataDir, { recursive: true });
const cfg = { agentDir, innDir, dataDir, settingsFile: path.join(dataDir, 'settings.json'), readRoots: [innDir], readOnlyRoots: [], recycleBin: false, userName: 'Sam',
  models: { bob: 'small:latest' }, engine: 'ollama', ollamaUrl: 'http://127.0.0.1:1', session: 'normal', autoSession: false };
const brain = new Brain(cfg, () => {});
clearInterval(brain.reminderTimer);
brain.ensureModel = async () => {}; brain.fitCtx = async () => 32768; brain.recall = async () => '';
let tick = Date.parse('2026-12-01T05:00:00Z');
brain.now = () => { tick += 61000; return new Date(tick).toUTCString(); }; // a minute passes between every look at the clock
let n = 0;
brain.runTool = async (name, args) => ({ text: `${name} result ${++n} for ${JSON.stringify(args)}` });
const sent = [];
const call = (name, args = {}) => ({ role: 'assistant', content: '', tool_calls: [{ function: { name, arguments: args } }] });
const script = [call('read_file', { path: 'a.txt' }), call('read_file', { path: 'b.txt' }), call('read_file', { path: 'c.txt' }), call('list_folder', { path: '.' }), { role: 'assistant', content: 'Done.' }];
brain.engine = { chat: async ({ messages, tools }) => { sent.push({ messages: JSON.parse(JSON.stringify(messages)), tools: JSON.stringify((tools || []).map((t) => t.function?.name)) }); return script.shift() || { role: 'assistant', content: 'Done.' }; }, unloadAll: async () => [], loaded: async () => [], unload: async () => [] };
const { jobId } = brain.enqueue('main', 'read a.txt, b.txt and c.txt and tell me what is in the folder');
await until(() => ['done', 'failed'].includes(brain.queue.find((j) => j.id === jobId)?.state));

check('the turn sent at least 5 requests', sent.length >= 5, String(sent.length));
const body = (m) => JSON.stringify(m);
const trailingNote = (list) => (list.at(-1)?.role === 'system' ? list.slice(0, -1) : list);
let kept = true, why = '';
for (let i = 1; i < sent.length; i++) {
  const a = trailingNote(sent[i - 1].messages), b = sent[i].messages;
  const same = a.every((m, k) => body(m) === body(b[k]));
  if (!same) { kept = false; const k = a.findIndex((m, j) => body(m) !== body(b[j])); why = `request ${i + 1} differs from request ${i} at message ${k} (${a[k]?.role}): ${String(a[k]?.content).slice(0, 80)}`; break; }
}
check('every request starts with the whole request before it (only the note at the very end may change)', kept, why);
check('the first message (instructions) is byte-for-byte the same all turn, though the clock moved', new Set(sent.map((s) => body(s.messages[0]))).size === 1);
check('the tool list is the same all turn when no group is added', new Set(sent.map((s) => s.tools)).size === 1);

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

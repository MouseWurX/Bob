// Nov 22 (Hermes Agent check): the time in the turn note is read once per turn. The note sits just before the latest
// message, so when the minute changed between two steps of one job, the engine read every step of the job again.
// Here the clock moves on every read; the two engine calls of one turn must still carry the same note.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Brain } from '../src/brain.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra && !ok ? ' -> ' + extra : ''}`); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-turn-time-'));
const dataDir = path.join(tmp, 'inn', 'bob'); fs.mkdirSync(dataDir, { recursive: true });
const brain = new Brain({ agentDir: tmp, innDir: path.join(tmp, 'inn'), dataDir, settingsFile: path.join(dataDir, 'settings.json'), readRoots: [], readOnlyRoots: [], userName: 'Sam', quickOnCpu: false, models: { bob: 'small:latest' }, engine: 'ollama', ollamaUrl: 'http://127.0.0.1:1' }, () => {});
clearInterval(brain.reminderTimer);
brain.ensureModel = async () => {}; brain.fitCtx = async () => 8192; brain.recall = async () => '';
let minute = 0;
brain.now = () => `Sunday, November 22, 2026, 9:${String(10 + minute++).padStart(2, '0')} p.m. (Test/Zone)`; // a new minute on every read
// The first reply makes up an observation, so the app sends it back once: two engine calls in one turn.
const script = [{ role: 'assistant', content: 'I was just observing a subtle loop in the file handle caching.' }, { role: 'assistant', content: 'All quiet here.' }];
const seen = [];
brain.engine = { chat: async ({ messages }) => { seen.push(messages); return script.shift() || { role: 'assistant', content: 'ok' }; } };
await brain.runOn([], "so what's good, bob?", () => {}, new AbortController().signal, [], null, 't1');

// Dec 26 2026 (Lamplight #145, Lightsmith PR 212's layout): the note opens the latest message, between the marks
const noteOf = (msgs) => { const c = String(msgs.findLast((m) => m.role === 'user')?.content || ''); const m = /^\[Note from the system\]\n([\s\S]*?)\n\[End of note\]\n\n/.exec(c); return m ? m[1] : ''; };
const firstLine = (s) => s.split('\n')[0];
check('the turn made two engine calls', seen.length === 2, String(seen.length));
check('both calls carry the turn note', Boolean(noteOf(seen[0])) && Boolean(noteOf(seen[1])));
check('the clock moves on every read, and the time in the note stays the same for the whole turn', firstLine(noteOf(seen[0])) === firstLine(noteOf(seen[1])), `${firstLine(noteOf(seen[0]))} / ${firstLine(noteOf(seen[1]))}`);
check('the steady instructions are the same on both calls', seen[0][0].content === seen[1][0].content);
const at = (msgs) => msgs.findLastIndex((m) => m.role === 'user' && /^\[Note from the system\]\nCurrent date and time for/.test(m.content));
check('everything up to and including the note is the same on both calls (the engine keeps its reading)', at(seen[0]) > 0 && JSON.stringify(seen[0].slice(0, at(seen[0]) + 1)) === JSON.stringify(seen[1].slice(0, at(seen[1]) + 1)));

// Dec 26 2026 (Lamplight, handoffs #145): an engine that can only go on from points it saved (the start of the newest
// message, about 2,048 tokens from the end, 4 from the end) reads the chat again from the first word that changed.
// So every call's words must be the start of the next call's, step after step and turn after turn: the turn note opens
// the newest message and stays with it, and the "where we are" note stays where it was read.
{
  const calls = [];
  let n = 0;
  const steps = [0, 1, 2, 3].map((i) => ({ role: 'assistant', content: '', tool_calls: [{ function: { name: 'web_search', arguments: { query: `q${i}` } } }] }));
  const plan = [...steps, { role: 'assistant', content: 'Found it.' }, steps[0], { role: 'assistant', content: 'Again.' }];
  brain.engine = { chat: async ({ messages }) => { calls.push(JSON.parse(JSON.stringify(messages))); return plan[n++] || { role: 'assistant', content: 'ok' }; }, unloadAll: async () => [], loaded: async () => [], unload: async () => [] };
  brain.runTool = async (name, args) => ({ text: `result for ${args?.query || name} ${n}` });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const turn = async (text) => { const { jobId } = brain.enqueue('cache', text); for (let i = 0; i < 400; i++) { if (['done', 'failed', 'cancelled'].includes(brain.queue.find((j) => j.id === jobId)?.state)) break; await wait(20); } };
  await turn('find four things');
  await turn('and one more');
  // what the engine reads (Bob's own stamps, such as a message's id and time, never reach it)
  const seen1 = (list) => list.map((m) => ({ role: m.role, content: m.content, tool_calls: m.tool_calls, tool_call_id: m.tool_call_id, name: m.name }));
  const same = (a, b) => JSON.stringify(seen1(a)) === JSON.stringify(seen1(b.slice(0, a.length)));
  const bad = calls.slice(1).map((c, i) => (same(calls[i].slice(1), c.slice(1)) ? -1 : i + 1)).filter((i) => i >= 0);
  check('each call\'s words are the start of the next call\'s, across the steps of a turn and into the next turn', calls.length === 7 && bad.length === 0, `${calls.length} calls; changed before call ${bad.join(', ')}`);
  check('the steady instructions are the same on every call', calls.every((c) => c[0].content === calls[0][0].content));
  check('the turn note opens the newest message, between Lightsmith\'s marks, before what was typed', /^\[Note from the system\]\nCurrent date and time for Sam: [^\n]+\.[\s\S]*\n\[End of note\]\n\nfind four things$/.test(calls[0].findLast((m) => m.role === 'user').content), calls[0].findLast((m) => m.role === 'user').content);
  check('a "where we are" note stays where it was read', calls.at(-2).filter((m) => m.role === 'system' && /^Where we are/.test(m.content)).length >= 1);
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

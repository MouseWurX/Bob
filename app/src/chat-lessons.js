// "Save as a lesson" in the chat (Dec 6 2026). The owner pressed what he took for a lesson button under an answer and it
// saved a TEST (my-tests.js, item 11): the chat only had "Save as a test". Now a good answer has its own button:
// the whole turn (the ask, each step's tool calls and results, and the answer) goes into his own lesson set
// "From my chats" in the Lab, ready to teach. A test is something a brain must never learn from, so the two are kept
// apart both ways: a question already saved as a test can't become a lesson, and a lesson's question can't become a test.
// Nothing leaves the PC. Pure apart from the files it reads and writes.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { readTests } from './my-tests.js';

export const CHAT_SET = 'from-my-chats';
export const CHAT_SET_NAME = 'From my chats';
export const MAX_STEP_TEXT = 6000; // characters kept of each tool result
const said = (m) => String(m?.text ?? m?.content ?? '');
const argText = (a) => (typeof a === 'string' ? a : JSON.stringify(a ?? {}));
export const sameAsk = (a, b) => String(a || '').trim().replace(/\s+/g, ' ').toLowerCase() === String(b || '').trim().replace(/\s+/g, ' ').toLowerCase();

// The lesson for the Bob answer with this id: the question before it and every step up to the answer. null when there's none.
export function lessonFor(messages, id, { now = Date.now() } = {}) {
  const list = Array.isArray(messages) ? messages : [];
  const at = list.findIndex((m) => m.id === id && m.role === 'assistant');
  if (at < 0) return null;
  let q = at - 1;
  while (q >= 0 && list[q].role !== 'user') q--;
  if (q < 0 || !said(list[q]).trim()) return null;
  const out = [{ role: 'user', content: said(list[q]).slice(0, 8000) }];
  for (const m of list.slice(q + 1, at + 1)) {
    if (m.hidden || m.role === 'system' || m.role === 'user') continue;
    if (m.role === 'assistant') {
      const calls = (m.tool_calls || []).filter((c) => c?.function?.name).map((c, i) => ({ id: String(c.id || `call_${i}`), type: 'function', function: { name: String(c.function.name), arguments: argText(c.function.arguments) } }));
      out.push({ role: 'assistant', content: said(m), ...(calls.length ? { tool_calls: calls } : {}) });
    } else if (m.role === 'tool') out.push({ role: 'tool', ...(m.tool_name || m.name ? { name: String(m.tool_name || m.name) } : {}), content: said(m).slice(0, MAX_STEP_TEXT) });
  }
  if (out.at(-1).role !== 'assistant' || !said(out.at(-1)).trim()) return null;
  return { idea: `chat-${crypto.createHash('sha1').update(`${out[0].content}\n${now}`).digest('hex').slice(0, 10)}`, job: 'chat', think: false, from: 'chat', at: now, messages: out };
}

export const setDir = (root) => path.join(root, CHAT_SET);
export function readChatLessons(root) {
  try { return fs.readFileSync(path.join(setDir(root), 'lessons.jsonl'), 'utf8').replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; }
}

// Saves it. Refuses a question that is one of the saved tests (a test is never a lesson). Returns { count }.
export function saveChatLesson(cfg, root, lesson) {
  const ask = lesson.messages[0].content;
  if (readTests(cfg).some((t) => sameAsk(t.text, ask))) throw new Error('That question is saved as a test, so it can\'t be a lesson too (a brain must never learn the answers to its own tests).');
  const dir = setDir(root);
  fs.mkdirSync(dir, { recursive: true });
  const meta = path.join(dir, 'write.json');
  if (!fs.existsSync(meta)) fs.writeFileSync(meta, JSON.stringify({ name: CHAT_SET_NAME, skills: ['chat'], done: true }, null, 1));
  const kept = readChatLessons(root).filter((l) => !sameAsk(l.messages?.[0]?.content, ask)); // saved again: the newer answer wins
  fs.writeFileSync(path.join(dir, 'lessons.jsonl.tmp'), [...kept, lesson].map((l) => JSON.stringify(l)).join('\n') + '\n');
  fs.renameSync(path.join(dir, 'lessons.jsonl.tmp'), path.join(dir, 'lessons.jsonl'));
  return { count: kept.length + 1 };
}

// For "Save as a test": is this question already one of the chat lessons?
export const isChatLesson = (root, ask) => readChatLessons(root).some((l) => sameAsk(l.messages?.[0]?.content, ask));

// Dec 30 2026 (handoffs #202, Models read the code): Qwen 4's chat template writes each earlier step of the job with its
// thinking. Bob used to send those steps without it, so the template wrote empty think blocks and the brain copied them
// (Unsloth: thinking skipped on 42% of turns vs 16%). Bob now keeps a Qwen 4 reply's reasoning_content and sends it back
// within the job running now; short of room, the oldest steps' thinking goes first. Everything here is a fake.
import { LlamaCpp } from '../src/llamacpp.js';
import { fitContext } from '../src/brain-words.js';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ' -> ' + String(extra).slice(0, 400)}`); };

const chat = [
  { role: 'user', content: 'old question' },
  { role: 'assistant', content: 'old answer', reasoning_content: 'old thoughts' },
  { role: 'user', content: 'find the bug' },
  { role: 'assistant', content: '', reasoning_content: 'I should read the file first.', tool_calls: [{ id: 'c1', function: { name: 'read_file', arguments: { path: 'a.js' } } }] },
  { role: 'tool', tool_call_id: 'c1', tool_name: 'read_file', content: 'code' },
  { role: 'assistant', content: 'Found it.', reasoning_content: 'Line 3 is wrong.' }
];
{
  const on = LlamaCpp.toOpenAI(chat, { thinking: true }), off = LlamaCpp.toOpenAI(chat);
  check('#202: Qwen 4: the job\'s own steps carry their thinking back (a tool step and an answer)', on[3].reasoning_content === 'I should read the file first.' && on[5].reasoning_content === 'Line 3 is wrong.' && on[3].tool_calls?.[0]?.id === 'c1', JSON.stringify(on));
  check('#202: an earlier turn (before the last user message) never does', !('reasoning_content' in on[1]));
  check('#202: other brains: no thinking is sent, as before', off.every((m) => !('reasoning_content' in m)));
  check('#202: an empty thought is left out', !('reasoning_content' in LlamaCpp.toOpenAI([{ role: 'user', content: 'x' }, { role: 'assistant', content: 'y', reasoning_content: '  ' }], { thinking: true })[1]));
}
{
  // the stream: a Qwen 4 reply keeps its thinking; another brain's doesn't
  const lines = [{ choices: [{ delta: { reasoning_content: 'Let me ' } }] }, { choices: [{ delta: { reasoning_content: 'think.' } }] }, { choices: [{ delta: { content: 'Answer.' }, finish_reason: 'stop' }] }].map((o) => `data: ${JSON.stringify(o)}\n`).join('') + 'data: [DONE]\n';
  const res = () => ({ body: [new TextEncoder().encode(lines)] });
  const lc = Object.create(LlamaCpp.prototype);
  lc.keepsThinking = () => true;
  const q4 = await lc.readStream(res(), { model: 'q4', messages: [] });
  lc.keepsThinking = () => false;
  const other = await lc.readStream(res(), { model: 'q36', messages: [] });
  check('#202: a Qwen 4 reply keeps its thinking (reasoning_content) with the answer', q4.reasoning_content === 'Let me think.' && q4.content === 'Answer.', JSON.stringify(q4));
  check('#202: another brain\'s reply has none', !('reasoning_content' in other) && other.content === 'Answer.');
  const real = Object.create(LlamaCpp.prototype); real.resolve = () => { throw new Error('no such brain'); };
  check('#202: a brain that can\'t be read counts as not Qwen 4', real.keepsThinking('x') === false);
}
{
  // short of room: the oldest steps' thinking goes first, the newest keeps its own, before tool results are cut
  const big = 'x'.repeat(3000);
  const msgs = [{ role: 'user', content: 'go' }, { role: 'assistant', content: '', reasoning_content: big, tool_calls: [{ id: 'a', function: { name: 'f', arguments: {} } }] }, { role: 'tool', tool_call_id: 'a', content: 'r'.repeat(2500) },
    { role: 'assistant', content: '', reasoning_content: big, tool_calls: [{ id: 'b', function: { name: 'f', arguments: {} } }] }, { role: 'tool', tool_call_id: 'b', content: 'r'.repeat(2500) }, { role: 'assistant', content: 'done', reasoning_content: 'last thought' }];
  const roomy = fitContext(msgs, 100000, null, 0.75, 3);
  check('#202: with room, everything is kept', roomy === msgs);
  const fit = fitContext(msgs, 3200, null, 0.75, 3);
  check('#202: short of room, the oldest thinking goes first and the newest step keeps its own', !fit[1].reasoning_content && fit[5].reasoning_content === 'last thought' && fit[2].content.length === 2500, JSON.stringify(fit.map((m) => [m.role, (m.reasoning_content || '').length, String(m.content).length])));
  check('#202: the saved chat isn\'t changed by the fit', msgs[1].reasoning_content === big);
}
{
  const src = fs.readFileSync(fileURLToPath(new URL('../src/brain-chats.js', import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
  check('#202: a saved chat keeps thinking only for the turn running now', /delete m\.reasoning_content/.test(src) && src.indexOf('delete m.reasoning_content') < src.indexOf('keepOlder(this.cfg, id, dropped)'));
  const lc = fs.readFileSync(fileURLToPath(new URL('../src/llamacpp.js', import.meta.url)), 'utf8');
  check('#202: both the request and the exact count send it for Qwen 4', (lc.match(/toOpenAI\(messages, \{ thinking: this\.keepsThinking\(model\) \}\)/g) || []).length === 2);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

// 1.5.63: The owner switched the Coding brain to Qwen3.6 35B-A3B after the race (Qwen3 Coder 30B stays installed).
import fs from 'node:fs';
import { brainDefaults } from '../src/sessions.js';
import { samplingFor, familyOf } from '../src/model-family.js';
import { HELP } from '../public/help-content.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra && !ok ? ' -> ' + extra : ''}`); };
const cat = JSON.parse(fs.readFileSync(new URL('../catalog.json', import.meta.url)));
const q = cat.models.find((m) => m.id === 'qwen3.6-35b-a3b');
check('Qwen3.6 35B-A3B has passed its PC test (no New tag)', q && !q.trial);
const big = cat.packs.find((p) => p.id === 'big');
// 1.5.169: Bob's own brains take over: Riker (quick) is the Brain, Bobert does Coding and Deep thinking; Gemma 4 26B keeps Office.
check('1.5.245: the 16 GB starter set: stock Qwen3.6 35B-A3B for Brain, Coding and Deep thinking, Gemma 4 26B for Office', big.slots['qwen3.6-35b-a3b']?.join() === 'bob,tinker,deep' && big.slots['gemma4-26b']?.join() === 'office' && !big.models.includes('qwen3-coder-30b'));
check('Qwen3.6 35B-A3B is still in the catalogue to pick', cat.models.some((m) => m.id === 'qwen3.6-35b-a3b' && m.jobs.includes('tinker')));
check('Qwen3 Coder 30B is still in the catalogue to pick', cat.models.some((m) => m.id === 'qwen3-coder-30b' && m.jobs.includes('tinker')));

const id = 'qwen3.6-35b-a3b';
check('Coding thinks at every effort, at 256K', ['low', 'medium', 'high', 'extreme'].every((e) => JSON.stringify(brainDefaults(id, 'tinker', e)) === JSON.stringify({ ctx: 262144 })));
check('everyday chat (Brain) never thinks first, and uses the same 256K load', ['low', 'medium', 'high'].every((e) => JSON.stringify(brainDefaults(id, 'bob', e)) === JSON.stringify({ ctx: 262144, think: false })));
check('every other copy on it gets 256K too, so a hand-off never reloads it', brainDefaults(id, 'scout', 'low').ctx === 262144 && !('think' in brainDefaults(id, 'scout', 'low')));
check('other brains are untouched', JSON.stringify(brainDefaults('qwen3-coder:30b', 'tinker', 'low')) === '{}' && JSON.stringify(brainDefaults('gemma4:26b', 'bob', 'low')) === '{}');

check('family is the Qwen3.5/3.6 one', familyOf(id, null) === 'qwen3.5');
const think = samplingFor({}, id, null, { think: undefined, task: 'coding' });
check('thinking through code: temp 0.6, top_p 0.95, top_k 20, min_p 0, presence_penalty 0 (Qwen3.6 Best Practices)', think.temperature === 0.6 && think.top_p === 0.95 && think.top_k === 20 && think.min_p === 0 && think.presence_penalty === 0, JSON.stringify(think));
const thinkAny = samplingFor({}, id, null, { think: undefined });
check('1.5.148 thinking, general: temp 1.0 (Qwen3.6 Best Practices)', thinkAny.temperature === 1.0 && thinkAny.top_p === 0.95, JSON.stringify(thinkAny));
const plain = samplingFor({}, id, null, { think: false });
check('no thinking: temp 0.7, top_p 0.8, top_k 20, presence_penalty 1.5', plain.temperature === 0.7 && plain.top_p === 0.8 && plain.top_k === 20 && plain.presence_penalty === 1.5, JSON.stringify(plain));
check('with tools the temperature keeps Bob\'s 0.6 cap', samplingFor({}, id, null, { think: false, tools: true }).temperature === 0.6);

const faq = HELP.find((h) => h.id === 'faq-coding-think');
check('Help has the FAQ in Bob\'s voice: coding always thinks, chat answers straight off', faq && /For coding, always/.test(faq.html) && /straight off/.test(faq.html) && faq.title === 'When does Bob think things through first?');
check('the glossary says coding always thinks and chat doesn\'t', /Thinking first<\/dt><dd>[^<]*Low doesn't, and with Qwen3.6 coding jobs always do/.test(HELP.find((h) => h.id === 'glossary').html));
// ---------- 1.5.66: his own one more go thinks it through ----------
{
  const os = await import('node:os'); const path = await import('node:path');
  const { Brain } = await import('../src/brain.js');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob coding '));
  const inn = path.join(tmp, 'inn'), dataDir = path.join(inn, 'bob');
  fs.mkdirSync(dataDir, { recursive: true });
  const make = (bob) => {
    const brain = new Brain({ agentDir: tmp, innDir: inn, dataDir, settingsFile: path.join(dataDir, 'settings.json'), readRoots: [inn], readOnlyRoots: [], recycleBin: false, userName: 'Sam', models: { bob }, engine: 'ollama', ollamaUrl: 'http://127.0.0.1:1' }, () => {});
    clearInterval(brain.reminderTimer);
    brain.ensureModel = async () => {}; brain.fitCtx = async (m, c) => c; brain.recall = async () => '';
    const calls = [];
    const replies = [{ role: 'assistant', content: "Sorry, I can't do that." }, { role: 'assistant', content: 'Here it is: 42.' }];
    brain.engine = { chat: async (o) => { calls.push({ think: o.think, ctx: o.ctx }); return replies.shift() || { role: 'assistant', content: 'ok' }; } };
    return { brain, calls };
  };
  const run = async (b) => { const evs = []; await b.brain.runOn([], 'what is six times seven', (e) => evs.push(e), new AbortController().signal, [], null, 's1'); return evs; };
  const q = make('qwen3.6-35b-a3b');
  const evs = await run(q);
  check('everyday chat on Qwen3.6: the first answer doesn\'t think, at 256K', q.calls[0]?.think === false && q.calls[0]?.ctx === 262144, JSON.stringify(q.calls));
  check('his one more go thinks it through, on the same 256K load', q.calls.length === 2 && q.calls[1].think !== false && q.calls[1].ctx === 262144, JSON.stringify(q.calls));
  check('the chat says so plainly', evs.some((e) => e.type === 'announce' && /thinking it through this time/.test(e.text)));
  const g = make('gemma4:26b');
  const gevs = await run(g);
  // 1.5.206 PC check: thinking on every retry cost answers on Riker, so only the long coders think on a retry again.
  check('another brain\'s retry answers without thinking', g.calls.length === 2 && g.calls[1].think === false && !gevs.some((e) => e.type === 'announce' && /thinking it through/.test(e.text)), JSON.stringify(g.calls));
  check('Help says the second go thinks it through', /second go thinks it through: same brain, no reload/.test(faq.html));
  fs.rmSync(tmp, { recursive: true, force: true });
}

// ---------- 1.5.67: waking the chat brain after a job loads the job's 256K (no 32K reload in between) ----------
{
  const os = await import('node:os'); const path = await import('node:path');
  const { Brain } = await import('../src/brain.js');
  const { chatBrain } = await import('../src/brain-mode.js');
  const { modelFor } = await import('../src/sessions.js');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob wake '));
  const inn = path.join(tmp, 'inn'), dataDir = path.join(inn, 'bob');
  fs.mkdirSync(dataDir, { recursive: true });
  const make = (bob, extra = {}) => {
    const brain = new Brain({ agentDir: tmp, innDir: inn, dataDir, settingsFile: path.join(dataDir, 'settings.json'), readRoots: [inn], readOnlyRoots: [], recycleBin: false, userName: 'Sam', models: { bob }, engine: 'ollama', ollamaUrl: 'http://127.0.0.1:1', ...extra }, () => {});
    clearInterval(brain.reminderTimer);
    brain.ensureModel = async () => {}; brain.fitCtx = async (m, c) => c; brain.recall = async () => '';
    const calls = [], wakes = [];
    brain.engine = { chat: async (o) => { calls.push(o.ctx); return { role: 'assistant', content: 'ok' }; }, isLoaded: async () => false, preload: async (m, k, o) => { wakes.push(o.ctx); return 1; } };
    return { brain, calls, wakes };
  };
  const q = make('qwen3.6-35b-a3b');
  await q.brain.runOn([], 'hi', () => {}, new AbortController().signal, [], null, 's1');
  await q.brain.wake('back to the quick brain after a job');
  check('Qwen3.6: waking the chat brain after a job uses the job\'s 256K, so it doesn\'t reload', q.calls[0] === 262144 && q.wakes[0] === q.calls[0], JSON.stringify({ job: q.calls, wake: q.wakes }));
  check('the chat brain itself is 256K (wake, read-ahead, room checks, lending and the speed test all use it)', chatBrain(q.brain.cfg).ctx === 262144);
  check('every copy on it in Normal is 256K too', modelFor({ models: { bob: 'qwen3.6-35b-a3b', tinker: 'qwen3.6-35b-a3b' } }, 'tinker').ctx === 262144);
  const hand = make('qwen3.6-35b-a3b', { sessionCtx: { normal: 32768 } });
  check('a context picked by hand for Normal still wins', chatBrain(hand.brain.cfg).ctx === 32768);
  const g = make('gemma4:26b');
  check('other brains keep the Normal 32K', chatBrain(g.brain.cfg).ctx === 32768);
  fs.rmSync(tmp, { recursive: true, force: true });
}

// ---------- 1.5.68: the always-thinking Coding copy can't think forever ----------
{
  const os = await import('node:os'); const path = await import('node:path');
  const { LlamaCpp, thinkBudget, LONG_THINK_BUDGET, THINK_BUDGET, repeating } = await import('../src/llamacpp.js');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob budget '));
  const lc = new LlamaCpp({ agentDir: tmp, dataDir: tmp, llamacpp: {} });
  check('Qwen3.6 thinking has a budget at Low (Coding thinks by default) and at High', thinkBudget(id, undefined) === LONG_THINK_BUDGET && thinkBudget(id, 'high') === LONG_THINK_BUDGET && LONG_THINK_BUDGET >= 8192 && LONG_THINK_BUDGET <= 16384);
  check('Medium keeps its own shorter budget; no thinking means no budget', thinkBudget(id, 'medium') === THINK_BUDGET.medium && thinkBudget(id, false) === 0);
  check('other brains thinking at High are left as they were', thinkBudget('qwen3.8-27b', 'high') === 0 && thinkBudget('gemma4:26b', undefined) === 0);
  const realFetch = globalThis.fetch;
  const bodies = [];
  const thinkChunks = (n) => Array.from({ length: n }, () => 'data: {"choices":[{"delta":{"reasoning_content":"hm"}}]}\n\n').join('');
  globalThis.fetch = async (url, init) => {
    if (!init?.body) throw new Error('no props here');
    const b = JSON.parse(init.body); bodies.push(b);
    if (b.chat_template_kwargs?.enable_thinking === false) return new Response('data: {"choices":[{"delta":{"content":"answer"}}]}\n\ndata: [DONE]\n\n');
    const stream = new ReadableStream({ async pull(c) { if (init.signal.aborted) { c.error(new DOMException('aborted', 'AbortError')); return; } c.enqueue(new TextEncoder().encode(thinkChunks(500))); await new Promise((r) => setTimeout(r, 0)); } });
    return new Response(stream);
  };
  for (const [label, think] of [['Low', undefined], ['High', 'high']]) {
    bodies.length = 0;
    const r = await lc.chatOnce({ model: id, messages: [{ role: 'user', content: 'tidy this Unreal helper' }], think });
    check(`${label} Coding on Qwen3.6: thinking stuck repeating itself is stopped, then it answers with thinking off`, r.content === 'answer' && bodies.length === 2 && /going round in circles/.test(JSON.stringify(bodies[1].messages)) && bodies[1].chat_template_kwargs?.enable_thinking === false, JSON.stringify({ r, n: bodies.length }));
    check(`${label} Coding on Qwen3.6 sends presence_penalty 0 while thinking (Qwen3.6 Best Practices) and no fixed reply size`, bodies[0].presence_penalty === 0 && bodies[0].max_tokens === undefined && bodies[1].max_tokens === undefined);
  }
  bodies.length = 0;
  globalThis.fetch = async (url, init) => { if (!init?.body) throw new Error('no props'); bodies.push(JSON.parse(init.body)); return new Response('data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\n'); };
  await lc.chatOnce({ model: 'gemma4:26b', messages: [{ role: 'user', content: 'x' }], think: false });
  check('no request has a fixed reply ceiling, any brain (the engine stops when its memory is full)', bodies[0].max_tokens === undefined);
  lc.current = 'gemma4:26b'; lc.currentCtx = 32768; bodies.length = 0;
  await lc.chatOnce({ model: 'gemma4:26b', messages: [{ role: 'user', content: 'x' }], think: false });
  check('a loaded brain may write up to its whole memory, not half (Nov 24 no-caps rule)', bodies[0].max_tokens === 32768);
  lc.current = null; lc.currentCtx = null;
  globalThis.fetch = async (url, init) => { if (!init?.body) throw new Error('no props'); bodies.push(JSON.parse(init.body)); return new Response(`${Array.from({ length: 400 }, () => 'data: {"choices":[{"delta":{"content":"notice_board "}}]}\n\n').join('')}data: [DONE]\n\n`); };
  bodies.length = 0;
  const loop = await lc.chatOnce({ model: 'gemma4:26b', messages: [{ role: 'user', content: 'x' }], think: false });
  check('an answer stuck writing the same words is stopped early and marked for a loud note (the Go notice_board runaway)', loop.cut === 'repeat' && loop.content.length < 5200 && bodies.length === 1, JSON.stringify({ cut: loop.cut, n: loop.content.length }));
  check('a reply stuck repeating itself is spotted; a ruled line, a short repeat or a varied answer is not', repeating('I will check the file. '.repeat(80)) && !repeating('I will check the file. '.repeat(20)) && !repeating(`ok ${'-'.repeat(100)}\ntext`) && !repeating(Array.from({ length: 300 }, (_, i) => `word${i}`).join(' ')));
  // 1 Dec (harness comparison): a long circle (about 650 characters) and nearly-the-same lines in a changing order are
  // loops too; a long varied list, a numbered table or code with repeated short lines is not.
  const circle = ['I will output the review.', 'I will not add any other text.', 'Just the review.', 'The review is the answer.', 'The user sees the review.', 'The user asked to review my own work.', 'So I am reviewing.', 'The output is the review.', 'I am good.', '"Improve it: I added a Notes column with gardening advice that was not requested."', 'I am done.'].join('\n') + '\n\n';
  const drift = Array.from({ length: 120 }, (_, i) => ['I\'ll call `use_tools` with `mail`.', 'Then I\'ll try `read_mail`.', 'If `read_mail` is not the name, I\'ll try `list_emails`.', 'Wait, I should check `bob_help` first.', 'Actually, I\'ll just call `use_tools` directly.'][(i * 7 + (i >> 3)) % 5]).join('\n\n');
  check('a long circle and nearly-the-same lines in a changing order are loops', repeating(`Thinking.\n${circle.repeat(6)}`) && repeating(drift));
  const listing = Array.from({ length: 80 }, (_, i) => `| ${i + 1} | Message from sender number ${i * 13} about order ${1000 + i} |`).join('\n');
  const code = Array.from({ length: 30 }, (_, i) => `function step${i}(x) {\n  return x + ${i};\n}`).join('\n');
  check('a long numbered table or code with repeated short lines is not a loop', !repeating(listing) && !repeating(code));
  globalThis.fetch = realFetch;
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

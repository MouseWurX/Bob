// 1.5.29: brains that write tool calls as text on Bob's engine (qwen2.5-coder: bare JSON; gpt-oss: Harmony tokens).
import fs from 'node:fs';
import { LlamaCpp, textCalls, cleanHarmony } from '../src/llamacpp.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' ' + extra : ''}`); };
const names = new Set(['remember', 'web_search']);

{ const r = textCalls('{"name": "remember", "arguments": {"fact": "likes tea"}}', names);
  check('qwen2.5-coder: a bare JSON call becomes a real call', r?.calls[0].function.name === 'remember' && r.calls[0].function.arguments.fact === 'likes tea' && r.text === ''); }
{ const r = textCalls('```json\n{"name": "web_search", "parameters": {"query": "weather"}}\n```', names);
  check('a fenced JSON call with "parameters" works too', r?.calls[0].function.arguments.query === 'weather'); }
{ const r = textCalls('<tool_call>\n{"name": "remember", "arguments": {"fact": "a"}}\n</tool_call>\n<tool_call>{"name": "web_search", "arguments": {"query": "b"}}</tool_call>', names);
  check('<tool_call> tags, two calls', r?.calls.length === 2 && r.calls[1].function.name === 'web_search'); }
{ const r = textCalls('<|channel|>analysis<|message|>Need to search.<|end|><|start|>assistant<|channel|>commentary to=functions.web_search <|constrain|>json<|message|>{"query":"news"}<|call|>', names);
  check('gpt-oss Harmony: the commentary call becomes a real call', r?.calls[0].function.name === 'web_search' && r.calls[0].function.arguments.query === 'news'); }
check('a tool Bob didn\'t offer is not called', textCalls('{"name": "delete_everything", "arguments": {}}', names) === null);
check('ordinary text is left alone', textCalls('Sure, I can help with that.', names) === null && textCalls('{"a": 1}', names) === null);
check('Harmony final answer is cleaned for the chat', cleanHarmony('<|channel|>analysis<|message|>think<|end|><|start|>assistant<|channel|>final<|message|>Hello there.<|return|>') === 'Hello there.');

// Through the engine: the JSON never reaches the chat, and the reply carries a real call.
const realFetch = globalThis.fetch;
const sse = (parts) => parts.map((c) => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`).join('') + 'data: [DONE]\n\n';
const tools = [{ type: 'function', function: { name: 'remember', parameters: { type: 'object', properties: {} } } }];
const lc = new LlamaCpp({ agentDir: '.', dataDir: '.', llamacpp: {} });
{
  globalThis.fetch = async () => new Response(sse(['{"name": "rem', 'ember", "arguments": {"fact": "x"}}']));
  const shown = [];
  const r = await lc.chatStream({ model: 'm', messages: [{ role: 'user', content: 'x' }], tools, onToken: (t) => shown.push(t) });
  check('engine: rescued call, nothing shown in the chat', r.tool_calls?.[0].function.name === 'remember' && shown.join('') === '' && r.content === '', JSON.stringify(shown));
}
{
  globalThis.fetch = async () => new Response(sse(['Hello', ' there.']));
  const shown = [];
  const r = await lc.chatStream({ model: 'm', messages: [{ role: 'user', content: 'x' }], tools, onToken: (t) => shown.push(t) });
  check('engine: a normal reply still streams word by word', shown.join('') === 'Hello there.' && shown.length === 2 && !r.tool_calls);
}
{
  globalThis.fetch = async () => new Response(sse(['{"a": ', '1}']));
  const shown = [];
  await lc.chatStream({ model: 'm', messages: [{ role: 'user', content: 'x' }], tools, onToken: (t) => shown.push(t) });
  check('engine: JSON that isn\'t a call is shown at the end', shown.join('') === '{"a": 1}');
}
globalThis.fetch = realFetch;

// Milestone 1 (pr 450): prose and a stray fence around a call, whitespace inside the XML tags, a value over several
// lines, and the loop's guard for a tool call that leaked into the reply as text. Closing tags are put together at
// run time, so none is written out literally in this file.
const LT = '<';
const close = (t) => LT + '/' + t + '>';
const nl = '\n';

{ const r = textCalls('Let me look that up for you.' + nl + '```json' + nl + '{"name": "web_search", "arguments": {"query": "news"}}' + nl + '```' + nl + 'Anything else I can do?', names);
  check('prose before and after, with a stray fence: the JSON call still comes through', r?.calls[0].function.name === 'web_search' && r.calls[0].function.arguments.query === 'news' && r.text === ''); }
{ const call = LT + 'function=remember>' + nl + LT + 'parameter=fact>likes tea' + close('parameter') + nl + close('function');
  const r = textCalls('One moment:' + nl + '```' + nl + call + nl + '```' + nl + 'There it is.', names);
  check('prose before and after, with a stray fence: the XML call still comes through', r?.calls[0].function.name === 'remember' && r.calls[0].function.arguments.fact === 'likes tea'); }
check('a fenced reply with no call in it is still left alone', textCalls('```text' + nl + 'Just talking about calls.' + nl + '```', names) === null);

{ const r = textCalls('< function = web_search >' + nl + '< parameter = query >weather' + LT + ' /parameter >' + nl + '< / function >', names);
  check('spaces inside the function and parameter tags are tolerated', r?.calls[0].function.name === 'web_search' && r.calls[0].function.arguments.query === 'weather'); }
{ const r = textCalls(LT + nl + 'function' + nl + '=' + nl + 'web_search' + nl + '>' + nl + LT + nl + 'parameter' + nl + '=' + nl + 'query' + nl + '>news' + LT + nl + '/parameter' + nl + '>' + nl + LT + nl + '/function' + nl + '>', names);
  check('newlines inside the function and parameter tags are tolerated too', r?.calls[0].function.name === 'web_search' && r.calls[0].function.arguments.query === 'news'); }
{ const r = textCalls(LT + 'function=remember>' + nl + LT + 'parameter=fact>line one' + nl + 'line two' + nl + 'line three' + close('parameter') + nl + close('function'), names);
  check('a parameter value running over several lines is read whole', r?.calls[0].function.arguments.fact === 'line one' + nl + 'line two' + nl + 'line three'); }

// The job loop's guard for a reply whose tool calls leaked as text (src/brain-run-on.js): ask again, twice at most.
const run = fs.readFileSync(new URL('../src/brain-run-on.js', import.meta.url), 'utf8');
const NUDGE = 'Your last reply contained unexecuted XML tags. Emit valid tool calls now without extra prose.';
const guardLine = run.split(nl).find((l) => l.includes('ctx.leakRetries')) || '';
check('a leaked XML turn is asked again with the exact nudge, twice at most', guardLine.includes('(ctx.leakRetries || 0) < 2') && run.includes(NUDGE));
check('the guard fires only when no call parsed and the raw text still holds XML tags', guardLine.includes('!ctx.noTools') && guardLine.includes('!reply?.tool_calls?.length') && guardLine.includes('tool_call') && guardLine.includes('function') && guardLine.includes('i.test(String(reply?.content'));
check('the retry counts itself and hides the nudge in a hidden system note', run.includes('ctx.leakRetries = (ctx.leakRetries || 0) + 1') && run.includes("role: 'system', content: 'Your last reply contained unexecuted XML tags"));
{ // The guard exactly as the loop runs it, with the regex it really uses: two nudges, then the turn ends.
  const leakRe = new RegExp(guardLine.slice(guardLine.indexOf('/<') + 1, guardLine.indexOf('/i.test')), 'i');
  const fires = (ctx, reply) => !ctx.noTools && !reply?.tool_calls?.length && (ctx.leakRetries || 0) < 2 && leakRe.test(String(reply?.content || ''));
  const ctx = {}; const leaked = { content: 'Calling now ' + LT + 'function=web_search>' + LT + 'parameter=query>news' + close('parameter') };
  let nudges = 0;
  while (fires(ctx, leaked)) { ctx.leakRetries = (ctx.leakRetries || 0) + 1; nudges++; }
  check('the 2-retry guard stops after exactly two nudges', nudges === 2 && ctx.leakRetries === 2 && !fires(ctx, leaked));
  check('real tool calls, plain prose and a no-tools round never nudge', !fires({}, { tool_calls: [{ function: { name: 'remember' } }], content: 'x' }) && !fires({}, { content: 'All done.' }) && !fires({ noTools: true }, { content: LT + 'function=remember>' }));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

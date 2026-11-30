// 1.5.29: brains that write tool calls as text on Bob's engine (qwen2.5-coder: bare JSON; gpt-oss: Harmony tokens).
import { LlamaCpp, textCalls, cleanHarmony, wideTextCalls } from '../src/llamacpp.js';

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
// Nov 30: the wide reader (llamacpp.wideTextCalls, off) for SmolLM3 and Phi-4 mini's shapes, from the families rental.
{ const n = new Set(['read_email', 'manage_email', 'osint_lookup', 'ask_user']);
  const smol = '{"name": "read_email", "arguments": {"action": "groups", "from": "me"}}  \n{"name": "read_email", "arguments": {"action": "groups", "from": "me"}}  \n\n**Note:** I\'m reviewing my email first.';
  check('textCalls alone misses SmolLM3\'s two calls and a note', textCalls(smol, n) === null);
  const r = wideTextCalls(smol, n);
  check('wide: SmolLM3\'s two bare calls, the note kept as text', r?.calls.length === 2 && r.calls[0].function.arguments.action === 'groups' && r.text.startsWith('**Note:**'));
  const r2 = wideTextCalls('[{"action": "read_email", "action_input": {"action": "needs_reply", "days": "0"}}]', n);
  check('wide: Phi-4 mini\'s action / action_input list', r2?.calls[0].function.name === 'read_email' && r2.calls[0].function.arguments.action === 'needs_reply');
  const r3 = wideTextCalls('<|tool_call|>[{"name": "ask_user", "arguments": "{\\"question\\": \\"Which?\\"}"}]<|/tool_call|>', n);
  check('wide: calls between <|tool_call|> written as text, string arguments read as JSON', r3?.calls[0].function.arguments.question === 'Which?');
  check('wide: an example inside an explanation never runs', wideTextCalls('Use osint_lookup, for example:\n```json\n{"name": "osint_lookup", "arguments": {"value": "example.com"}}\n```', n) === null);
  check('wide: a tool\'s own description echoed back is not a call', wideTextCalls('[{"type": "function", "function": {"name": "ask_user", "description": "Ask the user", "parameters": {}}}]', n) === null);
  check('wide: one call of a tool not offered spoils the lot', wideTextCalls('{"name": "read_email", "arguments": {}}\n{"name": "rm_rf", "arguments": {}}', n) === null);
  check('wide: plain JSON that is not a call is left alone', wideTextCalls('{"emails": [{"id": 1}]}', n) === null && wideTextCalls('[1, 2]', n) === null);
  check('wide: a fenced call works', wideTextCalls('```json\n{"name": "manage_email", "arguments": {"do": "move"}}\n```', n)?.calls[0].function.arguments.do === 'move');
  check('wide: inputs written beside action count', JSON.stringify(wideTextCalls('[{"action": "read_email", "ids": [101, 102]}]', n)?.calls[0].function.arguments) === '{"ids":[101,102]}');
  const lead = wideTextCalls('Let us look at the inbox.\n\n[{"name": "read_email", "arguments": {"action": "list"}}]', n);
  check('wide: a short lead-in, then the call to the end', lead?.calls[0].function.name === 'read_email' && lead.text === 'Let us look at the inbox.');
  check('wide: a lead-in with a colon and a fence', wideTextCalls('The call you need is: ```json {"name": "manage_email", "arguments": {"do": "move"}} ```', n)?.calls.length === 1);
  check('wide: a call quoted mid-explanation never runs', wideTextCalls('For example: {"name": "read_email", "arguments": {}} is how I would look, but first tell me more.', n) === null);
  check('wide: a lead-in longer than 400 characters is left alone', wideTextCalls(`${'word '.repeat(90)}\n{"name": "read_email", "arguments": {}}`, n) === null);
  check('wide: a lead-in that teaches a call is left alone', wideTextCalls('You can use this:\n{"name": "read_email", "arguments": {}}', n) === null);
  check('wide: an action that is not a tool is left alone', wideTextCalls('[{"action": "needs_reply", "ids": [1]}]', n) === null);
}
// Through the engine: off by default; on, a Phi-4 mini list is held back from the chat and becomes a real call.
{
  const phiTools = [{ type: 'function', function: { name: 'read_email', parameters: { type: 'object', properties: {} } } }];
  const phi = ['[{"action": "read_email", ', '"action_input": {"action": "needs_reply"}}]'];
  globalThis.fetch = async () => new Response(sse(phi));
  let shown = [];
  let r = await lc.chatStream({ model: 'm', messages: [{ role: 'user', content: 'x' }], tools: phiTools, onToken: (t) => shown.push(t) });
  check('engine, wide off (default): the action list stays text', !r.tool_calls && shown.join('').startsWith('[{"action"'));
  const lcw = new LlamaCpp({ agentDir: '.', dataDir: '.', llamacpp: { wideTextCalls: true } });
  globalThis.fetch = async () => new Response(sse(phi));
  shown = [];
  r = await lcw.chatStream({ model: 'm', messages: [{ role: 'user', content: 'x' }], tools: phiTools, onToken: (t) => shown.push(t) });
  check('engine, wide on: a real call, nothing shown in the chat', r.tool_calls?.[0].function.name === 'read_email' && shown.join('') === '', JSON.stringify(shown));
}
globalThis.fetch = realFetch;
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

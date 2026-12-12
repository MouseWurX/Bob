import { LlamaCpp, frozenTools } from '../src/llamacpp.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra && !ok ? ' -> ' + extra : ''}`); };

// ---------- a byte-identical prefix across two tool turns ----------
const sys = { role: 'system', content: 'steady instructions, no timestamps, no step counters' };
const hist = [
  sys,
  { role: 'user', content: 'look at the file' },
  { role: 'assistant', content: '', tool_calls: [{ function: { name: 'read_file', arguments: '{"path":"a.txt"}' } }] },
  { role: 'tool', tool_name: 'read_file', content: 'the file says hello' }
];
const s1 = JSON.stringify(LlamaCpp.toOpenAI([...hist, { role: 'user', content: 'turn one' }]));
const s2 = JSON.stringify(LlamaCpp.toOpenAI([...hist, { role: 'user', content: 'turn two' }]));
const cut1 = s1.indexOf('"turn one"'), cut2 = s2.indexOf('"turn two"');
check('the serialized prefix of the two tool turns is byte-for-byte the same', cut1 > 0 && cut2 > 0 && s1.slice(0, cut1) === s2.slice(0, cut2));

// ---------- the frozen tools schema ----------
const tools = [{ type: 'function', function: { name: 'read_file', description: 'read the file', parameters: { type: 'object', properties: { path: { type: 'string' } } } } }];
const a1 = frozenTools(tools), a2 = frozenTools(tools);
check('the tools schema is frozen: the same array always gives the same reference', a1 === a2);
check('...and it is still a valid schema', Array.isArray(a1) && a1[0].function.name === 'read_file');
check('an empty or missing tools list stays undefined', frozenTools([]) === undefined && frozenTools(undefined) === undefined);

// ---------- the request body ----------
const eng = Object.create(LlamaCpp.prototype);
eng.url = 'http://fake-engine';
eng.cfg = { llamacpp: {} };
eng.sampling = () => ({}); eng.thinkArgs = () => ({});
eng.current = undefined; eng.currentCtx = 0;
const realFetch = globalThis.fetch;
const fakeFetch = async (url, o) => { eng.body = JSON.parse(o.body); return { ok: true, status: 200, text: async () => '{}' }; };
globalThis.fetch = fakeFetch;
try { await eng.post('fake-model', [...hist, { role: 'user', content: 'turn one' }], tools, undefined, false, undefined, undefined); }
finally { globalThis.fetch = realFetch; }
check('the request body carries cache_prompt: true', eng.body.cache_prompt === true);
check('...and id_slot: 0 while parallel is 1 (the default)', eng.body.id_slot === 0);
check('...and the tools block is the frozen one', JSON.stringify(eng.body.tools) === JSON.stringify(a1));

// parallel above 1: the slot pin drops out, cache_prompt stays.
eng.cfg = { llamacpp: { parallel: 2 } };
globalThis.fetch = fakeFetch;
try { await eng.post('fake-model', [...hist, { role: 'user', content: 'turn one' }], tools, undefined, false, undefined, undefined); }
finally { globalThis.fetch = realFetch; }
check('with parallel above 1 there is no id_slot', eng.body.id_slot === undefined);
check('...and cache_prompt stays true anyway', eng.body.cache_prompt === true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
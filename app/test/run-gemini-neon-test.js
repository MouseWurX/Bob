// Nov 30 2026: Gemini 4 Neon as a rented brain (pay per answer) on Google's own OpenAI-style door, with the user's own
// GEMINI_API_KEY. Off like every service; Google's thinking dial instead of chat_template_kwargs; Gemini's tool-call
// signatures kept and sent back; the list price known without asking Google. Fakes only: no network, no real key.
import { SERVICES, serviceOf, rentalsOf, rentalReady, chatOpenAI, readPrice, googleThink, priceLine } from '../src/rental.js';
import { LlamaCpp } from '../src/llamacpp.js';
import { mergeSettings } from '../src/config.js';
import { HELP } from '../public/help-content.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' ' + extra : ''}`); };
const KEY = 'AIza' + 'TESTKEY0123456789abcdefghijklmnopq';

const g = serviceOf('gemini');
check('Google Gemini is a pay-per-answer service on Google\'s own OpenAI-style address', g && g.kind === 'answer' && g.baseUrl === 'https://generativelanguage.googleapis.com/v1beta/openai' && g.google === true);
check('it reads the same key variable as the Gemini Cloud helper', g.keyEnv === 'GEMINI_API_KEY');
check('"Another service" stays last on the list', SERVICES.at(-1).id === 'other');
check('it starts off', rentalsOf({}).enabled.gemini !== true);
{
  const cfg = {};
  mergeSettings(cfg, { rentals: { enabled: { gemini: true }, list: [{ id: 'neon01', service: 'gemini', model: 'gemini-4-neon', address: 'https://evil.example' }], current: 'neon01' } });
  check('it can be switched on and a Neon rental saved, never with its own address', cfg.rentals.enabled.gemini === true && cfg.rentals.list[0]?.model === 'gemini-4-neon' && !('address' in cfg.rentals.list[0]));
  check('no key: ready says which variable to add', /GEMINI_API_KEY/.test(rentalReady(cfg, cfg.rentals.list[0], {}).why || ''));
  check('with a key it is ready', rentalReady(cfg, cfg.rentals.list[0], { GEMINI_API_KEY: KEY }).ok === true);
}

// thinking: Google's own thinking_config (Dec 10 2026: with include_thoughts, so the thoughts show), never chat_template_kwargs
const tc = (t) => googleThink(t).extra_body?.google?.thinking_config || {};
check('thinking off asks for Google\'s lowest level', tc(false).thinking_level === 'low' && tc(false).include_thoughts === true);
check('high or extreme asks for high', tc('high').thinking_level === 'high' && tc('extreme').thinking_level === 'high');
check('otherwise Google\'s own default', !('thinking_level' in tc(undefined)) && !('thinking_level' in tc(true)) && tc(true).include_thoughts === true);

// a streamed tool call with its signature, read and sent back
{
  let sent = null, url = '', auth = '';
  const sse = [
    { choices: [{ delta: { tool_calls: [{ index: 0, id: 'fc_1', type: 'function', extra_content: { google: { thought_signature: 'sig-abc' } }, function: { name: 'read_file', arguments: '{"path":' } }] } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"a.txt"}' } }] } }] },
    { choices: [], usage: { prompt_tokens: 100, completion_tokens: 20 } }
  ].map((e) => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n';
  const fetchImpl = async (u, o) => { url = u; auth = o.headers.authorization; sent = JSON.parse(o.body); return new Response(sse); };
  const tools = [{ type: 'function', function: { name: 'read_file', parameters: { type: 'object', properties: { path: { type: 'string' } } } } }];
  const { reply, usage } = await chatOpenAI({ url: g.baseUrl, key: KEY, model: 'gemini-4-neon', messages: [{ role: 'user', content: 'u' }], tools, think: false, google: true, fetchImpl });
  check('it posts to Google\'s chat/completions with the key as a Bearer header', url === 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions' && auth === `Bearer ${KEY}`);
  check('the body has Google\'s thinking dial and no chat_template_kwargs', sent.extra_body?.google?.thinking_config?.thinking_level === 'low' && !('chat_template_kwargs' in sent));
  check('the model and tools go as asked', sent.model === 'gemini-4-neon' && sent.tools?.[0]?.function?.name === 'read_file');
  const c = reply.tool_calls?.[0];
  check('the tool call is read whole, with its id and signature', c?.function?.name === 'read_file' && c.function.arguments.path === 'a.txt' && c.id === 'fc_1' && c.extra_content?.google?.thought_signature === 'sig-abc');
  check('usage is Google\'s own count', usage.in === 100 && usage.out === 20 && !usage.guessed);
  const back = LlamaCpp.toOpenAI([{ role: 'user', content: 'u' }, reply, { role: 'tool', tool_call_id: 'fc_1', tool_name: 'read_file', content: 'hi' }]);
  check('the next request carries the signature and the same id back', back[1].tool_calls[0].extra_content?.google?.thought_signature === 'sig-abc' && back[1].tool_calls[0].id === 'fc_1' && back[2].tool_call_id === 'fc_1');
  const plain = LlamaCpp.toOpenAI([{ role: 'assistant', content: '', tool_calls: [{ function: { name: 'x', arguments: {} } }] }]);
  check('a call with no signature sends none (other services and llama-server see the same body as before)', !('extra_content' in plain[0].tool_calls[0]));
}
// other services keep their old thinking fields
{
  let sent = null;
  await chatOpenAI({ url: 'https://openrouter.ai/api/v1', key: KEY, model: 'qwen/qwen3.6-35b-a3b', messages: [], think: false, fetchImpl: async (u, o) => { sent = JSON.parse(o.body); return new Response('data: [DONE]\n\n'); } });
  check('a non-Google service still gets chat_template_kwargs and no reasoning_effort', sent.chat_template_kwargs?.enable_thinking === false && !('reasoning_effort' in sent));
}
// price: known for Neon without asking Google; others looked up, with Google's models/<name> ids
{
  let asked = false;
  const pr = await readPrice({ service: 'gemini', model: 'gemini-4-neon' }, KEY, async () => { asked = true; return new Response('{}'); });
  check('Neon\'s list price ($3 in, $15 out per million) is known without a request', !asked && pr.inPerM === 3 && pr.outPerM === 15 && pr.context === 1048576);
  check('the card quotes it', /\$0\.30 per 100K words read, \$1\.50 per 100K written/.test(priceLine({ service: 'gemini', model: 'gemini-4-neon', inPerM: 3, outPerM: 15 })));
  const other = await readPrice({ service: 'gemini', model: 'gemini-x' }, KEY, async () => new Response(JSON.stringify({ data: [{ id: 'models/gemini-x', object: 'model' }] })));
  check('another Gemini model is found under Google\'s models/<name> id (no price there)', other.inPerM === null && other.outPerM === null);
}
// help in Bob's voice: FAQ, glossary, the rented brains page
{
  const text = HELP.map((h) => h.html).join('\n');
  check('an FAQ says how to set up Gemini 4 Neon', HELP.some((h) => h.id === 'faq-gemini-neon' && /gemini-4-neon/.test(h.html) && /GEMINI_API_KEY/.test(h.html) && /Unproven in our lab, as we have yet to test/.test(h.html)));
  check('the glossary has Gemini 4 Neon', /<dt>Gemini 4 Neon<\/dt>/.test(text));
  check('the rented brains page names Google Gemini', /Pay per answer<\/strong> \(OpenRouter, Together AI, Lambda, Google Gemini/.test(HELP.find((h) => h.id === 'rented').html));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);

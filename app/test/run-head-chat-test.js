// Tests chat heads on your own key (src/head-chat.js) and Claude's own door (src/anthropic-chat.js), Dec 6 2026.
// Nothing goes online: a pretend Anthropic answers. No real keys or environment are read.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HEADS, headOfSession, headSession, headRental, headLimit, headSpent, headReady, headsView, cleanHeadLimits, DEFAULT_LIMIT, keyNameOf } from '../src/head-chat.js';
import { toAnthropic, requestBody, chatAnthropic, effortFor } from '../src/anthropic-chat.js';
import { Rentals } from '../src/rental.js';
import { companyHeads } from '../src/net-overlay.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' ' + extra : ''}`); };
const here = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => fs.readFileSync(path.join(here, '..', f), 'utf8').replace(/\r\n/g, '\n');
const KEY = ['sk', 'ant', 'test'].join('-') + '-not-a-real-key-000000';

// ---- head-chat.js ----
check('the three heads, with their sessions', HEAD_IDS_OK());
function HEAD_IDS_OK() { return ['claude', 'openai', 'gemini'].every((id) => HEADS[id] && headOfSession(headSession(id)) === id) && headOfSession('main') === '' && headOfSession('head-qwen') === '' && headOfSession('head-claude x') === ''; }
check('each head shares its Cloud helper key name', keyNameOf('claude') === 'ANTHROPIC_API_KEY' && keyNameOf('gemini') === 'GEMINI_API_KEY' && keyNameOf('openai') === 'OPENAI_API_KEY');
check('the limit starts at $20 and takes a number you set', headLimit({}, 'claude') === DEFAULT_LIMIT && DEFAULT_LIMIT === 20 && headLimit({ headLimits: { claude: 5 } }, 'claude') === 5 && headLimit({ headLimits: { claude: 0 } }, 'claude') === 0 && headLimit({ headLimits: { claude: -3 } }, 'claude') === 20);
check('only known heads and plain numbers are kept', JSON.stringify(cleanHeadLimits({ claude: '12.345', evil: 9, gemini: 'x', openai: -1 })) === '{"claude":12.35}');
const cfg = { cloudHelpers: { anthropic: { model: 'claude-sonnet-5-5' } } };
const r = headRental(cfg, 'claude');
check('the head rental uses the model picked beside the key, with its list price', r.model === 'claude-sonnet-5-5' && r.inPerM === 2 && r.outPerM === 10 && r.head === 'claude' && /^[a-z0-9]{6,12}$/.test(r.id));
check('with no model picked, a sensible one', headRental({}, 'claude').model === 'claude-opus-5-5' && headRental({}, 'gemini').model === 'gemini-4-neon');
const now = new Date(2026, 11, 15).getTime();
const rows = [{ rental: 'headclaude', usd: 3, at: now - 1000 }, { rental: 'headclaude', usd: 9, at: new Date(2026, 10, 30).getTime() }, { rental: 'abc123', usd: 50, at: now }];
check('spending counts only this head, this month', headSpent(rows, 'claude', now) === 3);
check('no key: a plain line where to paste it', /Paste it in Settings, Connectors, Claude/.test(headReady({}, 'claude', { env: {} }).why));
check('key and room: ready', headReady({}, 'claude', { env: { ANTHROPIC_API_KEY: KEY }, spent: 1 }).ok === true);
check('limit reached: stops and says so', /reached this month's limit/.test(headReady({ headLimits: { claude: 2 } }, 'claude', { env: { ANTHROPIC_API_KEY: KEY }, spent: 2 }).why));
const hv = headsView(cfg, { env: { GEMINI_API_KEY: KEY }, rows });
check('the Settings view says key found, never the key', hv.find((h) => h.id === 'gemini').keyFound === true && hv.find((h) => h.id === 'claude').keyFound === false && !JSON.stringify(hv).includes(KEY));

// ---- the head on Bob's cube row ----
const heads = companyHeads({ chatHeads: { claude: true, qwen: true } }, { agents: [] }, { ANTHROPIC_API_KEY: KEY });
check('with its key saved, the Claude head opens its own chat', heads.find((h) => h.id === 'claude')?.chat === 'head-claude');
check('a head without a key (or without an API) keeps opening its agents or Settings', !heads.find((h) => h.id === 'qwen')?.chat && !companyHeads({ chatHeads: { claude: true } }, { agents: [] })[0].chat);

// ---- anthropic-chat.js: Bob's history to the Messages API ----
const hist = [
  { role: 'system', content: 'You are Bob.' },
  { role: 'user', content: 'list my files' },
  { role: 'assistant', content: 'Looking.', tool_calls: [{ id: 'call_1', function: { name: 'list_files', arguments: { path: 'C:/x' } } }, { function: { name: 'read_file', arguments: '{"path":"a.txt"}' } }] },
  { role: 'tool', tool_call_id: 'call_1', tool_name: 'list_files', content: 'a.txt' },
  { role: 'tool', tool_name: 'read_file', content: 'hello' },
  { role: 'system', content: 'Turn note: it is Sunday.' },
  { role: 'user', content: 'thanks', images: ['iVBORw0KGgo='] }
];
const t = toAnthropic(hist);
check('system lines go to the top-level system prompt, in order', t.system === 'You are Bob.\n\nTurn note: it is Sunday.');
check('tool calls become tool_use blocks with their inputs as objects', t.messages[1].role === 'assistant' && t.messages[1].content.filter((b) => b.type === 'tool_use').length === 2 && t.messages[1].content[1].input.path === 'C:/x' && t.messages[1].content[2].input.path === 'a.txt');
check('both results go back in one user message, first, matched by id', t.messages[2].role === 'user' && t.messages[2].content[0].type === 'tool_result' && t.messages[2].content[1].type === 'tool_result' && t.messages[2].content[0].tool_use_id === 'call_1' && t.messages[2].content[1].tool_use_id === t.messages[1].content[2].id);
check('the next words and a picture join that user message after the results', t.messages[2].content.some((b) => b.type === 'text' && b.text === 'thanks') && t.messages[2].content.some((b) => b.type === 'image' && b.source.media_type === 'image/png'));
check('roles alternate, starting with the user', t.messages.every((m, i) => m.role === (i % 2 ? 'assistant' : 'user')));
const dangling = toAnthropic([{ role: 'user', content: 'go' }, { role: 'assistant', content: '', tool_calls: [{ id: 'c9', function: { name: 'x', arguments: {} } }] }, { role: 'user', content: 'stop' }]);
check('a tool call left without a result gets a short one, so the request is valid', dangling.messages[2].content[0].type === 'tool_result' && dangling.messages[2].content[0].tool_use_id === 'c9');
const body = requestBody({ model: 'claude-opus-5-5', messages: hist, tools: [{ function: { name: 'list_files', description: 'List', parameters: { type: 'object', properties: { path: { type: 'string' } } } } }], think: 'high' });
check('the request: streamed, adaptive thinking shown summed up, effort from Bob\'s effort, tools in Anthropic form', body.stream === true && body.thinking.type === 'adaptive' && body.thinking.display === 'summarized' && body.output_config.effort === 'high' && body.tools[0].input_schema.properties.path && !('budget_tokens' in body.thinking) && !('temperature' in body));
check('Opus 5.5 asks for Anthropic\'s fallback when a safety check declines', body.fallbacks === 'default' && requestBody({ model: 'claude-haiku-5-5', messages: hist }).fallbacks === undefined);
check('effort words', effortFor(false) === 'low' && effortFor('extreme') === 'high' && effortFor(undefined) === 'medium');
check('no thinking block is ever sent back', !JSON.stringify(body.messages).includes('"thinking"'));

// A pretend Anthropic that streams one text line and one tool call.
const sse = (evs) => evs.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
const stream = sse([
  { type: 'message_start', message: { usage: { input_tokens: 100, cache_read_input_tokens: 20, output_tokens: 1 } } },
  { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Plan: list.' } },
  { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'On it.' } },
  { type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 'toolu_1', name: 'list_files', input: {} } },
  { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '{"path":' } },
  { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '"C:/x"}' } },
  { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 40 } },
  { type: 'message_stop' }
]);
const seen = [];
const fake = (status, text) => async (url, opts) => { seen.push({ url, opts }); return { ok: status === 200, status, text: async () => text, body: (async function* () { yield new TextEncoder().encode(text.slice(0, 50)); yield new TextEncoder().encode(text.slice(50)); })() }; };
const tokens = [], thoughts = [];
const out = await chatAnthropic({ key: KEY, model: 'claude-opus-5-5', messages: hist, tools: [], onToken: (x) => tokens.push(x), onThink: (x) => thoughts.push(x), fetchImpl: fake(200, stream) });
check('words stream, thinking goes to the bubble, the tool call comes back whole', tokens.join('') === 'On it.' && thoughts.join('') === 'Plan: list.' && out.reply.content === 'On it.' && out.reply.tool_calls[0].id === 'toolu_1' && out.reply.tool_calls[0].function.arguments.path === 'C:/x');
check('usage counts cached words too', out.usage.in === 120 && out.usage.out === 40);
check('it calls /v1/messages with the key in x-api-key and the fallback beta', seen[0].url === 'https://api.anthropic.com/v1/messages' && seen[0].opts.headers['x-api-key'] === KEY && seen[0].opts.headers['anthropic-beta'] === 'server-side-fallback-2026-07-01');
let err = '';
try { await chatAnthropic({ key: KEY, model: 'claude-opus-5-5', messages: hist, fetchImpl: fake(401, 'bad key ' + KEY), scrub: (s) => s.split(KEY).join('[key]') }); } catch (e) { err = e.message; }
check('a refused key says where to paste a new one, and never shows the key', /Settings, Connectors, Claude/.test(err) && !err.includes(KEY));

// ---- Rentals: the head chat runs without the Hire it card or the rental limits, and keeps its own ----
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-head-'));
const rcfg = { dataDir: dir, rentals: {}, headLimits: { claude: 1 } };
const logs = [];
const rentals = new Rentals(rcfg, { fetchImpl: fake(200, stream), env: { ANTHROPIC_API_KEY: KEY }, log: (k, x) => logs.push(x), now: () => now });
const emitted = [];
const reply = await rentals.chat(headRental(rcfg, 'claude'), { messages: hist, tools: [], emit: (e) => emitted.push(e) });
check('a head chat answers with no rental limits set and no card', reply.content === 'On it.' && emitted.some((e) => e.action === 'used'));
check('its cost is in the ledger under the head, and not in the rentals month', rentals.headSpent('claude') > 0 && rentals.spent() === 0);
rentals.ledger.add({ rental: 'headclaude', usd: 5 });
let stopped = '';
try { await rentals.chat(headRental(rcfg, 'claude'), { messages: hist, tools: [] }); } catch (e) { stopped = e.message; }
check('over the month\'s limit it stops and says so', /reached this month's limit/.test(stopped));
check('no key ever reaches the log', !logs.join('\n').includes(KEY));
fs.rmSync(dir, { recursive: true, force: true });

// ---- wiring ----
const server = read('src/server.js'), runOn = read('src/brain-run-on.js'), pages = read('public/cellar-pages.js'), overlay = read('public/net-overlay.js'), queue = read('src/brain-queue.js');
check('the server marks a head chat\'s messages for its head', /const head = headOfSession\(sessionId\)/.test(server) && /extra\.head \? \{ head: String\(extra\.head\) \}/.test(queue));
check('the brain runs a head chat on the head, with no Hire it card', /if \(job\?\.head && !job\.side && !job\.guest\)/.test(runOn) && /rented = rental; borrowing = false;/.test(runOn));
check('Settings, Agents: key, chat head switch and monthly limit come first', /<h4 class="ssub">Chat with \$\{esc\(co\.name\)\}<\/h4>/.test(pages) && /data-headlimit=/.test(pages) && pages.indexOf('Chat with ${esc(co.name)}') < pages.indexOf('(the program)</h4>'));
check('clicking a keyed head opens its chat, with a bar that says who answers and a way back', /if \(s\.it\.chat\) \{/.test(overlay) && /answers here, on your own key/.test(overlay) && /Back to Bob/.test(overlay));

const tg = read('src/telegram.js'), tgUi = read('public/telegram.js'), agentsSrc = read('src/coding-agents.js'), cellar = read('public/cellar.js');
check('Telegram: the bot token is pasted in Settings and kept locked; pasting it turns Telegram on', /typeof b\.token === 'string'/.test(tg) && /saveKey\(brain\.cfg, TOKEN_ENV, t\)/.test(tg) && /data-tg-token-in/.test(tgUi) && !/Add a Windows user variable/.test(tgUi));
check('Rented-brain services: a key box beside each, saved under its own name', /data-keysave="\$\{esc\(s\.keyEnv\)\}"/.test(pages) && /addKey: \{ name: b\.dataset\.keysave, value \}/.test(cellar));
check('Coding agents: adding one turns them on; Sign in works without an account name', /agents\.store\.on = true/.test(agentsSrc) && !/Give the account a name first/.test(agentsSrc) && !/Needs <strong>Run coding agents<\/strong>/.test(read('public/coding-agents.js')));

// Dec 6 2026: "Add a brain from a file" did nothing because a helper inside the same click handler was also called
// ownPick, which hid the real picker there ("Cannot access 'ownPick' before initialization", swallowed by async).
check('the file picker for a brain is not hidden by a same-named helper', (cellar.match(/\bownPick\b\s*=/g) || []).length === 0 && /async function ownPick\(kind\)/.test(cellar) && /const ownKey = \(v\) =>/.test(cellar));

// Dec 6 2026 real-app check findings
const pc = read('public/privacy-card.js'), ca = read('public/coding-agents.js'), br = read('public/brains.js');
check('a chat head switched off stays off (the setting is replaced, not merged)', /replaceSettings\(cfg, \{ chatHeads: cleanChatHeads/.test(server));
check('one privacy card per service at a time: a second press is not stacked or sent twice', /Answer the privacy card first\./.test(pc) && /open\.has\(id\)/.test(pc));
check('coding agents: Add is pressed once, Sign in keeps the list, the typed name survives Pick a folder', /if \(adding\) return;/.test(ca) && /if \(Array\.isArray\(r\?\.agents\)\) v = r;/.test(ca) && /value="\$\{esc\(draft\.name\)\}"/.test(ca));
check('a Bob with no main brain still has Add a brain from a file on the Brains page', /: `<div class="add-file">\$\{ownFormHtml\(ctx\) \|\| OWN_BUTTONS\}<\/div>`/.test(br));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

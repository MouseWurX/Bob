// Review on another computer (Dec 17 2026, src/review-server.js): the Settings value, the request it sends (no reply
// size: no caps), and a real Brain sending its High/Max review to a pretend llama-server, the file reading still run
// here, and falling back to checking here when the other computer can't answer.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { Brain } from '../src/brain.js';
import { cleanReviewServer, reviewServerFor, serverCheck, serverCheckingLine } from '../src/review-server.js';
import { chatOpenAI } from '../src/rental.js';
import { saveSettings, replaceSettings } from '../src/config.js';
import { soloBrain } from '../src/solo-effort.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra && !ok ? ' -> ' + extra : ''}`); };

// ---------- the Settings value ----------
check('a plain host and port gets http:// and /v1', cleanReviewServer({ url: '100.64.0.9:8091', model: 'inkling-reviewer', name: 'the laptop' })?.url === 'http://100.64.0.9:8091/v1');
check('an address that already ends in /v1 is kept', cleanReviewServer({ url: 'http://pc.local:8080/v1/' })?.url === 'http://pc.local:8080/v1');
check('empty, junk or a non-web address is no reviewer', cleanReviewServer({ url: '' }) === null && cleanReviewServer(null) === null && cleanReviewServer({ url: 'ftp://x' }) === null && cleanReviewServer({ url: 'http://a b' }) === null);
check('a name is given when none is set, and odd characters are taken out', cleanReviewServer({ url: 'x:1' }).name === 'my review computer' && cleanReviewServer({ url: 'x:1', name: '<b>"Lap"</b>' }).name === 'bLap/b');
check('side jobs and guests keep their own checks', reviewServerFor({ reviewServer: { url: 'x:1' } }, { side: true }) === null && reviewServerFor({ reviewServer: { url: 'x:1' } }, { guest: true }) === null && reviewServerFor({ reviewServer: { url: 'x:1' } }, {})?.server === true);
check('the chat line names it and says Bob checks here if it can\'t', /checks it on the laptop \(inkling-reviewer\)\. If it can't, I check it here\./.test(serverCheckingLine('Second look', { name: 'the laptop', model: 'inkling-reviewer' })));

// ---------- the request: no reply size ----------
{ let body = null;
  const fakeFetch = async (url, o) => { body = JSON.parse(o.body); return { ok: true, body: (async function* () { yield new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Looks right."}}]}\n\ndata: [DONE]\n'); })() }; };
  await chatOpenAI({ url: 'http://x/v1', key: '', model: 'm', messages: [{ role: 'user', content: 'hi' }], maxTokens: null, fetchImpl: fakeFetch });
  check('a review sends no max_tokens (no caps on thinking or answers)', body && !('max_tokens' in body), JSON.stringify(body));
  await chatOpenAI({ url: 'http://x/v1', key: '', model: 'm', messages: [{ role: 'user', content: 'hi' }], fetchImpl: fakeFetch });
  check('rented brains keep their reply size as before', body?.max_tokens === 32768);
  let threw = '';
  try { await serverCheck({ url: 'u', model: 'm' }, { messages: [], chat: async () => ({ reply: { role: 'assistant', content: '  ' } }) }); } catch (e) { threw = e.message; }
  check('an empty reply counts as no check', threw === 'it came back empty');
}

// ---------- a real Brain, a pretend llama-server ----------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-rs-'));
const agentDir = path.join(tmp, 'Agent'), innDir = path.join(agentDir, 'inn'), dataDir = path.join(innDir, 'bob');
fs.mkdirSync(dataDir, { recursive: true });
fs.writeFileSync(path.join(innDir, 'notes.txt'), 'the cache files stay behind');
const cfg = { agentDir, innDir, dataDir, settingsFile: path.join(dataDir, 'settings.json'), logbook: path.join(innDir, 'logbook.md'), readRoots: [innDir], readOnlyRoots: [], recycleBin: false, userName: 'Sam',
  models: { bob: 'main:latest', reviewer: 'qwen3.8:27b' }, engine: 'ollama', ollamaUrl: 'http://127.0.0.1:1' };
const brain = new Brain(cfg, () => {});
clearInterval(brain.reminderTimer);
let loaded = 0, localChats = 0;
brain.ensureModel = async (m) => { loaded++; return m; }; brain.fitCtx = async () => 8192; brain.recall = async () => '';
brain.saveSession = () => {}; brain.saveQueue = () => {};
brain.chatSafe = async () => { localChats++; return { role: 'assistant', content: 'Looks right. (checked here)' }; };

// The pretend reviewer: first asks to read a file, then answers from what it was sent.
const asks = [];
let mode = 'ok';
const srv = http.createServer((req, res) => {
  let raw = ''; req.on('data', (c) => { raw += c; }); req.on('end', () => {
    const b = JSON.parse(raw); asks.push(b);
    if (mode === 'down') { res.writeHead(503); res.end('loading'); return; }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const sawFile = b.messages.some((m) => m.role === 'tool' && /cache files stay behind/.test(m.content || ''));
    const delta = sawFile ? { content: 'Improve it: safe start leaves the cache files behind.' } : { tool_calls: [{ index: 0, id: 'c1', function: { name: 'read_file', arguments: JSON.stringify({ path: path.join(innDir, 'notes.txt') }) } }] };
    res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
  });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const port = srv.address().port;
const job = () => { const events = []; return { allowAll: new Set(), signal: new AbortController().signal, events, emit: (e) => events.push(e), job: { effort: 'high', solo: true } }; };

{ // set it the way Settings does
  replaceSettings(cfg, { reviewServer: { url: `127.0.0.1:${port}`, model: 'inkling-reviewer', name: 'the laptop' } });
  check('Settings keeps the cleaned value', cfg.reviewServer?.url === `http://127.0.0.1:${port}/v1` && JSON.parse(fs.readFileSync(cfg.settingsFile, 'utf8')).reviewServer.name === 'the laptop');
  const ctx = job();
  const said = await brain.runHat('reviewer', 'Review your own work this turn.', ctx, soloBrain(cfg));
  check('the review is thought out on the other computer', /safe start leaves the cache files behind/.test(said), said);
  check('the file it asked for was read here and sent back', asks.length === 2 && asks[1].messages.some((m) => m.role === 'tool'));
  check('it got Bob\'s read-only reviewer tools, and no reply size', (asks[0].tools || []).some((t) => t.function?.name === 'read_file') && !(asks[0].tools || []).some((t) => t.function?.name === 'write_file') && !('max_tokens' in asks[0]));
  check('it asked for the brain by the name set', asks[0].model === 'inkling-reviewer');
  check('nothing loaded or swapped here for it', loaded === 0 && localChats === 0);
  check('the chat says where the check happens', ctx.events.some((e) => e.type === 'announce' && /checks it on the laptop \(inkling-reviewer\)/.test(e.text)));
}

{ // the other computer can't answer: Bob says so and checks here
  mode = 'down';
  const ctx = job();
  const said = await brain.runHat('reviewer', 'Review your own work this turn.', ctx, soloBrain(cfg));
  check('can\'t reach it: the check happens here', /checked here/.test(said) && localChats === 1 && loaded === 1, said);
  check('and the chat says why', ctx.events.some((e) => e.type === 'announce' && /the laptop couldn't finish the check/.test(e.text)));
}

{ // emptied in Settings: reviews are here again
  mode = 'ok'; asks.length = 0;
  replaceSettings(cfg, { reviewServer: null });
  const said = await brain.runHat('reviewer', 'Review your own work this turn.', job(), soloBrain(cfg));
  check('an empty address reviews here, as before', asks.length === 0 && /checked here/.test(said));
  saveSettings(cfg, { reviewServer: { url: 'not a url at all' } });
  check('a bad address saves as none', cfg.reviewServer === null);
}

const help = fs.readFileSync(new URL('../public/help-content.js', import.meta.url), 'utf8');
check('Help, the glossary and the FAQ cover it', help.includes("set('Review on another computer'") && help.includes('<dt>Review computer</dt>') && help.includes("id: 'faq-review-server'"));

srv.close();
clearInterval(brain.reminderTimer);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

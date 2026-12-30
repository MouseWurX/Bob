// Loop test (Nov 11): the tool quiz run through Bob's REAL turn loop, not one bare first answer. experts-test.mjs hands a
// brain every tool at once and scores its first reply; Bob's chat never does that (he starts with a few tools and adds
// groups), and that quiz can't see anything the loop does after the first reply. Here each job goes through
// Brain.enqueue with Bob's real toolbox, checks and retries. The brain thinks on a llama-server; the tools are fakes
// with fixed results (nothing on this PC is touched), and a few fail on purpose to see how he recovers.
//
// Each job scores: reached a tool from the right group, every call it ran was complete (nothing missing for the tool),
// a non-empty answer, steps (brain calls), tool calls, seconds. Run it twice to compare: --plain turns Bob's loop
// helps off (loop-help.js), the way Bob worked before Nov 11.
//
// node loop-test.mjs --model C:\...\28Bob-Riker-Q4_K_M.gguf [--plain] [--quick] [--jobs 40] [--ctx 32768] [--port 8094]
// node loop-test.mjs --url http://127.0.0.1:8094 ...   (a llama-server that is already running)
// --mine <Bob's data folder>\my-tests.jsonl adds the answers saved with "Save as a test" in the chat (item 11)
// --off think,note  switches only the named helps off (mend, together, meaning, tidy, note, last, promise, near, hint),
//                   to find which one helps or costs. --think makes every retry think (off in Bob since 1.5.206).
// Jobs that end without words are listed in the report with the logbook lines from that job.
//
// Dec 26 2026 (handoffs #156), the knowledge tree with real packs instead of made-up lookup results:
// --pack <folder>[,<folder>...]  a pack folder: Bob's (knowledge\<id> or its <id>-facts beside it) or one folder holding
//                   any of pieces.jsonl, facts.jsonl, tree.jsonl (Models' branch file, #156) and links.jsonl. The files
//                   are linked (or copied) into the test's own throwaway Bob, marked in use there only, and every lookup
//                   call is answered by Bob's real knowledge-tree code. The pack's own folder is only read.
// --questions <file.jsonl>  one {"text": "...", "answer": "words the reply should have"} a line; with it, only these
//                   questions run (plus --mine). The report adds lookup calls per question, whether a guard stopped
//                   the tools, and whether the answer words came back. A line may carry its own small pack, the way
//                   Models' lesson cases do: "facts", "tree" and "links" ({from, to, why}) lists, and "pieces" and
//                   "pack" (its name) if wanted. That pack is the only one in use while its question runs.
//
// Dec 27 2026 (handoffs #165), lookups on saved web pages:
// --web http://127.0.0.1:PORT  web_search and fetch_page run for real (without it they give fixed stand-ins), and
//                   every web request they make goes to that server instead of the internet (saved-web.mjs says how:
//                   GET <web>/fetch?url=<wanted address>). Its status and body are used as if the site sent them;
//                   Bob's own search-page reading, page cleaning, parts and find do the rest. Only an address on this
//                   computer is taken, and nothing reaches the real internet while it is on. The free search pages'
//                   5 to 10 second gap is skipped (the server is ours); Bob's other search manners stay as they are.
//
// Dec 30 2026 (handoffs #202), Qwen 4's own thinking sent back within a job:
// --think-back on|off  on: each step of the job carries its thinking back (Bob's way since PR 557); off: it doesn't
//                   (the way before, so the template writes empty think blocks). The reply's length is not capped in
//                   this mode. The report adds steps that skipped thinking and the tokens read and written.
// --multi-only      only the jobs that take several steps.   --effort low|medium|high|max  the job's effort (low).
import fs from 'node:fs';
import path from 'node:path';
import { opts, locate, startServer, stamp, checkFree } from './common.mjs';
import { loadBob } from './bob-kit.mjs';
import { savedWebAddress, savedWebFetch } from './saved-web.mjs';

const o = opts({ ctx: 32768, port: 8094 });
if (o.url) process.env.LAB_URL = String(o.url);
const web = o.web ? savedWebAddress(o.web) : null;
if (web?.error) { console.error(web.error); process.exit(1); }
if (web) { globalThis.fetch = savedWebFetch(web.base, globalThis.fetch, { allow: process.env.LAB_URL ? [process.env.LAB_URL] : [] }); console.log(`+ web requests go to the saved pages at ${web.base}`); }
const L = locate(o);
if (!process.env.LAB_URL) checkFree(o);
const kit = await loadBob(L.bob);
const packs = o.pack ? String(o.pack).split(',').map((x) => x.trim()).filter(Boolean).map((d) => addPack(kit.brain.cfg.agentDir, d)) : [];
for (const pk of packs) console.log(`+ pack "${pk.name}" from ${pk.from}: ${pk.files.join(', ')}`);
const { pathToFileURL } = await import('node:url');
const { textCalls } = await import(pathToFileURL(path.join(L.bob, 'src', 'llamacpp.js')).href);
const { LlamaCpp } = await import(pathToFileURL(path.join(L.bob, 'src', 'llamacpp.js')).href);
const { checkArgs } = await import(pathToFileURL(path.join(L.bob, 'src', 'loop-help.js')).href);
const { forgetLookupReady } = await import(pathToFileURL(path.join(L.bob, 'src', 'knowledge-build.js')).href);
const { MID_SYSTEM_REFUSED, foldSystem } = await import(pathToFileURL(path.join(L.bob, 'src', 'system-notes.js')).href);
const brain = kit.brain;
if (web) {
  brain.cfg.webSearch = true;
  delete brain.cfg.privateWeb?.route; delete brain.cfg.searchBackup; // one path out: global fetch, to the saved pages
  const ws = await import(pathToFileURL(path.join(L.bob, 'src', 'web-search.js')).href);
  ws.resetPacing({ wait: async () => {} });
}
const plain = Boolean(o.plain);
const offList = o.off ? String(o.off).split(',').map((x) => x.trim()).filter(Boolean) : [];
brain.cfg.loopHelpOff = plain ? true : offList.length ? offList : false;
brain.cfg.toolHelp = !plain; // the Settings switch "Better tool calling" (on unless turned off); --plain runs without it
if (o.think) brain.cfg.loopHelpOn = ['think'];
let jobLog = [];
{ const was = brain.log.bind(brain); brain.log = (...a) => { jobLog.push(a.map(String).join(': ').slice(0, 200)); return was(...a); }; }

// ---- the jobs: every plain request with a group from test/phrasings.js, plus jobs that take several steps ----
const entry = await import(pathToFileURL(path.join(L.bob, 'src', 'lab-entry.js')).href); // the jobs and stand-ins the Lab test shares
const MULTI = entry.MULTI.map((j) => ({ job: 'multi', ...j }));
let jobs = (kit.phrasings || []).filter((p) => p.group && !p.pic && !p.recent).map((p) => ({ ...p, need: [] }));
if (o.questions) {
  const file = String(o.questions);
  jobs = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((q) => q?.text || q?.question)
    .map((q, i) => {
      const own = ['facts', 'tree', 'links', 'pieces'].some((k) => Array.isArray(q[k]) && q[k].length) ? casePack(kit.brain.cfg.agentDir, q, i) : null;
      return { job: 'pack', text: String(q.text ?? q.question), group: null, need: packs.length || own ? ['lookup'] : [], answer: q.answer ? String(q.answer) : '', own };
    });
  console.log(`${jobs.length} questions from ${file}`);
}
if (o.quick) jobs = jobs.filter((_, i) => i % 4 === 0);
if (o.jobs) jobs = jobs.slice(0, Number(o.jobs));
if (!o.questions) jobs.push(...MULTI);
if (o['multi-only']) jobs = jobs.filter((j) => j.job === 'multi');
// Nov 11 (item 11): the answers you saved with "Save as a test" in the chat (Bob's data folder, my-tests.jsonl).
if (o.mine) {
  const file = String(o.mine);
  const mine = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((c) => c?.text);
  jobs.push(...mine.map((c) => ({ job: 'mine', text: c.text, group: null, need: Array.isArray(c.need) ? c.need : [] })));
  console.log(`+ ${mine.length} of your saved tests from ${file}`);
}


// ---- fake tools: fixed results, a couple of failures on purpose ----
const runs = [];
const realRun = brain.runTool.bind(brain);
const REAL = new Set(['use_tools', 'bob_help', 'offer_setup', 'pick_session', 'show_plan', 'ask_together', ...(web ? ['web_search', 'fetch_page'] : []), ...(packs.length || jobs.some((j) => j.own) ? ['lookup'] : [])]); // Bob's own answers
brain.runTool = async (name, args, ctx) => {
  const tool = brain.tools[name];
  const params = tool?.schema?.function?.parameters;
  const ok = params ? !checkArgs(params, args).problems.length : true;
  runs.push({ name, args, complete: ok });
  if (REAL.has(name)) return realRun(name, args, ctx);
  return { text: entry.standIn(name, args) };
};
brain.ensureModel = async () => {}; brain.fitCtx = async () => Number(o.ctx); brain.recall = async () => '';

// ---- the engine: Bob's messages to an OpenAI-style llama-server ----
let server = null;
if (!process.env.LAB_URL) {
  if (!L.model) { console.error('Pass --model <file.gguf> or --url <llama-server>.'); process.exit(1); }
  server = await startServer({ server: L.server, model: L.model, ctx: o.ctx, port: o.port, logFile: path.join(L.out, 'loop-test-server.log') });
}
const url = server ? server.url : process.env.LAB_URL;
let asks = 0;
const thinkBack = o['think-back'] === undefined ? null : !/^(off|no|0|false)$/i.test(String(o['think-back']));
let steps = [];
// 1.5.206 PC check: Bob's real engine (llamacpp.js) folds mid-chat system notes into user notes for a template that
// only takes a system message first (Riker's does). This stand-in didn't, so every "where we are" note was a 500 and
// those jobs ended with no words. It folds the same way now: from /props up front, or after the first refusal.
let strict = null, refusals = 0;
const strictTemplate = async () => {
  if (strict === null) { try { strict = MID_SYSTEM_REFUSED.test(String((await (await fetch(`${url}/props`)).json())?.chat_template || '')); } catch { strict = false; } }
  return strict;
};
brain.engine = {
  async chat(q) {
    asks++;
    const msgs = (await strictTemplate()) ? foldSystem(q.messages) : q.messages;
    const body = { cache_prompt: true, messages: LlamaCpp.toOpenAI(msgs, { thinking: thinkBack === true }), ...(q.tools?.length ? { tools: q.tools } : {}), ...(thinkBack === null ? { max_tokens: 1536 } : {}), stream: false,
      chat_template_kwargs: { enable_thinking: q.think === undefined ? true : Boolean(q.think) }, temperature: q.tools?.length ? 0.6 : 0.7, top_p: 0.8, top_k: 20 };
    const r = await fetch(`${url}/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: q.signal });
    if (!r.ok) {
      const full = await r.text();
      if (!strict && MID_SYSTEM_REFUSED.test(full)) { strict = true; refusals++; asks--; return this.chat(q); }
      throw new Error(`llama-server ${r.status}: ${full.slice(0, 300)}`);
    }
    const out = await r.json(), m = out.choices?.[0]?.message || {};
    // #202: what each step thought, and the tokens it read and wrote
    const thought = String(m.reasoning_content || '').trim(), thinking = q.think === undefined ? true : Boolean(q.think);
    steps.push({ thinking, thought: thought.length, skipped: thinking && !thought, read: Number(out.usage?.prompt_tokens) || 0, wrote: Number(out.usage?.completion_tokens) || 0, cached: Number(out.timings?.cache_n) || 0 });
    const kept = thinkBack === true && thought ? { reasoning_content: m.reasoning_content } : {};
    const calls = (m.tool_calls || []).map((c) => { let a = {}, raw; try { a = JSON.parse(c.function?.arguments || '{}'); } catch { raw = c.function?.arguments; } return { function: { name: c.function?.name, arguments: a, ...(raw !== undefined ? { raw } : {}) } }; });
    if (!calls.length && q.tools?.length) { const t = textCalls(m.content || '', new Set(q.tools.map((x) => x.function?.name))); if (t) return { role: 'assistant', content: t.text, tool_calls: t.calls, ...kept }; }
    return { role: 'assistant', content: m.content || '', tool_calls: calls.length ? calls : undefined, ...kept };
  },
  unloadAll: async () => [], loaded: async () => [], unload: async () => [], isLoaded: async () => true
};

// ---- run ----
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
console.log(`${jobs.length} jobs, loop helps ${plain ? 'OFF (--plain)' : 'on'}, ${url}`);
for (const [i, j] of jobs.entries()) {
  runs.length = 0; asks = 0; jobLog = []; steps = [];
  if (jobs.some((x) => x.own)) { for (const x of jobs) if (x.own) useCase(x.own, x === j); forgetLookupReady(); } // only this question's own pack is in use
  const t0 = Date.now();
  const session = `loop-${i}`;
  const { jobId } = brain.enqueue(session, j.text, [], o.effort ? String(o.effort) : 'low');
  for (let k = 0; k < 6000; k++) { const s = brain.queue.find((x) => x.id === jobId)?.state; if (s === 'done' || s === 'failed') break; await wait(100); }
  const said = brain.session(session).filter((m) => m.role === 'assistant' && !m.tool_calls?.length).map((m) => String(m.content || '')).join(' ').trim();
  const used = runs.filter((r) => r.name !== 'use_tools');
  const inGroup = (n) => kit.groupOf(n) === j.group;
  const reached = j.group ? used.some((r) => inGroup(r.name)) : true;
  const needs = (j.need || []).every((n) => used.some((r) => r.name === n));
  const complete = used.every((r) => r.complete);
  const searches = runs.filter((r) => r.name === 'web_search').length, pages = runs.filter((r) => r.name === 'fetch_page').length;
  const lookups = runs.filter((r) => r.name === 'lookup').length, guard = jobLog.find((l) => /a guard stopped the tools|repeat calls skipped|came three times/.test(l)) || '';
  const found = j.answer ? said.toLowerCase().includes(j.answer.toLowerCase()) : null;
  results.push({ job: j.job, text: j.text, group: j.group, reached, needs, complete, answered: Boolean(said), steps: asks, calls: runs.length, lookups, searches, pages, guard, found, secs: (Date.now() - t0) / 1000, think: { steps: steps.length, thinking: steps.filter((x) => x.thinking).length, skipped: steps.filter((x) => x.skipped).length, laterSkipped: steps.slice(1).filter((x) => x.skipped).length, read: steps.reduce((a, x) => a + x.read, 0), wrote: steps.reduce((a, x) => a + x.wrote, 0), cached: steps.reduce((a, x) => a + x.cached, 0) }, tools: runs.map((r) => r.name), log: said ? [] : jobLog.slice(-8) });
  const r = results.at(-1);
  console.log(`${String(i + 1).padStart(3)} ${r.reached && r.needs ? 'OK  ' : 'MISS'} ${r.complete ? '' : '(incomplete call) '}${r.answered ? '' : '(no words) '}${r.found === false ? '(answer missing) ' : ''}${r.guard ? `(guard: ${r.guard.slice(0, 60)}) ` : ''}${j.text.slice(0, 60)} -> ${r.tools.join(',') || 'no tool'} (${r.steps} steps, ${r.secs.toFixed(1)} s)`);
}
await server?.stop();

const n = results.length;
const pct = (k) => `${k}/${n} (${Math.round((k / n) * 100)}%)`;
const sum = (f) => results.reduce((a, r) => a + f(r), 0);
const lines = [
  `# Loop test, ${new Date().toISOString().slice(0, 16)}`, '',
  `Model: ${L.model ? path.basename(L.model) : url}. Loop helps: ${plain ? 'off (--plain)' : offList.length ? `on except ${offList.join(', ')}` : 'on'}${o.think ? ', retries think' : ''}. ${n} jobs (${MULTI.length} with several steps).`, '',
  '| Score | Result |', '|---|---|',
  `| Reached the right tool | ${pct(sum((r) => (r.reached && r.needs ? 1 : 0)))} |`,
  `| Every call complete | ${pct(sum((r) => (r.complete ? 1 : 0)))} |`,
  `| Answered in words | ${pct(sum((r) => (r.answered ? 1 : 0)))} |`,
  ...(o.questions ? [] : [`| Multi-step jobs done | ${sum((r) => (r.job === 'multi' && r.needs ? 1 : 0))}/${MULTI.length} |`]),
  `| Brain calls per job | ${(sum((r) => r.steps) / n).toFixed(2)} |`,
  `| Notes folded for a system-first template | ${strict ? `yes${refusals ? ' (found by a refusal)' : ' (read from the template)'}` : 'no'} |`,
  `| Seconds per job | ${(sum((r) => r.secs) / n).toFixed(1)} |`,
  ...(thinkBack === null ? [] : [`| Thinking sent back (#202) | ${thinkBack ? 'on' : 'off'}, effort ${o.effort || 'low'} |`,
    `| Steps that skipped thinking | ${sum((r) => r.think.skipped)}/${sum((r) => r.think.thinking)} (after a job's first step: ${sum((r) => r.think.laterSkipped)}/${sum((r) => Math.max(0, r.think.thinking - 1))}) |`,
    `| Tokens written / read (cached) | ${sum((r) => r.think.wrote).toLocaleString('en')} / ${sum((r) => r.think.read).toLocaleString('en')} (${sum((r) => r.think.cached).toLocaleString('en')}) |`]),
  ...(web ? [`| Web | saved pages at ${web.base}: ${sum((r) => r.searches)} searches, ${sum((r) => r.pages)} pages read |`] : []),
  ...(packs.length || jobs.some((j) => j.own) ? [`| Packs | ${[...packs.map((p) => p.name), ...(jobs.some((j) => j.own) ? ['each question\'s own'] : [])].join(', ')} |`, `| Lookup calls per job | ${(sum((r) => r.lookups) / n).toFixed(1)} (most ${Math.max(0, ...results.map((r) => r.lookups))}) |`, `| A guard stopped the tools | ${sum((r) => (r.guard ? 1 : 0))} |`] : []),
  ...(results.some((r) => r.found !== null) ? [`| Answer words came back | ${sum((r) => (r.found ? 1 : 0))}/${results.filter((r) => r.found !== null).length} |`] : []), '',
  ...(results.some((r) => r.guard) ? ['## Guard stops', '', ...results.filter((r) => r.guard).map((r) => `- "${r.text}" after ${r.lookups} lookups: ${r.guard}`), ''] : []),
  '## Misses', '', ...results.filter((r) => !(r.reached && r.needs)).map((r) => `- [${r.job}] "${r.text}" -> ${r.tools.join(', ') || 'no tool'}`),
  '', '## No words', '', ...results.filter((r) => !r.answered).flatMap((r) => [`- [${r.job}] "${r.text}" -> ${r.tools.join(', ') || 'no tool'} (${r.steps} steps)`, ...r.log.map((l) => `  - ${l}`)])
];
const file = path.join(L.out, `loop-test-${thinkBack === null ? '' : `think-${thinkBack ? 'on' : 'off'}-`}${plain ? 'plain-' : offList.length ? `off-${offList.join('-')}-` : ''}${stamp()}.md`);
fs.writeFileSync(file, lines.join('\n') + '\n');
fs.writeFileSync(file.replace(/\.md$/, '.json'), JSON.stringify(results, null, 1));
console.log(`\n${lines.slice(4, lines.indexOf('## Misses')).filter(Boolean).join('\n')}\nReport: ${file}`);
kit.done();
process.exit(0);

// A pack folder into the throwaway Bob's knowledge folder, in use there (its own Use in Bob and test marks are not
// touched or needed: this Bob is deleted after the run). Big files are linked, not copied, when the disk allows.
function addPack(agentDir, dir) {
  const from = path.resolve(dir), base = path.basename(from), up = path.dirname(from);
  const bobFacts = base.endsWith('-facts') ? from : path.join(up, `${base}-facts`);
  const bobPieces = base.endsWith('-facts') ? path.join(up, base.slice(0, -6)) : from;
  const find = (name, ...where) => where.map((d) => path.join(d, name)).find((f) => fs.existsSync(f)) || '';
  const src = { pieces: find('pieces.jsonl', bobPieces, from), facts: find('facts.jsonl', bobFacts, from), tree: find('tree.jsonl', bobFacts, from), links: find('links.jsonl', bobFacts, from) };
  if (!src.tree && !src.facts && !src.pieces) throw new Error(`No pieces.jsonl, facts.jsonl or tree.jsonl in ${from}.`);
  let meta = {}; for (const f of [path.join(bobPieces, 'pack.json'), path.join(from, 'pack.json')]) { try { meta = JSON.parse(fs.readFileSync(f, 'utf8')); break; } catch {} }
  const name = String(meta.name || base.replace(/-facts$/, '')).trim();
  let id = base.replace(/-facts$/, '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'pack';
  const kn = path.join(agentDir, 'knowledge');
  for (let n = 2; fs.existsSync(path.join(kn, id)); n++) id = `${id.replace(/-\d+$/, '')}-${n}`;
  const pd = path.join(kn, id), fd = path.join(kn, `${id}-facts`);
  fs.mkdirSync(pd, { recursive: true }); fs.mkdirSync(fd, { recursive: true });
  const put = (f, to) => { if (!f) { fs.writeFileSync(to, ''); return; } try { fs.linkSync(f, to); } catch { try { fs.symlinkSync(f, to); } catch { fs.copyFileSync(f, to); } } };
  put(src.pieces, path.join(pd, 'pieces.jsonl'));
  put(src.facts, path.join(fd, 'facts.jsonl'));
  if (src.tree) put(src.tree, path.join(fd, 'tree.jsonl'));
  if (src.links) put(src.links, path.join(fd, 'links.jsonl'));
  const later = new Date(Date.now() + 864e5).toISOString();
  fs.writeFileSync(path.join(pd, 'pack.json'), JSON.stringify({ id, name }));
  fs.writeFileSync(path.join(fd, 'pack.json'), JSON.stringify({ id: `${id}-facts`, name: `${name}: facts` }));
  fs.writeFileSync(path.join(fd, 'use-in-bob.json'), JSON.stringify({ on: true }));
  fs.writeFileSync(path.join(fd, 'test-results.json'), JSON.stringify({ ready: true, at: later }));
  fs.writeFileSync(path.join(fd, 'golden.jsonl'), [1, 2].map((n) => JSON.stringify({ n, file: 'loop-test', book: name, piece: `p${n}`, fidelity: true, made: later })).join('\n') + '\n');
  return { id, name, from, files: Object.entries(src).filter(([, f]) => f).map(([k]) => k) };
}

// A question's own small pack (Models' lesson cases: facts, tree and links beside the question). Written off; useCase
// switches it on for its question only.
function casePack(agentDir, q, i) {
  const id = `case-${i + 1}`, name = String(q.pack || 'Test pack').trim() || 'Test pack';
  const pd = path.join(agentDir, 'knowledge', id), fd = path.join(agentDir, 'knowledge', `${id}-facts`);
  fs.mkdirSync(pd, { recursive: true }); fs.mkdirSync(fd, { recursive: true });
  const rows = (k) => (Array.isArray(q[k]) ? q[k] : []).map((r) => JSON.stringify(r)).join('\n') + '\n';
  fs.writeFileSync(path.join(pd, 'pieces.jsonl'), rows('pieces'));
  fs.writeFileSync(path.join(fd, 'facts.jsonl'), rows('facts'));
  if (Array.isArray(q.tree)) fs.writeFileSync(path.join(fd, 'tree.jsonl'), rows('tree'));
  if (Array.isArray(q.links)) fs.writeFileSync(path.join(fd, 'links.jsonl'), rows('links'));
  const later = new Date(Date.now() + 864e5).toISOString();
  fs.writeFileSync(path.join(pd, 'pack.json'), JSON.stringify({ id, name }));
  fs.writeFileSync(path.join(fd, 'pack.json'), JSON.stringify({ id: `${id}-facts`, name: `${name}: facts` }));
  fs.writeFileSync(path.join(fd, 'test-results.json'), JSON.stringify({ ready: true, at: later }));
  fs.writeFileSync(path.join(fd, 'golden.jsonl'), [1, 2].map((n) => JSON.stringify({ n, file: 'loop-test', book: name, piece: `p${n}`, fidelity: true, made: later })).join('\n') + '\n');
  useCase({ fd }, false);
  return { id, name, fd };
}
function useCase(pk, on) { fs.writeFileSync(path.join(pk.fd, 'use-in-bob.json'), JSON.stringify({ on })); }

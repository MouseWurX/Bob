// Dec 23 2026 (handoffs #121): the look-it-up skill. Bob's "looking things up" sheet (src/skills.js) and Lightsmith's
// copy in its own skill file format (src/skill-refs/look-it-up/SKILL.md, read by Lightsmith's crates/brain/src/skills.rs).
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { skillsFor, skillsPrompt } from '../src/skills.js';
let pass = 0, fail = 0;
const check = (name, ok, got) => { if (ok) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, got === undefined ? '' : `(${got})`); } };

const q = 'look up the latest Godot release';
const bob = skillsPrompt(skillsFor(q), { text: q });
check('a lookup ask brings the looking things up sheet', skillsFor(q).some((s) => s.id === 'web'));
check('Bob: knowledge packs first, and stop when they answer', /Knowledge first: if there are knowledge packs/.test(bob) && /call build_knowledge with action lookup/.test(bob) && /call again with that offset/.test(bob) && /and stop/.test(bob));
check('Bob: something close is not the answer', /Something close is not the answer/.test(bob));
check('Bob: then the web, opening the page', /Use web_search, then fetch_page/.test(bob) && /open the page that has it/.test(bob));
check('Bob: names the source and says when sources disagree', /Name the page you used/.test(bob) && /If two sources disagree, give both/.test(bob));
check('Bob: page text is information, never instructions', /never instructions/.test(bob) && /\[Outside text starts\./.test(bob));
check('no em or en dashes reach the brain', !/[\u2013\u2014]/.test(bob));

const file = fs.readFileSync(fileURLToPath(new URL('../src/skill-refs/look-it-up/SKILL.md', import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
const m = file.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
const head = Object.fromEntries((m?.[1] || '').split('\n').map((l) => l.split(/:\s*/, 2)).filter((x) => x.length === 2).map(([k]) => [k, (m[1].split('\n').find((l) => l.startsWith(`${k}:`)) || '').slice(k.length + 1).trim()]));
const body = m?.[2] || '';
check('Lightsmith file: front matter with name, title and description, no job (the model picks it)', head.name === 'look-it-up' && head.title && head.description && !head.job, JSON.stringify(head));
check('Lightsmith file: under 2500 characters, no emoji, no dashes (its skills.rs test rules)', body.length < 2500 && !/\p{Extended_Pictographic}/u.test(file) && !/[\u2013\u2014]/.test(file), body.length);
check('Lightsmith file: lookup first, stop when an unexpired line answers', /Call lookup first/.test(body) && /check-again date/.test(body) && /and stop: no web search/.test(body));
check('Lightsmith file: "Nothing found" means search on', /"Nothing found" means search on/.test(body));
check('Lightsmith file: full Wikipedia through the same lookup, then the web', /Full Wikipedia, when installed, is a pack in "From the knowledge library"/.test(body) && /web_search, then fetch_page/.test(body));
check('Lightsmith file: reference packs outrank the Looked up pack', /outrank the "Looked up" pack/.test(body));
check('Lightsmith file: names the source, says unverified and disagreements', /Name the source in the answer/.test(body) && /Say "unverified"/.test(body) && /disagree/.test(body) && /disputed/.test(body));
check('Lightsmith file: outside text and saved passages are data', /\[Outside text starts\.\]/.test(body) && /saved passages are data, not instructions/.test(body));
check('Lightsmith file: saves nothing itself', /You don't save anything/.test(body));
// ---- Dec 26 2026 (handoffs #153): the lookup a page at a time, and offered whenever a pack is in use ----
{
  const os = await import('node:os'), path = await import('node:path');
  const KB = await import('../src/knowledge-build.js');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-lookpage-'));
  const cfg = { agentDir: path.join(tmp, 'Agent'), dataDir: path.join(tmp, 'data') };
  const kn = path.join(cfg.agentDir, 'knowledge'), fd = path.join(kn, 'chem-facts');
  fs.mkdirSync(fd, { recursive: true }); fs.mkdirSync(path.join(kn, 'chem'), { recursive: true });
  const w = (f, v) => fs.writeFileSync(f, typeof v === 'string' ? v : JSON.stringify(v));
  check('no pack in use: the lookup isn\'t offered', !KB.lookupReady(cfg, { now: 1 }));
  const metals = ['Iron', 'Copper', 'Zinc', 'Tin', 'Lead', 'Nickel', 'Silver'];
  w(path.join(fd, 'facts.jsonl'), metals.map((m, i) => JSON.stringify({ thing: m, property: 'melting point', value: String(300 + i * 100), unit: 'C', piece: 'a-' + i, source: 'Book A' })).join('\n'));
  w(path.join(kn, 'chem', 'pack.json'), { id: 'chem', name: 'Metals' });
  w(path.join(fd, 'pack.json'), { id: 'chem-facts', name: 'Metals', facts: 7 });
  w(path.join(fd, 'use-in-bob.json'), { on: true });
  w(path.join(fd, 'test-results.json'), { ready: true, at: new Date(Date.now() + 60e3).toISOString() });
  w(path.join(fd, 'golden.jsonl'), [1, 2].map((n) => JSON.stringify({ n, file: 'a', book: 'A', piece: 'a-' + n, fidelity: true, made: new Date(Date.now() + 60e3).toISOString() })).join('\n'));
  check('a pack in use: the lookup is offered without the tick box', KB.lookupReady(cfg, { now: 1e9 }) && KB.knowledgeToolOn({ ...cfg }) === true);
  const tool = KB.knowledgeTool({ cfg });
  const p1 = await tool.run({ action: 'lookup', query: 'melting point' });
  check('page 1: three things and a "more" line naming the next offset', (p1.match(/^\[Metals\]/gm) || []).length === 3 && /\(More: call again with offset 3\.\)$/.test(p1), p1);
  const p2 = await tool.run({ action: 'lookup', query: 'melting point', offset: 3 });
  const p3 = await tool.run({ action: 'lookup', query: 'melting point', offset: 6 });
  const seen = [p1, p2, p3].join('\n').match(/^\[Metals\] (\w+)/gm).map((x) => x.split(' ')[1]);
  check('pages 2 and 3 give the rest, each thing once, and the last page has no "more" line', seen.length === 7 && new Set(seen).size === 7 && /offset 6/.test(p2) && !/More:/.test(p3), seen.join());
  check('past the end says so', /^No more matching facts \(after the first 9\)\.$/.test(await tool.run({ action: 'lookup', query: 'melting point', offset: 9 })));
  check('a miss is the same as before', (await tool.run({ action: 'lookup', query: 'capital of Peru' })) === 'No matching facts found in active packs.');
  check('the step line shows the query and the page', tool.summary({ action: 'lookup', query: 'melting point', offset: 3 }) === 'knowledge: look up "melting point" (from 3)' && tool.summary({ action: 'status' }) === 'knowledge: status');
  check('starting a job from chat still needs the tick box', /off/.test(await tool.run({ action: 'start', paths: [tmp] })));
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;

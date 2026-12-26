// Dec 26 2026 (handoffs #153-#156): the knowledge tree. The lookup tool's map, browse, search, open (facts and articles
// a part at a time), related, paging, paths, the fallback tree from passage titles, and the tidy-up of old replies.
// A throwaway pack in a temp folder; nothing of the real computer is read.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lookupTool, buildTree, foldLookups, seg, FOLD_CHARS } from '../src/knowledge-tree.js';
import { lookupReady } from '../src/knowledge-build.js';
import { GUEST_BLOCKED } from '../src/guest-chat.js';
import { isOutside } from '../src/outside-text.js';
import { TOOL_KINDS } from '../src/tool-kinds.js';
import { CORE } from '../src/toolbox.js';
let pass = 0, fail = 0;
const check = (name, ok, got) => { if (ok) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, got === undefined ? '' : `(${String(got).slice(0, 600)})`); } };
const SHOW = process.argv.includes('--show'); // prints every reply, for the examples sent to Models and Lightsmith

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-tree-'));
const cfg = { agentDir: path.join(tmp, 'Agent'), dataDir: path.join(tmp, 'data') };
const kn = path.join(cfg.agentDir, 'knowledge');
const lines = (rows) => rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
function makePack(id, name, { facts, tree = null, links = null, pieces = [] }) {
  const pd = path.join(kn, id), fd = path.join(kn, `${id}-facts`);
  fs.mkdirSync(pd, { recursive: true }); fs.mkdirSync(fd, { recursive: true });
  const later = new Date(Date.now() + 60e3).toISOString();
  fs.writeFileSync(path.join(pd, 'pack.json'), JSON.stringify({ id, name }));
  fs.writeFileSync(path.join(pd, 'pieces.jsonl'), lines(pieces));
  fs.writeFileSync(path.join(fd, 'pack.json'), JSON.stringify({ id: `${id}-facts`, name: `${name}: facts`, facts: facts.length }));
  fs.writeFileSync(path.join(fd, 'facts.jsonl'), lines(facts));
  if (tree) fs.writeFileSync(path.join(fd, 'tree.jsonl'), lines(tree));
  if (links) fs.writeFileSync(path.join(fd, 'links.jsonl'), lines(links));
  fs.writeFileSync(path.join(fd, 'use-in-bob.json'), JSON.stringify({ on: true }));
  fs.writeFileSync(path.join(fd, 'test-results.json'), JSON.stringify({ ready: true, at: later }));
  fs.writeFileSync(path.join(fd, 'golden.jsonl'), lines([1, 2].map((n) => ({ n, file: 'a', book: 'A', piece: `p${n}`, fidelity: true, made: later }))));
}

// Pack 1: Models' tree.jsonl, with an article, a repeat name, an item in two branches, links, and 25 metals to page.
const metals = Array.from({ length: 25 }, (_, i) => `Metal ${String(i + 1).padStart(2, '0')}`);
makePack('chem', 'Chemistry basics', {
  facts: [
    { thing: 'Iron', property: 'melting point', value: '1538', unit: 'C', piece: 'b-1', source: 'Book A', disputed: true },
    { thing: 'Iron', property: 'melting point', value: '1535', unit: 'C', piece: 'c-4', source: 'Book B', disputed: true },
    { thing: 'Iron', property: 'density', value: '7.87', unit: 'g/cm3', scope: 'at 20 C', piece: 'b-1', source: 'Book A' },
    { thing: 'Iron', property: 'main use', value: 'Steel', piece: 'b-1', source: 'Book A' },
    ...Array.from({ length: 9 }, (_, i) => ({ thing: 'Iron', property: `isotope ${i + 1}`, value: String(54 + i), piece: 'b-2', source: 'Book A' })),
    { thing: 'Steel', property: 'made of', value: 'iron and carbon', piece: 'b-3', source: 'Book A' },
    { thing: 'Brass', property: 'melting point', value: '900', unit: 'C', piece: 'b-4', source: 'Book B', quality: 0.2 },
    { thing: 'Mercury', property: 'state at room temperature', value: 'liquid', piece: 'b-5', source: 'Book A' },
    { thing: 'Mercury', property: 'distance from the Sun', value: '0.39', unit: 'AU', piece: 'b-6', source: 'Book C' },
    ...metals.map((m, i) => ({ thing: m, property: 'melting point', value: String(200 + i), unit: 'C', piece: 'b-7', source: 'Book A' }))
  ],
  tree: [
    { path: 'Elements', about: 'the building blocks', order: 1 },
    { path: 'Elements > Metals', about: 'shiny, conduct heat', order: 1 },
    { path: 'Alloys', order: 2 },
    { path: 'Planets' },
    { thing: 'Iron', path: 'Elements > Metals', also: ['Materials > Building'], summary: 'a common metal, the base of steel', id: 'Q677' },
    { thing: 'Steel', path: 'Alloys', summary: 'iron with a little carbon', id: 'Q11427' },
    { thing: 'Brass', path: 'Alloys', id: 'Q39782' },
    { thing: 'Mercury', path: 'Elements > Metals', summary: 'the liquid metal' },
    { thing: 'Mercury', path: 'Planets', summary: 'the closest planet', passages: ['m-1', 'm-2', 'm-3'] },
    { thing: 'Copper > zinc ratio', path: 'Alloys', summary: 'how much of each in brass' },
    ...metals.map((m) => ({ thing: m, path: 'Elements > Metals > More metals' }))
  ],
  links: [{ from: 'Brass', to: 'Copper > zinc ratio', why: 'mix' }, { from: 'Steel', to: 'Iron', why: 'made from' }],
  pieces: [
    { id: 'm-1', title: 'Planets > Mercury > Overview', text: 'Mercury is the smallest planet and the closest to the Sun.' },
    { id: 'm-2', title: 'Planets > Mercury > Orbit', text: 'It goes round the Sun every 88 days.' },
    { id: 'm-3', title: 'Planets > Mercury > Surface', text: 'Its surface is full of craters.' }
  ]
});
// Pack 2: no tree.jsonl; branches come from the passage titles (Book > Chapter > Section).
makePack('kitchen', 'Kitchen notes', {
  facts: [
    { thing: 'Bread', property: 'oven temperature', value: '220', unit: 'C', piece: 'k-1', source: 'Baking book' },
    { thing: 'Rice', property: 'water per cup', value: '2', unit: 'cups', piece: 'k-2', source: 'Baking book' },
    { thing: 'Salt', property: 'per loaf', value: '10', unit: 'g', piece: 'k-9', source: 'Baking book' }
  ],
  pieces: [{ id: 'k-1', title: 'Baking book > Bread > Oven' }, { id: 'k-2', title: 'Baking book > Grains' }]
});

const tool = lookupTool(cfg);
const run = async (a) => { const r = await tool.run(a); if (SHOW) console.log(`\n=== lookup ${JSON.stringify(a)}\n${r}`); return r; };

check('both packs are in use, so the tool is offered', lookupReady(cfg, { now: 5e9 }));
check('lookup is a look, kept from guests, read as outside text, and in the core list', TOOL_KINDS.lookup?.risk === 'look' && GUEST_BLOCKED.has('lookup') && isOutside('lookup') && CORE.includes('lookup'));

const map = await run({ action: 'map' });
check('map: one line a pack, its top branches in order, small', /^Knowledge map \(lookup: browse a path, search, open an item, related\):/.test(map) && /- Chemistry basics \(\d+ things\): Elements; Alloys; Materials; Planets/.test(map) && /- Kitchen notes \(3 things\): Baking book; Other/.test(map) && map.length < 1200, map);

const b1 = await run({ action: 'browse', path: 'Chemistry basics > Elements > Metals' });
check('browse: header with counts and about, branches first, then items with their facts and ids', /^Chemistry basics > Elements > Metals \(27 things, 1 branch\): shiny, conduct heat/.test(b1) && /Branches \(1-1 of 1\):\n- More metals \(25\)/.test(b1) && /Items \(1-2 of 2\):\n- Iron \[Q677\]: a common metal, the base of steel \(13 facts, sources disagree on 2\)/.test(b1) && /- Mercury: the liquid metal \(2 facts\)/.test(b1), b1);
const p1 = await run({ action: 'browse', path: 'Chemistry basics > Elements > Metals > More metals' });
const p2 = await run({ action: 'browse', path: 'Chemistry basics > Elements > Metals > More metals', offset: 20 });
check('browse pages 20 rows, then the rest, with the More line', (p1.match(/^- /gm) || []).length === 20 && /\(More: call again with offset 20\.\)$/.test(p1) && (p2.match(/^- /gm) || []).length === 5 && !/More:/.test(p2) && /Items \(21-25 of 25\)/.test(p2), p2);
check('browse past the end says so', /No more \(after the first 40\)\./.test(await run({ action: 'browse', path: 'Chemistry basics > Elements > Metals > More metals', offset: 40 })));
const near = await run({ action: 'browse', path: 'Chemistry basics > Elements > Gases' });
check('a path that isn\'t there gives the nearest real branch', /^No "Chemistry basics > Elements > Gases" there; the nearest branch is:\nChemistry basics > Elements \(/.test(near), near);
check('a pack that isn\'t there names the packs in use', /^No pack called "Physics"\. The packs in use: Chemistry basics; Kitchen notes\./.test(await run({ action: 'browse', path: 'Physics > Light' })));
check('a " > " inside a name is written " \u203a "', seg('Copper > zinc ratio') === 'Copper \u203a zinc ratio' && /- Copper \u203a zinc ratio: how much of each in brass/.test(await run({ action: 'browse', path: 'Chemistry basics > Alloys' })));

const s1 = await run({ action: 'search', query: 'melting point' });
check('search: matches with their full paths, 10 a page, More line', /^Matches for "melting point" \(1-10 of 27\):/.test(s1) && (s1.match(/^- Chemistry basics > /gm) || []).length === 10 && /\(More: call again with offset 10\.\)$/.test(s1), s1);
const s2 = await run({ action: 'search', query: 'melting point', path: 'Chemistry basics > Alloys' });
check('search inside a branch only finds what is under it', /^Matches for "melting point" in Chemistry basics > Alloys \(1-1 of 1\):\n- Chemistry basics > Alloys > Brass \[Q39782\] \(1 fact\)$/.test(s2), s2);
check('search with nothing to find says so', /^Nothing matches "volcano"\.$/.test(await run({ action: 'search', query: 'volcano' })));
const sAlso = await run({ action: 'search', query: 'steel', path: 'Chemistry basics > Materials' });
check('an item in two branches is found under its second one too', /Chemistry basics > Materials > Building > Iron/.test(sAlso), sAlso);

const o1 = await run({ action: 'open', path: 'Chemistry basics > Elements > Metals > Iron' });
check('open: the facts, 8 a page, with sources and marks, where else it sits, and More', /^Chemistry basics > Elements > Metals > Iron \[Q677\] \(13 facts, 1-8\): a common metal, the base of steel\nAlso in: Chemistry basics > Materials > Building\n- melting point: 1538 C \(Book A\) \(sources disagree\)\n- melting point: 1535 C \(Book B\) \(sources disagree\)\n- density \(at 20 C\): 7\.87 g\/cm3 \(Book A\)/.test(o1) && (o1.split('\nLinks:')[0].match(/^- /gm) || []).length === 8 && /\nLinks:\n- Steel \(main use\)\n- Steel \(made from, links here\)\n\(More: call again with offset 8\.\)$/.test(o1), o1);
const o2 = await run({ action: 'open', path: 'Chemistry basics > Elements > Metals > Iron', offset: 8 });
check('open, next page: the last 5 facts', /\(13 facts, 9-13\)/.test(o2) && (o2.match(/^- /gm) || []).length === 5 && !/More:|Links:/.test(o2), o2);
check('open by its second path is the same item', /^Chemistry basics > Elements > Metals > Iron \[Q677\]/.test(await run({ action: 'open', path: 'Chemistry basics > Materials > Building > Iron' })));
check('open a bare title when only one item has it', /^Chemistry basics > Alloys > Steel \[Q11427\] \(1 fact, 1-1\)/.test(await run({ action: 'open', title: 'Steel' })));
const two = await run({ action: 'open', title: 'Mercury' });
check('a title two items share lists both with their paths', /^Several items are called "Mercury"; open one by its path:\n- Chemistry basics > Elements > Metals > Mercury: the liquid metal \(2 facts\)\n- Chemistry basics > Planets > Mercury: the closest planet \(article, 3 parts\)/.test(two), two);
const art = await run({ action: 'open', path: 'Chemistry basics > Planets > Mercury' });
check('open an article: its first passage and the list of its parts', /^Chemistry basics > Planets > Mercury \(article, 3 parts\): the closest planet\nPart 1: Overview\nMercury is the smallest planet and the closest to the Sun\.\nParts:\n1\. Overview\n2\. Orbit\n3\. Surface\n\(Open a part: call again with part N\.\)$/.test(art), art);
const part2 = await run({ action: 'open', path: 'Chemistry basics > Planets > Mercury', part: 2 });
check('one part a call, with the next one named', /^Chemistry basics > Planets > Mercury, part 2 of 3: Orbit\nIt goes round the Sun every 88 days\.\n\(Next: call again with part 3\.\)$/.test(part2), part2);
check('the last part has no next line; a part past the end says so', !/Next:/.test(await run({ action: 'open', path: 'Chemistry basics > Planets > Mercury', part: 3 })) && /there is no part 9/.test(await run({ action: 'open', path: 'Chemistry basics > Planets > Mercury', part: 9 })));
check('opening a branch browses it', /^Chemistry basics > Alloys \(3 things\)/.test(await run({ action: 'open', path: 'Chemistry basics > Alloys' })));
const lowq = await run({ action: 'open', title: 'Brass' });
check('damaged text still says low confidence', /low confidence: read from text that may be damaged/.test(lowq), lowq);

const r1 = await run({ action: 'related', path: 'Chemistry basics > Alloys > Steel', query: 'what is steel made from' });
check('related: neighbours in the branch and links both ways, fitting ones first, others marked', /^Next to Steel in Chemistry basics > Alloys: /.test(r1) && /Links \(1-1 of 1\):\n- Iron \(made from\)$/.test(r1), r1);
const r2 = await run({ action: 'related', path: 'Chemistry basics > Elements > Metals > Iron', query: 'melting point' });
check('a fact whose value is another item is a link too; links off the question are marked, not dropped', /- Steel \(made from, links here\) \(off the question\)/.test(r2) && /- Steel \(main use\)/.test(r2), r2);

const k = await run({ action: 'browse', path: 'Kitchen notes > Baking book' });
check('no tree.jsonl: branches from the passage titles, the rest under Other', /^Kitchen notes > Baking book \(2 things, 2 branches\)/.test(k) && /- Bread \(1\)/.test(k) && /- Grains \(1\)/.test(k) && /Salt/.test(await run({ action: 'browse', path: 'Kitchen notes > Other' })), k);
const old = await run({ query: 'oven temperature' });
check('a call with only a query is the old lookup, unchanged', /\[Kitchen notes\] Bread\n- oven temperature: 220 C/.test(old), old);
check('the step line says what was looked at', tool.summary({ action: 'open', path: 'Chemistry basics > Planets > Mercury', part: 2 }) === 'knowledge: open Chemistry basics > Planets > Mercury part 2' && tool.summary({ action: 'search', query: 'melting point', offset: 10 }) === 'knowledge: search "melting point" (from 10)');
check('an unknown action says what the actions are', /^action must be one of: map, browse, search, open, related\.$/.test(await run({ action: 'dance' })));

// Lightsmith's article parts (#156): an item with an id and no passages list reads <id>-0, <id>-1, ...
{
  const tr = buildTree('P', { facts: [], tree: [{ thing: 'Ostmor', path: 'Towns', id: 'ost' }], pieces: [{ id: 'ost-0', title: 'Towns > Ostmor > Overview', text: 'A port town.' }, { id: 'ost-1', title: 'Towns > Ostmor > People', text: 'Fishers.' }] });
  check('an id with <id>-0, <id>-1 passages is an article of those parts', tr.items[0].passages.join() === 'ost-0,ost-1');
  // open shows at most 5 links, then says where the rest are
  const many = buildTree('P', { facts: [], tree: [{ thing: 'Hub', path: 'A' }, ...'BCDEFGH'.split('').map((x) => ({ thing: x, path: 'A' }))], links: 'BCDEFGH'.split('').map((x) => ({ from: 'Hub', to: x, why: 'near' })) });
  const { lookupOpen } = await import('../src/knowledge-tree.js');
  const o = lookupOpen(cfg, { path: 'P > A > Hub' }, { all: [{ t: many }] });
  check('the first page of open ends with up to 5 links, and says how to see the rest', (o.split('\nLinks:\n')[1] || '').split('\n').filter((l) => l.startsWith('- ')).length === 5 && /\(\+2 more: related\)/.test(o), o);
}

// repeats in one branch become "Name (2)"
const rep = buildTree('P', { facts: [], tree: [{ thing: 'Lead', path: 'A' }, { thing: 'Lead', path: 'A' }] });
check('two items with one name in one branch: "Name (2)"', rep.items.map((i) => i.path).join() === 'P > A > Lead,P > A > Lead (2)');

// tidy-up
{
  const big = 'x'.repeat(3000);
  const msgs = [{ role: 'user', content: 'hi' }];
  for (let i = 0; i < 4; i++) {
    msgs.push({ role: 'assistant', content: '', tool_calls: [{ id: `c${i}`, function: { name: 'lookup', arguments: JSON.stringify({ action: 'browse', path: `P > B${i}` }) } }] });
    msgs.push({ role: 'tool', tool_name: 'lookup', tool_call_id: `c${i}`, content: `P > B${i} (3 things)\n${big}` });
  }
  const n = foldLookups(msgs, tool.summary);
  const tools = msgs.filter((m) => m.role === 'tool');
  check('past about 2,000 tokens the older replies shrink in one go, the newest two kept whole', 4 * 3000 > FOLD_CHARS && n === 2 && /^\(Folded to save room: knowledge: browse P > B0, which began "P > B0 \(3 things\)"\. Call it again to see it\.\)$/.test(tools[0].content) && tools[2].content.length > 3000 && tools[3].content.length > 3000, tools[0].content);
  check('a small chat isn\'t folded', foldLookups([{ role: 'tool', tool_name: 'lookup', content: 'short' }, { role: 'tool', tool_name: 'lookup', content: 'short' }, { role: 'tool', tool_name: 'lookup', content: 'short' }]) === 0);
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;

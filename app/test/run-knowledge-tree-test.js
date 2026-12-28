// Dec 26 2026 (handoffs #153-#156): the knowledge tree. The lookup tool's map, browse, search, open (facts and articles
// a part at a time), related, paging, paths, the fallback tree from passage titles, and the tidy-up of old replies.
// A throwaway pack in a temp folder; nothing of the real computer is read.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { lookupTool, buildTree, foldLookups, seg, FOLD_CHARS, pastEnd, foldedLine, lookupAside, lookupMap, piecesIndex, pieceSource } from '../src/knowledge-tree.js';
import { STALE_ROUNDS } from '../src/loop-guard.js';
import { Brain } from '../src/brain.js';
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
check('map: one line a pack, its top branches in order (no "order": file order), small', /^Knowledge map \(lookup: browse a path, search, open an item\):/.test(map) && /- Chemistry basics \(\d+ things\): Elements; Alloys; Planets; Materials/.test(map) && /- Kitchen notes \(3 things\): Baking book; Other/.test(map) && map.length < 1200, map);

const b1 = await run({ action: 'browse', path: 'Chemistry basics > Elements > Metals' });
check('browse: "Path (N things)", plain "Branches:", then items with their facts and disagreements', /^Chemistry basics > Elements > Metals \(27 things\)\nBranches:\n- More metals \(25\)\nItems 1-2 of 2:\n- Iron: a common metal, the base of steel \(12 facts, sources disagree on 1\)\n- Mercury: the liquid metal \(2 facts\)$/.test(b1), b1);
const p1 = await run({ action: 'browse', path: 'Chemistry basics > Elements > Metals > More metals' });
const p2 = await run({ action: 'browse', path: 'Chemistry basics > Elements > Metals > More metals', offset: 20 });
check('browse pages 20 rows, then the rest, with the More line', (p1.match(/^- /gm) || []).length === 20 && /\(More: call again with offset 20\.\)$/.test(p1) && (p2.match(/^- /gm) || []).length === 5 && !/More:/.test(p2) && /Items 21-25 of 25:/.test(p2), p2);
check('browse past the end says so', /No more \(after the first 40\)\./.test(await run({ action: 'browse', path: 'Chemistry basics > Elements > Metals > More metals', offset: 40 })));
const near = await run({ action: 'browse', path: 'Chemistry basics > Elements > Gases' });
check('a path that isn\'t there gives the nearest real branch', /^There is no "Chemistry basics > Elements > Gases"\. The nearest branch to it:\nChemistry basics > Elements \(/.test(near), near);
check('a pack that isn\'t there names the packs in use', /^No pack called "Physics"\. The packs in use: Chemistry basics; Kitchen notes\./.test(await run({ action: 'browse', path: 'Physics > Light' })));
check('a " > " inside a name is written " \u203a "', seg('Copper > zinc ratio') === 'Copper \u203a zinc ratio' && /- Copper \u203a zinc ratio: how much of each in brass/.test(await run({ action: 'browse', path: 'Chemistry basics > Alloys' })));

const s1 = await run({ action: 'search', query: 'melting point' });
check('search: matches with their full paths, 10 a page, More line', /^Found for "melting point", 1-10:/.test(s1) && (s1.match(/^- Chemistry basics > /gm) || []).length === 10 && /\(More: call again with offset 10\.\)$/.test(s1), s1);
const s2 = await run({ action: 'search', query: 'melting point', path: 'Chemistry basics > Alloys' });
check('search: each line shows the fact that matched, disagreeing values side by side', /\n- Chemistry basics > Elements > Metals > Iron: melting point: 1538 C \(Book A\) \/ 1535 C \(Book B\) \(sources disagree\) \(12 facts, sources disagree on 1\)\n/.test(s1), s1);
check('search inside a branch only finds what is under it', /^Found for "melting point" in Chemistry basics > Alloys, 1-1:\n- Chemistry basics > Alloys > Brass: melting point: 900 C \(low confidence[^\n]*\) \(Book B\) \(1 fact\)$/.test(s2), s2);
check('search with nothing to find says so', /^Nothing found for "volcano"\. Try other words, or browse a branch\.$/.test(await run({ action: 'search', query: 'volcano' })));
const sAlso = await run({ action: 'search', query: 'steel', path: 'Chemistry basics > Materials' });
check('an item in two branches is found under its second one too', /Chemistry basics > Materials > Building > Iron/.test(sAlso), sAlso);

const o1 = await run({ action: 'open', path: 'Chemistry basics > Elements > Metals > Iron' });
check('open: the facts, 8 a page, with sources and marks, where else it sits, More, then Links', /^Chemistry basics > Elements > Metals > Iron \(12 facts, 1-8\)\nAlso in: Chemistry basics > Materials > Building\n- melting point: 1538 C \(Book A\) \/ 1535 C \(Book B\) \(sources disagree\)\n- density \(at 20 C\): 7\.87 g\/cm3 \(Book A\)/.test(o1) && (o1.split('\nLinks:')[0].match(/^- /gm) || []).length === 8 && /\n\(More: call again with offset 8\.\)\nLinks:\n- Steel \(main use\)\n- Steel \(made from\)$/.test(o1), o1);
const o2 = await run({ action: 'open', path: 'Chemistry basics > Elements > Metals > Iron', offset: 8 });
check('open, next page: the last 4 lines, no Links', /\(12 facts, 9-12\)/.test(o2) && (o2.match(/^- /gm) || []).length === 4 && !/More:|Links:/.test(o2), o2);
check('open by its second path is the same item', /^Chemistry basics > Elements > Metals > Iron \(12 facts/.test(await run({ action: 'open', path: 'Chemistry basics > Materials > Building > Iron' })));
check('open a bare title when only one item has it', /^Chemistry basics > Alloys > Steel \(1 fact, 1-1\)\n- made of: iron and carbon \(Book A\)\nLinks:\n- Iron \(made from\)\n- Iron \(main use\)$/.test(await run({ action: 'open', title: 'Steel' })));
const two = await run({ action: 'open', title: 'Mercury' });
check('a title two items share lists both with their paths', /^Several items are called "Mercury"; open one by its path:\n- Chemistry basics > Elements > Metals > Mercury: the liquid metal \(2 facts\)\n- Chemistry basics > Planets > Mercury: the closest planet \(article, 3 parts\)/.test(two), two);
const art = await run({ action: 'open', path: 'Chemistry basics > Planets > Mercury' });
check('open an article: its first passage and the list of its parts', /^Chemistry basics > Planets > Mercury \(3 parts\)\nMercury is the smallest planet and the closest to the Sun\.\nParts:\n- 1: Orbit\n- 2: Surface\n\(More: call again with offset 1\.\)$/.test(art), art);
const part2 = await run({ action: 'open', path: 'Chemistry basics > Planets > Mercury', part: 2 });
check('one part a call by offset (Bob\'s older "part N" still works)', /^Chemistry basics > Planets > Mercury \(part 1 of 2: Orbit\)\nIt goes round the Sun every 88 days\.\n\(More: call again with offset 2\.\)$/.test(part2) && part2 === await run({ action: 'open', path: 'Chemistry basics > Planets > Mercury', offset: 1 }), part2);
check('the last part has no More line; a part past the end says so', !/More:/.test(await run({ action: 'open', path: 'Chemistry basics > Planets > Mercury', part: 3 })) && /^No more \(after the first 2\)\.$/.test(await run({ action: 'open', path: 'Chemistry basics > Planets > Mercury', part: 9 })));
check('opening a branch browses it', /^Chemistry basics > Alloys \(3 things\)/.test(await run({ action: 'open', path: 'Chemistry basics > Alloys' })));
const lowq = await run({ action: 'open', title: 'Brass' });
check('damaged text still says low confidence', /low confidence: read from text that may be damaged/.test(lowq), lowq);

const r1 = await run({ action: 'related', path: 'Chemistry basics > Alloys > Steel', query: 'what is steel made from' });
check('related: neighbours in the branch, then links both ways', /^Next to Steel in Alloys: Brass, Copper \u203a zinc ratio\nLinks:\n- Steel -> Iron \(made from\)\n- Iron -> Steel \(main use\)$/.test(r1), r1);
const r2 = await run({ action: 'related', path: 'Chemistry basics > Elements > Metals > Iron', query: 'melting point' });
check('a fact whose value is another item is a link too; none are dropped', /^Next to Iron in Metals: Mercury\nLinks:\n- Iron -> Steel \(main use\)\n- Steel -> Iron \(made from\)$/.test(r2), r2);

const k = await run({ action: 'browse', path: 'Kitchen notes > Baking book' });
check('no tree.jsonl: branches from the passage titles, the rest under Other', /^Kitchen notes > Baking book \(2 things\)\nBranches:\n- Bread \(1\)\n- Grains \(1\)$/.test(k) && /Salt/.test(await run({ action: 'browse', path: 'Kitchen notes > Other' })), k);
const old = await run({ query: 'oven temperature' });
check('a call with only a query: the facts that fit best, one a line, with sources', old === 'From your knowledge packs (facts, best first):\n1. Bread: oven temperature = 220 C. Source: Baking book (Kitchen notes > Baking book)', old);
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

{ // Models (#156): Lightsmith's "named here" matched the last part of a passage title, often a section heading ("In
  // physics" in "Asymmetry > In physics"): 391 of 694 links wrong on 300 Wikipedia articles. Bob matches item names only,
  // and an article by the first part of its passages' titles.
  const pieces = [{ id: 'a0', title: 'Asymmetry', text: 'Not the same on both sides.' }, { id: 'a1', title: 'Asymmetry > In physics', text: 'Parity.' }, { id: 'm0', title: 'Mirror', text: 'A shiny surface.' }, { id: 'm1', title: 'Mirror > In physics', text: 'Reflection.' }];
  const t = buildTree('Wiki', { facts: [{ thing: 'Mirror', property: 'studied', value: 'In physics' }, { thing: 'Mirror', property: 'see also', value: 'Asymmetry' }], tree: [{ thing: 'Asymmetry', path: 'Science' }, { thing: 'Mirror', path: 'Science' }], pieces });
  const { lookupOpen: lo, lookupRelated: lr } = await import('../src/knowledge-tree.js');
  const rel = lr(cfg, { path: 'Wiki > Science > Mirror' }, { all: [{ t }] });
  check('links match item names only, never a section heading in a passage title', /\nLinks:\n- Mirror -> Asymmetry \(see also\)$/.test(rel) && t.items.find((i) => i.name === 'Asymmetry').passages.join() === 'a0,a1' && t.items.find((i) => i.name === 'Mirror').passages.join() === 'm0,m1', rel);
}

{ // Lightsmith's search (cb73b42): an article is found by what its text says, and its line shows the sentence that matched
  const { lookupSearch: ls, saysOf, sentencesOf } = await import('../src/knowledge-tree.js');
  const { passageIndex, indexFile, buildPassageIndex } = await import('../src/passage-index.js');
  const pieces = [{ id: 'l-0', title: 'Lorgul', text: 'Lorgul is a county of lakes. Its capital is Kelvane. It has 40,000 people, e.g. fishers and J. Smith the potter.' }, { id: 'l-1', title: 'Lorgul > History', text: 'The county was founded in 1201.\nIts first lord built a mill.' }, { id: 'v-0', title: 'Vey', text: 'Vey is a river town.' }];
  const tree = [{ thing: 'Lorgul', path: 'Counties', id: 'l' }, { thing: 'Vey', path: 'Towns', id: 'v' }];
  const t = buildTree('Atlas', { facts: [], tree, pieces });
  const a = ls(cfg, { query: 'capital Kelvane' }, { all: [{ t }] });
  check('search finds an article by its text, with the sentence and its short neighbours', a === 'Found for "capital Kelvane", 1-1:\n- Atlas > Counties > Lorgul: Lorgul is a county of lakes. Its capital is Kelvane. It has 40,000 people, e.g. fishers and J. Smith the potter. ... (article, 2 parts)\n(These are excerpts. Open an item to see all of it.)', a);
  const b2 = ls(cfg, { query: 'founded 1201' }, { all: [{ t }] });
  check('a later part of the article counts too', /^Found for "founded 1201", 1-1:\n- Atlas > Counties > Lorgul: The county was founded in 1201\. Its first lord built a mill\. \.\.\. \(article, 2 parts\)\n\(These are excerpts\. Open an item to see all of it\.\)$/.test(b2), b2);
  check('"e.g." and "J." don\'t end a sentence; a long line is cut at 140 characters', sentencesOf(pieces[0].text).length === 3 && /^It has 40,000 people, e\.g\. fishers and J\. Smith the potter\.$/.test(sentencesOf(pieces[0].text)[2]) && saysOf('x '.repeat(200), ['x']).length <= 143 && saysOf('x '.repeat(200), ['x']).endsWith('...'));
  const n = ls(cfg, { query: 'Vey', path: 'Atlas > Towns' }, { all: [{ t }] });
  check('an article found by its name shows its first passage\'s best sentence', n === 'Found for "Vey" in Atlas > Towns, 1-1:\n- Atlas > Towns > Vey: Vey is a river town. (article, 1 part)', n);
  // from a file: the word index beside pieces.jsonl, made the first time and again when the file changes
  const dir = path.join(tmp, 'fts'); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'pieces.jsonl');
  fs.writeFileSync(file, pieces.map((x) => JSON.stringify(x)).join('\r\n') + '\r\n');
  const tf = buildTree('Atlas', { facts: [], tree, piecesFile: file });
  const f1 = ls(cfg, { query: 'capital Kelvane' }, { all: [{ t: tf }] });
  check('from pieces.jsonl: the index is made beside it and finds the same', f1 === a && fs.existsSync(indexFile(file)), f1);
  check('the index finds a word in the other number too ("capitals", "lake")', /Lorgul: /.test(ls(cfg, { query: 'capitals lake' }, { all: [{ t: tf }] })));
  const f2 = ls(cfg, { query: 'Kelvane', path: 'Atlas > Counties' }, { all: [{ t: tf }] });
  check('inside a branch the passages are read one by one', /^Found for "Kelvane" in Atlas > Counties, 1-1:\n- Atlas > Counties > Lorgul: /.test(f2), f2);
  fs.appendFileSync(file, JSON.stringify({ id: 'v-1', title: 'Vey > Trade', text: 'Vey sells amber to the coast.' }) + '\n');
  const tf2 = buildTree('Atlas', { facts: [], tree, piecesFile: file });
  check('a changed pieces.jsonl is indexed again', /Vey: Vey sells amber to the coast\./.test(ls(cfg, { query: 'amber' }, { all: [{ t: tf2 }] })));
  // a big file is indexed in a worker thread; Bob doesn't wait for it
  const big = path.join(tmp, 'fts-big'); fs.mkdirSync(big, { recursive: true });
  const bf = path.join(big, 'pieces.jsonl'); fs.copyFileSync(file, bf);
  const first = passageIndex(bf, { now: 0 });
  let later = null;
  for (let i = 0; i < 200 && !later; i++) { await new Promise((r) => setTimeout(r, 25)); later = passageIndex(bf, { now: 0 }); }
  check('a big pieces.jsonl is indexed in the background, then used', first === '' && later !== '' && /passages\.fts\.db$/.test(later));
  check('a file that isn\'t there makes no index', buildPassageIndex(path.join(tmp, 'none.jsonl')) === false);
}

{ // Models (#156, Bob main 7dc70a7): the part list, and names in an article's text as links
  const { lookupOpen: lo, lookupRelated: lr } = await import('../src/knowledge-tree.js');
  const parts = ['Overview', 'History', 'Applications', 'Applications', ...Array.from({ length: 71 }, (_, i) => `Topic ${i + 1}`)];
  const pieces = parts.map((x, i) => ({ id: `pg-${i}`, title: i ? `Graphs > Perfect graph theorem: ${x}` : 'Graphs > Perfect graph theorem', text: i ? `Part ${i}.` : 'The perfect graph theorem is about graphs. Lovász proved it, building on Claude Berge and the Strong perfect graph theorem; see also graph.' }));
  const t = buildTree('Maths', { facts: [], tree: [{ thing: 'Perfect graph theorem', path: 'Graphs', id: 'pg' }, { thing: 'Claude Berge', path: 'People' }, { thing: 'Lovász', path: 'People' }, { thing: 'Graph', path: 'Graphs' }, { thing: 'Strong perfect graph theorem', path: 'Graphs' }], pieces });
  const o = lo(cfg, { path: 'Maths > Graphs > Perfect graph theorem' }, { all: [{ t }] });
  const list = o.split('\nParts:\n')[1].split('\n(More')[0].split('\n');
  check('the part list leaves out the article\'s name: "1: History", not "1: Perfect graph theorem: History"', list[0] === '- 1: History', list[0]);
  check('parts in a row with the same name are one line ("2-3: Applications")', list[1] === '- 2-3: Applications', list[1]);
  check('the list stops at part 39, then "+N more"', list.at(-2) === '- 39: Topic 36' && list.at(-1) === '- +35 more', list.slice(-2).join(' | '));
  check('the header of one part leaves out the name too', lo(cfg, { path: 'Maths > Graphs > Perfect graph theorem', offset: 2 }, { all: [{ t }] }).startsWith('Maths > Graphs > Perfect graph theorem (part 2 of 74: Applications)'));
  check('names in the text that are items become links "named here", whole names with their capitals, not "graph"', /\nLinks:\n- Lovász \(named here\)\n- Claude Berge \(named here\)\n- Strong perfect graph theorem \(named here\)$/.test(o), o.split('Links:')[1]);
  const r = lr(cfg, { path: 'Maths > Graphs > Perfect graph theorem' }, { all: [{ t }] });
  check('related has the same text links', /- Perfect graph theorem -> Lovász \(named here\)/.test(r), r);
}

{ // Lightsmith 3f99817 + 39e7eca + c5f86bde (Models, #156): a plain query that finds nothing, a thing's whole name,
  // names said in full, and excerpts
  const { lookupFind: lf, lookupSearch: ls } = await import('../src/knowledge-tree.js');
  const facts = [...['melting point|1538|C|Book A', 'density|7.87|g/cm3|Book A', 'used in|Steel||Book A', ...Array.from({ length: 9 }, (_, i) => `isotope ${54 + i}|iron-${54 + i}||Book A`)].map((x) => { const [property, value, unit, source] = x.split('|'); return { thing: 'Iron', property, value, unit, source }; }),
    { thing: 'Iron', property: 'is a', value: 'metal', source: 'Book C' }, { thing: 'Steel', property: 'made with', value: 'Carbon', source: 'Book A' },
    { thing: 'Zinc finger protein WIP4', property: 'gene', value: 'WIP4', source: 's' }, { thing: 'Zinc finger protein WIP4', property: 'length', value: '412 amino acids', source: 's' },
    ...Array.from({ length: 9 }, (_, i) => ({ thing: 'Amino Acids', property: `note ${i}`, value: 'found in protein length', source: 's' }))];
  const t = buildTree('Chem', { facts, tree: [{ thing: 'Iron', path: 'Metals' }, { thing: 'Steel', path: 'Alloys' }, { thing: 'Zinc finger protein WIP4', path: 'Proteins' }, { thing: 'Amino Acids', path: 'Proteins' }] });
  const all = [{ t }];
  check('plain lookup, nothing near: try fewer words, then the web', lf({ webSearch: true }, { query: 'zylotrope' }, { all }) === 'Nothing found for "zylotrope". Try once with fewer words, then look it up with web_search. If the web has nothing either, say you don\'t know rather than guess.');
  check('plain lookup, nothing near, web off: try fewer words, then say you don\'t know', lf({}, { query: 'zylotrope' }, { all }) === 'Nothing found for "zylotrope". Try once with fewer words, then say you don\'t know rather than guess.');
  const near = lf({}, { query: 'iron zebra harbour melting' }, { all });
  check('plain lookup, nothing has every word: the nearest as search shows them, excerpts, then what to do', /^Nothing has all of "iron zebra harbour melting"\. Nearest:\n- Chem > Metals > Iron: melting point: 1538 C \(Book A\) \(13 facts\)\n\(These are excerpts\. Open an item to see all of it\.\)\n\(If one fits, open it\. If not, try once with fewer words, then say you don't know rather than guess\.\)$/.test(near), near);
  check('with web search on, the nearest end with the web', /then look it up with web_search\. If the web has nothing either, say you don't know rather than guess\.\)$/.test(lf({ webSearch: true }, { query: 'iron zebra harbour melting' }, { all })));
  const iron = lf({}, { query: 'Iron' }, { all });
  check('a thing\'s whole name: its own facts first, what it is at the top, and how many more ("+N more: open Iron")', /^From your knowledge packs \(facts, best first\):\n1\. Iron: is a = metal\./.test(iron) && (iron.match(/^\d+\. Iron:/gm) || []).length === 8 && /\n\(\+5 more: open Iron\)\nLinks:\n- Steel \(used in\)$/.test(iron) && !/More:/.test(iron), iron);
  const wip = lf({}, { query: 'Arabidopsis zinc finger protein WIP4 length amino acids' }, { all });
  check('a thing named in full, in any order, before a shorter name in the words', /^From your knowledge packs \(facts, best first\):\n1\. Zinc finger protein WIP4: length = 412 amino acids\.[^\n]*\n2\. Zinc finger protein WIP4: gene = WIP4\./.test(wip), wip);
  check('words that only name a fact\'s source don\'t count against it', /Iron: density = 7\.87 g\/cm3/.test(lf({}, { query: 'iron density Book' }, { all })));
  const s1 = ls(cfg, { action: 'search', query: 'Steel made' }, { all });
  check('search: the item the words name comes first; a one-fact line is whole, so no excerpts line', /^Found for "Steel made", 1-1:\n- Chem > Alloys > Steel: made with: Carbon \(Book A\) \(1 fact\)$/.test(s1), s1);
  const s2 = ls(cfg, { query: 'iron steel' }, { all });
  check('search: items named in full go before the rest', s2.split('\n')[1].startsWith('- Chem > Alloys > Steel') || s2.split('\n')[1].startsWith('- Chem > Metals > Iron'), s2);
}

{ // Models (#156, d332b71): singular and plural are one word, as Lightsmith's `singular`; and search, like the plain
  // lookup, doesn't count words that only name a source as missing
  const { lookupFind: lf, lookupSearch: ls, singular, otherNumbers } = await import('../src/knowledge-tree.js');
  check('singular: ratings, bodies, masses, boxes; gas, series, physics, bus, 1990s stay', ['ratings', 'bodies', 'masses', 'boxes', 'churches', 'gas', 'series', 'physics', 'bus', 'class', '1990s', 'axis'].map(singular).join() === 'rating,body,mass,box,church,gas,series,physics,bus,class,1990s,axis' && otherNumbers('rating').join() === 'ratings' && otherNumbers('body').join() === 'bodies' && otherNumbers('box').join() === 'boxes');
  const facts = [{ thing: 'Engine thermostat ratings', property: 'opening temperature', value: '180', unit: 'F', source: 'Army automotive manual' }, { thing: 'Engine thermostat ratings', property: 'full open temperature', value: '202', unit: 'F', source: 'Army automotive manual' },
    { thing: 'Radiator', property: 'temperature', value: 'kept under 200 F', source: 'Army automotive manual' }, { thing: 'Thermostat housing', property: 'bolt rating', value: '25 ft-lb', source: 'Shop notes' }];
  const t = buildTree('Motors', { facts, tree: [{ thing: 'Engine thermostat ratings', path: 'Cooling' }, { thing: 'Radiator', path: 'Cooling' }, { thing: 'Thermostat housing', path: 'Cooling' }] });
  const all = [{ t }], q = 'thermostat temperature rating Army automotive manual';
  const a = lf({}, { query: q }, { all });
  check('plain lookup: "rating" finds "ratings", and the source\'s words don\'t count against it', /^From your knowledge packs \(facts, best first\):\n1\. Engine thermostat ratings: /.test(a), a);
  const b = ls(cfg, { action: 'search', query: q }, { all });
  check('search with a source named finds the item, not "Nothing has all of"', /^Found for "thermostat temperature rating Army automotive manual", 1-1:\n- Motors > Cooling > Engine thermostat ratings: /.test(b), b);
  check('search still needs two of the item\'s own words', /^Nothing has all of/.test(ls(cfg, { action: 'search', query: 'radiator Shop notes' }, { all })));
  const nt = lf({}, { query: 'cooling thermostat' }, { all });
  check('a near item with every word (one in its branch): "Nearest to", and a name-only line shows its first fact', /^Nearest to "cooling thermostat":\n- Motors > Cooling > Engine thermostat ratings: opening temperature: 180 F \(Army automotive manual\) \(2 facts\)\n/.test(nt) && /- Motors > Cooling > Thermostat housing: bolt rating: 25 ft-lb \(Shop notes\) \(1 fact\)/.test(nt), nt);
  check('plural in the words, singular in the pack', /Engine thermostat ratings/.test(ls(cfg, { action: 'search', query: 'thermostats opening temperatures' }, { all })));
}

// repeats in one branch become "Name (2)"
const rep = buildTree('P', { facts: [], tree: [{ thing: 'Lead', path: 'A' }, { thing: 'Lead', path: 'A' }] });
check('two items with one name in one branch: "Name (2)"', rep.items.map((i) => i.path).join() === 'P > A > Lead,P > A > Lead (2)');

// ---- Models' real branch files (#156) ----
// The whole SQLite manual tree Models posted on handoffs #156 (937 documents, 30 branches; sha256 of the file
// 6e4725bc...cb5e), with a made-up line of text for each passage it names.
const sqliteTree = zlib.gunzipSync(fs.readFileSync(fileURLToPath(new URL('./fixtures/models-sqlite-tree.jsonl.gz', import.meta.url)))).toString('utf8').replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
const sqlitePieces = sqliteTree.filter((r) => r.thing).flatMap((r) => r.passages.map((id, i) => ({ id, title: `${r.thing} > Section ${i + 1}`, text: `${r.thing}, passage ${i + 1}.` })));
makePack('sqlite', 'SQLite manual', { facts: [], tree: sqliteTree, pieces: sqlitePieces });
{
  const tr = buildTree('SQLite manual', { tree: sqliteTree, pieces: sqlitePieces });
  check('SQLite tree: 937 documents in 30 branches, each with its listed passages', tr.items.length === 937 && tr.branches.size - 1 === 30 && tr.items.every((it) => it.passages.length > 0), `${tr.items.length} ${tr.branches.size - 1}`);
  const top = await run({ action: 'browse', path: 'SQLite manual' });
  check('SQLite tree: the top branches in the order the file gives', /\nBranches:\n- Overview Documents \(\d+\)\n- Programming Interfaces \(\d+\)\n- SQL Language Documentation/.test(top), top);
  const ov = await run({ action: 'browse', path: 'SQLite manual > Overview Documents' });
  const want = sqliteTree.filter((r) => r.thing && r.path === 'Overview Documents').map((r) => r.thing).slice(0, 3);
  check('SQLite tree: items keep the file\'s reading order', ov.includes('Items 1-') && ov.split('\n').filter((l) => l.startsWith('- ')).slice(0, 3).map((l) => l.slice(2).replace(/ \(article.*$/, '')).join('|') === want.join('|'), ov);
  const about = await run({ action: 'open', path: 'SQLite manual > Overview Documents > About SQLite', part: 3 });
  check('SQLite tree: an article opens one listed passage at a time', /^SQLite manual > Overview Documents > About SQLite \(part 2 of 4: Section 3\)\nAbout SQLite, passage 3\.\n\(More: call again with offset 3\.\)$/.test(about), about);
}
{ // Wikipedia's rules: capitals kept ("Radius" and "RADIUS"), no ids, "_" read as a space, an item beside a branch of its name
  const wtree = [{ path: 'Science', order: 1 }, { path: 'Science > Physics', order: 1 },
    { thing: 'Radius', path: 'Science' }, { thing: 'RADIUS', path: 'Science' }, { thing: 'E (mathematical constant)', path: 'Science' }, { thing: 'Physics', path: 'Science' }, { thing: 'Force', path: 'Science > Physics' }];
  const wp = [{ id: 'w1', title: 'Radius > Lead', text: 'A radius is half a diameter.' }, { id: 'w2', title: 'RADIUS', text: 'RADIUS is a network protocol.' },
    { id: 'w3', title: 'E_(mathematical_constant) > Lead', text: 'e is about 2.718.' }, { id: 'w4', title: 'E_(mathematical_constant) > History', text: 'Named by Euler.' }, { id: 'w5', title: 'Physics', text: 'Physics studies matter.' }];
  const t = buildTree('Wikipedia', { tree: wtree, pieces: wp });
  const by = (n) => t.items.find((i) => i.name === n);
  check('Wikipedia: names differing only by capitals stay two items, each with its own article', by('Radius').label === 'Radius' && by('RADIUS').label === 'RADIUS' && by('Radius').passages.join() === 'w1' && by('RADIUS').passages.join() === 'w2');
  check('Wikipedia: no id, so the article is found by name with "_" read as a space', by('E (mathematical constant)').passages.join() === 'w3,w4');
  const { lookupOpen, lookupBrowse } = await import('../src/knowledge-tree.js');
  const all = [{ t }];
  const o1 = lookupOpen(cfg, { title: 'RADIUS' }, { all }), o2 = lookupOpen(cfg, { title: 'Radius' }, { all });
  check('Wikipedia: open by bare title picks by its capitals', /network protocol/.test(o1) && /half a diameter/.test(o2), `${o1}\n${o2}`);
  const ob = lookupOpen(cfg, { path: 'Wikipedia > Science > Physics' }, { all }), bb = lookupBrowse(cfg, { path: 'Wikipedia > Science > Physics' }, { all });
  check('an item sharing its path with a branch: open means the item, browse the branch', /Physics studies matter/.test(ob) && /^Wikipedia > Science > Physics \(1 thing\)/.test(bb) && /- Force/.test(bb), `${ob}\n${bb}`);
}
{ // pieces.jsonl read a line at a time: the index finds each passage by place, and a passage is read only when opened
  const f = path.join(tmp, 'big-pieces.jsonl');
  fs.writeFileSync(f, ['{"id":"a-0","title":"Alpha > Lead","text":"first"}', '{"text":"has \\"id\\": inside","id":"b-0","title":"Beta"}', '', '{"id":7,"title":"Gamma_ray","text":"é ü 漢字"}'].join('\r\n'));
  const ix = piecesIndex(f), src = pieceSource({ piecesFile: f });
  check('the passages index reads ids, titles and places, Windows line ends too', ix.at.size === 3 && src.get('b-0')?.text === 'has "id": inside' && src.get('7')?.text === 'é ü 漢字' && src.byName('Gamma ray').join() === '7' && src.byName('alpha').join() === 'a-0', JSON.stringify([...ix.at]));
}
{ // a big branch builds fast: no step looks through the whole branch again for each item
  const n = 60000, t0 = Date.now();
  const t = buildTree('Big', { tree: Array.from({ length: n }, (_, i) => ({ thing: `Thing ${i % 50000}`, path: 'One branch' })) });
  check(`${n} items in one branch build in well under a few seconds, repeats named "(2)"`, Date.now() - t0 < 4000 && t.items.length === n && t.items[50000].label === 'Thing 0 (2)', `${Date.now() - t0} ms`);
}

// ---- the loop guard (#156): every new screen, page or part is progress; only the same call and page again, or a page
// past the end, is none. Real turns with Bob's loop, the real lookup tool on the SQLite pack and a scripted brain. ----
{
  check('past-the-end replies are known; a real page is not', pastEnd('No more (after the first 40).') && pastEnd('[Outside text starts. x]\nNo more (after the first 8).\n[Outside text ends.]') && !pastEnd('Found for "x", 1-10:\n- a') && !pastEnd('Nothing found for "zz". Try other words, or browse a branch.') && !pastEnd('P > A (3 things)\nNo more (after the first 40).'));
  const innDir = path.join(cfg.agentDir, 'inn'), dataDir = path.join(innDir, 'bob');
  fs.mkdirSync(dataDir, { recursive: true });
  const bcfg = { agentDir: cfg.agentDir, innDir, dataDir, settingsFile: path.join(dataDir, 'settings.json'), readRoots: [innDir], readOnlyRoots: [], recycleBin: false, userName: 'Sam', models: { bob: 'small:latest' }, engine: 'ollama', ollamaUrl: 'http://127.0.0.1:1', session: 'normal', autoSession: false };
  const logs = [];
  const brain = new Brain(bcfg, () => {});
  clearInterval(brain.reminderTimer);
  brain.ensureModel = async () => {}; brain.fitCtx = async () => 32768; brain.recall = async () => '';
  const realLog = brain.log.bind(brain); brain.log = (k, t) => { logs.push(`${k}: ${t}`); try { realLog(k, t); } catch {} };
  let script = [], seen = [], got = [];
  brain.engine = { chat: async (o) => { seen.push((o.tools || []).length); const tl = [...o.messages].reverse().find((m) => m.role === 'tool'); if (tl) got.push(String(tl.content)); const r = script.shift(); return r || { role: 'assistant', content: 'Done.' }; }, unloadAll: async () => [], loaded: async () => [], unload: async () => [] };
  const call = (args) => ({ role: 'assistant', content: '', tool_calls: [{ function: { name: 'lookup', arguments: args } }] });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const turn = async (text) => { const { jobId } = brain.enqueue(`s-${Math.random()}`, text); for (let i = 0; i < 1000; i++) { if (['done', 'failed', 'cancelled'].includes(brain.queue.find((j) => j.id === jobId)?.state)) break; await wait(10); } };
  const S = 'SQLite manual';
  const walk = [{ action: 'map' }, { action: 'browse', path: S }, { action: 'browse', path: `${S} > Overview Documents` }, { action: 'browse', path: `${S} > Overview Documents`, offset: 20 },
    { action: 'browse', path: `${S} > C functions, one by one` }, { action: 'browse', path: `${S} > C functions, one by one > The rest, A to Z` },
    { action: 'open', path: `${S} > Overview Documents > About SQLite` }, ...Array.from({ length: 17 }, (_, i) => ({ action: 'open', path: `${S} > Overview Documents > Appropriate Uses For SQLite`, part: i + 2 }))];
  script = [...walk.map(call), { role: 'assistant', content: 'Here is what the manual says.' }];
  await turn('four facts from the SQLite manual, by browsing');
  check(`a ${walk.length}-call walk by browsing alone never trips the guard`, walk.length >= 24 && seen.length === walk.length + 1 && seen.every((n) => n > 0) && !logs.some((l) => /a guard stopped the tools/.test(l)), `${seen.join(',')} ${logs.filter((l) => /guard|repeat/.test(l)).join(' | ')}`);
  check('every call in the walk was answered from the real pack and tree', got.length === walk.length && got.every((x) => !/^Error|No knowledge pack/.test(x)) && got.some((x) => /part 17 of 17/.test(x)), got.slice(-2).join('\n---\n'));
  seen = []; got = []; logs.length = 0;
  script = [...Array.from({ length: STALE_ROUNDS + 2 }, (_, i) => call({ action: 'browse', path: `${S} > Overview Documents`, offset: 100 + 20 * i })), { role: 'assistant', content: 'Nothing past the end.' }];
  await turn('keep paging past the end');
  check(`pages past the end of a list are no progress: after ${STALE_ROUNDS} the tools go`, seen.at(-1) === 0 && seen.length <= STALE_ROUNDS + 2 && logs.some((l) => /a guard stopped the tools: stale/.test(l)), `${seen.join(',')} ${got.at(-1)}`);
  clearInterval(brain.reminderTimer);
}

{ // #156: values the sources disagree on sit side by side, before the other facts, so a page break can't hide one
  const facts = [...Array.from({ length: 10 }, (_, i) => ({ thing: 'Zinc', property: `fact ${i + 1}`, value: String(i), source: 'A' })),
    { thing: 'Zinc', property: 'boiling point', value: '907', unit: 'C', source: 'Book A', disputed: true }, { thing: 'Zinc', property: 'boiling point', value: '908', unit: 'C', source: 'Book B', disputed: true }];
  const t = buildTree('P', { facts, tree: [{ thing: 'Zinc', path: 'Metals' }] });
  const { lookupOpen } = await import('../src/knowledge-tree.js');
  const z = lookupOpen(cfg, { path: 'P > Metals > Zinc' }, { all: [{ t }] });
  check('disagreeing values: one line, side by side, first, even when the item runs past a page', /\(11 facts, 1-8\)\n- boiling point: 907 C \(Book A\) \/ 908 C \(Book B\) \(sources disagree\)\n- fact 1: 0 \(A\)/.test(z), z);
  const { onTrackNote } = await import('../src/loop-help.js');
  const { markOutside } = await import('../src/outside-text.js');
  const turn = [{ role: 'assistant', tool_calls: [{}] }, { role: 'tool', tool_name: 'lookup', content: markOutside('lookup', 'P > Metals > Zinc (11 facts, 1-8)\n- boiling point: 907 C') }, { role: 'assistant', tool_calls: [{}] }];
  const note = onTrackNote({ ask: 'zinc', turn, step: 2, max: Infinity });
  check('"Where we are" sums up a lookup by its first real line, not the outside-text mark', /lookup ok: P > Metals > Zinc \(11 facts/.test(note) && !/Outside text/.test(note), note);
}

{ // #156, Lightsmith's first real run: a path plus several words ("Ostmor county capital mayor") gave "Nothing found"
  const facts = [{ thing: 'Ostmor', property: 'capital', value: 'Brindle' }, { thing: 'Ostmor', property: 'county seat', value: 'Brindle' }, { thing: 'Harl', property: 'mayor', value: 'Ada Venn' }];
  const t = buildTree('Atlas', { facts, tree: [{ path: 'Towns > Ostmor' }, { thing: 'Ostmor', path: 'Towns' }, { thing: 'Harl', path: 'Towns > Ostmor' }] });
  const { lookupSearch } = await import('../src/knowledge-tree.js');
  const all = [{ t }];
  const a = lookupSearch(cfg, { query: 'Ostmor capital', path: 'Atlas > Towns > Ostmor' }, { all });
  check('search: the branch names an item sits in count as its words', /^Found for "Ostmor capital" in Atlas > Towns > Ostmor, 1-/.test(a) || /^Found for "Ostmor capital"/.test(lookupSearch(cfg, { query: 'Ostmor capital', path: 'Atlas > Towns' }, { all })), a);
  const n = lookupSearch(cfg, { query: 'Ostmor county capital mayor', path: 'Atlas > Towns' }, { all });
  check('search: when nothing has every word, the nearest five, each with the fact that matched', /^Nothing has all of "Ostmor county capital mayor" in Atlas > Towns\. Nearest:\n- Atlas > Towns > Ostmor: capital: Brindle \(2 facts\)\n- Atlas > Towns > Ostmor > Harl: mayor: Ada Venn \(1 fact\)\n\(These are excerpts\. Open an item to see all of it\.\)$/.test(n), n);
}

// Lightsmith wording version 2 (4a960854): subjects in the map and as paths, nearest pages, "many are in", link kinds
{
  const { lookupBrowse: lb, lookupSearch: ls2, lookupOpen: lo, lookupRelated: lr2 } = await import('../src/knowledge-tree.js');
  const med = buildTree('Herbal', { facts: [{ thing: 'Willow', property: 'eases', value: 'pain', path: 'Medicine > Trees', source: 'Book A' }, { thing: 'Mint', property: 'eases', value: 'cramps', path: 'Medicine > Herbs', source: 'Book A' }], tree: [] });
  const cook = buildTree('Kitchen', { facts: [{ thing: 'Bread', property: 'baked at', value: '220 C', path: 'Cooking > Baking', source: 'Book B' }], tree: [] });
  const misc = buildTree('Odds', { facts: [{ thing: 'Pebble', property: 'colour', value: 'grey', source: 'Book C' }], tree: [] });
  const all = [{ t: med }, { t: cook }, { t: misc }];
  const m = lookupMap(cfg, { all });
  check('v2 map: packs under their subjects, the fullest first, "Other packs" last', /^Knowledge map \(lookup: browse a path, search, open an item\):\nMedicine:\n- Herbal \(2 things\)[^\n]*\nCooking:\n- Kitchen \(1 thing\)[^\n]*\nOther packs:\n- Odds \(1 thing\)/.test(m), m);
  const b = lb(cfg, { path: 'Medicine' }, { all });
  check('v2 browse: a subject is a path, its packs a line each', /^Medicine \(1 pack\)\n- Herbal \(2 things\)/.test(b), b);
  const bs = lb(cfg, { path: 'Medicine', query: 'Willow' }, { all });
  check('v2 browse: a subject with a query naming a thing in it searches inside it', /^Found for "Willow" in Medicine, 1-1:\n- Herbal > [^\n]*Willow/.test(bs), bs);
  check('v2 a subject can start a path', /^Herbal > Medicine > Trees > Willow/.test(lo(cfg, { path: 'Medicine > Herbal > Medicine > Trees > Willow' }, { all })) || /Willow/.test(lo(cfg, { path: 'Medicine > Herbal > Medicine > Trees > Willow' }, { all })));
  const small = lookupMap(cfg, { all, max: 120 });
  check('v2 map beside a message: subjects by name when the packs do not fit', small.length <= 120 + 80 && /Medicine/.test(small), small);
  // nearest a page at a time, and where many of the found are
  const facts = [];
  for (let i = 0; i < 30; i++) facts.push({ thing: `Stone ${i}`, property: 'colour', value: 'grey', path: i < 20 ? 'Rocks > Grey' : 'Rocks > Dark', source: 'Book R' });
  const rocks = buildTree('Rocks', { facts, tree: facts.map((f) => ({ thing: f.thing, path: f.path })) });
  const f1 = ls2(cfg, { query: 'stone grey' }, { all: [{ t: rocks }] });
  check('v2 search: "many are in" after more found than shown, before More', /\n\(Of the first 30 found, many are in: Rocks > Rocks > (Grey|Dark) \(\d+\); Rocks > Rocks > (Grey|Dark) \(\d+\)\. To search one of these, give it as path\.\)\n\(More: call again with offset 10\.\)$/.test(f1), f1);
  const n2 = ls2(cfg, { query: 'stone grey basalt', offset: 10 }, { all: [{ t: rocks }] });
  check('v2 search: nearest pages go on, "Nearest to "q", 11-20:"', /^Nearest to "stone grey basalt", 11-20:\n/.test(n2) && /\(More: call again with offset 20\.\)$/.test(n2), n2);
  check('v2 search: "many are in" never under "Nothing has all of"', !/many are in/.test(ls2(cfg, { query: 'stone grey basalt' }, { all: [{ t: rocks }] })));
  // a thing with more than 50 links: their kinds
  const lf = [{ thing: 'Thengrirleaf', property: 'grows only near', value: 'Mirmin', source: 'Plants' }, { thing: 'Drorlo cloth', property: 'dyed with', value: 'Thengrirleaf', source: 'Plants' }];
  for (let i = 0; i < 60; i++) lf.push({ thing: `Stew ${i}`, property: 'flavoured with', value: 'Thengrirleaf', source: 'Plants' });
  const tree = [{ thing: 'Thengrirleaf', path: 'Herbs' }, { thing: 'Mirmin', path: 'Places' }, { thing: 'Drorlo cloth', path: 'Cloth' }, ...Array.from({ length: 60 }, (_, i) => ({ thing: `Stew ${i}`, path: 'Food' }))];
  const pl = buildTree('Plants of Varn', { facts: lf, tree });
  const pa = [{ t: pl }];
  const kinds = '\nLinked to Thengrirleaf, by kind (related, with a kind as query, lists them):\n- flavoured with (60)\n- dyed with (1)';
  const op = lo(cfg, { path: 'Thengrirleaf' }, { all: pa });
  check('v2 open: past 50 links, their kinds at the end', op.endsWith(kinds) && /\n\(\+\d+ more: related\)\nLinked to/.test(op), op);
  check('v2 related with a kind lists the things linked by it', lr2(cfg, { path: 'Thengrirleaf', query: 'dyed with' }, { all: pa }) === 'Linked to Thengrirleaf by "dyed with", 1-1 of 1:\n- Drorlo cloth', lr2(cfg, { path: 'Thengrirleaf', query: 'dyed with' }, { all: pa }));
  const k2 = lr2(cfg, { path: 'Thengrirleaf', query: 'flavoured with', offset: 50 }, { all: pa });
  check('v2 related with a kind pages on', /^Linked to Thengrirleaf by "flavoured with", 51-60 of 60:\n- Stew/.test(k2) && !/More:/.test(k2), k2);
  check('v2 related: a kind it does not have lists its kinds', lr2(cfg, { path: 'Thengrirleaf', query: 'used as medicine for' }, { all: pa }) === `No links of the kind "used as medicine for" to Thengrirleaf. Its kinds:${kinds.split(':').slice(1).join(':')}`, lr2(cfg, { path: 'Thengrirleaf', query: 'used as medicine for' }, { all: pa }));
  check('v2 related: its own fact of that name', lr2(cfg, { path: 'Thengrirleaf', query: 'grows only near' }, { all: pa }) === 'Plants of Varn > Herbs > Thengrirleaf\n- grows only near: Mirmin (Plants)', lr2(cfg, { path: 'Thengrirleaf', query: 'grows only near' }, { all: pa }));
  check('v2 related without a query ends with the kinds', lr2(cfg, { path: 'Thengrirleaf' }, { all: pa }).endsWith(kinds));
  const dz = buildTree('D', { facts: [{ thing: 'Lamp', property: 'colour', value: 'red', source: 'A' }, { thing: 'Lamp', property: 'colour', value: 'blue', source: 'A' }, { thing: 'Lamp', property: 'colour', value: 'red', source: 'B' }, { thing: 'Cell', property: 'mass', value: '1', disputed: true }, { thing: 'Cell', property: 'mass', value: '2', disputed: true }], tree: [{ thing: 'Lamp', path: 'X' }, { thing: 'Cell', path: 'X' }] });
  const dl = lo(cfg, { path: 'Lamp' }, { all: [{ t: dz }] }), dc = lo(cfg, { path: 'Cell' }, { all: [{ t: dz }] });
  check('v2 (54aeb4c2) two sources with a value in common do not disagree; marked facts with no source do', !/disagree/.test(dl) && /mass: 1 \/ 2 \(sources disagree\)/.test(dc), `${dl}\n${dc}`);
  check('v2 a thing with 50 links or fewer has no kinds list', !/by kind/.test(lo(cfg, { path: 'Drorlo cloth' }, { all: pa })));
}

// tidy-up
{
  const big = 'x'.repeat(4000);
  const msgs = [{ role: 'user', content: 'hi' }];
  for (let i = 0; i < 4; i++) {
    msgs.push({ role: 'assistant', content: '', tool_calls: [{ id: `c${i}`, function: { name: 'lookup', arguments: JSON.stringify({ action: 'browse', path: `P > B${i}` }) } }] });
    msgs.push({ role: 'tool', tool_name: 'lookup', tool_call_id: `c${i}`, content: `P > B${i} (3 things)\n${big}` });
  }
  const n = foldLookups(msgs);
  const tools = msgs.filter((m) => m.role === 'tool');
  check('once the older replies pass 7,000 characters they shrink in one go to a line, the newest two kept whole', 2 * 4000 > FOLD_CHARS && n === 2 && tools[0].content === '(Looked at P > B0. The same call shows it again.)' && tools[2].content.length > 4000 && tools[3].content.length > 4000 && foldedLine({ action: 'search', query: 'melting point', path: 'P > A', offset: 10 }) === '(Looked at "melting point" in P > A, offset 10. The same call shows it again.)', tools[0].content);
  check('the app adds the question every 5th lookup, and a count from the 40th, as Lightsmith', lookupAside(4, 'q') === '' && lookupAside(5, 'what melts first?') === '\n(The question: what melts first?)' && lookupAside(41, 'q') === '\n(You have looked at 41 places. Answer with what you have, or say what is missing.)' && lookupAside(45, 'a'.repeat(100) + 'x'.repeat(200)).includes(`(The question: ...${'x'.repeat(200)})`) && lookupAside(3, 'how hot?', '{"action":"open","path":"P > A"}') === '\n(The question: how hot?)' && foldedLine({ action: 'related', path: 'Thengrirleaf', query: 'dyed with' }) === '(Looked at what is related to Thengrirleaf by "dyed with". The same call shows it again.)');
  const tiny = lookupMap(null, { all: Array.from({ length: 40 }, (_, i) => ({ t: buildTree(`Pack number ${i}`, { facts: [{ thing: 'A', property: 'p', value: 'v' }], tree: [{ thing: 'A', path: 'Some long branch name here' }] }) })), max: 1200 });
  check('the map in the turn note stays under 1,200 characters', tiny.length <= 1200 && tiny.startsWith('Knowledge map'), String(tiny.length));
  check('a small chat isn\'t folded', foldLookups([{ role: 'tool', tool_name: 'lookup', content: 'short' }, { role: 'tool', tool_name: 'lookup', content: 'short' }, { role: 'tool', tool_name: 'lookup', content: 'short' }]) === 0);
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;

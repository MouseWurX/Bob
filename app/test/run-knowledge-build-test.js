// Dec 8 2026: "Digest into knowledge" (src/knowledge-worker.js, src/knowledge-build.js, public/lab-knowledge.js). The
// reply reader and the prompt match Lightsmith's library_facts.rs; files become passages; a whole job with a fake engine
// writes the packs in Lightsmith's shape; Stop and Resume read every passage once; a broken engine stops the job; the
// job queue file has every field the npc queue needs; Bob takes his brain off the card when a queued job starts; the
// chat tool is off until ticked. No network, no brain, no real engine: a fake child and a fake fetch answer.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { EventEmitter } from 'node:events';
import { FORMAT, RULES, parse, onceEach, quoteCheck, standaloneCheck, conflicts, promptFor, bodyFor, runJob, writePack, progressOf, readLines, validPackId, makeTest, gradeAnswer, rewordOk, judgeYes, pageFact, lookupFacts, MAX_PER_PASSAGE, FAILS_IN_A_ROW, serverTries } from '../src/knowledge-worker.js';
import { buildPackDb, lookupPackDb, _queryTokens } from '../src/pack-db.js';
import { readPassages, markdownStructure, doclingPassages, isGarbledText, lookupActivePacks, packIdOf, defaultBrain, start, stop, resume, jobView, tick, setQueueDir, queueEntry, knowledgeTool, chatOn, setChat, knowledgeRoute, listPacks, check, knowledgeDir, jobsDir, ramFor } from '../src/knowledge-build.js';
import { TOOLS } from '../public/lab-bench.js';
import { createKnowledge } from '../public/lab-knowledge.js';

let pass = 0, fail = 0;
const ok = (name, cond, more = '') => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${more ? ` ${more}` : ''}`); } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-knowledge-'));
const read = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');

// ---- the reply reader and the prompt (Lightsmith's) ----
const reply = '```json\n{"thing": "Water at 25 C", "property": "density", "value": "997", "unit": "kg/m3"},\nHere are the facts:\n{"thing": "it", "property": "", "value": "x"}\n{"thing": "Steel", "property": "melting point", "value": 1370, "unit": "C"}\nnot json {\n```';
const es = parse(reply, 'papers', 'p-1', 'folder: papers: a.pdf');
ok('a reply\'s JSON lines become facts; fences, chatter and empty fields are dropped', es.length === 2 && es[0].thing === 'Water at 25 C' && es[1].value === '1370', JSON.stringify(es));
ok('each fact keeps its pack, passage and source', es[0].pack === 'papers' && es[0].piece === 'p-1' && es[0].source === 'folder: papers: a.pdf');
ok('thinking in a reply is ignored', parse('<think>{"thing":"a","property":"b","value":"c"}</think>', 'p', 'x', '').length === 0);
ok('no cap on facts from one passage (MAX_PER_PASSAGE is Infinity)', MAX_PER_PASSAGE === Infinity && parse(Array.from({ length: 60 }, (_, i) => `{"thing":"t${i}","property":"p","value":"${i}"}`).join('\n'), 'p', 'x', '').length === 60);
const e = (thing, property, value, unit = '', piece = 'a-1') => ({ thing, property, value, unit, pack: 'p', piece, source: '' });
ok('9.81 and 9.810 agree; case is ignored', conflicts([e('g', 'accel', '9.81', 'm/s2', 'a-1'), e('G', 'Accel', '9.810', 'm/s2', 'b-1')]).length === 0);
ok('different values in the same file are a list, not a conflict', conflicts([e('g', 'accel', '9.81', '', 'a-1'), e('g', 'accel', '9.8', '', 'a-2')]).length === 0);
ok('different values across two files are flagged together, never merged', conflicts([e('g', 'accel', '9.81', '', 'a-1'), e('g', 'accel', '9.8', '', 'b-1'), e('h', 'x', '1', '', 'a-1')]).map((g) => g.length).join() === '2');

// ---- quote check (every number, year and name in a fact must appear in its passage) ----
{
  const pText = 'In 1948, Claude Shannon published A Mathematical Theory of Communication. Water at 25 °C has a density of 997 kg/m³ (0.997 g/cm³). The Cauchy–Schwarz inequality and Poincaré lemma are central.';
  const pHead = 'Information Theory > Chapter 1: Entropy';
  ok('quoteCheck keeps facts whose numbers, years and names appear in the passage',
    quoteCheck({ thing: 'Water at 25 C', property: 'density', value: '997', unit: 'kg/m3' }, pText, pHead).ok &&
    quoteCheck({ thing: 'A Mathematical Theory of Communication', property: 'publication year', value: '1948', unit: '' }, pText, pHead).ok &&
    quoteCheck({ thing: "Shannon's paper", property: 'author', value: 'Claude Shannon', unit: '' }, pText, pHead).ok);
  ok('quoteCheck matches equivalent number formats (0.997 vs .997, 997 vs 997.0)',
    quoteCheck({ thing: 'Water at 25 C', property: 'density', value: '.997', unit: 'g/cm3' }, pText, pHead).ok &&
    quoteCheck({ thing: 'Water at 25 C', property: 'density', value: '997.0', unit: 'kg/m3' }, pText, pHead).ok);
  ok('quoteCheck matches hyphenated names, diacritics and header names',
    quoteCheck({ thing: 'Cauchy-Schwarz inequality', property: 'topic', value: 'Entropy', unit: '' }, pText, pHead).ok &&
    quoteCheck({ thing: 'Poincare lemma', property: 'topic', value: 'Information Theory', unit: '' }, pText, pHead).ok);
  const badYear = quoteCheck({ thing: "Shannon's paper", property: 'year', value: '1937', unit: '' }, pText, pHead);
  ok('quoteCheck drops a hallucinated year', !badYear.ok && badYear.missing.includes('1937'), JSON.stringify(badYear));
  const badNum = quoteCheck({ thing: 'Water at 25 C', property: 'density', value: '998', unit: 'kg/m3' }, pText, pHead);
  ok('quoteCheck drops a hallucinated number (and does not match partial digits)', !badNum.ok && badNum.missing.includes('998') && !quoteCheck({ thing: 'Water', property: 'n', value: '99', unit: '' }, pText, pHead).ok);
  const badName = quoteCheck({ thing: 'Claude Shannon', property: 'affiliation', value: 'MIT', unit: '' }, pText, pHead);
  ok('quoteCheck drops a hallucinated name or acronym', !badName.ok && badName.missing.includes('MIT'), JSON.stringify(badName));
  const badPerson = quoteCheck({ thing: 'Euler theorem', property: 'author', value: 'Leonhard Euler', unit: '' }, pText, pHead);
  ok('quoteCheck drops a hallucinated person name', !badPerson.ok && badPerson.missing.includes('Euler'), JSON.stringify(badPerson));
}

// ---- standalone facts, scope and list values (#4) ----
{
  ok('standaloneCheck rejects unresolved pronouns and bare exercise/theorem labels',
    !standaloneCheck({ thing: 'it', property: 'density', value: '997' }) &&
    !standaloneCheck({ thing: 'this book', property: 'author', value: 'Judson' }) &&
    !standaloneCheck({ thing: 'Exercise 7.4.7(a)', property: 'answer', value: '42' }) &&
    !standaloneCheck({ thing: 'Theorem 3.2', property: 'statement', value: 'x > 0' }) &&
    !standaloneCheck({ thing: 'Section 2.5', property: 'topic', value: 'Subgroups' }) &&
    !standaloneCheck({ thing: '2.5 Subgroups', property: 'definition', value: 'a subset closed under the operation' }) &&
    !standaloneCheck({ thing: 'Chapter 3: Groups', property: 'topic', value: 'groups' }) &&
    !standaloneCheck({ thing: 'Introduction', property: 'topic', value: 'algebra' }) &&
    !standaloneCheck({ thing: 'Water', property: 'state', value: 'it' }) &&
    standaloneCheck({ thing: 'Lagrange\'s theorem', property: 'statement', value: 'order of a subgroup divides order of the group', scope: 'finite groups' }) &&
    standaloneCheck({ thing: 'Water', property: 'density', value: '997', scope: 'at 25 C' }));
  const scoped = parse('{"thing":"Water","property":"density","value":"997","unit":"kg/m3","scope":"at 25 C"}\n{"thing":"Water","property":"density","value":"1000","unit":"kg/m3","scope":"at 4 C"}', 'p', 'a-1', 's');
  ok('parse keeps scope and different scopes never trigger false conflicts',
    scoped.length === 2 && scoped[0].scope === 'at 25 C' &&
    conflicts([{ ...scoped[0], piece: 'a-1' }, { ...scoped[1], piece: 'b-1' }]).length === 0);
  const listed = parse('{"thing":"NSF","property":"grants","value":["DMS-01","DMS-02"]}', 'p', 'a-1', 's');
  ok('parse keeps list values and list-valued facts do not trigger false conflicts',
    listed.length === 1 && listed[0].value === 'DMS-01, DMS-02' && Array.isArray(listed[0].values) && listed[0].values.length === 2 &&
    conflicts([{ ...listed[0], piece: 'a-1' }, { thing: 'NSF', property: 'grants', value: 'DMS-03', unit: '', scope: '', piece: 'b-1' }]).length === 0);
}
const pr = promptFor('a.pdf', 'Some text.');
ok('the prompt is Lightsmith\'s: format, rules, then the passage last', pr.startsWith(FORMAT) && pr.includes(RULES) && pr.endsWith('Passage:\na.pdf\nSome text.'));
const body = bodyFor(pr);
ok('a passage is asked at temperature 0 with thinking off', body.temperature === 0 && body.reasoning_effort === 'off' && body.chat_template_kwargs.enable_thinking === false);
ok('no cap on the reply\'s length (the owner\'s rule)', !('max_tokens' in body) && !('n_predict' in body));
ok('pack names: letters, digits and dashes; room left for "-facts"', packIdOf('My Papers (2026)!') === 'my-papers-2026' && validPackId('a'.repeat(58)) && !validPackId('a'.repeat(59)) && !validPackId('Bad Name'));
const tries = serverTries({ brain: { gguf: 'b.gguf' }, slots: 4 }, 9000);
ok('the engine gets one slot a passage at once, 4096 words of context each, and the big batch first', tries[0].join(' ').includes('-c 16384 -np 4') && tries[0].includes('-ub') && !tries[1].includes('-ub') && tries[0].includes('--fit'));

// ---- files become passages ----
const src = path.join(tmp, 'papers');
fs.mkdirSync(path.join(src, 'moe'), { recursive: true });
const para = (n, word) => Array.from({ length: n }, (_, i) => `${word} ${i} weighs ${i} kg.`).join(' ');
fs.writeFileSync(path.join(src, 'notes.txt'), `${para(80, 'Box')}\n\n${para(80, 'Crate')}\n\n${para(80, 'Bin')}`);
fs.writeFileSync(path.join(src, 'moe', 'cut.md'), `# Cut\n\nBox 1 weighs 2 kg. ${para(60, 'Expert')}`);
fs.writeFileSync(path.join(src, 'page.html'), `<html><script>x()</script><p>${para(30, 'Page')}</p></html>`);
fs.writeFileSync(path.join(src, 'empty.txt'), '');
fs.writeFileSync(path.join(src, 'short.txt'), 'Iron melts at 1538 C.\nLead: 327 C');
fs.writeFileSync(path.join(src, 'old.doc'), 'binary');
fs.writeFileSync(path.join(src, 'picture.png'), 'png');
const got = await readPassages([src]);
ok('text, Markdown and web pages become passages; pictures are skipped', got.files === 4 && got.passages.length >= 4, JSON.stringify({ files: got.files, n: got.passages.length }));
ok('an empty file and an old .doc are listed as unreadable, with why', got.unreadable.length === 2 && got.unreadable.every((u) => u.why), JSON.stringify(got.unreadable));
ok('a short file is one passage, not called a scanned PDF', got.passages.some((p) => p.title === 'short.txt' && /1538/.test(p.text)) && !got.unreadable.some((u) => /scanned/.test(u.why)));
ok('a passage\'s title is its file under the picked folder, and its source names the folder', got.passages.some((p) => p.title === 'moe/cut.md' && p.source === 'folder: papers: moe/cut.md'));
ok('web page scripts are left out', !got.passages.some((p) => p.text.includes('x()')));
ok('passage ids are unique', new Set(got.passages.map((p) => p.id)).size === got.passages.length);

// ---- Docling layout reader (tables, matrices, formulas, fallback) ----
{
  const sampleMd = [
    '# Linear Algebra',
    '## 2.1 Matrices',
    'A 2x2 matrix is written as:',
    '$$',
    '\\overline{A} = \\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}',
    '$$',
    '| Property | Value |',
    '| --- | --- |',
    '| Determinant | -2 |',
    '| Trace | 5 |',
    'The determinant is -2.'
  ].join('\n');
  const st = markdownStructure(sampleMd);
  ok('markdownStructure keeps headings, math blocks and tables whole',
    st.items.some((x) => x.kind === 'h' && x.level === 1 && x.text === 'Linear Algebra') &&
    st.items.some((x) => x.kind === 'h' && x.level === 2 && x.text === '2.1 Matrices') &&
    st.items.some((x) => x.kind === 'p' && x.text.includes('\\overline{A}') && x.text.includes('\\begin{pmatrix}')) &&
    st.items.some((x) => x.kind === 'p' && x.table && x.text.includes('| Determinant | -2 |') && x.text.includes('| Trace | 5 |')));
  const dp = doclingPassages({ title: 'Linear Algebra Notes', markdown: sampleMd }, 'linalg.pdf');
  ok('doclingPassages builds Book > Chapter > Section passages',
    dp.book === 'Linear Algebra Notes' && dp.passages.length === 1 && dp.passages[0].title.includes('Linear Algebra Notes') && dp.passages[0].title.includes('2.1 Matrices'));
  const pdfDir = path.join(tmp, 'pdfdoc');
  fs.mkdirSync(pdfDir, { recursive: true });
  const fakePdf = path.join(pdfDir, 'sample.pdf');
  fs.writeFileSync(fakePdf, '%PDF-1.4\n');
  const rDoc = await readPassages([pdfDir], {
    docling: () => ({ title: 'Linear Algebra Notes', markdown: sampleMd, pageCount: 1 }),
    layout: () => { throw new Error('should not fall back when docling succeeds'); }
  });
  ok('readPassages uses Docling for PDFs when available',
    rDoc.files === 1 && rDoc.passages.length === 1 && rDoc.passages[0].text.includes('| Determinant | -2 |') && rDoc.passages[0].book === 'Linear Algebra Notes');
  const rFallback = await readPassages([pdfDir], {
    docling: () => null,
    layout: () => ({ title: 'Fallback Book', pages: [[{ text: 'Fallback text.', size: 10, x: 72, y: 700 }]] })
  });
  ok('readPassages falls back to built-in pdfLayout when Docling is unavailable',
    rFallback.files === 1 && rFallback.passages.length === 1 && rFallback.passages[0].text.includes('Fallback text.'));
  ok('isGarbledText flags empty, replacement-char and non-readable text, and passes clean prose',
    isGarbledText('') &&
    isGarbledText('abc \ufffd\ufffd\ufffd\ufffd\ufffd def') &&
    isGarbledText('!@#$%^&*()_+-=[]{}|;:,./<>?~`') &&
    !isGarbledText('In 1948, Claude Shannon published A Mathematical Theory of Communication.'));
  const figMd = '# Optics\n\n[Figure: Snell law refraction diagram (labels: n1, n2, theta1, theta2)]\n\nThe angle obeys Snell law.';
  const figSt = markdownStructure(figMd);
  ok('markdownStructure preserves [Figure: ...] descriptions in passages',
    figSt.items.some((x) => x.kind === 'p' && x.text.includes('[Figure: Snell law refraction diagram')));
}

// ---- a fake engine ----
// fetchFn answers /health and /v1/chat/completions: each passage's "X n weighs n kg" sentences become facts; the
// passage that names "Crate 5" also says Box 1 weighs 2 kg, which disagrees with the Box passage.
function fakeEngine({ failIds = [], onAsk = () => {}, down = false } = {}) {
  const asked = [];
  const fetchFn = async (url, o = {}) => {
    if (url.endsWith('/health')) return { ok: true, json: async () => ({}) };
    const prompt = JSON.parse(o.body).messages[0].content;
    const text = prompt.slice(prompt.indexOf('Passage:'));
    asked.push(text);
    await onAsk(text, asked.length);
    if (down || failIds.some((w) => text.includes(w))) return { ok: false, status: 500, text: async () => 'boom' };
    const facts = [...text.matchAll(/(\w+ \d+) weighs (\d+) kg/g)].slice(0, 5).map((m) => JSON.stringify({ thing: m[1], property: 'weight', value: m[2], unit: 'kg' }));
    if (text.includes('Crate 5')) facts.push(JSON.stringify({ thing: 'Hallucinated 999', property: 'year', value: '1937', unit: '' }));
    return { ok: true, json: async () => ({ choices: [{ message: { content: facts.join('\n') } }] }) };
  };
  const children = [];
  const spawnFn = (exe, args) => { const c = new EventEmitter(); c.exitCode = null; c.stderr = new EventEmitter(); c.kill = () => { c.exitCode = 0; }; c.args = args; children.push(c); return c; };
  return { fetchFn, spawnFn, asked, children };
}
const quiet = () => {};

// ---- a whole job, written by hand the way Bob writes it ----
function makeJob(dir, pack, passages, extra = {}) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'passages.jsonl'), passages.map((p) => JSON.stringify(p) + '\n').join(''));
  fs.writeFileSync(path.join(dir, 'job.json'), JSON.stringify({ id: path.basename(dir), pack, packName: 'Papers', roots: [src], brain: { id: 'b', name: 'Fake brain', gguf: 'b.gguf' }, exe: 'llama-server', slots: 2, knowledgeDir: path.join(tmp, 'kn1'), createdAt: 1, ...extra }));
  return path.join(dir, 'job.json');
}
const jobs1 = path.join(tmp, 'jobs1');
const f1 = makeJob(path.join(jobs1, 'papers-1'), 'papers', got.passages);
const eng = fakeEngine();
const live = await runJob(f1, { spawnFn: eng.spawnFn, fetchFn: eng.fetchFn, log: quiet });
ok('a whole job reads every passage and says done', live.state === 'done' && live.done === got.passages.length && eng.asked.length === got.passages.length, JSON.stringify(live));
ok('the engine was stopped at the end', eng.children.every((c) => c.exitCode !== null));
const kn = path.join(tmp, 'kn1');
const pieces = readLines(path.join(kn, 'papers', 'pieces.jsonl'));
ok('the passages pack: one Lightsmith fact line a passage (id, title, text)', pieces.length === got.passages.length && pieces.every((p) => p.id && p.title && p.text));
const facts = readLines(path.join(kn, 'papers-facts', 'facts.jsonl'));
ok('facts.jsonl holds thing, property, value, unit, pack, piece and source', facts.length > 10 && facts.every((x) => x.thing && x.property && x.value && x.pack === 'papers' && x.piece && x.source.startsWith('folder: papers: ')));
const fp = readLines(path.join(kn, 'papers-facts', 'pieces.jsonl'));
ok('the facts pack: one line a fact, title = thing, text = "property = value unit"', fp.length === facts.length && fp.some((x) => x.title === 'Box 2' && x.text === 'weight = 2 kg'));
ok('runJob drops hallucinated facts via quoteCheck', !facts.some((x) => x.thing === 'Hallucinated 999' || x.value === '1937'));
ok('a fact where two files disagree says so, and conflicts.jsonl keeps both', fp.some((x) => x.title === 'Box 1' && /^weight = .* \(sources disagree on this; check the others\)$/.test(x.text)) && readLines(path.join(kn, 'papers-facts', 'conflicts.jsonl')).length === 1);
const meta = JSON.parse(read(path.join(kn, 'papers-facts', 'pack.json')));
ok('pack.json is Lightsmith\'s (id, name, kind, licence, source, facts, built)', meta.id === 'papers-facts' && meta.kind === 'yours' && meta.facts === facts.length && /^\d{4}-\d\d-\d\d$/.test(meta.built) && 'licence' in meta && meta.source);

// ---- handoffs #47 (Dec 13 2026): damage checks, passage quality, rules v2, rejects kept with a reason ----
{
  const W = await import('../src/knowledge-worker.js');
  const talk = 'The formula for the area is given by the equation below, where r is the radius. Then the result follows, since the circle is round, and hence the area grows with r. Thus we see it holds. '.repeat(2);
  ok('a passage that talks about a formula with none in it is "stripped maths"; one with the formula is not', W.strippedMath(talk) && !W.strippedMath(talk + ' A = πr^2.') && !W.strippedMath('Short.'));
  ok('runs of superscripts are damage, a power of ten is not', W.superscriptSoup('x²³ + y') && !W.superscriptSoup('10⁻¹² m') && !W.superscriptSoup('x² + y²'));
  ok('a line cut off right before a heading is an orphan fragment', W.orphanFragment('A full line.\nand then the sentence stops\n## Next section\nMore.') && !W.orphanFragment('A full line.\nIt ends here.\n## Next\nMore.'));
  ok('passage quality: 1 when clean, lower for each kind of damage, and OCR\'d text loses less', W.passageQuality('Water boils at 100 C at sea level.') === 1 && W.passageQuality(talk) === 0.5 && W.passageQuality(talk, true) === 0.7 && W.passageQuality('') === 0.2);
  ok('rules v2: logical preconditions go in scope, and damaged formulas are skipped, never guessed', /logical/.test(RULES) && /precondition/.test(RULES) && /damaged, incomplete or mangled/.test(RULES) && /poison/.test(RULES) && FORMAT.includes('"scope"'));
  const cf = W.checkFact({ thing: 'Shannon paper', property: 'year', value: '1937' }, 'Shannon published it in 1948.');
  ok('a fact left out says why (a number not in the passage)', !cf.ok && /not in the passage: 1937/.test(cf.reason));
  ok('so does a fact that doesn\'t stand alone', /stand alone/.test(W.checkFact({ thing: 'Exercise 7.4.7(a)', property: 'answer', value: '2791' }, '2791').reason));
  const rj = readLines(path.join(kn, 'papers-facts', 'rejects.jsonl'));
  ok('writePack keeps the left-out facts in rejects.jsonl, each with its passage and reason', rj.length > 0 && rj.every((r) => r.piece && r.fact && r.reason) && rj.some((r) => /1937|999/.test(r.reason)), JSON.stringify(rj.slice(0, 2)));
  ok('the job folder keeps its own rejects too', readLines(path.join(jobs1, 'papers-1', 'rejects.jsonl')).length > 0);
  ok('every fact carries its passage\'s quality', facts.every((x) => typeof x.quality === 'number' && x.quality >= 0 && x.quality <= 1));
  // A pack with one damaged passage: its facts say "low confidence" in pieces.jsonl, pack.db and lookup.
  const lowDir = path.join(tmp, 'lowq'), lj = path.join(lowDir, 'jobs', 'lq-1'), lk = path.join(lowDir, 'kn');
  const bad = { id: 'aa-0', title: 'Book > Ch 1', head: 'Book > Ch 1', text: `${talk} Brass melts at 900 C.`, source: 'folder: b: a.pdf', file: 'aa', quality: 0.5 };
  const good = { id: 'aa-1', title: 'Book > Ch 2', head: 'Book > Ch 2', text: 'Copper melts at 1085 C.', source: 'folder: b: a.pdf', file: 'aa', quality: 1 };
  fs.mkdirSync(lj, { recursive: true });
  fs.writeFileSync(path.join(lj, 'passages.jsonl'), [bad, good].map((x) => JSON.stringify(x) + '\n').join(''));
  fs.writeFileSync(path.join(lj, 'job.json'), JSON.stringify({ id: 'lq-1', pack: 'lq', packName: 'LQ', roots: [path.join(tmp, 'b')], createdAt: 1 }));
  fs.writeFileSync(path.join(lj, 'progress.jsonl'), [{ id: 'aa-0', entries: [{ thing: 'Brass', property: 'melting point', value: '900', unit: 'C' }] }, { id: 'aa-1', entries: [{ thing: 'Copper', property: 'melting point', value: '1085', unit: 'C' }] }].map((x) => JSON.stringify(x) + '\n').join(''));
  writePack(lk, path.join(lowDir, 'jobs'), 'lq');
  const lp = readLines(path.join(lk, 'lq-facts', 'pieces.jsonl'));
  ok('a fact from a damaged passage says "low confidence"; one from a clean passage doesn\'t', lp.some((x) => x.title === 'Brass' && /low confidence/.test(x.text)) && lp.some((x) => x.title === 'Copper' && !/low confidence/.test(x.text)));
  const dbh = lookupPackDb(path.join(lk, 'lq-facts'), 'brass melting point', { limit: 1 });
  ok('pack.db keeps the quality and its lookup shows it to the brain', dbh[0]?.thing === 'Brass' && /low confidence/.test(dbh[0].text), JSON.stringify(dbh));
  // Golden set: a sample to check by hand against the pages; a book passes at 90% true.
  const gs = W.goldenSample(lk, path.join(lowDir, 'jobs'), 'lq', { seed: 7 });
  const gr = readLines(path.join(lk, 'lq-facts', 'golden.jsonl'));
  ok('the golden sample takes the damaged passage too, with the PDF\'s path, the passage and the fact', gs.rows === 2 && gr.some((r) => r.piece === 'aa-0' && r.quality === 0.5 && r.damage.includes('stripped maths')) && gr.every((r) => r.pdf === path.join(tmp, 'b', 'a.pdf') && r.passage && r.fact.thing && r.fidelity === null));
  ok('not checked yet: no fidelity, not passed', W.goldenScore(gr)[0].fidelity === null && !W.goldenPassed(gr));
  const marked = gr.map((r, i) => ({ ...r, fidelity: i === 0 }));
  ok('one true and one false is 50%: below the 90% gate', W.goldenScore(marked)[0].fidelity === 0.5 && !W.goldenPassed(marked) && W.goldenScore(marked)[0].lostMaths === 1);
  ok('all true passes; "can\'t tell" counts as checked but not as true or false', W.goldenPassed(gr.map((r, i) => ({ ...r, fidelity: i ? 'unverifiable' : true }))) === false && W.goldenPassed(gr.map((r) => ({ ...r, fidelity: true }))));
  const bigRows = Array.from({ length: 40 }, (_, i) => ({ file: 'z', book: 'Z', piece: `z-${i}`, fidelity: i < 37 }));
  ok('a book of 40 checked facts with 37 true (92.5%) passes', W.goldenPassed(bigRows) && W.goldenScore(bigRows)[0].fidelity === 0.925);
}

// ---- test generation: reworded & unanswerable questions (#5) ----
{
  const t = makeTest(kn, 'papers', { size: 10, seed: 42 });
  const unans = t.questions.filter((q) => q.unanswerable);
  ok('makeTest includes unanswerable questions alongside factual ones',
    t.questions.some((q) => !q.unanswerable) && unans.length >= 1 && unans.every((q) => q.kind === 'unanswerable' && q.answer === 'Not in the pack'), JSON.stringify({ total: t.questions.length, unans: unans.length }));
  ok('gradeAnswer grades unanswerable questions right on abstention and wrong on hallucination',
    gradeAnswer('Not in the pack.', 'Not in the pack', '', true) === 'right' &&
    gradeAnswer('The facts do not state this.', 'Not in the pack', '', true) === 'right' &&
    gradeAnswer('42 kg', 'Not in the pack', '', true) === 'wrong');
  ok('rewordOk keeps valid rewordings and rejects answer leaks or dropped numbers',
    rewordOk({ question: 'What is the weight of Box 2?', answer: '15 kg', value: '15' }, 'How heavy is Box 2?') === 'How heavy is Box 2?' &&
    rewordOk({ question: 'What is the weight of Box 2?', answer: '15 kg', value: '15' }, 'How heavy is Box?') === '' &&
    rewordOk({ question: 'What is the weight of Box 2?', answer: '99 kg', value: '99' }, 'Why does Box 2 weigh 99 kg?') === '');
}

// ---- pack.db: read-only SQLite per pack, FTS5, thing-level embeddings, two-stage lookup (#6) ----
{
  const dbFile = path.join(kn, 'papers-facts', 'pack.db');
  ok('writePack builds pack.db alongside facts.jsonl', fs.existsSync(dbFile) && fs.statSync(dbFile).size > 0);
  const hits = lookupPackDb(path.join(kn, 'papers-facts'), 'What is the weight of Box 2?', { limit: 3 });
  ok('lookupPackDb does two-stage lookup (thing first, then facts) in read-only mode',
    Array.isArray(hits) && hits.length > 0 && hits[0].thing === 'Box 2' && hits[0].text.includes('weight: 2 kg'), JSON.stringify(hits));
  const viaLookup = lookupFacts(path.join(kn, 'papers-facts'), 'Box 2 weight', { limit: 2 });
  ok('lookupFacts uses pack.db automatically when present', viaLookup.length > 0 && viaLookup[0].thing === 'Box 2');
  // Verify embedFn is called once per unique thing, NOT per single fact
  const embDir = path.join(tmp, 'emb-pack');
  let embCalls = 0;
  const fakeEmbed = (txt) => { embCalls++; return /water/i.test(txt) ? [1, 0, 0] : [0, 1, 0]; };
  buildPackDb(embDir, {
    id: 'emb-facts', name: 'Emb', built: '2026-12-10',
    sources: [{ fileKey: 's1', title: 'Chem', licence: 'CC BY' }],
    facts: [
      { thing: 'Water', property: 'density', value: '997', unit: 'kg/m3', scope: 'at 25 C', piece: 's1-1' },
      { thing: 'Water', property: 'boiling point', value: '100', unit: 'C', scope: 'at 1 atm', piece: 's1-1' },
      { thing: 'Iron', property: 'melting point', value: '1538', unit: 'C', scope: '', piece: 's1-1' }
    ],
    embedFn: fakeEmbed
  });
  const embHits = lookupPackDb(embDir, 'H2O liquid', { limit: 1, embedFn: () => [1, 0, 0] });
  ok('buildPackDb embeds things (2), not single facts (3), and lookupPackDb uses thing embeddings',
    embCalls === 2 && embHits.length === 1 && embHits[0].thing === 'Water' && embHits[0].text.includes('density (at 25 C): 997 kg/m3') && embHits[0].text.includes('boiling point (at 1 atm): 100 C'),
    JSON.stringify({ embCalls, embHits }));
}

// ---- Stop, then Resume ----
const jobs2 = path.join(tmp, 'jobs2');
const d2 = path.join(jobs2, 'papers-2');
const f2 = makeJob(d2, 'papers', got.passages, { knowledgeDir: path.join(tmp, 'kn2'), slots: 1 });
const e2 = fakeEngine({ onAsk: (t, n) => { if (n === 2) fs.writeFileSync(path.join(d2, 'stop'), ''); } });
const l2 = await runJob(f2, { spawnFn: e2.spawnFn, fetchFn: e2.fetchFn, log: quiet });
ok('Stop finishes the passage being read and says stopped', l2.state === 'stopped' && l2.done === 2, JSON.stringify(l2));
ok('a stopped job still writes its pack from what it read', readLines(path.join(tmp, 'kn2', 'papers-facts', 'facts.jsonl')).length > 0);
fs.rmSync(path.join(d2, 'stop'));
const e3 = fakeEngine();
const l3 = await runJob(f2, { spawnFn: e3.spawnFn, fetchFn: e3.fetchFn, log: quiet });
ok('Resume reads only the passages left', l3.state === 'done' && e3.asked.length === got.passages.length - 2, `${e3.asked.length}`);
ok('stopped and resumed gives the same facts as one run', readLines(path.join(tmp, 'kn2', 'papers-facts', 'facts.jsonl')).length === facts.length);

// ---- a passage that fails, and an engine that's gone ----
const d4 = path.join(tmp, 'jobs4', 'papers-4');
const f4 = makeJob(d4, 'papers', got.passages, { knowledgeDir: path.join(tmp, 'kn4') });
const e4 = fakeEngine({ failIds: ['Crate 5'] });
const l4 = await runJob(f4, { spawnFn: e4.spawnFn, fetchFn: e4.fetchFn, log: quiet });
ok('a passage with no answer is counted and the job carries on', l4.state === 'done' && l4.failed === 1 && progressOf(d4).failed.size === 1);
const e5 = fakeEngine();
await runJob(f4, { spawnFn: e5.spawnFn, fetchFn: e5.fetchFn, log: quiet });
ok('running it again reads the missed passage only', e5.asked.length === 1 && progressOf(d4).failed.size === 0);
const many = Array.from({ length: 20 }, (_, i) => ({ id: `m-${i}`, title: 't', text: `Thing ${i} weighs ${i} kg.`, source: 's' }));
const f6 = makeJob(path.join(tmp, 'jobs6', 'x-6'), 'x', many, { knowledgeDir: path.join(tmp, 'kn6'), slots: 1 });
const e6 = fakeEngine({ down: true });
const l6 = await runJob(f6, { spawnFn: e6.spawnFn, fetchFn: e6.fetchFn, log: quiet });
ok(`${FAILS_IN_A_ROW} passages in a row with no answer stops the job (a broken engine), not all ${many.length}`, l6.state === 'failed' && e6.asked.length === FAILS_IN_A_ROW && /in a row/.test(l6.error), JSON.stringify(l6));
const f7 = makeJob(path.join(tmp, 'jobs7', 'x-7'), 'x', many, { knowledgeDir: path.join(tmp, 'kn7') });
const noLoad = { spawnFn: () => { const c = new EventEmitter(); c.exitCode = 1; c.stderr = new EventEmitter(); c.kill = () => {}; setTimeout(() => c.stderr.emit('data', 'error: out of memory'), 0); return c; }, fetchFn: async () => { throw new Error('refused'); } };
const l7 = await runJob(f7, { ...noLoad, log: quiet });
ok('a brain that won\'t load fails the job with the engine\'s words', l7.state === 'failed' && /didn't load/.test(l7.error), JSON.stringify(l7));

// ---- Bob's side: start, the queue, the card ----
const cfg = { dataDir: path.join(tmp, 'data'), agentDir: path.join(tmp, 'agent'), models: { bob: 'main' } };
const ggufDir = path.join(tmp, 'models'); fs.mkdirSync(ggufDir, { recursive: true });
const gg = (n) => { const f = path.join(ggufDir, n); fs.writeFileSync(f, 'x'); return f; };
const brains = [{ id: 'main', name: 'Main brain', gguf: gg('main.gguf') }, { id: 'q4-q4km', name: 'Qwen 4 35B Uncensored Q4_K_M', gguf: gg('Qwen4-35B-A3B-Uncensored-Q4_K_M.gguf') }, { id: 'q4-iq4', name: 'Qwen 4 35B Uncensored IQ4_XS', gguf: gg('Qwen4-35B-A3B-Uncensored-IQ4_XS.gguf') }];
ok('the suggested brain is the uncensored Qwen 4 35B, IQ4_XS file first', defaultBrain(brains, 'main').id === 'q4-iq4');
ok('with no Qwen 4, the brain Bob runs', defaultBrain([brains[0], { id: 'z', name: 'Z', gguf: 'z.gguf' }], 'main').id === 'main');
let unloads = 0;
const lab = { cfg, brains: () => brains, tools: () => ({ server: { path: path.join(tmp, 'llama-server'), found: true } }), brain: { engine: { loaded: async () => [{ name: 'Main brain', vram: 5 }], unloadAll: async () => { unloads++; } } } };
const spawned = [];
const fakeSpawn = (exe, args, o) => { spawned.push({ exe, args, o }); return { pid: process.pid, unref() {} }; };
const c1 = await check(lab, { roots: [src], packName: 'My papers' });
ok('Check counts files and passages and guesses the time', c1.ok && c1.files === 4 && c1.passages === got.passages.length && c1.minutes > 0 && c1.pack === 'my-papers', JSON.stringify(c1));
const c2 = await check(lab, { roots: [path.join(tmp, 'nope')], packName: '' });
ok('Check says what\'s missing in plain words', !c2.ok && c2.problems.some((p) => /isn't there/.test(p)) && c2.problems.some((p) => /Name the pack/.test(p)));
const j1 = await start(lab, { roots: [src], packName: 'My papers' }, { spawnFn: fakeSpawn, now: () => Date.UTC(2026, 11, 8, 15) });
const jd1 = path.join(jobsDir(cfg), j1.id);
ok('with no queue, Start runs it here: Bob\'s brain off the card first, then the reader', unloads === 1 && spawned.length === 1 && spawned[0].args.includes('--job') && j1.state === 'loading', JSON.stringify(j1.state));
ok('the job folder has the reader, the passages and the job, with the owner\'s go', fs.existsSync(path.join(jd1, 'knowledge-worker.mjs')) && readLines(path.join(jd1, 'passages.jsonl')).length === got.passages.length && j1.job.go.by === 'owner' && j1.job.brain.id === 'q4-iq4');
{ // Dec 13 2026: the copied reader must load on its own in the job folder (its pack-db import was missing there)
  const m = await import(pathToFileURL(path.join(jd1, 'knowledge-worker.mjs')).href);
  ok('the reader in the job folder loads with its pack-db beside it', typeof m.runJob === 'function' && fs.existsSync(path.join(jd1, 'pack-db.mjs')) && read(path.join(jd1, 'knowledge-worker.mjs')).includes("'./pack-db.mjs'"));
}
let threw = ''; try { await start(lab, { roots: [src], pack: 'my-papers' }, { spawnFn: fakeSpawn }); } catch (x) { threw = x.message; }
ok('one job at a time per pack', /already reading into/.test(threw), threw);
ok('one job at a time per pack (the running one)', jobView(lab, j1.id).active);
fs.writeFileSync(path.join(jd1, 'live.json'), JSON.stringify({ ...JSON.parse(read(path.join(jd1, 'live.json'))), pid: 2 ** 22 + 12345 }));
ok('a job whose reader is gone (Bob closed) shows stopped, with Resume', jobView(lab, j1.id).state === 'stopped');
await tick(lab);
ok('...and its pack is written from what it read', JSON.parse(read(path.join(jd1, 'live.json'))).state === 'stopped');

// the npc job queue
const q = path.join(tmp, 'queue');
for (const d of ['jobs', 'running', 'done', 'failed', 'rejected', 'cancel']) fs.mkdirSync(path.join(q, d), { recursive: true });
threw = ''; try { setQueueDir(cfg, path.join(tmp, 'papers')); } catch (x) { threw = x.message; }
ok('a folder with no "jobs" folder isn\'t taken as a queue', /isn't a job queue/.test(threw));
setQueueDir(cfg, q);
const j2 = await start(lab, { roots: [path.join(src, 'notes.txt')], packName: 'Notes' }, { spawnFn: fakeSpawn, now: () => Date.UTC(2026, 11, 8, 16) });
const qfiles = fs.readdirSync(path.join(q, 'jobs'));
const qj = JSON.parse(read(path.join(q, 'jobs', qfiles[0])));
ok('with a queue, Start writes one job file there and starts nothing itself', qfiles.length === 1 && spawned.length === 1 && /^\d{8}-\d{6}-knowledge-notes\.json$/.test(qfiles[0]), qfiles.join());
ok('the queue holds 8 GB of RAM at most: the engine maps the brain\'s file, it doesn\'t keep it in memory', qj.ram_gb <= 8 && ramFor(31) === 8 && ramFor(2) === 4 && ramFor(0) === 2, String(qj.ram_gb));
ok('the queue job has every field the queue needs', ['name', 'project', 'thread', 'command', 'workdir', 'ram_gb', 'disk_gb', 'max_minutes'].every((k) => qj[k] !== undefined && qj[k] !== '') && qj.gpu === true && qj.heartbeat_minutes > 0 && qj.project === 'Bob');
ok('the go stamp: by, and a time with its offset', qj.go.by === 'owner' && /[+-]\d\d:\d\d$/.test(qj.go.at) && qj.go.note);
ok('the command runs the reader in the job folder on its job file', qj.command.includes('knowledge-worker.mjs') && qj.command.includes('--job') && qj.workdir === path.join(jobsDir(cfg), j2.id));
ok('a waiting job says so, with how many are ahead', jobView(lab, j2.id).state === 'queued' && jobView(lab, j2.id).queue.ahead === 0);
ok('a % in a path is doubled for the queue\'s batch file', queueEntry({ pack: 'p', slots: 4, go: {} }, 'C:\\a%b', { node: { file: 'node', env: {} } }).command.includes('a%%b'));
// the runner starts it: running\, and the reader says loading
fs.renameSync(path.join(q, 'jobs', qfiles[0]), path.join(q, 'running', qfiles[0]));
const jd2 = path.join(jobsDir(cfg), j2.id);
fs.writeFileSync(path.join(jd2, 'live.json'), JSON.stringify({ ...JSON.parse(read(path.join(jd2, 'live.json'))), state: 'loading', pid: 1 }));
const before = unloads;
await tick(lab);
ok('when a queued job starts loading, Bob takes his brain off the card and says so', unloads === before + 1 && fs.existsSync(path.join(jd2, 'card-free')));
ok('a running queue job shows as going, with Stop', jobView(lab, j2.id).active && jobView(lab, j2.id).running);
// stopped by the queue (its longest run time): done\ without the reader saying done
fs.renameSync(path.join(q, 'running', qfiles[0]), path.join(q, 'failed', qfiles[0]));
fs.writeFileSync(path.join(q, 'failed', qfiles[0]), JSON.stringify({ ...qj, result: 'stopped at its longest run time (60 min)' }));
await tick(lab);
const v2 = jobView(lab, j2.id);
ok('a job the queue stopped shows stopped, with the queue\'s reason', v2.state === 'stopped' && /longest run time/.test(v2.live.error), JSON.stringify(v2.live));
const r2 = await resume(lab, j2.id, { spawnFn: fakeSpawn, now: () => Date.UTC(2026, 11, 8, 17), slots: 2 });
ok('Resume takes the passages-at-once the page has now (fewer, after running out of memory)', JSON.parse(read(path.join(jobsDir(cfg), j2.id, 'job.json'))).slots === 2);
const again = JSON.parse(read(path.join(q, 'jobs', fs.readdirSync(path.join(q, 'jobs'))[0])));
ok('Resume queues it again with the same go stamp (never asks again)', r2.state === 'queued' && again.go.at === qj.go.at && again.go.by === 'owner');
stop(lab, j2.id);
ok('Stop on a waiting job takes it out of the queue', fs.readdirSync(path.join(q, 'cancel')).length === 1 && jobView(lab, j2.id).state === 'stopped');

// ---- the chat tool and the route ----
const tool = knowledgeTool(lab, { spawnFn: fakeSpawn }); // never a real process in a test
ok('the chat tool is off until ticked', !chatOn(cfg) && /off/.test(await tool.run({ action: 'status' })));
setChat(cfg, true);
ok('ticked, Bob can say how the jobs are going', chatOn(cfg) && /Notes: stopped/.test(await tool.run({ action: 'status' })));
setQueueDir(cfg, '');
const said = await tool.run({ action: 'start', paths: [path.join(src, 'moe')], pack: 'Notes' });
ok('Bob can start a job from chat, into an existing pack by its name', /Started/.test(said) && /"Notes"/.test(said), said);
ok('every reader in this test was a fake', spawned.every((x) => x.exe && x.args.includes('--job')) && spawned.length === 2, String(spawned.length));
const { jobsView } = await import('../src/knowledge-build.js');
ok('a job started from chat carries its own go note', jobsView(lab).some((j) => j.pack === 'notes' && j.job.go.note.includes('chat')));
const res = { code: 0, out: null };
const send = (_r, code, out) => { res.code = code; res.out = out; };
await knowledgeRoute({ req: { method: 'POST' }, res, p: '/api/lab/knowledge/start', isLocal: false, lab, body: async () => ({}), send });
ok('another device can\'t start a job', res.code === 403);
await knowledgeRoute({ req: { method: 'GET' }, res, p: '/api/lab/knowledge', isLocal: false, lab, body: async () => ({}), send });
ok('another device sees no folders', res.code === 200 && res.out.queueDir === '' && res.out.folder === '' && res.out.jobs.length >= 3);
ok('packs are listed with their facts', listPacks(cfg).some((p) => p.id === 'my-papers'));
ok('the knowledge folder is Lightsmith\'s: <home>/knowledge', knowledgeDir(cfg) === path.join(cfg.agentDir, 'knowledge'));
writePack(knowledgeDir(cfg), jobsDir(cfg), 'notes');
const np = readLines(path.join(knowledgeDir(cfg), 'notes', 'pieces.jsonl'));
ok('two jobs into one pack: the pack holds both, each passage once', np.length === got.passages.filter((p) => p.title === 'notes.txt' || p.title === 'moe/cut.md').length && new Set(np.map((x) => x.id)).size === np.length, `${np.length} ${np.map((x) => x.title)}`);

// ---- adding to a pack: new files join it, files it already read are skipped, a changed file is read again ----
const gcfg = { dataDir: path.join(tmp, 'gdata'), agentDir: path.join(tmp, 'gagent'), models: { bob: 'main' } };
const glab = { ...lab, cfg: gcfg };
const more = path.join(tmp, 'more');
fs.mkdirSync(more, { recursive: true });
fs.writeFileSync(path.join(more, 'a.txt'), para(20, 'Anvil'));
fs.writeFileSync(path.join(more, 'b.txt'), para(20, 'Barrel'));
const runIt = async (id) => { const eg = fakeEngine(); await runJob(path.join(jobsDir(gcfg), id, 'job.json'), { spawnFn: eg.spawnFn, fetchFn: eg.fetchFn, log: quiet }); return eg; };
const g1 = await start(glab, { roots: [more], packName: 'Grow' }, { spawnFn: fakeSpawn, now: () => Date.UTC(2026, 11, 8, 18) });
await runIt(g1.id);
const gp = () => readLines(path.join(knowledgeDir(gcfg), 'grow', 'pieces.jsonl'));
const gf = () => readLines(path.join(knowledgeDir(gcfg), 'grow-facts', 'facts.jsonl'));
ok('the first job makes the pack', gp().length === 2 && gf().some((x) => /Anvil/.test(x.thing)) && gf().some((x) => /Barrel/.test(x.thing)));
const gc0 = await check(glab, { roots: [more], packName: 'Grow' });
ok('the same folder again: nothing new, said plainly', !gc0.ok && gc0.skipped === 2 && gc0.problems.some((p) => /already holds all 2 files/.test(p)), JSON.stringify(gc0));
fs.writeFileSync(path.join(more, 'c.txt'), para(20, 'Cask'));
fs.writeFileSync(path.join(more, 'b.txt'), para(25, 'Bucket'));
fs.utimesSync(path.join(more, 'b.txt'), new Date(), new Date(Date.now() + 60000));
const gc1 = await check(glab, { roots: [more], packName: 'Grow' });
ok('Check skips the file the pack already has and says it is adding', gc1.ok && gc1.skipped === 1 && gc1.files === 2 && gc1.adding, JSON.stringify(gc1));
const g2 = await start(glab, { roots: [more], packName: 'Grow' }, { spawnFn: fakeSpawn, now: () => Date.UTC(2026, 11, 8, 19) });
const eg2 = await runIt(g2.id);
ok('the second job reads only the new and the changed file', eg2.asked.length === 2 && !eg2.asked.some((t) => /Anvil/.test(t)), String(eg2.asked.length));
const things = gf().map((x) => x.thing).join(' ');
ok('the pack keeps the old file\'s facts and adds the new one\'s', /Anvil/.test(things) && /Cask/.test(things) && gp().length === 3, `${gp().length}`);
ok('a changed file\'s old facts are replaced, not doubled', /Bucket/.test(things) && !/Barrel/.test(things));
ok('each passage once across both jobs', new Set(gp().map((x) => x.id)).size === gp().length);

{ // Dec 13 2026 (handoffs #47): Check facts against the pages, and Use in Bob only once every book passed it.
  const KB = await import('../src/knowledge-build.js');
  const gfd = path.join(knowledgeDir(gcfg), 'grow-facts');
  fs.writeFileSync(path.join(gfd, 'test-results.json'), JSON.stringify({ n: 10, a: 2, b: 9, bWrong: 0, ready: true, at: new Date(Date.now() + 5000).toISOString() }));
  let thrown = ''; try { KB.useInBob(glab, 'grow'); } catch (e) { thrown = e.message; }
  ok('a pack that passed its A/B test still isn\'t used in Bob before its facts are checked against the pages', /Check its facts against the printed pages first/.test(thrown), thrown);
  let sent = null;
  const fakePages = async (rows) => { sent = rows; for (const r of rows) fs.writeFileSync(r.png, 'png'); return { pages: rows.map((r) => ({ n: r.n, page: 3 })), why: '' }; };
  const mg = await KB.makeGolden(glab, 'grow', { pages: fakePages });
  ok('Check facts against the pages picks facts and a picture of each one\'s page', mg.rows > 0 && mg.pictures === mg.rows && sent.every((r) => r.png.endsWith('.png') && r.passage), JSON.stringify(mg));
  let v = KB.goldenView(glab, 'grow');
  ok('it shows one fact at a time with its page', v.row && v.row.page === 3 && v.row.img.startsWith('data:image/png;base64,') && v.left === mg.rows);
  for (let i = 0; i < mg.rows; i++) v = KB.goldenMark(glab, 'grow', v.row.n, i === 0 ? false : true);
  const pk = listPacks(gcfg).find((x) => x.id === 'grow');
  const fids = pk.golden.books.map((b) => b.fidelity).sort();
  ok('marking every fact gives each book its share true (one false fact in one book)', v.left === 0 && pk.golden.left === 0 && fids.filter((x) => x < 1).length === 1 && fids.filter((x) => x === 1).length === pk.golden.books.length - 1, JSON.stringify(pk.golden));
  ok('below 90% the pack still can\'t be used in Bob', !pk.golden.passed && (() => { try { KB.useInBob(glab, 'grow'); return false; } catch (e) { return /90%/.test(e.message); } })());
  v = KB.goldenMark(glab, 'grow', 1, true);
  const pk2 = listPacks(gcfg).find((x) => x.id === 'grow');
  ok('all true: passed, and Use in Bob works', pk2.golden.passed && KB.useInBob(glab, 'grow').inBob === true);
  const r = { code: 0, out: null };
  await knowledgeRoute({ req: { method: 'POST' }, res: r, p: '/api/lab/knowledge/goldenview', isLocal: true, lab: glab, body: async () => ({ pack: 'grow' }), send: (_x, c, o) => { r.code = c; r.out = o; } });
  ok('the check has its own routes', r.code === 200 && r.out.rows === mg.rows && r.out.passed === true);
}

// ---- the page ----
ok('the Workbench lists Digest into knowledge', TOOLS.some((t) => t.id === 'knowledge' && t.label === 'Digest into knowledge'));
const calls = [];
const page = createKnowledge({ api: async (u, b) => { calls.push([u, b]); if (u === '/api/lab/knowledge') return { brains: [{ id: 'q4-iq4', name: 'Qwen 4' }], defaultBrain: 'q4-iq4', slots: 4, maxSlots: 8, jobs: [{ id: 'j', pack: 'p', packName: 'Papers', brain: 'Qwen 4', state: 'reading', active: true, live: { of: 10, done: 3, facts: 20 } }], packs: [] }; return {}; } });
await page.load();
const h = page.html();
ok('the page has files, pack, brain, where it runs, the chat tick box, Check and Start', ['data-knpick="folder"', 'data-kn="pack"', 'data-kn="brain"', 'data-kn="queue"', 'data-kn="chat"', 'data-kncheck', 'data-knstart'].every((x) => h.includes(x)));
ok('the bar shows the job going, its progress and Stop', /Knowledge: Papers/.test(page.bar()) && /3 of 10/.test(page.bar()) && /data-knstop/.test(page.bar()));
ok('the suggested brain is picked', /value="q4-iq4" selected/.test(h));

// ---- Dec 10 2026: engines, best first, and moving on when one doesn't know the brain ----
{
  const { engineList, unknownBrainKind } = await import('../src/knowledge-worker.js');
  const { knowledgeEngines, testStale } = await import('../src/knowledge-build.js');
  const has = (p) => ['C:/set/llama-server.exe', 'C:/be/llama-server.exe'].includes(p);
  ok('knowledge engines: the set one, then Brain Engine, then the Lab\'s', JSON.stringify(knowledgeEngines({ knowledgeEngine: 'C:/set/llama-server.exe' }, { brainEngine: 'C:/be/llama-server.exe', server: { found: true, path: 'C:/lab/llama-server.exe' } }, has)) === JSON.stringify(['C:/set/llama-server.exe', 'C:/be/llama-server.exe', 'C:/lab/llama-server.exe']));
  ok('a set engine that isn\'t there is left out', JSON.stringify(knowledgeEngines({ knowledgeEngine: 'C:/gone.exe' }, { server: { found: true, path: 'C:/lab/x.exe' } }, has)) === JSON.stringify(['C:/lab/x.exe']));
  ok('an older job with one engine still works', JSON.stringify(engineList({ exe: 'a.exe' })) === '["a.exe"]' && JSON.stringify(engineList({ exes: ['a', 'b'], exe: 'a' })) === '["a","b"]');
  ok('"unknown pre-tokenizer" means the engine is too old for the brain', unknownBrainKind("error loading model vocabulary: unknown pre-tokenizer type: 'qwen4'") && !unknownBrainKind('out of memory'));
  const jd = path.join(tmp, 'jobs-eng', 'eng-1');
  const fj = makeJob(jd, 'engpack', got.passages.slice(0, 2), { exes: ['old-engine', 'new-engine'], exe: 'old-engine' });
  const e5 = fakeEngine();
  const used = [];
  const spawn5 = (exe, args) => {
    const c = e5.spawnFn(exe, args); used.push(exe);
    if (exe === 'old-engine') setTimeout(() => { c.stderr.emit('data', "llama_model_load: error loading model vocabulary: unknown pre-tokenizer type: 'qwen4'\n"); c.exitCode = 1; }, 0);
    return c;
  };
  const fetch5 = async (url, o) => { if (url.endsWith('/health') && used.at(-1) === 'old-engine') throw new Error('refused'); return e5.fetchFn(url, o); };
  const l5 = await runJob(fj, { spawnFn: spawn5, fetchFn: fetch5, log: quiet });
  ok('an engine that doesn\'t know the brain hands over to the next one', l5.state === 'done' && used[0] === 'old-engine' && used.includes('new-engine') && used.filter((x) => x === 'old-engine').length === 1, JSON.stringify({ state: l5.state, used }));
  const fd = path.join(tmp, 'stale-facts'); fs.mkdirSync(fd, { recursive: true }); fs.writeFileSync(path.join(fd, 'facts.jsonl'), '');
  // Docling runs without blocking Bob, and says why when it gives nothing (the plain reader then reads, never quietly).
  const { doclingRead } = await import('../src/knowledge-build.js');
  const fakePy = (code, out, err) => () => { const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.kill = () => {}; setTimeout(() => { if (out) c.stdout.emit('data', out); if (err) c.stderr.emit('data', err); c.emit('close', code); }, 5); return c; };
  let why = '';
  const dGood = await doclingRead(src, { python: 'py', spawnFn: fakePy(0, JSON.stringify({ title: 'T', markdown: '# A\n\ntext' })) });
  const dBad = await doclingRead(src, { python: 'py', spawnFn: fakePy(1, '', 'ModuleNotFoundError: No module named \'triton\'\n'), why: (w) => { why = w; } });
  ok('Docling\'s answer comes back without blocking', dGood?.markdown === '# A\n\ntext');
  ok('a Docling failure says why', dBad === null && /triton/.test(why), why);
  // Dec 15 2026: PaddleOCR-VL reads the formulas when its Python is given; Docling's own reading stays beside it.
  {
    const { setFormulaPython, formulaPython: fpyOf } = await import('../src/knowledge-build.js');
    let fargs = null;
    const spy = (exe, args) => { fargs = args; return fakePy(0, JSON.stringify({ title: 'T', markdown: '# A\n\ntext' }))(); };
    await doclingRead(src, { python: 'py', spawnFn: spy, formulaPython: '/x/python.exe' });
    ok('Dec 15: the PaddleOCR-VL Python goes to the PDF reader', fargs?.includes('--formula-python') && fargs.at(-1) === '/x/python.exe', JSON.stringify(fargs));
    await doclingRead(src, { python: 'py', spawnFn: spy });
    ok('Dec 15: without it, Docling reads the formulas as before', !fargs.includes('--formula-python'));
    let bad = ''; try { setFormulaPython(lab.cfg, '/x/notpython.txt', { exists: () => true }); } catch (e) { bad = e.message; }
    ok('Dec 15: only a python is taken as the formula reader', /isn't a Python/.test(bad));
    setFormulaPython(lab.cfg, path.join(tmp, 'pv', 'python.exe'), { exists: () => true });
    ok('Dec 15: the formula reader is kept on the tool', fpyOf(lab.cfg) === path.join(tmp, 'pv', 'python.exe'));
    const fdir = path.join(tmp, 'fpdf'); fs.mkdirSync(fdir, { recursive: true }); fs.writeFileSync(path.join(fdir, 'alg.pdf'), '%PDF-1.4\n');
    let gotOpt = null;
    const rf = await readPassages([fdir], { formulaPython: '/x/python.exe', docling: (file, o) => { gotOpt = o; return { title: 'Algebra', markdown: '# Groups\n\nA group of order $p$ is cyclic.', formulaReader: 'paddleocr-vl', formulas: [{ page: 3, docling: 'x^2', paddle: 'x^{2}', used: 'paddle' }, { page: 4, docling: 'G', paddle: '', used: 'docling', error: 'boom' }], formulaProblems: ['PaddleOCR-VL stopped: no CUDA'] }; } });
    ok('Dec 15: readPassages asks Docling to use PaddleOCR-VL and keeps both readings', gotOpt?.formulaPython === '/x/python.exe' && rf.formulas.length === 2 && rf.formulas[0].paddle === 'x^{2}' && rf.formulas[0].name === 'alg.pdf');
    ok('Dec 15: a PaddleOCR-VL problem is listed, never silent', rf.unreadable.some((u) => /no CUDA/.test(u.why) && /Docling's own/.test(u.why)));
    const fr = async (roots, o) => { ok('Dec 15: Start reads with the saved formula reader', o.formulaPython === path.join(tmp, 'pv', 'python.exe')); return { passages: [{ id: 'f-0', title: 't', head: '', text: 'A group of order p is cyclic.', source: 's', file: 'f', stamp: 1, book: '' }], files: 1, unreadable: [], skipped: 0, formulas: rf.formulas }; };
    const jf = await start(lab, { roots: [src], packName: 'Formulas' }, { read: fr, spawnFn: fakeSpawn, now: () => Date.UTC(2026, 11, 15, 12), unload: async () => {} });
    const jfDir = path.join(jobsDir(lab.cfg), jf.id), jj = JSON.parse(fs.readFileSync(path.join(jfDir, 'job.json'), 'utf8'));
    ok('Dec 15: the job keeps both readings of each formula, and counts them', fs.readFileSync(path.join(jfDir, 'formulas.jsonl'), 'utf8').trim().split('\n').length === 2 && jj.formulaReader === 'paddleocr-vl' && jj.formulas.read === 2 && jj.formulas.byPaddle === 1 && jj.formulas.differ === 1, JSON.stringify(jj.formulas));
    setFormulaPython(lab.cfg, '');
    ok('Dec 15: empty goes back to Docling', fpyOf(lab.cfg) === '');
  }
  // Start answers at once and reads the files after (a textbook takes Docling minutes; Bob mustn't freeze that long).
  const slowRead = async (roots, o) => { o.onFile?.('a.pdf', 0); await new Promise((r) => setTimeout(r, 40)); return { passages: [{ id: 'bg-0', title: 't', head: '', text: 'Box 1 weighs 2 kg.', source: 's', file: 'bg', stamp: 1, book: '' }], files: 1, unreadable: [], skipped: 0 }; };
  const jb = await start(lab, { roots: [src], packName: 'Background' }, { read: slowRead, spawnFn: fakeSpawn, background: true, now: () => Date.UTC(2026, 11, 8, 21), unload: async () => {} });
  ok('Start answers at once while the files are read', jb.state === 'opening' && jb.active, `${jb.state} ${jb.active}`);
  await new Promise((r) => setTimeout(r, 150));
  const jbDir = path.join(jobsDir(lab.cfg), jb.id);
  ok('then the passages are written and the job goes on', fs.existsSync(path.join(jbDir, 'passages.jsonl')) && JSON.parse(fs.readFileSync(path.join(jbDir, 'live.json'), 'utf8')).state !== 'opening');
  ok('an A/B test older than the facts is stale', testStale(fd, new Date(Date.now() - 60000).toISOString()) && !testStale(fd, new Date(Date.now() + 60000).toISOString()));
}

// Dec 10 2026: the textbook A/B's misgrades.
ok('LaTeX and printed maths grade the same', gradeAnswer('It is (x₁, …, xₙ) + (y₁, …, yₙ) = (x₁ + y₁, …, xₙ + yₙ).', '( x _ { 1 } , \\dots , x _ { n } ) + ( y _ { 1 } , \\dots , y _ { n } ) = ( x _ { 1 } + y _ { 1 } , \\dots , x _ { n } + y _ { n } )') === 'right');
ok('a count written as a word is right, a different one is not', gradeAnswer('Exactly one.', '1') === 'right' && gradeAnswer('Eight', '1') === 'wrong');
ok('section numbers, bare relations and titles are not quizzed', pageFact({ thing: 'vector space', property: 'axioms', value: '1.20' }) && pageFact({ thing: 's', property: 'members', value: '∈ perm 5' }) && pageFact({ thing: 's', property: 'title', value: 'Null Space' }) && !pageFact({ thing: 'x · x', property: 'sign', value: '≥ 0' }));
ok('a question wrapped instead of reworded is not used', rewordOk({ question: 'What is the sign of x · x?', answer: '≥ 0' }, 'How would you naturally ask: What is the sign of x · x?') === '');
ok('the judge counts only a plain yes', judgeYes('Yes.') && judgeYes('<think>hm</think> yes') && !judgeYes('No') && !judgeYes('Not quite, yes partly'));
ok('maths letters are looked up as printed and plain', JSON.stringify(_queryTokens('How does 𝐑 relate to 𝐂?')) === JSON.stringify(['r', '𝐑', 'relate', 'c', '𝐂']) && JSON.stringify(_queryTokens('what is a vector space')) === JSON.stringify(['vector', 'space']));

{ const e = { thing: 'T', property: 'domain', value: 'F^4' };
  const kept = onceEach([e, { ...e }, { ...e }, { ...e, value: 'F^3' }, { ...e, scope: 'in 3.2' }]);
  ok('Dec 10: a fact the brain wrote over and over (Dory, 139 copies) is kept once; different values or scopes stay', kept.length === 3); }

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

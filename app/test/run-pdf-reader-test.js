// Dec 23 2026 (handoffs #118): the maths reader (src/pdf-reader.js + src/pdf-reader.wasm, Lightsmith's reader built
// into Bob, sources in pdf-reader/). The .wasm matches its sources; a PDF's powers come out whole; Digest into
// knowledge reads PDFs with it first and never splits one of its pieces; a source file beside a PDF wins; facts that
// change a formula or rest on an unreadable equation are dropped. Made-up PDFs only; nothing on the computer is read.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readBook, factNotIn, readerReady, unreadableCount, UNREADABLE_EQUATION } from '../src/pdf-reader.js';
import { readPassages, mathsStructure, mathsPassages, copyWorker, hasMaths } from '../src/knowledge-build.js';
import { quoteCheck } from '../src/knowledge-worker.js';
import { sourceHash } from '../pdf-reader/source-hash.mjs';

let pass = 0, fail = 0;
const ok = (name, cond, more = '') => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${more ? ` ${more}` : ''}`); } };
const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-pdf-reader-'));

// A one-page PDF in Helvetica: lines [size, x, y, text]. A power is a smaller line set a little higher.
function makePdf(lines) {
  const esc = (t) => t.replace(/[\\()]/g, (c) => '\\' + c);
  const content = lines.map(([s, x, y, t]) => `BT /F1 ${s} Tf ${x} ${y} Td (${esc(t)}) Tj ET`).join('\n');
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>', `<< /Length ${content.length} >>\nstream\n${content}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];
  let out = '%PDF-1.4\n';
  const at = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((a) => String(a).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
const triangle = makePdf([[18, 72, 720, 'Chapter 1 Right triangles'], [11, 72, 690, 'For a right triangle with legs a and b and hypotenuse c, the theorem of Pythagoras says'], [11, 200, 665, 'a'], [8, 206, 670, '2'], [11, 214, 665, '+ b'], [8, 232, 670, '2'], [11, 240, 665, '= c'], [8, 258, 670, '2'], [11, 72, 640, 'This holds in every right triangle. It was known long before Pythagoras.']]);

// ---- the .wasm is the build of these sources ----
{
  const stamp = fs.readFileSync(path.join(here, '..', 'pdf-reader', 'BUILT-FROM.txt'), 'utf8').trim();
  ok('pdf-reader.wasm was built from the Rust sources beside it (else run node pdf-reader/build.mjs)', stamp === sourceHash(path.join(here, '..', 'pdf-reader')));
  ok('the reader loads', readerReady());
}

// ---- reading ----
{
  const r = readBook(triangle, 'pdf');
  ok('a PDF reads into pieces under their heading', r.ok && r.pieces.length === 1 && r.pieces[0][0] === 'Chapter 1 Right triangles', JSON.stringify(r).slice(0, 300));
  ok('powers come out whole where the page raises them', r.ok && r.pieces[0][1].includes('a^2 + b^2 = c^2'));
  const bad = readBook(Buffer.from('not a pdf at all'), 'pdf');
  ok('a file that is no PDF is an error with a reason, not a crash', !bad.ok && /PDF/.test(bad.error));
  ok('the reader still works after a bad file', readBook(triangle, 'pdf').ok);
  const html = readBook(Buffer.from('<h1>Areas</h1><p>A square of side <math><mi>a</mi></math> has area <math><msup><mi>a</mi><mn>2</mn></msup></math>.</p>'), 'html');
  ok('a web page or the publisher\'s XML keeps its MathML as maths', html.ok && /a\^\{?2\}?/.test(html.pieces.map((p) => p[1]).join(' ')), JSON.stringify(html).slice(0, 300));
  const tex = readBook(Buffer.from('# Sums\n\nThe sum is\n\n$$\n\\sum_{n=1}^{N} n = \\frac{N(N+1)}{2}\n$$\n\nfor every N.'), 'tex');
  ok('an equation on lines of its own stays whole in one piece', tex.ok && tex.pieces.some(([, b]) => b.includes('\\sum_{n=1}^{N} n = \\frac{N(N+1)}{2}')));
  ok('unreadable equations are counted', unreadableCount(`x ${UNREADABLE_EQUATION} y ${UNREADABLE_EQUATION}`) === 2);
}

// ---- pieces become Bob's passages whole ----
{
  const st = mathsStructure([['Chapter 2 Groups', 'A group is a set with an operation.'], ['Chapter 2 Groups', 'Every group has one identity.'], ['2.1 Cyclic groups', 'A cyclic group is made by one element.']]);
  ok('a heading where it changes, each piece a paragraph', st.items.map((x) => x.kind).join('') === 'hpphp' && st.items[0].level === 1 && st.items[3].level === 2);
  const mp = mathsPassages({ title: 'Abstract Algebra', pieces: [['Chapter 2 Groups', 'x'.repeat(4000)], ['Chapter 2 Groups', 'y'.repeat(4000)]] });
  ok('a long section is split only between pieces, never inside one', mp.passages.length === 2 && mp.passages.every((p) => /^(?:Chapter 2 Groups\n\n)?(x{4000}|y{4000})$/.test(p.text)) && mp.passages[0].title === 'Abstract Algebra > Chapter 2 Groups', JSON.stringify(mp.passages.map((p) => [p.title, p.text.length])));
}

// ---- Digest into knowledge reads with it ----
{
  const d = path.join(tmp, 'books'); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'triangles.pdf'), triangle);
  const r = await readPassages([d], { docling: () => { throw new Error('Docling should not run when the maths reader read the PDF'); }, layout: () => { throw new Error('nor the plain reader'); } });
  ok('a PDF is read by the maths reader first', r.passages.length === 1 && r.passages[0].text.includes('a^2 + b^2 = c^2') && r.files === 1, JSON.stringify(r).slice(0, 400));
  const pieces = readBook(triangle, 'pdf').pieces;
  ok('every piece is whole in a passage', pieces.every(([, b]) => r.passages.some((p) => p.text.includes(b))));
  let doclingRan = false;
  const fb = await readPassages([d], { maths: () => ({ ok: false, error: 'a test failure' }), docling: () => { doclingRan = true; return { title: 'T', markdown: '# A\n\nSome words.' }; } });
  ok('if the maths reader can\'t read a PDF, Docling does, and a note says why', doclingRan && fb.passages.length === 1 && fb.notes.some((n) => /a test failure/.test(n.why)));
  const pf = path.join(tmp, 'paddle'); fs.mkdirSync(pf); fs.writeFileSync(path.join(pf, 'alg.pdf'), triangle);
  let mathsRan = false;
  await readPassages([pf], { formulaPython: '/x/python.exe', maths: () => { mathsRan = true; return { ok: false }; }, docling: () => ({ title: 'T', markdown: '# A\n\nwords' }) });
  ok('with Formulas read by set, PDFs go to Docling and PaddleOCR-VL as asked', !mathsRan);
  const lost = await readPassages([d], { maths: () => ({ ok: true, title: '', pieces: [['Speed', `Speed is v = ${UNREADABLE_EQUATION} in metres a second.`]] }) });
  ok('a book with unreadable equations gets a note with the count', lost.notes.some((n) => n.lost === 1 && n.why.includes(UNREADABLE_EQUATION)));
  const s = path.join(tmp, 'source'); fs.mkdirSync(s);
  fs.writeFileSync(path.join(s, 'algebra.pdf'), triangle);
  fs.writeFileSync(path.join(s, 'algebra.tex'), '# Squares\n\nThe square of a is $a^2$, always at least 0.');
  const rs = await readPassages([s], { docling: null });
  ok('a source file of the same name beats its PDF', rs.files === 1 && rs.passages.length === 1 && rs.passages[0].text.includes('$a^2$') && rs.notes.some((n) => /algebra\.tex/.test(n.why) && /algebra\.pdf$/.test(n.file)), JSON.stringify(rs).slice(0, 400));
}

{
  const has = (t) => hasMaths('x.md', { read: () => t });
  ok('web pages and Markdown go to the maths reader only when they hold maths', has('<p><math><mi>x</mi></math></p>') && has('The area is $a^2$.') && has('$$\nx\n$$') && !has('It costs $5 and $6.') && !has('Plain notes.'));
  const n = path.join(tmp, 'notes'); fs.mkdirSync(n);
  fs.writeFileSync(path.join(n, 'shopping.md'), '# List\n\nMilk, bread and eggs for $5.');
  const rn = await readPassages([n], { docling: null, maths: () => { throw new Error('plain notes should not need the maths reader'); } });
  ok('plain Markdown notes read as before, titled by their file', rn.passages.length === 1 && rn.passages[0].title === 'shopping.md');
}

// ---- facts are checked against their passage's maths ----
{
  const t = 'By the theorem of Pythagoras, a^2 + b^2 = c^2 for a right triangle. Its speed is v = [equation not readable in this PDF].';
  ok('a fact with the formula as written passes', quoteCheck({ thing: 'Pythagoras theorem', property: 'states', value: 'a^2 + b^2 = c^2' }, t).ok);
  ok('a fact that changes a formula is dropped', !quoteCheck({ thing: 'Pythagoras theorem', property: 'states', value: 'a^2 + b^2 = c^3' }, t).ok);
  ok('a fact that rests on an unreadable equation is dropped', !quoteCheck({ thing: 'speed', property: 'formula', value: 'v = [equation not readable in this PDF]' }, t).ok);
  ok('factNotIn names what is missing', (factNotIn(['x', 'is', 'x^3 = 8', ''], '', 'Here x^2 = 4.') || []).includes('x^3 = 8'));
}

// ---- a job's folder gets the reader too (the worker runs from there) ----
{
  const j = path.join(tmp, 'job'); fs.mkdirSync(j);
  copyWorker(j);
  const w = fs.readFileSync(path.join(j, 'knowledge-worker.mjs'), 'utf8');
  ok('the job folder has the reader and the worker imports it there', fs.existsSync(path.join(j, 'pdf-reader.mjs')) && fs.existsSync(path.join(j, 'pdf-reader.wasm')) && w.includes("from './pdf-reader.mjs'") && !w.includes("from './pdf-reader.js'"));
  const m = await import(pathToFileURL(path.join(j, 'pdf-reader.mjs')).href);
  ok('the copy loads its .wasm from the job folder', m.readBook(triangle, 'pdf').ok);
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

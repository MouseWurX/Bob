// Maths-safe book reader (Dec 23 2026): Lightsmith's PDF reader, built to WebAssembly from app/pdf-reader/ and kept
// beside this file as pdf-reader.wasm, so it runs the same on Windows, Mac, Linux and Android with nothing installed.
//
// What it gives: a book's text cut into pieces under their headings, [[heading, text], ...]. Its rules:
// - an equation it can't read for certain is never guessed: it comes out as "[equation not readable in this PDF]";
// - equations a PDF draws as shapes are read from the shapes, or marked;
// - a piece is never cut inside an equation, a derivation, a table or a block of code.
// On Lightsmith's checks (whole one-line formulas found against the publishers' own files): Prealgebra 2e 98.5%,
// Intermediate Algebra 2e 95.2%, Algebra and Trigonometry 2e 91.3%, Judson's Abstract Algebra 88.1%.
//
// It also reads a book's own source the same way (HTML, XHTML, OpenStax CNXML with its MathML, LaTeX, Markdown,
// reStructuredText), which is better than its PDF when a publisher gives it (src/knowledge-build.js prefers it).
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export const WASM_FILE = fileURLToPath(new URL('./pdf-reader.wasm', import.meta.url));
export const UNREADABLE_EQUATION = '[equation not readable in this PDF]';
const KIND = { pdf: 1, html: 2, htm: 2, xhtml: 2, cnxml: 2, xml: 2, rst: 3 };

let mod = null, live = null;
function instance(file = WASM_FILE) {
  if (!mod) mod = new WebAssembly.Module(fs.readFileSync(file));
  if (!live) live = new WebAssembly.Instance(mod, {}).exports;
  return live;
}
// Hands `bytes` to one of the reader's doors (bob_read, bob_check) and parses its JSON answer. A crash inside throws
// and drops the instance, so the next call starts clean. A book is read in a fresh one, so its memory goes with it.
function call(door, bytes, head = [], fresh = false) {
  const x = fresh ? new WebAssembly.Instance(mod || (instance(), mod), {}).exports : instance();
  try {
    const n = bytes.length, p = x.bob_alloc(n);
    new Uint8Array(x.memory.buffer, p, n).set(bytes);
    const len = x[door](...head, p, n);
    x.bob_free(p, n);
    return JSON.parse(Buffer.from(new Uint8Array(x.memory.buffer, x.bob_out(), len)).toString('utf8'));
  } catch (e) { live = null; throw e; }
}

// Is the reader there? (A build from source without the .wasm falls back to Bob's older readers.)
export function readerReady(file = WASM_FILE) {
  try { instance(file); return true; } catch { return false; }
}

// Reads a book's bytes. kind: the file's extension ('pdf', 'html', 'cnxml', 'tex', 'md', ...).
// Returns { ok: true, chars, pieces: [[heading, text], ...] } or { ok: false, error }.
export function readBook(bytes, kind = 'pdf') {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  try { instance(); } catch (e) { return { ok: false, error: `the maths reader isn't installed (${String(e.message || e).slice(0, 120)})` }; }
  try { return call('bob_read', buf, [KIND[String(kind).toLowerCase()] || 4], true); } catch (e) { return { ok: false, error: `the maths reader stopped on this file (${String(e.message || e).slice(0, 120)})` }; }
}

// What a fact says in symbols that its passage doesn't (Lightsmith's fact_keys::not_in): a formula not there whole, a
// number that lost its minus sign, a name like C++ or Na+, an equation marked unreadable. fields: [thing, property,
// value, scope]. Returns the list (empty when all is there), or null when the reader isn't installed.
export function factNotIn(fields, unit, passage) {
  try {
    const r = call('bob_check', Buffer.from(JSON.stringify({ fields: fields.map((f) => String(f ?? '')), unit: String(unit ?? ''), passage: String(passage ?? '') })));
    return Array.isArray(r?.missing) ? r.missing : [];
  } catch { return null; }
}

// How many equations a text marks as unreadable.
export const unreadableCount = (t) => String(t).split(UNREADABLE_EQUATION).length - 1;

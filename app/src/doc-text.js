// Reading the words out of documents with nothing extra installed (part of "Read and search documents",
// Settings, How Bob works; off unless the user turns it on). Plain Node only: no LibreOffice, no packages, no
// programs started, nothing sent anywhere. It works the same on Windows, Mac and Linux (and for the Android app,
// which asks the computer's Bob).
//
//   Word (.docx .docm .dotx), Excel (.xlsx .xlsm), PowerPoint (.pptx .ppsx), OpenDocument (.odt .ods .odp),
//   e-books (.epub), Rich Text (.rtf) and PDF.
//
// The Office formats and OpenDocument are zip files full of XML, so this reads the zip in memory (sizes capped and
// checked as it inflates, so a "zip bomb" stops early) and keeps the words, headings, table cells and slide notes.
// PDF is read the simple way: the text drawing commands in each page, with the font maps (ToUnicode) the file
// carries. A scanned PDF has no words in it, only pictures (then it says to attach a page as a picture), and some
// PDFs hide their words in ways this can't follow; then it points at the Office documents Hand (LibreOffice).
// Old binary Word, Excel and PowerPoint files (.doc .xls .ppt) need the Office Hand too.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { glyphText, ENCODINGS, PUA_BULLETS } from './pdf-glyphs.js';

export const DOC_EXT = ['docx', 'docm', 'dotx', 'xlsx', 'xlsm', 'pptx', 'ppsx', 'odt', 'ods', 'odp', 'epub', 'rtf', 'pdf'];
export const OLD_EXT = ['doc', 'xls', 'ppt'];
export const MAX_DOC_BYTES = 50 * 1024 * 1024; // the file itself
const MAX_UNZIPPED = 200 * 1024 * 1024; // everything taken out of one zip, together
const MAX_RATIO = 200; // an entry may grow up to this many times its packed size
export const MAX_OUT = 2_000_000; // characters kept from one document

const extOf = (f) => path.extname(String(f || '')).slice(1).toLowerCase();
export const isDoc = (f) => DOC_EXT.includes(extOf(f));

export class DocError extends Error {}
const OFFICE_HINT = 'The Office documents Hand (Settings, Hands) reads it with LibreOffice.';

// ---------------------------------------------------------------- zip, in memory

// The entries of a zip whose names pass want(name), as name -> Buffer. Stored and deflated entries only.
export function zipEntries(buf, want = () => true) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new DocError('That file is damaged or isn\'t really the kind its name says (no zip directory).');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map();
  let total = 0;
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), packed = buf.readUInt32LE(p + 20), size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    p += 46 + nameLen + extraLen + commentLen;
    if (!want(name) || name.endsWith('/')) continue;
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) continue;
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + packed);
    if (size > packed * MAX_RATIO + 1024 || total + size > MAX_UNZIPPED) throw new DocError('That file unpacks to far more than it should, so I stopped reading it.');
    let data;
    if (method === 0) data = raw;
    else if (method === 8) {
      try { data = zlib.inflateRawSync(raw, { maxOutputLength: Math.min(MAX_UNZIPPED - total, packed * MAX_RATIO + 1024) }); } catch { throw new DocError('Part of that file is damaged, so I couldn\'t read it.'); }
    } else continue;
    total += data.length;
    out.set(name, data);
  }
  return out;
}

// ---------------------------------------------------------------- XML to words

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ' };
export function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') { const c = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''; }
    return ENT[e.toLowerCase()] ?? m;
  });
}
const tidy = (s) => String(s).replace(/ *\t */g, '\t').replace(/\n +/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/ {2,}/g, ' ').replace(/^\s+|\s+$/g, '');
const stripTags = (xml) => decodeEntities(xml.replace(/<[^>]*>/g, '')).replace(/ *\t */g, '\t').replace(/\t+\n/g, '\n');
const sortNum = (a, b) => (Number(a.match(/(\d+)\.xml$/)?.[1]) || 0) - (Number(b.match(/(\d+)\.xml$/)?.[1]) || 0);

function wordXml(xml) {
  // A table cell's paragraphs stay on one line; cells are split by tabs, rows by new lines.
  xml = xml.replace(/<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g, (m, inner) => inner.replace(/<\/w:p>/g, ' ') + '</w:tc>');
  return stripTags(xml
    .replace(/<w:tab\/>/g, '\t').replace(/<w:br[^>]*\/>|<w:cr\/>/g, '\n')
    .replace(/<\/w:tc>/g, '\t').replace(/\t?<\/w:tr>/g, '\n').replace(/<\/w:p>/g, '\n')
    .replace(/<w:delText[^>]*>[\s\S]*?<\/w:delText>/g, '')); // deleted text in tracked changes isn't the document
}

function docx(z) {
  const body = z.get('word/document.xml');
  if (!body) throw new DocError('That Word file has no document inside it.');
  const parts = [wordXml(body.toString('utf8'))];
  for (const k of ['word/footnotes.xml', 'word/endnotes.xml']) if (z.get(k)) { const t = tidy(wordXml(z.get(k).toString('utf8'))); if (t) parts.push(`Notes:\n${t}`); }
  return tidy(parts.join('\n\n'));
}

function colNum(ref) { let n = 0; for (const c of String(ref).replace(/\d+/g, '')) n = n * 26 + (c.charCodeAt(0) - 64); return n; }
function xlsx(z) {
  const shared = [];
  const ss = z.get('xl/sharedStrings.xml')?.toString('utf8') || '';
  for (const m of ss.matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(stripTags(m[1].replace(/<rPh[\s\S]*?<\/rPh>/g, '')));
  const book = z.get('xl/workbook.xml')?.toString('utf8') || '';
  const names = [...book.matchAll(/<sheet\b[^>]*\bname="([^"]*)"/g)].map((m) => decodeEntities(m[1]));
  const sheets = [...z.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort(sortNum);
  const out = [];
  sheets.forEach((k, i) => {
    const xml = z.get(k).toString('utf8');
    const rows = [];
    for (const r of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells = [];
      for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = c[1], inner = c[2] || '';
        const t = attrs.match(/\bt="([^"]+)"/)?.[1] || '';
        const v = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1];
        let val = '';
        if (t === 's') val = shared[Number(v)] ?? '';
        else if (t === 'inlineStr') val = stripTags(inner.match(/<is>([\s\S]*?)<\/is>/)?.[1] || '');
        else if (t === 'b') val = v === '1' ? 'TRUE' : 'FALSE';
        else if (v != null) val = decodeEntities(v);
        const col = colNum(attrs.match(/\br="([A-Z]+)\d+"/)?.[1] || '') || cells.length + 1;
        while (cells.length < col - 1) cells.push('');
        cells.push(val.replace(/\s+/g, ' ').trim());
      }
      while (cells.length && !cells[cells.length - 1]) cells.pop();
      if (cells.length) rows.push(cells.join('\t'));
    }
    out.push(`Sheet: ${names[i] || `Sheet ${i + 1}`}\n${rows.join('\n') || '(empty)'}`);
  });
  if (!out.length) throw new DocError('That spreadsheet has no sheets inside it.');
  return tidy(out.join('\n\n'));
}

const drawingText = (xml) => stripTags(xml.replace(/<a:br\/>/g, '\n').replace(/<\/a:p>/g, '\n').replace(/<a:tab\/>/g, '\t'));
function pptx(z) {
  const slides = [...z.keys()].filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).sort(sortNum);
  if (!slides.length) throw new DocError('That presentation has no slides inside it.');
  return tidy(slides.map((k, i) => {
    const n = k.match(/(\d+)\.xml$/)[1];
    const notes = z.get(`ppt/notesSlides/notesSlide${n}.xml`);
    const nt = notes ? tidy(drawingText(notes.toString('utf8')).replace(/^\s*\d+\s*$/gm, '')) : '';
    return `Slide ${i + 1}\n${tidy(drawingText(z.get(k).toString('utf8')))}${nt ? `\nNotes: ${nt}` : ''}`;
  }).join('\n\n'));
}

function odf(z) {
  const c = z.get('content.xml');
  const sheetWord = /spreadsheet/.test(z.get('mimetype')?.toString('utf8') || '') ? 'Sheet' : 'Table';
  if (!c) throw new DocError('That OpenDocument file has no content inside it.');
  let xml = c.toString('utf8');
  let slide = 0;
  xml = xml
    .replace(/<text:page-number\b[^>]*>[\s\S]*?<\/text:page-number>/g, '')
    .replace(/<presentation:notes\b[^>]*>/g, '\nNotes: ')
    .replace(/<table:table-cell\b([^>]*)>([\s\S]*?)<\/table:table-cell>/g, (m, a, inner) => `<table:table-cell${a}>${inner.replace(/<\/text:p>(?=[\s\S]*<text:p\b)/g, ' ').replace(/<\/text:p>/g, '')}</table:table-cell>`)
    .replace(/<text:s(?:\s+text:c="(\d+)")?\s*\/>/g, (m, n) => ' '.repeat(Math.min(Number(n) || 1, 20)))
    .replace(/<text:tab\s*\/>/g, '\t').replace(/<text:line-break\s*\/>/g, '\n')
    .replace(/<table:table\b[^>]*table:name="([^"]*)"[^>]*>/g, (m, n) => `\n${sheetWord}: ${n}\n`)
    .replace(/<draw:page(?=[\s>])[^>]*>/g, () => `\nSlide ${++slide}\n`)
    .replace(/<table:table-cell\b[^>]*table:number-columns-repeated="(\d+)"[^>]*\/>/g, (m, n) => '\t'.repeat(Math.min(Number(n), 50)))
    .replace(/<\/table:table-cell>|<table:table-cell\b[^>]*\/>/g, '\t').replace(/<\/table:table-row>/g, '\n')
    .replace(/<\/text:p>|<\/text:h>/g, '\n');
  return tidy(stripTags(xml).split('\n').map((l) => l.replace(/\t+$/, '')).join('\n'));
}

export function htmlText(html) {
  return tidy(decodeEntities(String(html)
    .replace(/<(script|style|noscript|head)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/\s+/g, ' ')
    .replace(/<(br|hr)\b[^>]*>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|blockquote|section|article|pre)>/gi, '\n')
    .replace(/<t([dh])\b([^>]*)>([\s\S]*?)<\/t\1>/gi, (m, k, a, inner) => `${inner.replace(/<\/?(p|div|br)\b[^>]*>/gi, ' ')}\t`)
    .replace(/<[^>]*>/g, '')));
}

function epub(z) {
  const opfName = (z.get('META-INF/container.xml')?.toString('utf8') || '').match(/full-path="([^"]+)"/)?.[1];
  const opf = opfName ? z.get(opfName)?.toString('utf8') || '' : '';
  const base = opfName ? path.posix.dirname(opfName) : '';
  const items = new Map([...opf.matchAll(/<item\b[^>]*>/g)].map((m) => [m[0].match(/\bid="([^"]+)"/)?.[1], m[0].match(/\bhref="([^"]+)"/)?.[1]]));
  let order = [...opf.matchAll(/<itemref\b[^>]*idref="([^"]+)"/g)].map((m) => items.get(m[1])).filter(Boolean)
    .map((h) => path.posix.normalize(base && base !== '.' ? `${base}/${decodeURIComponent(h)}` : decodeURIComponent(h)));
  if (!order.length) order = [...z.keys()].filter((k) => /\.x?html?$/i.test(k));
  const text = order.filter((k) => z.has(k)).map((k) => htmlText(z.get(k).toString('utf8'))).filter(Boolean).join('\n\n');
  if (!text) throw new DocError('That e-book has no readable chapters.');
  return text;
}

// ---------------------------------------------------------------- RTF

export function rtfText(src) {
  let s = String(src);
  if (!/^\s*\{\\rtf/.test(s)) throw new DocError('That doesn\'t look like a Rich Text file inside.');
  // Groups that hold settings, not words: font and colour tables, pictures, hidden {\* ...} parts.
  const drop = /^\{\\(?:\*|fonttbl|colortbl|stylesheet|info|pict|listtable|listoverridetable|rsidtbl|generator|xmlnstbl|themedata|colorschememapping|latentstyles|datastore)/;
  let out = '', depth = 0, skipAt = -1, uc = 1, skipChars = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '{') { if (skipAt < 0 && drop.test(s.slice(i, i + 24))) skipAt = depth; depth++; continue; }
    if (ch === '}') { depth--; if (skipAt >= 0 && depth <= skipAt) skipAt = -1; continue; }
    if (ch === '\\') {
      const m = s.slice(i).match(/^\\([a-z]{1,32})(-?\d{1,10})? ?|^\\'([0-9a-f]{2})|^\\([^a-z])/i);
      if (!m) continue;
      i += m[0].length - 1;
      if (skipAt >= 0) continue;
      if (m[3]) { if (skipChars > 0) { skipChars--; continue; } out += Buffer.from([parseInt(m[3], 16)]).toString('latin1'); continue; }
      if (m[4]) { if (m[4] === '~') out += ' '; else if (m[4] === '-' || m[4] === '*') {} else if (m[4] === '\n' || m[4] === '\r') out += '\n'; else out += m[4]; continue; }
      const word = m[1], arg = m[2];
      if (word === 'par' || word === 'line' || word === 'sect' || word === 'page' || word === 'row') out += '\n';
      else if (word === 'tab') out += '\t';
      else if (word === 'cell') out += '\t';
      else if (word === 'uc') uc = Number(arg) || 0;
      else if (word === 'u') { let c = Number(arg); if (c < 0) c += 65536; out += String.fromCharCode(c); skipChars = uc; }
      continue;
    }
    if (skipAt >= 0 || ch === '\r' || ch === '\n') continue;
    if (skipChars > 0) { skipChars--; continue; }
    out += ch;
  }
  return tidy(out.replace(/\t+\n/g, '\n'));
}

// ---------------------------------------------------------------- PDF

function pdfString(s, i) { // a (literal) string starting at s[i] === '('; returns [bytes, next index]
  const bytes = [];
  let depth = 1; i++;
  while (i < s.length && depth > 0) {
    const c = s.charCodeAt(i);
    if (c === 0x5c) { // backslash
      const n = s[i + 1];
      const map = { n: 10, r: 13, t: 9, b: 8, f: 12, '(': 40, ')': 41, '\\': 92 };
      if (n in map) { bytes.push(map[n]); i += 2; continue; }
      if (/[0-7]/.test(n)) { const oct = s.slice(i + 1, i + 4).match(/^[0-7]{1,3}/)[0]; bytes.push(parseInt(oct, 8) & 255); i += 1 + oct.length; continue; }
      if (n === '\r' || n === '\n') { i += n === '\r' && s[i + 2] === '\n' ? 3 : 2; continue; }
      i += 2; continue;
    }
    if (c === 0x28) depth++;
    if (c === 0x29) { depth--; if (!depth) { i++; break; } }
    bytes.push(c & 255); i++;
  }
  return [bytes, i];
}
const hexBytes = (h) => { const x = h.replace(/[^0-9a-f]/gi, ''); const b = []; for (let i = 0; i < x.length; i += 2) b.push(parseInt((x.slice(i, i + 2) + '0').slice(0, 2), 16)); return b; };

function cmapOf(text) { // a ToUnicode map: code (hex) -> text
  const map = new Map();
  const uni = (h) => { const b = hexBytes(h); let s = ''; for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode((b[i] << 8) | b[i + 1]); return s; };
  for (const blk of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) for (const m of blk[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi)) map.set(m[1].toLowerCase(), uni(m[2]));
  for (const blk of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const m of blk[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*(<([0-9a-f]+)>|\[([^\]]*)\])/gi)) {
      const lo = parseInt(m[1], 16), hi = Math.min(parseInt(m[2], 16), lo + 65535), w = m[1].length;
      const list = m[5] ? [...m[5].matchAll(/<([0-9a-f]+)>/gi)].map((x) => uni(x[1])) : null;
      const start = m[4] ? parseInt(m[4], 16) : 0;
      for (let c = lo; c <= hi; c++) map.set(c.toString(16).padStart(w, '0'), list ? list[c - lo] ?? '' : String.fromCharCode(start + c - lo));
    }
  }
  return map;
}

function ascii85(buf) { // the ASCII85 filter (some PDF makers wrap their pages in it)
  const s = buf.toString('latin1').replace(/\s+/g, '').replace(/^<~/, '');
  const end = s.indexOf('~>');
  const body = end >= 0 ? s.slice(0, end) : s;
  const out = [];
  let group = [];
  for (const ch of body) {
    if (ch === 'z' && !group.length) { out.push(0, 0, 0, 0); continue; }
    const c = ch.charCodeAt(0) - 33;
    if (c < 0 || c > 84) return null;
    group.push(c);
    if (group.length === 5) { let n = 0; for (const g of group) n = n * 85 + g; out.push((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255); group = []; }
  }
  if (group.length) { const k = group.length; while (group.length < 5) group.push(84); let n = 0; for (const g of group) n = n * 85 + g; const b = [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]; out.push(...b.slice(0, k - 1)); }
  return Buffer.from(out);
}

function pdfStreams(buf) {
  const s = buf.toString('latin1');
  const out = [];
  const re = /stream\r?\n/g;
  let m;
  while ((m = re.exec(s)) && out.length < 20000) {
    if (s.slice(m.index - 3, m.index) === 'end') continue;
    const head = s.slice(Math.max(0, m.index - 600), m.index);
    const objAt = head.search(/\d+\s+\d+\s+obj\b(?![\s\S]*\d+\s+\d+\s+obj\b)/);
    const num = objAt >= 0 ? Number(head.slice(objAt).match(/^(\d+)/)[1]) : -1;
    const dict = head.slice(head.lastIndexOf('<<'));
    const start = m.index + m[0].length;
    const len = Number(dict.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/)?.[1]);
    let end = Number.isFinite(len) && s.slice(start + len, start + len + 12).includes('endstream') ? start + len : s.indexOf('endstream', start);
    if (end < 0) break;
    re.lastIndex = end;
    if (/\/Subtype\s*\/Image|\/FontFile|\/Length[123]\b|\/Type\s*\/XRef|\/Type\s*\/Metadata/.test(dict)) continue;
    const objStm = /\/Type\s*\/ObjStm/.test(dict);
    let data = buf.subarray(start, end);
    if (/\/ASCII85Decode|\/A85\b/.test(dict)) { data = ascii85(data); if (!data) continue; }
    if (/\/FlateDecode/.test(dict)) { try { data = zlib.inflateSync(data, { maxOutputLength: 64 * 1024 * 1024 }); } catch { try { data = zlib.inflateSync(data, { finishFlush: zlib.constants.Z_SYNC_FLUSH, maxOutputLength: 64 * 1024 * 1024 }); } catch { continue; } } }
    else if (/\/Filter/.test(dict) && !/^\s*\/Filter\s*\[?\s*\/(?:ASCII85Decode|A85)\s*\]?\s*$/.test((dict.match(/\/Filter\s*(\[[^\]]*\]|\/\w+)/) || [''])[0])) continue; // other filters (pictures, LZW) carry no words we can read
    out.push({ num, text: data.toString('latin1'), objStm, first: Number(dict.match(/\/First\s+(\d+)/)?.[1]) || 0 });
  }
  return out;
}

// TeX font encodings (Dec 9 2026, npc): code -> text for the codes that aren't plain ASCII in that font.
const texRow = (start, chars) => [...chars].map((c, i) => [start + i, c]);
const GREEK_CAPS = 'ΓΔΘΛΞΠΣΥΦΨΩ';
const TEX = {
  OMS: [...texRow(0, '−·×∗÷⋄±∓⊕⊖⊗⊘⊙◯∘∙≍≡⊆⊇≤≥⪯⪰∼≈⊂⊃≪≫≺≻←→↑↓↔↗↘≃⇐⇒⇑⇓⇔↖↙∝′∞∈∋△▽'), [0x36, '̸'], [0x37, '↦'], ...texRow(0x38, '∀∃¬∅ℜℑ⊤⊥ℵ'), ...texRow(0x5b, '∪∩⊎∧∨⊢⊣⌊⌋⌈⌉{}⟨⟩|‖↕⇕\\≀√⨿∇∫⊔⊓⊑⊒§†‡¶♣♦♥♠')],
  OML: [...texRow(0, GREEK_CAPS + 'αβγδϵζηθικλμνξπρστυϕχψωεϑϖϱςφ↼↽⇀⇁'), [0x2e, '▷'], [0x2f, '◁'], [0x3a, '.'], [0x3b, ','], [0x3c, '<'], [0x3d, '/'], [0x3e, '>'], [0x3f, '⋆'], [0x40, '∂'], ...texRow(0x5b, '♭♮♯⌣⌢ℓ'), [0x7b, 'ı'], [0x7c, 'ȷ'], [0x7d, '℘']],
  OT1: [...texRow(0, GREEK_CAPS + 'ﬀﬁﬂﬃﬄıȷ'), [0x19, 'ß'], [0x1a, 'æ'], [0x1b, 'œ'], [0x1c, 'ø'], [0x1d, 'Æ'], [0x1e, 'Œ'], [0x1f, 'Ø'], [0x22, '”'], [0x5c, '“'], [0x7b, '–'], [0x7c, '—']],
  CMEX: [...texRow(0, '()[]⌊⌋⌈⌉{}⟨⟩|‖/\\()()[]⌊⌋⌈⌉{}⟨⟩/\\()[]⌊⌋⌈⌉{}⟨⟩/\\/\\'), ...texRow(0x30, '⎛⎞⎡⎤⎣⎦⎢⎥⎧⎫⎩⎭⎨⎬⎪⏐⎝⎠⎜⎟⟨⟩'), ...texRow(0x46, '⨆⨆∮∮⨀⨀⨁⨁⨂⨂∑∏∫⋃⋂⨄⋀⋁∑∏∫⋃⋂⨄⋀⋁∐∐'), ...texRow(0x70, '√√√√√')],
  MSBM: texRow(0x41, '𝔸𝔹ℂ𝔻𝔼𝔽𝔾ℍ𝕀𝕁𝕂𝕃𝕄ℕ𝕆ℙℚℝ𝕊𝕋𝕌𝕍𝕎𝕏𝕐ℤ'),
};
const texCache = new Map();
function texMap(baseFont) {
  const name = String(baseFont).replace(/^[A-Z]{6}\+/, '').toUpperCase();
  const enc = /^CMSY/.test(name) ? 'OMS' : /^CMMI|^CMBSY|^CMMIB/.test(name) ? (name.startsWith('CMBSY') ? 'OMS' : 'OML') : /^CMEX/.test(name) ? 'CMEX' : /^MSBM/.test(name) ? 'MSBM' : /^MSAM/.test(name) ? 'MSAM' : /^CM(R|BX|SL|TI|SS|CSC|BXSL|BXTI|DUNH|FIB|U)\d/.test(name) ? 'OT1' : null;
  if (!enc) return null;
  if (!texCache.has(enc)) texCache.set(enc, new Map((TEX[enc] || []).map(([c, t]) => [c.toString(16).padStart(2, '0'), t])));
  return texCache.get(enc);
}

// Adobe Symbol and its clones (URW StandardSymL, Monotype SymbolMT): no /Encoding means Symbol's own.
const SYMBOL_FONT = /symbol|^(?:[A-Z]{6}\+)?StandardSym/i;
// A simple font's code -> text from its /Encoding: a base encoding (named, or the dictionary's /BaseEncoding; Symbol's
// own for a font named Symbol) with /Differences glyph names on top. null when the font says nothing of the kind.
function encodingMap(body, base, objects, tex) {
  const e = body.match(/\/Encoding\s*(?:\/(\w+)|(\d+)\s+\d+\s+R|<<)/);
  let name = e?.[1] || '', dict = '';
  if (e?.[2]) dict = objects.get(Number(e[2])) || '';
  else if (e && !e[1]) { let d = 0, i = e.index + e[0].length - 2; for (let j = i; j < body.length; j++) { if (body.startsWith('<<', j)) { d++; j++; } else if (body.startsWith('>>', j)) { d--; j++; if (!d) { dict = body.slice(i, j + 1); break; } } } }
  if (dict) name = dict.match(/\/BaseEncoding\s*\/(\w+)/)?.[1] || '';
  const diffs = dict.match(/\/Differences\s*\[([\s\S]*?)\]/)?.[1] || '';
  let table = ENCODINGS[name] || null;
  if (!table && !tex && SYMBOL_FONT.test(base) && !e) table = ENCODINGS.Symbol;
  if (!table && !diffs) return null;
  const out = new Map();
  if (table) for (const [c, t] of table) out.set(c.toString(16).padStart(2, '0'), t);
  const msbm = /^(?:[A-Z]{6}\+)?MSBM/i.test(base) ? texMap(base) : null; // blackboard capitals keep their ℝ even when named /R
  let code = 0;
  for (const t of diffs.match(/\d+|\/[^\s/[\]()<>]+/g) || []) {
    if (t[0] !== '/') { code = Number(t); continue; }
    const k = (code++ & 255).toString(16).padStart(2, '0');
    const txt = msbm?.get(k) && /^[A-Z]$/.test(t.slice(1)) ? msbm.get(k) : glyphText(t.slice(1));
    if (txt != null) out.set(k, txt);
  }
  return out.size ? out : null;
}

// Which font map each font name (/F1, /T1_0 ...) uses: name -> font object -> its ToUnicode stream.
function fontMaps(buf, streams) {
  const s = buf.toString('latin1');
  const byNum = new Map(streams.map((x) => [x.num, x.text]));
  const objects = new Map();
  for (const m of s.matchAll(/(\d+)\s+\d+\s+obj\b([\s\S]*?)endobj/g)) objects.set(Number(m[1]), m[2].split(/\bstream\r?\n/)[0]);
  // Objects packed inside object streams (newer PDFs): a list of "number offset" pairs, then the objects.
  for (const st of streams) {
    if (!st.objStm) continue;
    const pairs = st.text.slice(0, st.first).trim().split(/\s+/).map(Number);
    for (let i = 0; i + 1 < pairs.length; i += 2) {
      const from = st.first + pairs[i + 1], to = i + 3 < pairs.length ? st.first + pairs[i + 3] : st.text.length;
      if (!objects.has(pairs[i])) objects.set(pairs[i], st.text.slice(from, to));
    }
  }
  const fontMap = new Map(); // font object -> cmap
  const symbolFonts = new Set(); // font objects named Symbol (Word's bullets come as private-use codes + 0xF000)
  // A font's name: /BaseFont /Name, or (some TeX makers) /BaseFont 863 0 R pointing at the name.
  const baseOf = (body) => { const m = body.match(/\/BaseFont\s*(?:\/([^\s/<>[\]()]+)|(\d+)\s+\d+\s+R)/); if (!m) return ''; if (m[1]) return m[1]; return (objects.get(Number(m[2])) || '').trim().match(/^\/([^\s/<>[\]()]+)/)?.[1] || ''; };
  for (const [num, body] of objects) {
    if (!/\/Type\s*\/Font\b/.test(body)) continue;
    const tu = body.match(/\/ToUnicode\s+(\d+)\s+\d+\s+R/)?.[1];
    const own = tu && byNum.has(Number(tu)) ? cmapOf(byNum.get(Number(tu))) : null;
    const type0 = /\/Subtype\s*\/Type0\b/.test(body), base = baseOf(body).replace(/#20/g, ' ');
    if (SYMBOL_FONT.test(base)) symbolFonts.add(num);
    // Dec 9 2026 (npc): TeX's maths fonts (CMSY, CMMI, CMEX, MSBM, CMR...) often have no ToUnicode map, or one that
    // lists only a few codes, so "{na : n ∈ Z}" read "fna : n 2 Zg". Their own TeX encoding fills the gaps.
    const tex = type0 ? null : texMap(base);
    // Dec 9 2026 (the owner's review): the font's own /Encoding (a base encoding and /Differences glyph names) comes next,
    // so a re-encoded font reads 165 /infinity as ∞ and 229 /summation as ∑, not "¥" and "å"; a ToUnicode map, when
    // there is one, has the last word.
    const named = type0 ? null : encodingMap(body, base, objects, tex);
    if (tex || named) { const m = new Map(tex || []); if (named) for (const [k, v] of named) m.set(k, v); if (own) for (const [k, v] of own) m.set(k, v); else m.tex = true; fontMap.set(num, m); }
    else if (own) fontMap.set(num, own);
  }
  // Dec 9 2026 (the owner's review): some makers (xdvipdfmx) write each font's ToUnicode map with only part of the glyphs
  // it uses: Judson's book read "odern coding theory began in RN93" for "Modern ... in 1948", and the brain made up a
  // year. Fonts of one family (LMRoman10-Regular, LMRoman10-BoldItalic, LMRoman12-Bold...) number their glyphs the same
  // way, so a code one family member's map lacks is taken from the others, when their maps agree wherever they overlap.
  const famOf = (b) => (b.match(/\/BaseFont\s*\/(?:[A-Z]{6}\+)?([^\s/<>[\]()]+)/)?.[1] || '').replace(/-Identity-[HV]$/, '').replace(/\d+|[-,](?:Regular|Bold|Italic|BoldItalic|Oblique|Medium|Light|Semibold|Book|Roman)$/gi, '').replace(/(?:Slant|Caps|Dunhill|Demi|Bold|Italic|Regular)/g, '');
  const fams = new Map(); // family -> [font object]
  for (const [num, body] of objects) if (/\/Subtype\s*\/Type0\b/.test(body) && fontMap.get(num)?.size && /Identity-[HV]/.test(body)) { const f = famOf(body); if (f) { if (!fams.has(f)) fams.set(f, []); fams.get(f).push(num); } }
  for (const nums of fams.values()) {
    if (nums.length < 2) continue;
    const maps = nums.map((n) => fontMap.get(n));
    const agree = (a, b) => { let same = 0, diff = 0; for (const [k, v] of a) if (b.has(k)) { if (b.get(k) === v) same++; else diff++; } return same >= 10 && diff <= same * 0.02; };
    nums.forEach((n, i) => {
      const own = maps[i], add = new Map();
      maps.forEach((m, j) => { if (j !== i && agree(own, m)) for (const [k, v] of m) if (!own.has(k) && !add.has(k)) add.set(k, v); });
      if (add.size) { const merged = new Map(own); for (const [k, v] of add) merged.set(k, v); fontMap.set(n, merged); }
    });
  }
  // Glyph widths (1.5.207 PC check: the W3C dummy.pdf read "Dumm y PDF fi le"): a word set in pieces is moved along
  // with Td, and only the widths say whether the move is a real space or just the next piece of the same word.
  const widthMap = new Map(); // font object -> { two, w: Map(code -> width in 1/1000 em), dw }
  // Dec 9 2026 (npc): the whole array, nested brackets included. A CID font's /W is "[3 [500 600] 10 [...]]"; reading
  // only up to the first "]" lost most widths, so moves between words looked too short and spaces were dropped
  // ("subgroupH ofG containinga").
  const inner = (s, at) => { let d = 0; for (let i = at; i < s.length; i++) { if (s[i] === '[') d++; else if (s[i] === ']' && --d === 0) return s.slice(at + 1, i); } return s.slice(at + 1); };
  const arrOf = (body, key) => { const m = new RegExp(`/${key}\\s*(\\[|(\\d+)\\s+\\d+\\s+R)`).exec(body); if (!m) return null; if (m[1] === '[') return inner(body, m.index + m[0].length - 1); const o = objects.get(Number(m[2])) || ''; const b = o.indexOf('['); return b < 0 ? '' : inner(o, b); };
  for (const [num, body] of objects) {
    if (!/\/Type\s*\/Font\b/.test(body)) continue;
    try {
      const w = new Map();
      if (/\/Subtype\s*\/Type0\b/.test(body)) {
        const dn = body.match(/\/DescendantFonts\s*(?:\[\s*(\d+)\s+\d+\s+R|(\d+)\s+\d+\s+R)/);
        let d = dn ? objects.get(Number(dn[1] || dn[2])) || '' : '';
        if (dn?.[2] && !/\/W\b/.test(d)) { const inner = d.match(/(\d+)\s+\d+\s+R/); d = inner ? objects.get(Number(inner[1])) || '' : d; }
        const raw = arrOf(d, 'W') || '';
        const toks = raw.match(/\[|\]|-?\d*\.?\d+/g) || [];
        for (let i = 0; i < toks.length;) {
          const c = Number(toks[i++]);
          if (toks[i] === '[') { i++; let k = c; while (i < toks.length && toks[i] !== ']') w.set(k++, Number(toks[i++])); i++; }
          else { const c2 = Number(toks[i++]), v = Number(toks[i++]); for (let k = c; k <= c2 && k - c < 65536; k++) w.set(k, v); }
        }
        widthMap.set(num, { two: true, w, dw: Number(d.match(/\/DW\s+(\d+)/)?.[1] || 1000) });
      } else {
        const first = Number(body.match(/\/FirstChar\s+(\d+)/)?.[1]);
        const raw = arrOf(body, 'Widths');
        if (raw == null || !Number.isFinite(first)) continue;
        (raw.match(/-?\d*\.?\d+/g) || []).forEach((v, i) => w.set(first + i, Number(v)));
        widthMap.set(num, { two: false, w, dw: Number(body.match(/\/MissingWidth\s+(\d+)/)?.[1] || 500) });
      }
    } catch {}
  }
  const names = new Map(); // /F1 -> cmap
  const metrics = new Map(); // /F1 -> widths
  const addDict = (d) => { for (const m of d.matchAll(/\/([^\s/<>[\]()]+)\s+(\d+)\s+\d+\s+R/g)) { const c = fontMap.get(Number(m[2])); if (c && !names.has(m[1])) names.set(m[1], c); const w = widthMap.get(Number(m[2])); if (w && !metrics.has(m[1])) metrics.set(m[1], w); } };
  for (const body of objects.values()) {
    for (const m of body.matchAll(/\/Font\s*<<([\s\S]*?)>>/g)) addDict(m[1]);
    for (const m of body.matchAll(/\/Font\s+(\d+)\s+\d+\s+R/g)) addDict(objects.get(Number(m[1])) || '');
  }
  return { names, metrics, any: fontMap.size, objects, fontMap, widthMap, symbolFonts };
}

export function pdfText(buf) {
  const text = tidy(pdfPages(buf).join('\n\n'));
  const letters = (text.match(/[\p{L}\p{N}\s.,;:!?'"()-]/gu) || []).length;
  // 1.5.207 PC check: the W3C test file says only "Dummy PDF file" and was called a scan. A few real words are kept.
  if (!/[\p{L}\p{N}]{2,}/u.test(text)) throw new DocError(`I found no words in that PDF. It's probably a scan (pictures of pages): attach a page as a picture and an eyes brain can read it.`);
  if (text.length >= 20 && letters / text.length < 0.7) throw new DocError(`That PDF keeps its words in a way I can't untangle without help. ${OFFICE_HINT}`);
  return text;
}

// The words of each page of a PDF, in order (pages with no words left out). "Cite page and line" (my-docs.js)
// uses it to say which page a find is on.
export function pdfPages(buf, { layout = false } = {}) {
  if (!buf.subarray(0, 1024).toString('latin1').includes('%PDF')) throw new DocError('That doesn\'t look like a PDF inside.');
  if (/\/Encrypt\s/.test(buf.toString('latin1', Math.max(0, buf.length - 4096)))) throw new DocError(`That PDF is locked (encrypted), so I can't read its words. ${OFFICE_HINT}`);
  const streams = pdfStreams(buf);
  const { names, metrics, objects, fontMap, widthMap, symbolFonts } = fontMaps(buf, streams);
  const boldOf = new Map(); // font object -> bold? (layout mode: headings)
  const isBold = (n) => { if (n == null) return false; if (!boldOf.has(n)) boldOf.set(n, /bold|black|heavy|semibold|demi|CMBX|CMB\d|-B\b|,B/i.test((objects.get(n) || '').match(/\/BaseFont\s*\/([^\s/<>[\]()]+)/)?.[1] || '')); return boldOf.get(n); };
  const merged = new Map(); // for a font we couldn't place: every map in the file, first one wins
  for (const c of names.values()) if (!c.tex) for (const [k, v] of c) if (!merged.has(k)) merged.set(k, v);
  const widthsOf = new Map();
  // Dec 9 2026 (the owner's review): what a show string reads as, tidied. Control codes left over from an unmapped font
  // never reach the text (the layout marks use \u0001-\u0006, and a stray one swallowed letters: "boat16"); the
  // ligatures read as their letters; Word's private-use bullets read as bullets (in a Symbol font, as Symbol's glyph).
  const LIG = { 'ﬀ': 'ff', 'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬃ': 'ffi', 'ﬄ': 'ffl', 'ﬅ': 'st', 'ﬆ': 'st' };
  const clean = (str, sym) => str.replace(/[\u0000-\u0008\u000b-\u001f]/g, '').replace(/[ﬀ-ﬆ]/g, (c) => LIG[c] || c).replace(/[-]/g, (c) => (sym ? ENCODINGS.Symbol.get(c.charCodeAt(0) - 0xf000) : PUA_BULLETS.get(c.charCodeAt(0))) || c);
  const decode = (bytes, hex, cmap) => {
    if (cmap && cmap.size) {
      if (!widthsOf.has(cmap)) widthsOf.set(cmap, [...new Set([...cmap.keys()].map((k) => k.length))].sort((a, b) => b - a));
      const widths = widthsOf.get(cmap);
      const h = bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
      let out = '', i = 0, hit = 0;
      while (i < h.length) {
        let done = false;
        for (const w of widths) { const v = cmap.get(h.slice(i, i + w)); if (v != null) { out += v; i += w; hit++; done = true; break; } }
        if (!done) { if (!hex) out += String.fromCharCode(parseInt(h.slice(i, i + 2), 16)); i += 2; }
      }
      if (hit || !hex) return out;
    }
    return Buffer.from(bytes).toString('latin1');
  };
  const pages = [], pageFonts = [];
  // Dec 9 2026 (npc): each page's own font names (its /Resources). The same name (/F3) is a different font on
  // other pages or in figures, so a file-wide name map read whole pages in the wrong font.
  const order = pageOrder(objects, streams, pageFonts);
  for (let pi = 0; pi < order.length; pi++) {
    const st = order[pi], here = pageFonts.length === order.length ? pageFonts[pi] : null;
    if (!/\bBT\b/.test(st) || !/T[Jj*'"]/.test(st)) { if (layout) pages.push(''); continue; } // layout: the page keeps its place (a page with no words is reported)
    let out = '';
    const tok = /\((?:[^()\\]|\\[\s\S]|\((?:[^()\\]|\\[\s\S])*\))*\)|<[0-9a-fA-F\s]*>|\[|\]|-?\d*\.?\d+|\/[^\s/<>[\]()]+|[A-Za-z*'"]+/g;
    let m, arr = null, nums = [], pend = '', font = merged, lastName = '', sym = false;
    // How far the text shown since the line start has moved, in text space: glyph widths when the font has them,
    // else a guess of half an em a letter. A Td on the same line is a space only when it leaves a real gap.
    let size = 1, cs = 0, met = null, runW = 0, pendW = 0, guess = false, bold = false, lastF = '';
    // Where the line is (1.5.208 PC check: arXiv 1706.03762 came out "[\n13\n]"): a move up or down by less than
    // about half a letter, or a new text block on the same baseline, is the same line (a citation, a footnote mark,
    // x squared, a word in a link's own block), not a new one. Line height is in page units: Tm's scale times the size.
    let scale = 1, lineX = 0, lineY = 0, baseY = null, brk = false, endX = 0, lineSz = 0, rise = 0;
    // Layout mode (Dec 9 2026, knowledge passages): each line starts with \u0001x,y,size,bold,rise\u0002 and a font change
    // inside a line is marked \u0003size,bold,rise\u0004, so paragraphs and headings can be found from where lines sit.
    // Dec 9 2026 (the owner's review): rise marks a smaller font raised above the line (an exponent, 4^φ(15)) as 1 or
    // lowered below it (an index, g_1) as -1, so "4 φ(15) ≡ 48" keeps its exponents. A move along the line that leaves a
    // gap of most of an em (a table's next column) is marked \u0005start,end\u0006: where the next cell starts and where
    // the last one ended, so a table keeps its columns.
    const fkey = () => `${Math.round(size * scale * 10) / 10},${bold ? 1 : 0},${rise}`;
    const riseNow = () => { const sz = size * scale; lineSz = Math.max(lineSz, sz); const d = baseY == null ? 0 : lineY - baseY; rise = sz < 0.9 * lineSz ? (d > 0.18 * lineSz ? 1 : d < -0.1 * lineSz ? -1 : 0) : 0; };
    // A column gap: marked for the layout reader; in plain text it is still a space between the words (Dec 10 2026).
    const cell = (start, end) => { if (!out || out.endsWith('\n')) return; if (layout) out += '\u0005' + Math.round(start * 10) / 10 + ',' + Math.round(end * 10) / 10 + '\u0006'; else if (!/\s$/.test(out)) out += ' '; };
    // Dec 9 2026 (stage 2): a font change also says where it is (x, y), and a move up or down inside a line with the same
    // font is marked too, so a display formula's limits (∫ with ∞ above, 1 below) and a stacked fraction can be rebuilt.
    let lastFY = null;
    const fmark = () => { const k = fkey(), yy = Math.round(lineY * 10) / 10; if (k === lastF && yy === lastFY) return ''; lastF = k; lastFY = yy; return '\u0003' + k + ',' + Math.round((lineX + runW * scale) * 10) / 10 + ',' + yy + '\u0004'; };
    const lmark = (y) => { if (!layout) return ''; lastF = fkey(); lastFY = Math.round(lineY * 10) / 10; return '\u0001' + Math.round(lineX * 10) / 10 + ',' + (y == null ? '' : Math.round(y * 10) / 10) + ',' + lastF + '\u0002'; };
    // Measured against the line's own (biggest) font, so a small exponent raised by 0.4 em of the text stays on its line.
    const near = (y) => baseY !== null && Math.abs(y - baseY) < 0.45 * Math.max(size * scale, lineSz);
    const newLine = (y) => { if (out && !out.endsWith('\n')) out += '\n'; baseY = y; brk = false; lineSz = 0; };
    const widthOf = (b, str) => {
      if (!met) { guess = true; return [...str].length * 0.5 * size + [...str].length * cs; }
      let w = 0, n = 0;
      for (let i = 0; i < b.length; i += met.two ? 2 : 1) { const code = met.two ? (b[i] << 8) | (b[i + 1] || 0) : b[i]; w += met.w.get(code) ?? met.dw; n++; }
      return (w / 1000) * size + n * cs;
    };
    while ((m = tok.exec(st))) {
      const t = m[0];
      if (t[0] === '(') { const [b] = pdfString(t, 0); const str = clean(decode(b, false, font), sym); const w = widthOf(b, str); if (arr) { arr.push(str); pendW += w; } else { pend = str; pendW = w; } nums = []; continue; }
      if (t[0] === '<' && t[1] !== '<') { const b = hexBytes(t.slice(1, -1)); const str = clean(decode(b, true, font), sym); const w = widthOf(b, str); if (arr) { arr.push(str); pendW += w; } else { pend = str; pendW = w; } nums = []; continue; }
      if (t === '[') { arr = []; pendW = 0; continue; }
      if (t === ']') { pend = arr ? arr.join('') : ''; arr = null; continue; }
      if (t[0] === '/') { lastName = t.slice(1); continue; }
      if (/^-?\d*\.?\d+$/.test(t)) {
        if (arr) {
          // A kern of most of an em inside a TJ (pdfTeX sets a table row this way) is a column gap, not a space.
          if (layout && Number(t) < -800 && arr.length) { const end = lineX + (runW + pendW) * scale; pendW -= (Number(t) / 1000) * size; arr.push('\u0005' + Math.round((lineX + (runW + pendW) * scale) * 10) / 10 + ',' + Math.round(end * 10) / 10 + '\u0006'); continue; }
          if (Number(t) < -180) arr.push(' '); pendW -= (Number(t) / 1000) * size;
        } else nums.push(Number(t));
        continue;
      }
      // A font of this page without a map is read as plain bytes, not with another font's map (Dec 9 2026).
      if (t === 'Tf') { const own = here?.get(lastName); bold = isBold(own); sym = symbolFonts.has(own ?? -1); font = own != null ? fontMap.get(own) || null : names.get(lastName) || merged; met = own != null ? widthMap.get(own) || null : metrics.get(lastName) || null; size = Math.abs(nums[nums.length - 1] || size) || 1; nums = []; continue; }
      if (t === 'Tc') { cs = nums[nums.length - 1] || 0; nums = []; continue; }
      if (t === 'BT') { scale = 1; lineX = 0; lineY = 0; nums = []; continue; }
      if (t === 'Tj' || t === 'TJ') { if (brk) newLine(lineY); if (baseY === null) baseY = lineY; if (layout && pend) riseNow(); if (layout && pend) out += !out || out.endsWith('\n') ? lmark(baseY) : fmark(); out += pend; pend = ''; runW += pendW; pendW = 0; }
      else if (t === '\'' || t === '"') { out += '\n' + lmark(null) + pend; pend = ''; runW = pendW; pendW = 0; }
      else if (t === 'T*') { out += '\n'; runW = 0; }
      else if (t === 'Td' || t === 'TD') {
        const ty = nums[nums.length - 1] || 0; const tx = nums[nums.length - 2] || 0;
        const gap = tx - runW;
        const atBlock = brk; // the first move after a new text block (BT) on the same line: measured from where the last block ended
        lineX += tx * scale; lineY += ty * scale;
        const room = (guess && !met ? 0.3 : 0.15) * size;
        if (ty && !near(lineY) || brk && !near(lineY)) newLine(lineY);
        else if (atBlock) { if (lineX - endX > 0.8 * size * scale) cell(lineX, endX); else if (out && !/\s$/.test(out) && lineX - endX > room * scale) out += ' '; brk = false; }
        else if (tx > 0 && gap > 0.8 * size && out && !out.endsWith('\n')) cell(lineX, lineX - gap * scale);
        else if (!/\s$/.test(out) && out && tx > 0 && gap > room) out += ' ';
        runW = 0; guess = false;
      }
      else if (t === 'Tm') {
        const [, , , d, e, f] = nums.slice(-6);
        const was = brk ? endX : lineX + runW * scale;
        scale = Math.abs(d) || 1; lineX = Number(e) || 0; lineY = Number(f) || 0;
        if (!near(lineY)) newLine(lineY);
        else if (lineX - was > 0.8 * size * scale) cell(lineX, was);
        else if (out && !/\s$/.test(out) && lineX - was > (guess && !met ? 0.3 : 0.15) * size * scale) out += ' ';
        brk = false; runW = 0;
      }
      else if (t === 'ET') { if (out && !out.endsWith('\n')) { brk = true; endX = lineX + runW * scale; } runW = 0; }
      nums = [];
    }
    if (out.trim()) pages.push(layout ? out : tidy(out));
    else if (layout) pages.push('');
  }
  return pages;
}

// Dec 9 2026 (npc, knowledge passages): a PDF's lines with where they sit, for finding paragraphs and headings.
// { title, pages: [[{ text, x, y, size, bold }]] }. title is the file's own /Title when it has a real one, else ''.
// The same checks as pdfText (a scan, words that can't be untangled) throw the same DocErrors.
export function pdfLayout(buf) {
  const raw = pdfPages(buf, { layout: true });
  const empty = [], garbled = [];
  const pages = raw.map((out, pi) => {
    const lines = [];
    let y = NaN, x = NaN, fsz = 0, fb = false, fr = 0;
    for (const row of out.split('\n')) {
      const m = /^\u0001([^,]*),([^,]*),([^,]*),([01])(?:,(-?1|0))?\u0002/.exec(row);
      let rest = row;
      if (m) { x = Number(m[1]); y = m[2] === '' ? NaN : Number(m[2]); fsz = Number(m[3]); fb = m[4] === '1'; fr = Number(m[5] || 0); rest = row.slice(m[0].length); }
      const sizes = new Map();
      let text = '', curS = fsz, curB = fb, curR = fr, boldN = 0, curX = x, curY = y;
      const spans = []; // [text, size, rise, x, y] runs, for footnote marks (a smaller-font digit or symbol), exponents and formulas
      const cells = []; // { x0, x1, text } where a table's columns sit
      let cx = x, cellText = '';
      const endCell = (end) => { const t = spanText([[cellText, 0, 0]]).replace(/\s+/g, ' ').trim(); if (t) cells.push({ x0: cx, x1: end, text: t }); cellText = ''; };
      for (const part of rest.split(/(\u0003[^\u0004]*\u0004|\u0005[^\u0006]*\u0006)/)) {
        const f = /^\u0003([^,]*),([01])(?:,(-?1|0))?(?:,([^,]*),([^,]*))?\u0004$/.exec(part);
        if (f) { curS = Number(f[1]); curB = f[2] === '1'; curR = Number(f[3] || 0); if (f[4] != null) { curX = Number(f[4]); curY = f[5] === '' ? curY : Number(f[5]); } continue; }
        const c = /^\u0005([^,]*),([^,]*)\u0006$/.exec(part);
        if (c) { endCell(Number(c[2])); cx = Number(c[1]); curX = cx; text += ' '; const last = spans[spans.length - 1]; if (last) last[0] += ' '; continue; }
        const pt = part.replace(/[\u0001-\u0006]/g, '').replace(/\s+/g, ' ');
        const n = pt.replace(/\s/g, '').length;
        sizes.set(curS, (sizes.get(curS) || 0) + n); if (curB) boldN += n;
        text += pt;
        if (pt) { const last = spans[spans.length - 1]; if (last && last[1] === curS && (last[2] || 0) === curR && last[4] === curY) last[0] += pt; else spans.push([pt, curS, curR, curX, curY]); cellText += spanText([[pt, curS, curR]]); }
      }
      if (!text.trim()) continue;
      const total = text.replace(/\s/g, '').length || 1;
      const size = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] || fsz;
      endCell(cx + 0.5 * size * cellText.trim().length);
      if (spans.length) { spans[0][0] = spans[0][0].trimStart(); spans[spans.length - 1][0] = spans[spans.length - 1][0].trimEnd(); }
      const sp = spans.filter((s) => s[0]);
      // An exponent or index only counts as one beside something: a line of nothing but small raised text is a line.
      for (const s of sp) if (s[2] && s[1] >= size * 0.9) s[2] = 0;
      lines.push({ text: fixQuotes(spanText(sp)).replace(/\s+/g, ' ').trim(), x, y, size, bold: boldN / total > 0.6, spans: sp, ...(cells.length > 1 ? { cells } : {}) });
    }
    const joined = mathJoin(lines);
    lines.length = 0; lines.push(...joined);
    const words = lines.map((l) => l.text).join(' ');
    if (!lines.length) empty.push(pi + 1);
    else if (words.length >= 40 && (words.match(/[\p{L}\p{N}\s.,;:!?'"()-]/gu) || []).length / words.length < 0.5) garbled.push(pi + 1);
    return lines;
  }).filter((l) => l.length);
  const all = pages.map((p) => p.map((l) => l.text).join('\n')).join('\n\n');
  const letters = (all.match(/[\p{L}\p{N}\s.,;:!?'"()-]/gu) || []).length;
  if (!/[\p{L}\p{N}]{2,}/u.test(all)) throw new DocError(`I found no words in that PDF. It's probably a scan (pictures of pages): attach a page as a picture and an eyes brain can read it.`);
  if (all.length >= 20 && letters / all.length < 0.7) throw new DocError(`That PDF keeps its words in a way I can't untangle without help. ${OFFICE_HINT}`);
  return { title: pdfTitle(buf), pages, pageCount: raw.length, empty, garbled };
}

// A line's text from its runs: an exponent written x^2 or x^{10}, an index g_1 or a_{ij} (Dec 9 2026).
// Runs raised (or lowered) side by side are one exponent (or index): g^{a1b1+···+akbk}, not "ga^1b^1".
export function spanText(spans) {
  const groups = [];
  for (const [t, , r] of spans) { const g = groups[groups.length - 1]; if (g && (g.r || 0) === (r || 0)) g.t += t; else groups.push({ t, r: r || 0 }); }
  return groups.map(({ t, r }) => {
    if (!r) return t;
    const core = t.trim();
    if (!core) return t;
    const lead = /^\s/.test(t) ? ' ' : '', tail = /\s$/.test(t) ? ' ' : '';
    return lead + (r > 0 ? '^' : '_') + ([...core].length > 1 ? `{${core}}` : core) + tail;
  }).join('');
}
// Dec 9 2026 (stage 2, the owner's review): a display formula is drawn as pieces at different heights: ∫ with ∞ above and 1
// below, a fraction's numerator over a rule over its denominator. Read line by line it came out "∫ ∞ 1 3 x^2 dx = 3".
// Lines that follow on to the right (not back at the margin), sit within a few lines' height and hold a big operator
// (∫ ∑ ∏ lim ...) or a stacked fraction are rebuilt as one line: ∫_{1}^{∞} (3)/(x^2) dx = 3. A group that turns out to
// have neither is left as it was.
const OPS = /(?:[∫∬∭∮∑∏⋃⋂⨁⨂]|\blim(?:\s?sup|\s?inf)?|\bsup|\binf|\bmax|\bmin)\s*$/u;
const HAS_OP = /[∫∬∭∮∑∏⋃⋂⨁⨂]|\blim\b/u;
export function mathJoin(lines) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const a = lines[i];
    const grp = [a];
    let j = i + 1;
    if (Number.isFinite(a.y)) {
      const s = a.size || 10;
      let minY = a.y, maxY = a.y;
      while (j < lines.length) {
        const l = lines[j];
        if (!Number.isFinite(l.y) || l.x <= a.x + s) break; // back at the margin: the next line of text
        const lo = Math.min(minY, l.y), hi = Math.max(maxY, l.y);
        if (l.y < minY - 2.2 * s || l.y > maxY + 1.5 * s || hi - lo > 4 * s) break;
        // A longer line joins only when it holds or follows a formula and sits well in from the margin (a display), not a
        // hanging indent's next line.
        if ([...l.text].length > 14 && (l.x <= a.x + 3 * s || !HAS_OP.test(grp.map((g) => g.text).join(' ') + ' ' + l.text))) break;
        grp.push(l); minY = lo; maxY = hi; j++;
      }
    }
    const m = grp.length > 1 ? mathRebuild(grp) : null;
    if (m) { out.push(m); i = j - 1; } else out.push(a);
  }
  return out;
}
function mathRebuild(grp) {
  const pieces = [];
  for (const [li, l] of grp.entries()) for (const s of (l.spans?.length ? l.spans : [[l.text, l.size, 0, l.x, l.y]])) {
    if (!s[0].trim()) continue;
    pieces.push({ t: s[0], size: s[1], rise: s[2] || 0, x: Number.isFinite(s[3]) ? s[3] : l.x, y: Number.isFinite(s[4]) ? s[4] : l.y, first: li === 0 });
  }
  const bySize = new Map();
  for (const p of pieces) bySize.set(p.size, (bySize.get(p.size) || 0) + p.t.replace(/\s/g, '').length);
  const S = [...bySize].sort((a, b) => b[1] - a[1])[0]?.[0] || grp[0].size;
  const full = (p) => p.size >= 0.9 * S, isOp = (p) => OPS.test(p.t);
  const byY = new Map();
  const tally = (ps) => { for (const p of ps) if (full(p) && !isOp(p) && !p.rise) { const k = Math.round(p.y * 2) / 2; byY.set(k, (byY.get(k) || 0) + p.t.replace(/\s/g, '').length); } };
  tally(pieces.filter((p) => !p.first));
  if (!byY.size) tally(pieces);
  const B = [...byY].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (B == null) return null;
  const used = new Set(), items = [];
  let ops = 0, fracs = 0, tied = 0;
  // A limit reads flat (∫_{1}^{∞}); a fraction's numerator or denominator keeps its own exponents (x^2), measured from
  // its own biggest print.
  const flat = (ps) => spanText(ps.sort((a, b) => a.x - b.x).map((p) => [p.t, p.size, 0])).replace(/\s+/g, ' ').trim();
  const band = (ps) => {
    if (!ps.length) return '';
    const big = Math.max(...ps.map((p) => p.size)), base = ps.find((p) => p.size === big).y;
    return spanText(ps.sort((a, b) => a.x - b.x).map((p) => [p.t, p.size, p.size < 0.9 * big ? (p.y > base + 0.15 * p.size ? 1 : p.y < base - 0.15 * p.size ? -1 : p.rise) : 0])).replace(/\s+/g, ' ').trim();
  };
  pieces.forEach((p) => {
    if (!isOp(p)) return;
    used.add(p);
    const t = p.t.replace(/\s+$/, '');
    // Limits sit at the operator itself: an integral's to its right (sub/superscript style), a sum's centred over it.
    // A sum's own words before the sign (prose ending in ∑) leave no place to measure from: no limits then.
    const alone = OPS.test(t) && t.replace(OPS, '').trim() === '';
    const integral = /[∫∬∭∮]\s*$/u.test(t);
    const lim = alone ? pieces.filter((q) => q !== p && !used.has(q) && !full(q) && !isOp(q) && q.x >= p.x - (integral ? 0.6 : 1) * S && q.x <= p.x + (integral ? 1.6 : 0.6) * S && Math.abs(q.y - B) > 0.2 * S) : [];
    const up = lim.filter((q) => q.y > B), low = lim.filter((q) => q.y < B);
    for (const q of lim) used.add(q);
    items.push({ x: p.x, t: t + (low.length ? `_{${flat(low)}}` : '') + (up.length ? `^{${flat(up)}}` : '') });
    if (lim.length) ops++;
  });
  // A fraction: a numerator above the line and a denominator below it, in the same place along the line, far enough
  // apart (most of a letter's height) not to be an exponent over an index (x_i^2). Small print counts too (a sum's
  // (−1)^{n+1} over n in text style).
  const fr = (p) => !used.has(p) && !isOp(p) && !p.first && !p.rise;
  for (const p of pieces) {
    if (!fr(p) || !(p.y - B > 0.3 * p.size && p.y - B <= 1.4 * S)) continue;
    const q = pieces.find((r) => r !== p && fr(r) && B - r.y > 0.25 * r.size && B - r.y <= 1.4 * S && Math.abs(r.x - p.x) < 2 * S
      && r.size / p.size > 0.75 && r.size / p.size < 1.34 && p.y - r.y >= (full(p) || full(r) ? 0.9 : 1.05) * Math.max(p.size, r.size)
      && (full(p) || full(r) || p.t.trim().length + r.t.trim().length > 2)); // two small letters stacked: an exponent over an index
    if (!q) continue;
    const x0 = Math.min(p.x, q.x) - 0.3 * S;
    const next = pieces.filter((r) => !used.has(r) && full(r) && Math.abs(r.y - B) <= 0.15 * S && r.x > x0 + 0.3 * S).reduce((m, r) => Math.min(m, r.x), Infinity);
    const inX = (r) => !used.has(r) && !r.first && r.x >= x0 && r.x < next;
    const num = pieces.filter((r) => inX(r) && r.y > B + 0.2 * Math.min(r.size, S)), den = pieces.filter((r) => inX(r) && r.y < B - 0.2 * Math.min(r.size, S));
    const nt = band(num), dt = band(den);
    // Big brackets and bars are drawn in stacked pieces (| over |): that is a delimiter, not a fraction.
    const DELIM = /^[\s|‖()[\]{}⎛-⎿⟨⟩.,]*$/u;
    if (!nt || !dt || DELIM.test(nt) || DELIM.test(dt)) continue;
    for (const r of [...num, ...den]) used.add(r);
    // Two rows with the same number of entries (2 or more each) are a matrix's rows, not a fraction.
    const cnt = (t) => t.split(' ').length;
    items.push({ x: x0 + 0.3 * S, t: cnt(nt) > 1 && cnt(nt) === cnt(dt) ? `[${nt}; ${dt}]` : `(${nt})/(${dt})` });
    fracs++;
  }
  for (const p of pieces) {
    if (used.has(p)) continue;
    if (!full(p) && !p.rise && Math.abs(p.y - B) > 0.25 * S && !p.first) { items.push({ x: p.x, t: (p.y > B ? '^' : '_') + `{${p.t.trim()}}`, glue: true }); tied++; continue; }
    items.push({ x: p.x, t: spanText([[p.t, p.size, p.rise]]), glue: !!p.rise && !/^\s/.test(p.t) });
  }
  if (!ops && !fracs && !(tied && HAS_OP.test(grp.map((g) => g.text).join(' ')))) return null;
  items.sort((a, b) => a.x - b.x);
  let text = '';
  for (const it of items) text += it.glue || !text ? it.t.trim() : (/\s$/.test(text) ? '' : ' ') + it.t.trim();
  const a = grp[0];
  return { ...a, text: fixQuotes(text).replace(/\s+/g, ' ').replace(/\^\{(\S)\}/g, '^$1').replace(/_\{(\S)\}/g, '_$1').trim(), y: Math.min(...grp.map((g) => g.y)), spans: [[text, S, 0, a.x, a.y]], cells: undefined, math: true };
}
// Word's quotes that some PDFs map to ― and ‖ (U+2015, U+2016): ―capabilities.‖ reads “capabilities.”.
export const fixQuotes = (t) => String(t).replace(/―([^―‖]{1,400}?)‖/g, '“$1”');

// The file's own title (its Info dictionary), when it is a real one: not empty, not "untitled", not a file name.
export function pdfTitle(buf) {
  try {
    const s = buf.toString('latin1');
    const hits = [...s.matchAll(/\/Title\s*(\(|<(?!<))/g)];
    for (const h of hits.reverse()) { // the newest Info comes last; bookmarks (/Parent, /Dest) have titles too
      const near = s.slice(Math.max(0, h.index - 600), h.index + 600);
      if (!/\/(Producer|Creator|CreationDate|ModDate|Author)\b/.test(near) || /\/(Parent|Dest|First|Prev|Next)\b/.test(near)) continue;
      let bytes;
      if (h[1] === '(') bytes = pdfString(s, h.index + h[0].length - 1)[0];
      else { const end = s.indexOf('>', h.index + h[0].length); if (end < 0) continue; bytes = hexBytes(s.slice(h.index + h[0].length, end)); }
      let t = bytes[0] === 0xfe && bytes[1] === 0xff ? Buffer.from(bytes.slice(2, 2 + ((bytes.length - 2) & ~1))).swap16().toString('utf16le') : Buffer.from(bytes).toString('latin1');
      t = t.replace(/^Microsoft (Word|PowerPoint) - /i, '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
      if (t.length >= 3 && !/^(untitled|title|document\d*|book\d*)$/i.test(t) && !/\.(pdf|docx?|tex|dvi|indd)$/i.test(t)) return t.slice(0, 200);
    }
  } catch {}
  return '';
}

// The page streams in reading order (1.5.208 PC check: arXiv 1706.03762 lost its first page). Files that were changed
// after they were made (arXiv stamps its id on page 1) keep the new page 1 at the end of the file, so file order put
// the title and abstract last, or read the old copy. The page tree says the real order; the newest copy of an object
// wins. A file whose tree can't be followed is read in file order, as before.
function pageOrder(objects, streams, fontsOut = []) {
  const byNum = new Map(streams.map((x) => [x.num, x.text])); // a later copy (an update) replaces an earlier one
  const fileOrder = streams.map((x) => x.text);
  const refs = (s) => [...String(s || '').matchAll(/(\d+)\s+\d+\s+R/g)].map((m) => Number(m[1]));
  const root = [...objects.values()].map((b) => b.match(/\/Type\s*\/Catalog\b[\s\S]*?\/Pages\s+(\d+)\s+\d+\s+R|\/Pages\s+(\d+)\s+\d+\s+R[\s\S]*?\/Type\s*\/Catalog\b/)).filter(Boolean).pop(); // the newest catalog
  if (!root) return fileOrder;
  const out = [], seen = new Set();
  const fontsOf = (body, inherited) => { // name -> font object, from a page's (or its parent's) /Resources
    const r = body.match(/\/Resources\s*(?:(\d+)\s+\d+\s+R|<<)/);
    if (!r) return inherited;
    const res = r[1] ? objects.get(Number(r[1])) || '' : body.slice(r.index);
    const f = res.match(/\/Font\s*(?:<<([\s\S]*?)>>|(\d+)\s+\d+\s+R)/);
    if (!f) return inherited;
    const d = f[1] != null ? f[1] : objects.get(Number(f[2])) || '';
    const map = new Map();
    for (const m of d.matchAll(/\/([^\s/<>[\]()]+)\s+(\d+)\s+\d+\s+R/g)) map.set(m[1], Number(m[2]));
    return map.size ? map : inherited;
  };
  const walk = (n, depth, inherited = null) => {
    if (seen.has(n) || depth > 64 || out.length > 20000) return;
    seen.add(n);
    const body = objects.get(n) || '';
    if (/\/Type\s*\/Pages\b/.test(body)) { for (const k of refs(body.match(/\/Kids\s*\[([^\]]*)\]/)?.[1])) walk(k, depth + 1, fontsOf(body, inherited)); return; }
    if (!/\/Type\s*\/Page\b/.test(body)) return;
    const c = body.match(/\/Contents\s*(\[[^\]]*\]|\d+\s+\d+\s+R)/)?.[1] || '';
    let list = refs(c);
    if (list.length === 1 && !byNum.has(list[0])) list = refs((objects.get(list[0]) || '').match(/\[([^\]]*)\]/)?.[1]); // a Contents array kept in its own object
    const text = list.map((k) => byNum.get(k)).filter((x) => x != null).join('\n');
    if (text) { out.push(text); fontsOut.push(fontsOf(body, inherited)); }
  };
  walk(Number(root[1] || root[2]), 0);
  // No page text found that way (words kept in forms, or a broken tree): file order, as before.
  return out.some((x) => /\bBT\b/.test(x)) ? out : fileOrder;
}

// ---------------------------------------------------------------- the one way in

// The words in one document, from its bytes. Throws DocError with plain words when it can't.
export function docTextFrom(buf, ext) {
  ext = String(ext || '').toLowerCase().replace(/^\./, '');
  if (OLD_EXT.includes(ext)) throw new DocError(`An old .${ext} file is a closed format I can't read on my own. ${OFFICE_HINT}`);
  if (!DOC_EXT.includes(ext)) throw new DocError(`A .${ext} file isn't a document I read this way.`);
  let text;
  if (ext === 'pdf') text = pdfText(buf);
  else if (ext === 'rtf') text = rtfText(buf.toString('latin1'));
  else {
    const z = zipEntries(buf, (n) => /\.(xml|x?html?|opf|rels)$/i.test(n) || n === 'mimetype');
    if (['docx', 'docm', 'dotx'].includes(ext)) text = docx(z);
    else if (['xlsx', 'xlsm'].includes(ext)) text = xlsx(z);
    else if (['pptx', 'ppsx'].includes(ext)) text = pptx(z);
    else if (ext === 'epub') text = epub(z);
    else text = odf(z);
  }
  return text.length > MAX_OUT ? text.slice(0, MAX_OUT) : text;
}

export function docText(file, { stat = fs.statSync, read = fs.readFileSync } = {}) {
  const size = stat(file).size;
  if (size > MAX_DOC_BYTES) throw new DocError(`That file is ${Math.round(size / 1048576)} MB. I read documents up to ${MAX_DOC_BYTES / 1048576} MB.`);
  return docTextFrom(read(file), extOf(file));
}

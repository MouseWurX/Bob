// Dec 26 2026 (handoffs #153-#156, the owner: "he needs to be able to see the whole tree of knowledge and access
// anything he wants too... without feeding him hundreds of thousands of tokens"). The brain walks the packs in use like
// folders, a short reply a step, with one tool, `lookup`, shared in name, actions and reply look with Lightsmith:
//
//   map      the top branches of every pack in use (also put in the turn's late note by itself, so the prompt cache stays)
//   browse   one branch: its sub-branches, then its items, 20 rows a page
//   search   items that match, best first, 10 a page, everywhere or inside one branch; an article by what its
//            text says too, with the sentence that matched (passage-index.js)
//   open     an item: its facts, 8 a page; an article: its opening passage and its parts, then one part a call
//   related  what sits next to an item in its branch, and what it links to
//   (no action, only query) the facts that fit best, one a line, 8 a page
// Replies, arguments and the app's own additions follow Lightsmith's lookup word for word where both have them
// (Lightsmith cb73b42, handoffs #156), so one set of lessons fits both apps.
//
// A path is the readable place joined by " > ", starting with the pack's name: "Metals > Alloys > Brass". A " > " inside
// a name is written " › ". Every page ends with "(More: call again with offset N.)" when more is left.
//
// The tree comes from the pack's own tree.jsonl, when Models (or anyone) gives one beside facts.jsonl:
//   {"path": "Elements > Metals", "about": "metals and alloys", "order": 1}                 a branch (about, order optional)
//   {"thing": "Iron", "path": "Elements > Metals", "also": ["Materials"], "summary": "...", "id": "Q677",
//    "passages": ["piece-id", ...]}                                                         an item (all but thing and path optional)
// and links from links.jsonl, Lightsmith's own file: {"from": "Iron", "to": "Steel", "why": "made from"}.
// With no tree.jsonl, each thing goes in the branch named by the title of the passage its first fact came from ("Book >
// Chapter > Section"). Nothing here writes a file: the tree is read into memory and kept until a pack file changes.
// No step limit (the owner's rule: no counts that end Bob's job); Bob's loop guards skip repeats instead.
import fs from 'node:fs';
import path from 'node:path';
import { readLines, lowNote, valueOf, propOf } from './knowledge-worker.js';
import { activePacks } from './knowledge-build.js';
import { passageIndex, searchIndex } from './passage-index.js';

export const BROWSE_PAGE = 20, SEARCH_PAGE = 10, FACTS_PAGE = 8, LINKS_PAGE = 10;
export const MAP_BRANCHES = 8, MAP_BRANCHES_BIG = 20, BIG_PACK = 100000;
export const SEP = ' > ';
const MAX_OFFSET = 1e6;
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
// a name inside a path: " > " in it becomes " › " (U+203A), so the path still splits right
export const seg = (s) => clean(s).replace(/\s*>\s*/g, ' \u203a ');
// Names match with their capitals kept ("Radius" and "RADIUS" are two Wikipedia articles), and "_" reads as a space
// (Wikipedia's article names). ekey is that exact match; key, without capitals, is only the fallback when nothing
// matches exactly.
const ekey = (s) => clean(String(s ?? '').replace(/_/g, ' '));
const key = (s) => ekey(s).toLowerCase();
const rawWords = (s) => String(s || '').normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
// Lightsmith's `singular` (knowledge.rs), so "ratings" finds "rating" and "bodies" "body": English's regular endings
// only; a short word, one with a digit, "-ss", "-us", "-is" and a few words that only look plural stay as they are.
const KEEP = new Set('gas bias lens series species physics mathematics always alias atlas canvas pancreas kudos chaos'.split(' '));
export function singular(w) {
  if (w.length < 4 || !/^[\x00-\x7f]+$/.test(w) || !w.endsWith('s') || /(?:ss|us|is)$/.test(w) || KEEP.has(w) || /\d/.test(w)) return w;
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (/(?:sses|shes|ches|xes|zzes)$/.test(w)) return w.slice(0, -2);
  return w.slice(0, -1);
}
// the other ways a word may be written: its singular, or its plural (for the passage index, which keeps words as written)
export function otherNumbers(w) {
  const one = singular(w);
  if (one !== w) return [one];
  if (w.length < 3 || !/^[a-z]+$/.test(w) || (w.endsWith('s') && !w.endsWith('ss'))) return [];
  if (/(?:ss|sh|ch|x|z)$/.test(w)) return [`${w}es`];
  if (w.endsWith('y') && !/(?:ay|ey|oy|uy)$/.test(w)) return [`${w.slice(0, -1)}ies`];
  return [`${w}s`];
}
const words = (s) => rawWords(s).map(singular);
const STOP = new Set('a an the of in on at to for and or is are was were be by with what which who whom whose how when where why does do did from as that this it its about tell me show'.split(' '));
const qwords = (q) => [...new Set(rawWords(q).filter((w) => !STOP.has(w)).map(singular))];
const off = (n) => Math.max(0, Math.min(MAX_OFFSET, Math.floor(Number(n) || 0)));
const more = (next, left) => (left ? `\n(More: call again with offset ${next}.)` : '');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// ---- reading one pack's tree ----
const cache = new Map(); // facts folder -> { stamp, tree }
const stampOf = (files) => files.map((f) => { try { const s = fs.statSync(f); return `${s.size}:${s.mtimeMs}`; } catch { return '-'; } }).join('|');

export function packTree(pk) {
  const fd = pk.folder, pd = path.join(path.dirname(fd), pk.id);
  const files = [path.join(fd, 'facts.jsonl'), path.join(fd, 'tree.jsonl'), path.join(fd, 'links.jsonl'), path.join(pd, 'pieces.jsonl')];
  const stamp = stampOf(files);
  const had = cache.get(fd);
  if (had && had.stamp === stamp) return had.tree;
  const tree = buildTree(pk.name, { facts: readLines(files[0]), tree: readLines(files[1]), links: readLines(files[2]), piecesFile: files[3] });
  cache.set(fd, { stamp, tree });
  return tree;
}

// The tree from plain rows, so tests can pass their own. Built in one pass over each file (Models' Wikipedia tree has
// 273,784 items in 36,814 branches): no step looks through a whole list again.
export function buildTree(packName, { facts = [], tree = [], links = [], piecesFile = '', pieces = null } = {}) {
  const pack = seg(packName) || 'Pack';
  const branches = new Map(), loose = new Map(); // rel path (exact) -> branch; without capitals -> the first such branch
  let seq = 0;
  const made = (name, rel, order) => ({ name, rel, about: '', order, seq: seq++, kids: [], items: [], taken: new Set(), total: 0 });
  branches.set('', made(pack, '', 0)); loose.set('', branches.get(''));
  const branch = (rel) => {
    const parts = String(rel ?? '').split(SEP).map(seg).filter(Boolean);
    let p = '', b = branches.get('');
    for (const part of parts) {
      const np = p ? `${p}${SEP}${part}` : part;
      let c = branches.get(ekey(np));
      if (!c) { c = made(part, np, Infinity); branches.set(ekey(np), c); if (!loose.has(key(np))) loose.set(key(np), c); b.kids.push(c); }
      b = c; p = np;
    }
    return b;
  };
  const items = [];
  // repeats in one branch: "Name (2)". Only the same name with the same capitals is a repeat. An item may share its
  // name with a branch beside it (Models: open means the item, browse the branch).
  const place = (b, it) => {
    const base = seg(it.name);
    let label = base, n = 1;
    while (b.taken.has(ekey(label))) label = `${base} (${++n})`;
    b.taken.add(ekey(label)); b.items.push({ item: it, label });
    return label;
  };
  const at = (b, label) => (b.rel ? `${pack}${SEP}${b.rel}${SEP}${label}` : `${pack}${SEP}${label}`);
  // branch rows first, so the order they give holds wherever their items come in the file
  for (const r of tree) {
    if (!r || r.path === undefined || r.thing !== undefined || r.title !== undefined) continue;
    const b = branch(r.path); if (r.about) b.about = clean(r.about); if (Number.isFinite(r.order)) b.order = r.order;
  }
  for (const r of tree) {
    if (!r || (r.thing === undefined && r.title === undefined)) continue;
    const name = clean(r.thing ?? r.title);
    if (!name) continue;
    const it = { name, id: r.id ? clean(r.id) : '', summary: clean(r.summary), facts: [], passages: Array.isArray(r.passages) ? r.passages.map(String) : [], also: [] };
    const main = branch(r.path || 'Other');
    it.label = place(main, it); it.path = at(main, it.label);
    for (const a of Array.isArray(r.also) ? r.also : []) { const b = branch(a); if (b === main) continue; it.also.push(at(b, place(b, it))); }
    items.push(it);
  }
  const nameExact = new Map(), nameLoose = new Map(), nameCount = new Map();
  const index = (it) => {
    const e = ekey(it.name), l = key(it.name);
    if (!nameExact.has(e)) nameExact.set(e, []); nameExact.get(e).push(it);
    if (!nameLoose.has(l)) nameLoose.set(l, nameExact.get(e));
    nameCount.set(l, (nameCount.get(l) || 0) + 1);
  };
  items.forEach(index);
  // facts go to the item of the same name (capitals kept), else the same name without capitals
  const factsOf = new Map(); // exact thing -> facts, in file order
  for (const f of facts) { const k = ekey(f?.thing); if (!k) continue; if (!factsOf.has(k)) factsOf.set(k, []); factsOf.get(k).push(f); }
  const left = [];
  for (const [k, fs1] of factsOf) {
    const to = nameExact.get(k) || nameLoose.get(k.toLowerCase());
    if (to) for (const it of to) it.facts = it.facts.length ? it.facts.concat(fs1) : fs1; else left.push(fs1);
  }
  // An article's parts, when the tree doesn't list them: Lightsmith's way (#156), an id has the passages <id>-0,
  // <id>-1, ...; else (Wikipedia: no ids) the passages whose title starts with the item's name.
  const src = pieceSource({ piecesFile, pieces });
  const want = items.filter((it) => !it.passages.length);
  if (want.length && src.any()) {
    for (const it of want) {
      if (it.id) for (let n = 0; src.has(`${it.id}-${n}`); n++) it.passages.push(`${it.id}-${n}`);
      if (!it.passages.length) it.passages = src.byName(it.name);
    }
  }
  // things the tree doesn't place: by the title of the passage their first fact came from, else Other
  for (const fs1 of left) {
    const name = clean(fs1[0].thing);
    const main = branch(src.title(String(fs1[0].piece || '')) || 'Other');
    const it = { name, id: '', summary: '', facts: fs1, passages: [], also: [] };
    it.label = place(main, it); it.path = at(main, it.label);
    items.push(it); index(it);
  }
  // counts: items in the branch and under it, each once
  const count = (b) => { const s = new Set(b.items.map((x) => x.item)); for (const k of b.kids) for (const i of count(k)) s.add(i); b.total = s.size; return s; };
  count(branches.get(''));
  // a branch's "order" goes first; branches without one keep the file's order
  const fin = Number.isFinite;
  const byOrder = (x, y) => (fin(x.order) && fin(y.order) ? x.order - y.order : fin(x.order) ? -1 : fin(y.order) ? 1 : 0) || x.seq - y.seq;
  const order = (b) => { b.kids.sort(byOrder); b.kids.forEach(order); };
  order(branches.get(''));
  const byPath = new Map(), byPathLoose = new Map();
  const put = (p, it) => { if (!byPath.has(ekey(p))) byPath.set(ekey(p), it); if (!byPathLoose.has(key(p))) byPathLoose.set(key(p), it); };
  for (const it of items) { put(it.path, it); for (const a of it.also) put(a, it); }
  for (const it of items) it.toks = new Set([...words(it.name), ...words(it.summary), ...it.facts.slice(0, 40).flatMap((f) => words(`${f.property} ${f.value} ${f.unit || ''}`))]);
  const linkRows = links.filter((l) => l && l.from && l.to).map((l) => ({ from: clean(l.from), to: clean(l.to), why: clean(l.why) }));
  const subjects = subjectsOf(pack, items, tree.length > 0, (id) => (pieces ? src.get(id)?.topic : ''), branches);
  return { pack, branches, loose, items, byPath, byPathLoose, nameExact, nameLoose, nameCount, links: linkRows, src, subjects };
}

// ---- subjects (Lightsmith wording version 2, section 2): what a pack's things are filed under before anything else
// ("Medicine"): the first part of a fact's path or topic, or of an article's passage topic. At most 3 a pack, the
// fullest first; none when the only one is the pack's own name; with the pack's own tree.jsonl, only the fullest. Several
// are the pack's top branches of those names; one is the whole pack. ----
export const SUBJECTS = 3;
function subjectsOf(pack, items, ownTree, topicOf, branches) {
  const counts = new Map(), names = new Map();
  for (const it of items) {
    const f = it.facts[0];
    const raw = f ? (f.path ?? f.topic ?? '') : (it.passages[0] ? topicOf(it.passages[0]) || '' : '');
    const sub = clean(String(raw).split(/\s*>\s*/)[0]);
    if (!sub) continue;
    const k = key(sub);
    if (!names.has(k)) names.set(k, sub);
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  let out = [...counts].sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ name: names.get(k), n }));
  if (out.length > SUBJECTS || (out.length === 1 && key(out[0].name) === key(pack))) return [];
  if (ownTree && !items.some((it) => it.facts.length)) return []; // a tree that names every article: nothing to read
  if (ownTree) out = out.slice(0, 1);
  const root = branches.get('');
  return out.map((x) => ({ ...x, b: out.length === 1 ? root : root.kids.find((k) => key(k.name) === key(x.name)) || root }));
}

// ---- the passages: from a list (tests), or an index of where each line of pieces.jsonl starts, read 4 MB at a time,
// so a pack of several gigabytes (Wikipedia) is never read into memory whole. A passage is read when it's opened. ----
const ID_RE = /"id"\s*:\s*("(?:[^"\\]|\\.)*"|-?\d+)/, TITLE_RE = /"title"\s*:\s*("(?:[^"\\]|\\.)*")/;
const first = (title) => ekey(String(title || '').split(SEP)[0]);
export function piecesIndex(file) {
  const ix = { file, at: new Map(), byTitle: new Map() }; // id -> [byte start, length]; first part of the title -> ids
  let fd; try { fd = fs.openSync(file, 'r'); } catch { return ix; }
  const line = (b, s, e, start) => {
    let str = b.toString('utf8', s, e); if (str.endsWith('\r')) str = str.slice(0, -1);
    if (!str.trim()) return;
    let id, title;
    try {
      const m = ID_RE.exec(str); if (m) { id = String(JSON.parse(m[1])); const t = TITLE_RE.exec(str); title = t ? JSON.parse(t[1]) : ''; }
      else { const o = JSON.parse(str); id = o?.id === undefined ? undefined : String(o.id); title = o?.title; }
    } catch { return; }
    if (id === undefined || ix.at.has(id)) return;
    ix.at.set(id, [start, e - s]);
    const k = first(title); if (k) { if (!ix.byTitle.has(k)) ix.byTitle.set(k, []); ix.byTitle.get(k).push(id); }
  };
  try {
    const buf = Buffer.alloc(1 << 22);
    let pos = 0, carry = null, carryAt = 0;
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, pos);
      if (!n) break;
      const chunk = carry ? Buffer.concat([carry, buf.subarray(0, n)]) : buf.subarray(0, n), base = carry ? carryAt : pos;
      let s = 0, i;
      while ((i = chunk.indexOf(10, s)) !== -1) { line(chunk, s, i, base + s); s = i + 1; }
      carry = s < chunk.length ? Buffer.from(chunk.subarray(s)) : null; carryAt = base + s; pos += n;
    }
    if (carry) line(carry, 0, carry.length, carryAt);
  } finally { fs.closeSync(fd); }
  return ix;
}
function readPiece(ix, id) {
  const a = ix.at.get(String(id)); if (!a) return null;
  let fd; try { fd = fs.openSync(ix.file, 'r'); const b = Buffer.alloc(a[1]); fs.readSync(fd, b, 0, a[1], a[0]); return JSON.parse(b.toString('utf8')); } catch { return null; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch {} }
}
export function pieceSource({ piecesFile = '', pieces = null } = {}) {
  let mem = null, ix = null;
  const load = () => {
    if (mem || ix) return;
    if (pieces) { mem = { at: new Map(), byTitle: new Map() }; for (const p of pieces) { if (p?.id === undefined) continue; const id = String(p.id); if (mem.at.has(id)) continue; mem.at.set(id, p); const k = first(p.title); if (k) { if (!mem.byTitle.has(k)) mem.byTitle.set(k, []); mem.byTitle.get(k).push(id); } } }
    else ix = piecesFile ? piecesIndex(piecesFile) : { at: new Map(), byTitle: new Map() };
  };
  const m = () => { load(); return mem || ix; };
  const get = (id) => { load(); return (mem ? mem.at.get(String(id)) : readPiece(ix, id)) || null; };
  return {
    any: () => m().at.size > 0,
    has: (id) => m().at.has(String(id)),
    get,
    file: piecesFile,
    // every passage, when they were handed in (tests, small lesson cases); null when they live in a file
    all: () => (pieces ? (load(), [...mem.at.values()]) : null),
    title: (id) => (id ? clean(get(id)?.title) : ''),
    // the passages of the article with this name: capitals kept, else without them when only one article fits
    byName: (name) => {
      const x = m(), e = ekey(name);
      if (x.byTitle.has(e)) return [...x.byTitle.get(e)];
      if (!x.lower) { x.lower = new Map(); for (const k of x.byTitle.keys()) { const l = k.toLowerCase(); x.lower.set(l, x.lower.has(l) ? null : k); } }
      const k = x.lower.get(e.toLowerCase());
      return k ? [...x.byTitle.get(k)] : [];
    }
  };
}

// ---- finding a path ----
const trees = (cfg) => activePacks(cfg).map((pk) => ({ pk, t: packTree(pk) }));
function resolveParts(all, parts) {
  if (!parts.length) return { root: true };
  const hit = all.find((x) => key(x.t.pack) === key(parts[0]));
  if (!hit) return { missing: parts[0] };
  const t = hit.t, rest = parts.slice(1).join(SEP);
  // an item and a branch may share a path: both come back (open takes the item, browse the branch)
  const item = itemAt(t, `${t.pack}${rest ? SEP + rest : ''}`), b = branchAt(t, rest);
  if (item || b) return { t, item, branch: b, asked: `${t.pack}${SEP}${rest}` };
  // the nearest real branch above it
  for (let n = parts.length - 1; n >= 1; n--) { const up = branchAt(t, parts.slice(1, n).join(SEP)); if (up) return { t, branch: up, near: parts.join(SEP) }; }
  return { t, branch: t.branches.get(''), near: parts.join(SEP) };
}
function resolve(all, p) {
  const raw = String(p || '');
  const r = resolveParts(all, raw.split(SEP).map(seg).filter(Boolean));
  // as Lightsmith: "/" and ">" without spaces work between the parts too, when the path reads right that way
  if ((r.missing || r.near) && /[>/]/.test(raw)) {
    const alt = resolveParts(all, raw.split(/\s*[>/]\s*/).map(seg).filter(Boolean));
    if (!alt.missing && !alt.near && !alt.root) return alt;
  }
  return r;
}
const hasSep = (s) => /[>/]/.test(String(s || ''));
// capitals kept first, then without them
const itemAt = (t, p) => t.byPath.get(ekey(p)) || t.byPathLoose.get(key(p)) || null;
const branchAt = (t, rel) => t.branches.get(ekey(rel)) || t.loose.get(key(rel)) || null;
const named = (t, name) => t.nameExact.get(ekey(name)) || t.nameLoose.get(key(name)) || [];
const full = (t, b) => (b.rel ? `${t.pack}${SEP}${b.rel}` : t.pack);
// An item's facts as lines, a property (and scope) each, as Lightsmith's fact_lines: its values side by side. "sources
// disagree" only when the values come from different sources (version 2, section 9); two values from one source are
// "mass: 1; 2 (Book A)". Lines the sources disagree on come first (Models, #156), so a page break can't hide a value.
// Six values a line at most.
const LINE_VALUES = 6;
const normValue = (f) => key(`${valueOf(f)}`).replace(/[^\p{L}\p{N}.]+/gu, ' ').trim();
function rowsOf(it) {
  if (it.rows) return it.rows;
  const groups = [], at = new Map();
  for (const f of it.facts) {
    const k = key(propOf(f));
    if (!at.has(k)) { at.set(k, []); groups.push(at.get(k)); }
    at.get(k).push(f);
  }
  const rows = [];
  for (const g of groups) {
    const seen = new Set(), vals = g.filter((f) => { const n = normValue(f); if (seen.has(n)) return false; seen.add(n); return true; });
    // as Lightsmith 54aeb4c2 (one_source, conflicts): never when every value comes from one named source; else when two
    // sources (a fact with none is a source of its own) have no value in common, or the pack marked it
    const sources = new Set(g.map((f) => clean(f.source)));
    const one = sources.size === 1 && !sources.has('');
    const sets = new Map();
    g.forEach((f, i) => { const s = clean(f.source) || `\u0000${i}`; if (!sets.has(s)) sets.set(s, new Set()); sets.get(s).add(normValue(f)); });
    const ss = [...sets.values()], differ = ss.some((x, i) => ss.slice(i + 1).some((y) => ![...x].some((v) => y.has(v))));
    const dis = !one && (differ || g.some((f) => f.disputed));
    for (let n = 0; n < vals.length; n += LINE_VALUES) { const r = vals.slice(n, n + LINE_VALUES); r.dis = dis; rows.push(r); }
  }
  rows.sort((x, y) => Number(y.dis) - Number(x.dis)); // stable: file order kept within each kind
  it.rows = rows;
  return rows;
}
const srcOf = (f) => (f.source ? ` (${clean(f.source)})` : '');
const values = (r) => {
  const one = r.every((f) => clean(f.source) === clean(r[0].source));
  const said = one && !r.dis ? `${r.map((f) => `${valueOf(f)}${lowNote(f)}`).join('; ')}${srcOf(r[0])}` : r.map((f) => `${valueOf(f)}${lowNote(f)}${srcOf(f)}`).join(r.dis ? ' / ' : '; ');
  return `${said}${r.dis ? ' (sources disagree)' : ''}`;
};
const rowLine = (r) => `- ${propOf(r[0])}: ${values(r)}`;
const factNote = (it) => {
  if (it.passages.length) return `article, ${plural(it.passages.length, 'part')}`;
  const rows = rowsOf(it), d = rows.filter((r) => r.dis).length;
  return `${plural(rows.length, 'fact')}${d ? `, sources disagree on ${d}` : ''}`;
};
// whether the sources disagree on this fact (a plain query's line)
const disputedFact = (it, f) => rowsOf(it).some((r) => r.dis && key(propOf(r[0])) === key(propOf(f)));
const itemLine = (it, label = it.label, withPath = '') => `- ${withPath || label}${it.summary ? `: ${it.summary}` : ''} (${factNote(it)})`;
const noMore = (o) => `No more (after the first ${o}).`;

// ---- the actions ----
export const MAP_NOTE_CHARS = 1200; // Lightsmith: the map in the turn's note, at most 1,200 characters
export const MAP_HEAD = 'Knowledge map (lookup: browse a path, search, open an item):';
const REST = 'Other packs';
const heading = (sh) => sh.name || REST;
const thingsIn = (t, b) => (b.rel ? b.total : t.items.length);
// The packs by subject, the fullest subject first, and last, with no name, the packs no one subject has. A pack of two or
// three subjects is in each by its branch of that name. Empty when there are fewer than two subjects.
function shelves(list) {
  const out = [], rest = { name: '', places: [] };
  for (const { t } of list) {
    const subs = t.subjects || [];
    if (!subs.length) { rest.places.push({ t, b: t.branches.get('') }); continue; }
    for (const x of subs) {
      let sh = out.find((y) => key(y.name) === key(x.name));
      if (!sh) { sh = { name: x.name.charAt(0).toUpperCase() + x.name.slice(1), places: [] }; out.push(sh); }
      sh.places.push({ t, b: x.b });
    }
  }
  if (out.length < 2) return [];
  for (const sh of out) sh.places.sort((a, b) => thingsIn(b.t, b.b) - thingsIn(a.t, a.b));
  const sum = (sh) => sh.places.reduce((n, p) => n + thingsIn(p.t, p.b), 0);
  out.sort((a, b) => sum(b) - sum(a));
  if (rest.places.length) out.push(rest);
  return out;
}
const shelvesOrAll = (list) => { const v = shelves(list); return v.length ? v : [{ name: '', places: list.map(({ t }) => ({ t, b: t.branches.get('') })) }]; };
const tops = (p) => (p.t.items.length > BIG_PACK ? MAP_BRANCHES_BIG : MAP_BRANCHES);
function mapLine({ t, b }, most) {
  const kids = b.kids.slice(0, most).map((k) => k.name), left = b.kids.length - kids.length;
  return `- ${b.rel ? full(t, b) : t.pack} (${plural(thingsIn(t, b), 'thing')})${kids.length ? `: ${kids.join('; ')}${left > 0 ? `; +${left} more` : ''}` : ''}`;
}
const mapLines = (shs, most) => shs.flatMap((sh) => [...(shs.length > 1 ? [`${heading(sh)}:`] : []), ...sh.places.map((p) => mapLine(p, most(p)))]);
// a subject on one line, with the names of its fullest packs
const shelfLine = (sh, most) => { const names = sh.places.slice(0, most).map((p) => p.t.pack), left = sh.places.length - names.length; return `- ${heading(sh)}: ${names.join('; ')}${left > 0 ? `; +${left} more` : ''}`; };
export function lookupMap(cfg, { all = null, max = 0 } = {}) {
  const list = all || trees(cfg);
  if (!list.length) return '';
  const shs = shelvesOrAll(list);
  if (!max) return `${MAP_HEAD}\n${mapLines(shs, tops).join('\n')}`;
  // beside a message: fewer branches of each pack before any pack is left out, then a line a subject with its packs'
  // names, then the subjects by name alone
  const long = (ls) => MAP_HEAD.length + ls.reduce((n, l) => n + l.length + 1, 0) > max;
  let lines = [];
  for (const most of [MAP_BRANCHES, 4, 2, 0]) { lines = mapLines(shs, (p) => (most === MAP_BRANCHES ? tops(p) : most)); if (!long(lines)) break; }
  if (long(lines) && shs.length > 1) {
    for (const most of [12, 6, 3]) { lines = shs.map((sh) => shelfLine(sh, most)); if (!long(lines)) break; }
    if (long(lines)) lines = [`- Subjects, each a path to browse: ${shs.filter((sh) => sh.name).map(heading).join('; ')}`];
  }
  let out = MAP_HEAD;
  for (let n = 0; n < lines.length; n++) {
    if (out.length + lines[n].length > max) { out += shs.length > 1 ? '\n- more subjects than fit here (lookup with action map)' : `\n- +${lines.length - n} more packs (lookup with action map)`; break; }
    out += `\n${lines[n]}`;
  }
  return out;
}
// The subject a path is or starts with, and what is left of it; a pack of that name comes first
function subjectOf(list, p) {
  const raw = clean(p), at = raw.indexOf(SEP), first = at < 0 ? raw : raw.slice(0, at), left = at < 0 ? '' : raw.slice(at + SEP.length).trim();
  if (!first || list.some(({ t }) => key(t.pack) === key(first))) return null;
  const sh = shelves(list).find((x) => x.name && key(x.name) === key(first));
  return sh ? { sh, left } : null;
}
// One subject's packs
function shelfPage(sh, offset) {
  const n = sh.places.length, o = off(offset);
  if (o && o >= n) return noMore(n);
  const page = sh.places.slice(o, o + BROWSE_PAGE);
  return `${sh.name} (${plural(n, 'pack')})${page.map((x) => `\n${mapLine(x, tops(x))}`).join('')}${more(o + page.length, n > o + page.length)}`;
}
// whether a query is the name of a thing under this place (browse then answers as search inside it)
const underOf = (t, b) => (b.rel ? key(full(t, b)) : '');
const isUnder = (it, under) => !under || [it.path, ...it.also].some((x) => key(x) === under || key(x).startsWith(under + SEP));
const seeks = (places, query) => { const q = key(query); return !!q && places.some(({ t, b }) => q !== key(b.name) && named(t, query).some((it) => isUnder(it, underOf(t, b)))); };

export function lookupBrowse(cfg, { path: p = '', offset = 0, query = '' } = {}, { all = null } = {}) {
  const list = all || trees(cfg);
  if (!list.length) return 'No knowledge pack is in use.';
  // a subject is a heading in the map, and a model takes it for a folder: "Medicine", "Medicine > Pack > Branch"
  const subj = subjectOf(list, p);
  if (subj && !subj.left) return seeks(subj.sh.places, query) ? lookupSearch(cfg, { query, path: subj.sh.name, offset }, { all: list }) : shelfPage(subj.sh, offset);
  if (subj) p = subj.left;
  const r = resolve(list, p);
  // with a query that names a thing in there, browse answers as search inside the path
  if (!r.root && !r.missing && !r.near && r.branch && query && seeks([{ t: r.t, b: r.branch }], query)) return lookupSearch(cfg, { query, path: full(r.t, r.branch), offset }, { all: list });
  if (r.root) return lookupMap(cfg, { all: list });
  if (r.missing) return `No pack called "${r.missing}". The packs in use: ${list.map(({ t }) => t.pack).join('; ')}.`;
  if (r.item && !(r.branch && !r.near)) return lookupOpen(cfg, { path: p }, { all: list });
  const { t, branch: b } = r;
  const rows = [...b.kids.map((k) => ({ k })), ...b.items.map((x) => ({ x }))];
  const o = off(offset), page = rows.slice(o, o + BROWSE_PAGE);
  if (!page.length && rows.length) return noMore(o);
  const head = `${r.near ? `There is no "${clean(p)}". The nearest branch to it:\n` : ''}${full(t, b)} (${plural(b.total, 'thing')})`;
  if (!page.length) return `${head}\nNothing in it.`;
  const out = [head];
  let kind = '';
  page.forEach((row, i) => {
    const n = o + i + 1;
    if (row.k && kind !== 'k') { kind = 'k'; const last = Math.min(o + page.length, b.kids.length); out.push(n === 1 && last === b.kids.length ? 'Branches:' : `Branches ${n}-${last} of ${b.kids.length}:`); }
    if (row.x && kind !== 'x') { kind = 'x'; out.push(`Items ${n - b.kids.length}-${o + page.length - b.kids.length} of ${b.items.length}:`); }
    out.push(row.k ? `- ${row.k.name} (${row.k.total})${row.k.about ? `: ${row.k.about}` : ''}` : itemLine(row.x.item, row.x.label));
  });
  return out.join('\n') + more(o + page.length, rows.length > o + page.length);
}

export const NEAREST = 5;
// ---- what an article's text says (Lightsmith's search, cb73b42) ----
export const SAYS_CHARS = 140, READ_ALL = 3000;
const cut = (x) => (x.length <= SAYS_CHARS ? x : `${x.slice(0, SAYS_CHARS).trimEnd()}...`);
// short words a full stop ends without ending the sentence ("e.g.", "Dr.", "J. Smith")
const SHORT = new Set('e g i e etc dr mr mrs ms st vs no fig cf al approx ca jr sr prof inc ltd co mt'.split(' '));
export function sentencesOf(text) {
  const t = String(text ?? ''), out = [];
  let from = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    let ends = c === '\n';
    if (!ends && (c === '.' || c === '?' || c === '!') && /\s/.test(t[i + 1] || '')) {
      const before = (t.slice(Math.max(0, i - 6), i).match(/[\p{L}]+$/u) || [''])[0];
      ends = !(c === '.' && (before.length === 1 || SHORT.has(before.toLowerCase())));
    }
    if (ends) { out.push(t.slice(from, i + 1).trim()); from = i + 1; }
  }
  out.push(t.slice(from).trim());
  return out.filter(Boolean);
}
// The sentence with the most of the asked words (words not in the item's own name first), and the short ones around
// it while the line holds 140 characters: "Lorgul is a county of lakes. Its capital is Kelvane." shown half reads as all.
// Lightsmith c5f86bde: a line that isn't all the item says ends with "..." ("a b c ..." when whole sentences were
// left out), and the reply then says these are excerpts.
export const CUT = '...', EXCERPTS = '(These are excerpts. Open an item to see all of it.)';
export function saysOf(text, q, name = '', parts = 1) {
  const ss = sentencesOf(text);
  if (!ss.length) return '';
  const qs = new Set(q), own = new Set(words(name));
  const score = (x) => { const w = new Set(words(x)); let a = 0, b = 0; for (const k of qs) if (w.has(k)) { b++; if (!own.has(k)) a++; } return [a, b]; };
  let best = 0, bs = score(ss[0]);
  for (let i = 1; i < ss.length; i++) { const sc = score(ss[i]); if (sc[0] > bs[0] || (sc[0] === bs[0] && sc[1] > bs[1])) { best = i; bs = sc; } }
  const long = (a, b) => ss.slice(a, b).reduce((n, x) => n + x.length + 1, 0) > SAYS_CHARS;
  let a = best, b = best + 1;
  while (b < ss.length && !long(a, b + 1)) b++;
  while (a > 0 && !long(a - 1, b)) a--;
  const part = cut(ss.slice(a, b).join(' '));
  return (a === 0 && b === ss.length && parts < 2) || part.endsWith(CUT) ? part : `${part} ${CUT}`;
}
// The item a passage belongs to: the item that lists it, else "<id>-<n>" of an item's id, else its title's first part.
function pieceItem(t, pc) {
  if (!t.byPiece) { t.byPiece = new Map(); t.byId = new Map(); for (const it of t.items) { for (const id of it.passages) if (!t.byPiece.has(id)) t.byPiece.set(id, it); if (it.id && !t.byId.has(it.id)) t.byId.set(it.id, it); } }
  const id = String(pc?.id ?? '');
  const it = t.byPiece.get(id) || t.byId.get(id.replace(/-\d+$/, ''));
  if (it) return it;
  const n = named(t, String(pc?.title || '').split(SEP)[0]).filter((x) => x.passages.length);
  return n[0] || null;
}
// item -> { text, words } of its passage that holds the most asked words. Inside a branch of up to 3,000 items its
// passages are read one by one; else the pack's word index (made the first time, passage-index.js).
function textHits(t, q, under) {
  const out = new Map(), qs = new Set(q);
  const take = (it, pc) => {
    if (!it || !pc?.text) return;
    const w = new Set(words(`${pc.title || ''} ${pc.text}`).filter((x) => qs.has(x)));
    if (!w.size) return;
    const had = out.get(it);
    if (!had || w.size > had.words.size) out.set(it, { text: String(pc.text), words: w });
  };
  const inside = under ? t.items.filter((it) => it.passages.length && [it.path, ...it.also].some((x) => key(x) === under || key(x).startsWith(under + SEP))) : null;
  const mem = t.src?.all?.();
  if (inside && inside.length <= READ_ALL) { for (const it of inside) for (const id of it.passages) take(it, t.src.get(id)); return out; }
  if (mem) { for (const pc of mem) take(pieceItem(t, pc), pc); return out; }
  const db = t.src?.file ? passageIndex(t.src.file) : null;
  for (const pc of searchIndex(db, [...new Set(q.flatMap((w) => [w, ...otherNumbers(w)]))], inside ? 2000 : 400)) take(pieceItem(t, pc), pc);
  return out;
}

// A search line, as Lightsmith: the item's path, then the fact that has the most of the asked words (its values side by
// side when the sources disagree), so the brain sees why it came up without opening it.
function hitLine(h, q) {
  const it = h.it, qs = new Set(q), hit = (txt) => words(txt).filter((w) => qs.has(w)).length;
  let best = null, most = 0;
  const rows = rowsOf(it);
  for (const r of rows) { const c = hit(`${r[0].property} ${r[0].scope || ''} ${r.map((f) => `${f.value} ${f.unit || ''}`).join(' ')}`); if (c > most) { most = c; best = r; } }
  if (!best && it.passages.length) {
    const says = saysOf(h.text ?? (it.passages[0] && h.t?.src?.get(it.passages[0])?.text) ?? '', q, it.name, it.passages.length);
    if (says) return { line: `- ${h.at}: ${says} (${factNote(it)})`, excerpt: says.endsWith(CUT) };
  }
  // as Lightsmith: an item found by its name alone shows its first fact
  if (!best && rows.length) best = rows[0];
  if (!best) return { line: itemLine(it, it.label, h.at), excerpt: rows.length > 1 };
  return { line: `- ${h.at}: ${propOf(best[0])}: ${values(best)} (${factNote(it)})`, excerpt: rows.length > 1 };
}
// Found items' lines, and under them that they are excerpts when any line is only part of its item
function hitLines(hs, q) {
  const ls = hs.map((h) => hitLine(h, q));
  return [...ls.map((x) => x.line), ...(ls.some((x) => x.excerpt) ? [EXCERPTS] : [])];
}
// the words of an item's sources and of its pack, once per item
const sourceWords = (t, it) => it.srcWords || (it.srcWords = new Set(words(`${t.pack} ${[...new Set(it.facts.map((f) => f.source || ''))].join(' ')}`)));
// Items found for the words, best first, each { it, at, s, have, t, text }; `scope` as lookupSearch makes it
function searchHits(scope, q) {
  const hits = [];
  for (const { t, under } of scope) {
    const n = t.items.length, df = new Map();
    for (const w of q) df.set(w, t.items.reduce((a, it) => a + (it.toks.has(w) ? 1 : 0), 0));
    const said = textHits(t, q, under);
    for (const it of t.items) {
      const paths = [it.path, ...it.also];
      const at = under ? paths.find((x) => key(x) === under || key(x).startsWith(under + SEP)) : it.path;
      if (!at) continue;
      // #156 (as Lightsmith): the names of the branches an item sits in count as said of it, so "Ostmor county
      // capital" inside "Towns > Ostmor" finds Ostmor's capital
      const name = new Set(words(it.name)), place = new Set(words(at.split(SEP).slice(1, -1).join(' ')));
      let s = 0, have = 0, src = 0;
      for (const w of q) {
        const idf = Math.log(1 + n / (1 + (df.get(w) || 0)));
        const txt = said.get(it)?.words.has(w);
        if (name.has(w)) { s += 3 * idf; have++; } else if (it.toks.has(w)) { s += idf; have++; } else if (txt) { s += 0.8 * idf; have++; } else if (place.has(w)) { s += 0.5 * idf; have++; } else if (sourceWords(t, it).has(w)) src++;
      }
      // as the plain lookup: words that only name the item's sources or its pack ("Army automotive manual") don't count
      // as missing, once two words are its own
      if (have >= 2 && have + src === q.length) have = q.length;
      if (s > 0) hits.push({ it, at, s, have, t, text: said.get(it)?.text });
    }
  }
  return hits.sort((a, b) => b.have - a.have || b.s - a.s || a.at.localeCompare(b.at));
}
export function lookupSearch(cfg, { query = '', path: p = '', offset = 0 } = {}, { all = null } = {}) {
  const list = all || trees(cfg);
  if (!list.length) return 'No knowledge pack is in use.';
  const q = qwords(query);
  if (!q.length) return 'search needs a query.';
  let scope = list.map(({ t }) => ({ t, under: '' })), where = '';
  const subj = subjectOf(list, p);
  if (subj && !subj.left) { scope = subj.sh.places.map(({ t, b }) => ({ t, under: underOf(t, b) })); where = ` in ${subj.sh.name}`; p = ''; } else if (subj) p = subj.left;
  if (String(p || '').trim()) {
    const r = resolve(list, p);
    if (r.missing) return `No pack called "${r.missing}". The packs in use: ${list.map(({ t }) => t.pack).join('; ')}.`;
    if (!r.root) { const under = r.item && !r.branch ? r.item.path : full(r.t, r.branch); scope = [{ t: r.t, under: key(under) }]; where = ` in ${under}`; }
  }
  const hits = searchHits(scope, q);
  const asked = clean(query), o = off(offset);
  if (!hits.length) return `Nothing found for "${asked}"${where}. Try other words, or browse a branch.`;
  // nothing has every word: say so, and give the nearest instead of "nothing", a page at a time (later pages:
  // 'Nearest to "q", 11-20:', Lightsmith version 2, section 4)
  if (hits[0].have < q.length) {
    const near = hits.slice(o, o + SEARCH_PAGE);
    if (!near.length) return noMore(hits.length);
    return [o ? `Nearest to "${asked}"${where}, ${o + 1}-${o + near.length}:` : `Nothing has all of "${asked}"${where}. Nearest:`, ...hitLines(near, q)].join('\n') + more(o + near.length, hits.length > o + near.length);
  }
  // Lightsmith c5f86bde: an item the words name whole goes first, then the items the words name in full ("Britraeck
  // Cross elevation" asks about Britraeck Cross, not Chestunn Cross)
  let all1 = hits.filter((h) => h.have === q.length);
  const named1 = new Set(scope.flatMap(({ t }) => namesIn(t, query, '').flatMap((nm) => named(t, nm))));
  const whole = all1.filter((h) => key(h.it.name) === key(query)), byName = hits.filter((h) => !whole.includes(h) && named1.has(h.it));
  all1 = [...whole, ...byName, ...all1.filter((h) => !whole.includes(h) && !byName.includes(h))];
  const page = all1.slice(o, o + SEARCH_PAGE);
  if (!page.length) return noMore(all1.length);
  return [`Found for "${asked}"${where}, ${o + 1}-${o + page.length}:`, ...hitLines(page, q), ...(o ? [] : manyIn(all1, page.length, scope))].join('\n') + more(o + page.length, all1.length > o + page.length);
}
// Where the rest are, when more was found than shown: the places that hold at least 5 of the first 40, 3 at most
// (version 2, section 4; not under "Nothing has all of")
export const MANY_FOUND = 40, MANY_IN = 5, MANY_PLACES = 3;
function manyIn(found, shown, scope) {
  const first = found.slice(0, MANY_FOUND);
  if (first.length <= shown) return [];
  const here = new Set(scope.map((x) => x.under).filter(Boolean)), homes = new Map();
  for (const h of first) { const home = h.at.split(SEP).slice(0, -1).join(SEP); if (here.has(key(home))) continue; homes.set(home, (homes.get(home) || 0) + 1); }
  const said = [...homes].filter(([, n]) => n >= MANY_IN).sort((a, b) => b[1] - a[1]).slice(0, MANY_PLACES).map(([b, n]) => `${b} (${n})`);
  return said.length ? [`(Of the first ${first.length} found, many are in: ${said.join('; ')}. To search one of these, give it as path.)`] : [];
}

// #156: the first page of open ends with up to 5 links, after the More line, so following a few needs no related
// call; related has them all.
export const OPEN_LINKS = 5;
const openLinks = (t, it, text = '') => { const l = linksOf(t, it, undefined, text); return (l.length ? `\nLinks:\n${l.slice(0, OPEN_LINKS).map((x) => linkLine(t, x)).join('\n')}${l.length > OPEN_LINKS ? `\n(+${l.length - OPEN_LINKS} more: related)` : ''}` : '') + kindsSaid(t, it); };
const lastPart = (title) => { const s = clean(title).split(SEP); return s[s.length - 1] || ''; };
// A part's name, as Lightsmith: the last part of its title, without the article's name before a colon (Models:
// "4: Applications", not "4: Perfect graph theorem: Applications")
const partName = (title, own) => { const l = lastPart(title), i = l.indexOf(': '); if (i > 0 && (ekey(l.slice(0, i)) === ekey(own) || key(l.slice(0, i)) === key(own))) return l.slice(i + 2).trim(); return i > 0 && l.slice(i + 2).trim() ? l.slice(i + 2).trim() : l; };
// Lightsmith shows the first 39 parts, then "- +N more"; parts in a row with the same name are one line ("3-4: Applications")
export const PARTS = 40;
function partList(names) {
  const shown = names.slice(0, PARTS - 1), out = [];
  for (let i = 0; i < shown.length;) { let j = i; while (j + 1 < shown.length && shown[j + 1] === shown[i]) j++; out.push(`- ${i === j ? i + 1 : `${i + 1}-${j + 1}`}: ${shown[i]}`); i = j + 1; }
  if (names.length > shown.length) out.push(`- +${names.length - shown.length} more`);
  return out.join('\n');
}
const sourceLine = (x) => { const s = clean(x?.source || x?.book || ''); return s ? `\nSource: ${s}` : ''; };

export function lookupOpen(cfg, { path: p = '', title = '', offset = 0, part = 0 } = {}, { all = null } = {}) {
  const list = all || trees(cfg);
  if (!list.length) return 'No knowledge pack is in use.';
  { const subj = subjectOf(list, p); if (subj && !subj.left) return shelfPage(subj.sh, offset); if (subj) p = subj.left; }
  const asked = clean(p || title);
  if (!asked) return 'open needs a path (or a title).';
  const r = hasSep(asked) ? resolve(list, asked) : null;
  let t = r?.t, it = r?.item, lead = '';
  if (r && !it && r.branch && !r.near) return lookupBrowse(cfg, { path: asked, offset }, { all: list });
  if (!it) {
    // a bare name, or the last part of a path that isn't there: open it when only one item has that name
    const name = hasSep(asked) ? asked.split(/\s*[>/]\s*/).pop() : asked;
    let same = list.flatMap(({ t: x }) => x.items.filter((i) => key(i.name) === key(name) || key(i.label) === key(name)).map((i) => ({ t: x, it: i })));
    const exact = same.filter((x) => ekey(x.it.name) === ekey(name) || ekey(x.it.label) === ekey(name));
    if (same.length > 1 && exact.length === 1) same = exact; // "Radius" and "RADIUS": the capitals choose
    if (same.length === 1) { ({ t, it } = same[0]); if (hasSep(asked)) lead = `There is no "${asked}". The nearest to it:\n`; }
    else if (same.length > 1) return [`Several items are called "${name}"; open one by its path:`, ...same.slice(0, SEARCH_PAGE).map((x) => itemLine(x.it, x.it.label, x.it.path))].join('\n') + (same.length > SEARCH_PAGE ? `\n(+${same.length - SEARCH_PAGE} more: use search with a path)` : '');
    else {
      // the items whose names the words hold ("Steel alloy" names Steel)
      const k = ` ${key(asked).replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
      const names = list.flatMap(({ t: x }) => x.items.filter((i) => { const n = key(i.name).replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); return n.length >= 3 && k.includes(` ${n} `); })).slice(0, NEAREST);
      if (names.length) return [`Nothing found for "${asked}". Items it names:`, ...names.map((i) => `- ${i.path}`)].join('\n');
      return `Nothing found for "${asked}". Copy a path from a reply, or search by words.`;
    }
  }
  const also = it.also.length ? `\nAlso in: ${it.also.map((a) => a.split(SEP).slice(0, -1).join(SEP)).join('; ')}` : '';
  // Lightsmith: an article's parts by offset (the opening passage is offset 0, the parts after it 1, 2, ...); Bob's
  // older "part N" (counted from the opening passage, 1) still works
  const o = Number(part) >= 1 ? Math.floor(Number(part)) - 1 : off(offset);
  if (it.passages.length) {
    // the opening passage, and the titles of the first parts (a list of 40), read only as far as they are shown
    const ids = it.passages, rest = ids.length - 1, read = (id) => t.src.get(id) || { id, title: '', text: '' };
    const name = (x, i) => partName(x.title, it.name) || `part ${i}`;
    if (o >= 1) {
      if (o > rest) return noMore(rest);
      const x = read(ids[o]);
      return `${lead}${it.path} (part ${o} of ${rest}: ${name(x, o)})\n${clean(x.text) || '(this part has no text)'}${sourceLine(x)}${more(o + 1, o < rest)}`;
    }
    const x = read(ids[0]);
    const names = ids.slice(1, PARTS).map((id, i) => name(read(id), i + 1)).concat(Array(Math.max(0, rest - (PARTS - 1))).fill(''));
    return `${lead}${it.path} (${plural(ids.length, 'part')})${also}\n${clean(x.text) || '(this part has no text)'}${sourceLine(x)}${rest ? `\nParts:\n${partList(names)}` : ''}${more(1, rest > 0)}${openLinks(t, it, x.text)}`;
  }
  const rows = rowsOf(it);
  if (!rows.length) return `${lead}${it.path}${it.summary ? `: ${it.summary}` : ''}${also}\n(no facts kept for it)${openLinks(t, it)}`;
  const page = rows.slice(o, o + FACTS_PAGE);
  if (!page.length) return noMore(rows.length);
  return `${lead}${it.path} (${plural(rows.length, 'fact')}, ${o + 1}-${o + page.length})${also}\n${page.map(rowLine).join('\n')}${more(o + page.length, rows.length > o + page.length)}${o ? '' : openLinks(t, it)}`;
}

export function lookupRelated(cfg, { path: p = '', title = '', query = '', offset = 0 } = {}, { all = null } = {}) {
  const list = all || trees(cfg);
  if (!list.length) return 'No knowledge pack is in use.';
  { const subj = subjectOf(list, p); if (subj && !subj.left) return shelfPage(subj.sh, offset); if (subj) p = subj.left; }
  const asked = clean(p || title);
  if (!asked) return 'related needs a path.';
  let t = null, it = null;
  const r = hasSep(asked) ? resolve(list, asked) : null;
  if (r?.item) ({ t, item: it } = r);
  else { const same = list.flatMap(({ t: x }) => named(x, asked).map((i) => ({ t: x, it: i }))); if (same.length === 1) ({ t, it } = same[0]); }
  if (!it) return `Nothing found for "${asked}". Copy a path from a reply, or search by words.`;
  const kind = ofKind(t, it, query, offset);
  if (kind) return kind;
  // links that fit the question come first; none are dropped
  const q = qwords(query);
  const fits = (other) => !q.length || q.some((w) => other.toks?.has(w) || words(other.why || '').includes(w));
  const dir = it.path.split(SEP).slice(0, -1).join(SEP);
  const b = branchAt(t, dir.split(SEP).slice(1).join(SEP));
  const sibs = (b?.items || []).filter((x) => x.item !== it).map((x) => ({ x, ok: fits(x.item) })).sort((a, c) => Number(c.ok) - Number(a.ok));
  const links = linksOf(t, it, fits);
  const o = off(offset), page = links.slice(o, o + LINKS_PAGE);
  if (o && !page.length) return noMore(links.length);
  const shown = sibs.slice(0, LINKS_PAGE);
  const out = [`Next to ${it.label} in ${dir.split(SEP).pop()}: ${shown.length ? shown.map((s) => s.x.label).join(', ') : 'nothing else'}${sibs.length > shown.length ? ` (+${sibs.length - shown.length} more: browse ${dir})` : ''}`];
  out.push(links.length ? 'Links:' : 'Links: none kept for it.');
  for (const l of page) out.push(`- ${l.incoming ? `${seg(l.name)} -> ${it.label}` : `${it.label} -> ${seg(l.name)}`} (${whyOf(l)})`);
  return out.join('\n') + more(o + page.length, links.length > o + page.length) + (o ? '' : kindsSaid(t, it));
}

// An item's links, both ways: links.jsonl, and a fact whose value is another item's name. What it names comes before
// what names it; `fits` ranks the ones that fit the question first (none are dropped).
// Names in an article's text that are items, as links "named here" (Models, #156: Lightsmith's found 303 of 694 right
// once section headings were left out). Bob's name rule: an item's whole name, capitals as written, in a run of up to
// five words with no full stop or comma inside it; one-word names of fewer than 3 letters and asking words don't count.
export const TEXT_LINKS = 40;
export function namesIn(t, text, own) {
  const out = [], seen = new Set([ekey(own)]);
  const ws = [...String(text ?? '').matchAll(/[\p{L}\p{N}][\p{L}\p{N}'_-]*/gu)];
  for (let i = 0; i < ws.length && out.length < TEXT_LINKS; i++) {
    for (let n = Math.min(5, ws.length - i); n >= 1; n--) {
      const a = ws[i].index, e = ws[i + n - 1].index + ws[i + n - 1][0].length, run = String(text).slice(a, e);
      if (/[.,;:!?()\n]/.test(run) || (n === 1 && (run.length < 3 || STOP.has(run.toLowerCase())))) continue;
      const hit = t.nameExact.get(ekey(run));
      if (!hit?.length || seen.has(ekey(run))) continue;
      seen.add(ekey(run)); out.push(hit[0].name); i += n - 1; break;
    }
  }
  return out;
}
// Facts of other items whose whole value is this item ("works in: Cytoplasm"), found once a pack and kept
function incoming(t, it) {
  if (!t.byValue) {
    t.byValue = new Map();
    for (const o of t.items) for (const f of o.facts) { const to = named(t, valueOf(f))[0]; if (!to || to === o) continue; if (!t.byValue.has(to)) t.byValue.set(to, []); t.byValue.get(to).push({ it: o, prop: clean(propOf(f)) }); }
  }
  return t.byValue.get(it) || [];
}
// Lightsmith version 2, sections 5 and 6: past 50 such links, their kinds, the most first, 8 shown
export const KINDS = 50, KINDS_SHOWN = 8;
function kindsOf(t, it) {
  const out = [], seen = new Set();
  for (const x of incoming(t, it)) {
    const k = key(x.prop), d = `${k}|${x.it.name}`;
    if (seen.has(d)) continue; seen.add(d);
    const y = out.find((z) => key(z.name) === k);
    if (y) { y.n++; y.its.push(x.it); } else out.push({ name: x.prop, n: 1, its: [x.it] });
  }
  return out.sort((a, b) => b.n - a.n || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}
function kindLines(t, it) {
  const kinds = kindsOf(t, it);
  if (kinds.reduce((n, k) => n + k.n, 0) <= KINDS) return '';
  const left = kinds.length - KINDS_SHOWN;
  return kinds.slice(0, KINDS_SHOWN).map((k) => `\n- ${k.name} (${k.n})`).join('') + (left > 0 ? `\n- +${left} more kinds` : '');
}
const kindsSaid = (t, it) => { const l = kindLines(t, it); return l ? `\nLinked to ${it.label}, by kind (related, with a kind as query, lists them):${l}` : ''; };
// related with a kind as query: the things linked by it, else (where kinds are listed) the item's own fact of that name,
// else that there is none; null when the query is no kind and kinds aren't listed (the query then ranks links as before)
function ofKind(t, it, kind, offset) {
  if (!clean(kind) || key(kind) === key(it.name)) return null;
  const kinds = kindsOf(t, it), asked = qwords(kind);
  const k = kinds.find((x) => key(x.name) === key(kind)) || kinds.find((x) => asked.length && asked.every((w) => words(x.name).includes(w)));
  if (k) {
    const o = off(offset);
    if (o >= k.n) return noMore(k.n);
    const its = [...k.its].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)), here = its.slice(o, o + SEARCH_PAGE);
    return `Linked to ${it.label} by "${clean(k.name)}", ${o + 1}-${o + here.length} of ${its.length}:${here.map((x) => `\n- ${x.label}`).join('')}${more(o + here.length, its.length > o + here.length)}`;
  }
  const lines = kindLines(t, it);
  if (!lines) return null;
  const own = rowsOf(it).filter((r) => key(propOf(r[0])) === key(kind));
  if (own.length) return `${it.path}${own.map((r) => `\n${rowLine(r)}`).join('')}`;
  return `No links of the kind "${clean(kind)}" to ${it.label}. Its kinds:${lines}`;
}
function linksOf(t, it, fits = () => true, text = null) {
  const nk = ekey(it.name), links = [], had = new Set();
  const add = (name, why, incoming) => { const other = named(t, name)[0]; const k = `${ekey(name)}|${incoming}`; if (other === it || had.has(k)) return; had.add(k); links.push({ name: clean(name), why: clean(why), incoming, other, ok: fits({ toks: other?.toks, why }) }); };
  for (const l of t.links) { if (ekey(l.from) === nk) add(l.to, l.why, false); else if (ekey(l.to) === nk) add(l.from, l.why, true); }
  for (const f of it.facts) if (named(t, f.value).length) add(f.value, f.property, false);
  for (const x of incoming(t, it)) add(x.it.name, x.prop, true);
  if (it.passages.length) for (const n of namesIn(t, text ?? t.src?.get(it.passages[0])?.text ?? '', it.name)) add(n, '', false);
  return links.sort((a, c) => Number(c.ok) - Number(a.ok) || Number(a.incoming) - Number(c.incoming));
}
// A link's reason, as Lightsmith: the one from links.jsonl (or the fact's property), else "named here" or "names it"
const whyOf = (l) => l.why || (l.incoming ? 'names it' : 'named here');
// One link on open, the look shared with Lightsmith: "- Steel (used in)". A name more than one item has gets its
// branch, so open by bare name or path both work.
function linkLine(t, l) {
  const many = l.other && (t.nameCount.get(key(l.name)) || 0) > 1;
  return `- ${seg(l.name)} (${whyOf(l)})${many ? ` in ${l.other.path.split(SEP).slice(0, -1).join(SEP)}` : ''}`;
}

// Models (#156): every new screen, page or part is progress, so a long walk (four facts by browsing alone take 20 to 24
// calls) never trips Bob's no-progress guard. Only the same call and page again (the guard sees the same words), or a
// page past the end of a list, is none. This is the reply past the end.
export const PAST_END = /^No more \(after the first \d+\)\.$/;
export const pastEnd = (text) => PAST_END.test(String(text ?? '').replace(/\[Outside text[^\]]*\]/g, '').trim());

// A query and no action, as Lightsmith: the facts that fit best, one a line, best first, 8 a page, then the links of
// the best thing.
export const FIND_PAGE = 8;
export function lookupFind(cfg, { query = '', offset = 0 } = {}, { all = null } = {}) {
  if (!clean(query)) return 'lookup needs a query.';
  const list = all || trees(cfg);
  if (!list.length) return 'No knowledge pack is in use.';
  const q = qwords(query), asked = clean(query), web = !!cfg?.webSearch;
  // Lightsmith 3f99817 (Models, #156): when nothing fits, the nearest five as search shows them, and what to do next
  const nothing = `Nothing found for "${asked}". Try once with fewer words, then ${web ? 'look it up with web_search. If the web has nothing either, say you don\'t know rather than guess.' : 'say you don\'t know rather than guess.'}`;
  if (!q.length) return nothing;
  // one word count over every pack in use, so a small pack's facts weigh the same as a big one's; a fact two items
  // share word for word shows once
  const df = new Map(), all2 = [], seen = new Set();
  for (const { t } of list) for (const it of t.items) for (const f of it.facts) {
    const k = `${key(it.label)}|${key(propOf(f))}|${key(valueOf(f))}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const th = new Set(words(it.name)), rest = new Set(words(`${f.property} ${f.scope || ''} ${f.value} ${f.unit || ''}`)), from = new Set(words(`${f.source || ''} ${t.pack}`));
    all2.push({ it, f, th, rest, from, t });
    for (const w of new Set([...th, ...rest])) df.set(w, (df.get(w) || 0) + 1);
  }
  const idf = (w) => Math.log(1 + all2.length / (1 + (df.get(w) || 0)));
  const qs = new Set(q), hits = [];
  // Lightsmith 39e7eca: a thing the words name in full, in any order ("Arabidopsis zinc finger protein WIP4 length
  // amino acids"), is what they ask about, before a shorter name in them (Amino Acids)
  const fullNamed = (x) => x.th.size >= 3 && [...x.th].every((w) => qs.has(w));
  for (const x of all2) {
    let s = 0, have = 0, src = 0;
    for (const w of q) { if (x.th.has(w)) { s += 2 * idf(w); have++; } else if (x.rest.has(w)) { s += idf(w); have++; } else if (x.from.has(w)) src++; }
    // a fact fits when it has every word; words that only name its source or pack don't count against it, once two
    // words are its own
    const fits = have === q.length || (have >= 2 && have + src === q.length);
    if (fullNamed(x)) { const beyond = q.filter((w) => !x.th.has(w)); const m = 4 * beyond.filter((w) => words(x.f.property).includes(w)).length + beyond.filter((w) => words(`${x.f.value} ${x.f.unit || ''}`).includes(w)).length; hits.push({ ...x, s: 100 + x.th.size + m }); continue; }
    if (fits && s > 0) hits.push({ ...x, s });
  }
  hits.sort((a, b) => b.s - a.s);
  const o = off(offset);
  if (!hits.length) {
    if (o) return noMore(o);
    const near = searchHits(list.map(({ t }) => ({ t, under: '' })), q).slice(0, NEAREST);
    if (!near.length) return nothing;
    // Lightsmith 3a9ec9b7: a near item that has every word is "Nearest to", not "Nothing has all of"
    return [near[0].have === q.length ? `Nearest to "${asked}":` : `Nothing has all of "${asked}". Nearest:`, ...hitLines(near, q), `(If one fits, open it. If not, try once with fewer words, then ${web ? 'look it up with web_search. If the web has nothing either, say you don\'t know rather than guess.' : 'say you don\'t know rather than guess.'})`].join('\n');
  }
  // a query that is a thing's whole name: up to five of its own facts first (what it is, and what it is a kind of, at
  // the top), and how many more it has
  const thing = list.flatMap(({ t }) => named(t, asked).map((it) => ({ t, it })))[0];
  let order = hits;
  if (thing) {
    const kind = (f) => /^(?:is an?|instance of|subclass of|kind of|a kind of|type|what it is|is)$/i.test(clean(f.property));
    const own = hits.filter((h) => h.it === thing.it), lead = [...own.filter((h) => kind(h.f)), ...own.filter((h) => !kind(h.f))].slice(0, 5);
    order = [...lead, ...hits.filter((h) => !lead.includes(h))];
  }
  const page = order.slice(o, o + FIND_PAGE);
  if (!page.length) return noMore(o);
  const line = (h, i) => `${o + i + 1}. ${h.it.label}: ${propOf(h.f)} = ${valueOf(h.f)}${disputedFact(h.it, h.f) ? ' (sources disagree on this; check the others)' : ''}${lowNote(h.f)}.${h.f.source ? ` Source: ${clean(h.f.source)} (${h.t.pack} > ${clean(h.f.source)})` : ''}`;
  let tail = '';
  if (thing) {
    const ownAll = thing.it.facts.length, shown = order.slice(0, o + page.length).filter((h) => h.it === thing.it).length;
    const others = order.slice(o + page.length).some((h) => h.it !== thing.it);
    tail = `${others ? more(o + page.length, true) : ''}${ownAll > shown ? `\n(+${ownAll - shown} more: open ${thing.it.label})` : ''}`;
  } else tail = more(o + page.length, order.length > o + page.length);
  return `From your knowledge packs (facts, best first):\n${page.map(line).join('\n')}${tail}${o ? '' : openLinks(page[0].t, page[0].it)}`;
}

// What the app adds by itself to a lookup reply, as Lightsmith: the question again every 5th lookup of a turn, and from
// the 40th a reminder of how many places he has looked at (he can still look).
// Lightsmith version 2, section 7: after every open reply and every 5th lookup; a long message keeps its end, where
// the ask usually is
export const ASKED_CHARS = 200;
export function lookupAside(n, question, args = {}) {
  const out = [], q = clean(question);
  let act = '';
  try { act = String((typeof args === 'string' ? JSON.parse(args || '{}') : args || {}).action || '').toLowerCase(); } catch {}
  if (q && n > 0 && (n % 5 === 0 || act === 'open')) out.push(`(The question: ${q.length > ASKED_CHARS ? `...${q.slice(-ASKED_CHARS).trimStart()}` : q})`);
  if (n >= 40) out.push(`(You have looked at ${n} places. Answer with what you have, or say what is missing.)`);
  return out.length ? `\n${out.join('\n')}` : '';
}

export const LOOKUP_ACTIONS = ['map', 'browse', 'search', 'open', 'related'];
export function lookupTool(getCfg) {
  const C = () => (typeof getCfg === 'function' ? getCfg() : getCfg);
  return {
    // the arguments and their words as Lightsmith's lookup (cb73b42); Bob's older part and title still work
    schema: { type: 'function', function: { name: 'lookup', description: 'Look up reference knowledge in your packs. Use it before answering about their subjects. The library can also be gone through like folders, with action. If it finds nothing, use web_search.', parameters: { type: 'object', properties: {
      action: { type: 'string', enum: LOOKUP_ACTIONS, description: 'Leave out to look up query. map: all packs. browse: the branches and items at path. search: items matching query, inside path if given. open: everything on the item at path. related: its neighbours and links, or with query the links of that kind' },
      offset: { type: 'integer', description: 'For the next page, the number the last page gave' },
      path: { type: 'string', description: 'A subject, a branch or an item as a reply writes it (Pack > Branch > Item), or an item\'s name' },
      query: { type: 'string', description: 'What to look up, in a few key words (names, numbers)' } } } } },
    run(a = {}) {
      const cfg = C();
      if (!cfg) return 'Knowledge isn\'t ready yet. Try again in a moment.';
      const act = String(a.action || '').toLowerCase();
      try {
        if (!act) return a.path || a.title ? lookupBrowse(cfg, { ...a, path: a.path || a.title }) : lookupFind(cfg, a);
        if (act === 'map') return lookupMap(cfg) || 'No knowledge pack is in use.';
        if (act === 'browse') return lookupBrowse(cfg, a);
        if (act === 'search') return lookupSearch(cfg, a);
        if (act === 'open') return lookupOpen(cfg, a);
        if (act === 'related') return lookupRelated(cfg, a);
        return `action must be one of: ${LOOKUP_ACTIONS.join(', ')}.`;
      } catch (e) { return `Error: ${String(e?.message || e).slice(0, 200)}`; }
    },
    summary: (a = {}) => {
      const act = String(a.action || 'search'), at = clean(a.path || a.title);
      const pg = Number(a.part) > 0 ? ` part ${Math.floor(a.part)}` : Number(a.offset) > 0 ? ` (from ${Math.floor(a.offset)})` : '';
      return `knowledge: ${act}${a.query ? ` "${clean(a.query).slice(0, 80)}"` : ''}${at ? ` ${at.slice(0, 120)}` : ''}${pg}`;
    }
  };
}

// ---- tidy-up, as Lightsmith: the two newest lookup replies stay whole; once the older ones pass 7,000 characters
// together, all of them shrink to a line in one go. The same call shows it again. ----
export const FOLD_CHARS = 7000, KEEP_WHOLE = 2;
export const FOLDED = /^\(Looked at /;
export function foldedLine(a = {}) {
  const at = clean(a.path || a.title), o = Number(a.part) >= 1 ? Math.floor(a.part) - 1 : Math.floor(Number(a.offset) || 0);
  if (String(a.action || '').toLowerCase() === 'related' && clean(a.query) && at) return `(Looked at what is related to ${at} by "${clean(a.query).slice(0, 120)}". The same call shows it again.)`;
  const what = String(a.action || '').toLowerCase() === 'map' ? 'the map' : a.query && (String(a.action || '').toLowerCase() === 'search' || !at) ? `"${clean(a.query).slice(0, 120)}"${at ? ` in ${at}` : ''}` : at || 'the map';
  return `(Looked at ${what}${o > 0 ? `, offset ${o}` : ''}. The same call shows it again.)`;
}
export function foldLookups(msgs) {
  const calls = new Map();
  for (const m of msgs) for (const c of m?.tool_calls || []) if (c?.id) calls.set(c.id, c);
  const ours = msgs.filter((m) => m?.role === 'tool' && m.tool_name === 'lookup' && typeof m.content === 'string' && !FOLDED.test(m.content));
  if (ours.length <= KEEP_WHOLE) return 0;
  const old = ours.slice(0, -KEEP_WHOLE);
  if (old.reduce((a, m) => a + m.content.length, 0) <= FOLD_CHARS) return 0;
  for (const m of old) {
    let args = {}; try { const c = calls.get(m.tool_call_id); args = typeof c?.function?.arguments === 'string' ? JSON.parse(c.function.arguments) : c?.function?.arguments || {}; } catch {}
    m.content = foldedLine(args);
  }
  return old.length;
}

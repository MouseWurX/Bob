// Dec 26 2026 (handoffs #153-#156, the owner: "he needs to be able to see the whole tree of knowledge and access
// anything he wants too... without feeding him hundreds of thousands of tokens"). The brain walks the packs in use like
// folders, a short reply a step, with one tool, `lookup`, shared in name, actions and reply look with Lightsmith:
//
//   map      the top branches of every pack in use (also put in the turn's late note by itself, so the prompt cache stays)
//   browse   one branch: its sub-branches, then its items, 20 rows a page
//   search   items that match, best first, 10 a page, everywhere or inside one branch
//   open     an item: its facts, 8 a page; an article: its opening passage and its parts, then one part a call
//   related  what sits next to an item in its branch, and what it links to
//   (no action, only query) the old lookup: the best things and their facts, 3 a page (knowledge-build.js)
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
import { readLines, lookupFacts, lowNote, valueOf, propOf } from './knowledge-worker.js';
import { activePacks, lookupActivePage } from './knowledge-build.js';

export const BROWSE_PAGE = 20, SEARCH_PAGE = 10, FACTS_PAGE = 8, LINKS_PAGE = 10;
export const MAP_BRANCHES = 8, MAP_BRANCHES_BIG = 20, BIG_PACK = 100000;
export const SEP = ' > ';
const MAX_OFFSET = 1e6;
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
// a name inside a path: " > " in it becomes " › " (U+203A), so the path still splits right
export const seg = (s) => clean(s).replace(/\s*>\s*/g, ' \u203a ');
const key = (s) => clean(s).toLowerCase();
const words = (s) => String(s || '').normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
const STOP = new Set('a an the of in on at to for and or is are was were be by with what which who whom whose how when where why does do did from as that this it its about tell me show'.split(' '));
const qwords = (q) => [...new Set(words(q).filter((w) => !STOP.has(w)))];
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

// The tree from plain rows, so tests can pass their own.
export function buildTree(packName, { facts = [], tree = [], links = [], piecesFile = '', pieces = null } = {}) {
  const pack = seg(packName) || 'Pack';
  const branches = new Map(); // rel path key -> branch
  const branch = (rel) => {
    const parts = rel.split(SEP).map(seg).filter(Boolean);
    let p = '';
    let b = branches.get('');
    if (!b) { b = { name: pack, rel: '', about: '', order: 0, kids: [], items: [], total: 0 }; branches.set('', b); }
    for (const part of parts) {
      const np = p ? `${p}${SEP}${part}` : part;
      let c = branches.get(key(np));
      if (!c) { c = { name: part, rel: np, about: '', order: Infinity, kids: [], items: [], total: 0 }; branches.set(key(np), c); b.kids.push(c); }
      b = c; p = np;
    }
    return b;
  };
  branch('');
  const factsOf = new Map(); // thing key -> facts
  for (const f of facts) { const k = key(f.thing); if (!k) continue; if (!factsOf.has(k)) factsOf.set(k, []); factsOf.get(k).push(f); }
  const items = [];
  const place = (b, it) => {
    // repeats in one branch: "Name (2)"
    const base = seg(it.name);
    let label = base, n = 1;
    while (b.items.some((x) => key(x.label) === key(label)) || b.kids.some((x) => key(x.name) === key(label))) label = `${base} (${++n})`;
    b.items.push({ item: it, label });
    return label;
  };
  const branchRows = tree.filter((r) => r && r.path !== undefined && r.thing === undefined && r.title === undefined);
  const itemRows = tree.filter((r) => r && (r.thing !== undefined || r.title !== undefined));
  for (const r of branchRows) { const b = branch(String(r.path || '')); if (r.about) b.about = clean(r.about); if (Number.isFinite(r.order)) b.order = r.order; }
  const placed = new Set();
  for (const r of itemRows) {
    const name = clean(r.thing ?? r.title);
    if (!name) continue;
    const it = { name, id: r.id ? clean(r.id) : '', summary: clean(r.summary), facts: factsOf.get(key(name)) || [], passages: Array.isArray(r.passages) ? r.passages.map(String) : [], also: [] };
    const main = branch(String(r.path || 'Other'));
    it.label = place(main, it); it.path = main.rel ? `${pack}${SEP}${main.rel}${SEP}${it.label}` : `${pack}${SEP}${it.label}`;
    for (const a of Array.isArray(r.also) ? r.also : []) { const b = branch(String(a)); if (b === main) continue; const l = place(b, it); it.also.push(b.rel ? `${pack}${SEP}${b.rel}${SEP}${l}` : `${pack}${SEP}${l}`); }
    items.push(it); placed.add(key(name));
  }
  // Lightsmith's way to name an article's parts (#156): an item with an id and no passages list has the passages
  // <id>-0, <id>-1, ... when the pack's pieces.jsonl holds them.
  const want = items.filter((it) => it.id && !it.passages.length);
  if (want.length) {
    const ids = new Set((pieces || (piecesFile ? readLines(piecesFile) : [])).map((p) => String(p?.id ?? '')));
    for (const it of want) for (let n = 0; ids.has(`${it.id}-${n}`); n++) it.passages.push(`${it.id}-${n}`);
  }
  // things the tree doesn't place: by the title of the passage their first fact came from, else Other
  const left = [...factsOf.entries()].filter(([k]) => !placed.has(k));
  let titles = null;
  if (left.length) {
    titles = new Map();
    for (const p of pieces || (piecesFile ? readLines(piecesFile) : [])) if (p?.id) titles.set(String(p.id), clean(p.title));
  }
  for (const [, fs1] of left) {
    const name = clean(fs1[0].thing);
    const t = titles?.get(String(fs1[0].piece || '')) || '';
    const main = branch(t || 'Other');
    const it = { name, id: '', summary: '', facts: fs1, passages: [], also: [] };
    it.label = place(main, it); it.path = main.rel ? `${pack}${SEP}${main.rel}${SEP}${it.label}` : `${pack}${SEP}${it.label}`;
    items.push(it);
  }
  // counts: items in the branch and under it, each once
  const count = (b) => { const s = new Set(b.items.map((x) => x.item)); for (const k of b.kids) for (const i of count(k)) s.add(i); b.total = s.size; return s; };
  count(branches.get(''));
  const order = (b) => { b.kids.sort((x, y) => (x.order - y.order) || x.name.localeCompare(y.name)); b.kids.forEach(order); };
  order(branches.get(''));
  const byPath = new Map();
  for (const it of items) { byPath.set(key(it.path), it); for (const a of it.also) byPath.set(key(a), it); }
  for (const it of items) it.toks = new Set([...words(it.name), ...words(it.summary), ...it.facts.slice(0, 40).flatMap((f) => words(`${f.property} ${f.value} ${f.unit || ''}`))]);
  const linkRows = links.filter((l) => l && l.from && l.to).map((l) => ({ from: clean(l.from), to: clean(l.to), why: clean(l.why) }));
  return { pack, branches, items, byPath, links: linkRows, piecesFile, pieces };
}

// ---- finding a path ----
const trees = (cfg) => activePacks(cfg).map((pk) => ({ pk, t: packTree(pk) }));
function resolve(all, p) {
  const parts = String(p || '').split(SEP).map(seg).filter(Boolean);
  if (!parts.length) return { root: true };
  const hit = all.find((x) => key(x.t.pack) === key(parts[0]));
  if (!hit) return { missing: parts[0] };
  const t = hit.t, rest = parts.slice(1).join(SEP);
  const item = t.byPath.get(key(`${t.pack}${rest ? SEP + rest : ''}`));
  if (item) return { t, item, asked: `${t.pack}${SEP}${rest}` };
  let b = t.branches.get(key(rest));
  if (b) return { t, branch: b };
  // the nearest real branch above it
  for (let n = parts.length - 1; n >= 1; n--) { b = t.branches.get(key(parts.slice(1, n).join(SEP))); if (b) return { t, branch: b, near: parts.join(SEP) }; }
  return { t, branch: t.branches.get(''), near: parts.join(SEP) };
}
const full = (t, b) => (b.rel ? `${t.pack}${SEP}${b.rel}` : t.pack);
const factNote = (it) => { const d = it.facts.filter((f) => f.disputed).length; return it.passages.length ? `article, ${plural(it.passages.length, 'part')}` : `${plural(it.facts.length, 'fact')}${d ? `, sources disagree on ${d}` : ''}`; };
const itemLine = (it, label = it.label, withPath = '') => `- ${withPath || label}${it.id ? ` [${it.id}]` : ''}${it.summary ? `: ${it.summary}` : ''} (${factNote(it)})`;

// ---- the actions ----
export function lookupMap(cfg, { all = null } = {}) {
  const list = all || trees(cfg);
  if (!list.length) return '';
  const lines = list.map(({ t }) => {
    const root = t.branches.get('');
    const cap = t.items.length > BIG_PACK ? MAP_BRANCHES_BIG : MAP_BRANCHES;
    const kids = root.kids.slice(0, cap).map((k) => k.name);
    const rest = root.kids.length - kids.length;
    return `- ${t.pack} (${plural(t.items.length, 'thing')})${kids.length ? `: ${kids.join('; ')}${rest > 0 ? `; +${rest} more` : ''}` : ''}`;
  });
  return `Knowledge map (lookup: browse a path, search, open an item, related):\n${lines.join('\n')}`;
}

export function lookupBrowse(cfg, { path: p = '', offset = 0 } = {}, { all = null } = {}) {
  const list = all || trees(cfg);
  if (!list.length) return 'No knowledge pack is in use.';
  const r = resolve(list, p);
  if (r.root) return lookupMap(cfg, { all: list });
  if (r.missing) return `No pack called "${r.missing}". The packs in use: ${list.map(({ t }) => t.pack).join('; ')}.`;
  if (r.item) return lookupOpen(cfg, { path: p }, { all: list });
  const { t, branch: b } = r;
  const rows = [...b.kids.map((k) => ({ k })), ...b.items.map((x) => ({ x }))];
  const o = off(offset), page = rows.slice(o, o + BROWSE_PAGE);
  const head = `${r.near ? `No "${r.near}" there; the nearest branch is:\n` : ''}${full(t, b)} (${plural(b.total, 'thing')}${b.kids.length ? `, ${plural(b.kids.length, 'branch')}`.replace('branchs', 'branches') : ''})${b.about ? `: ${b.about}` : ''}`;
  if (!page.length) return `${head}\n${rows.length ? `No more (after the first ${o}).` : 'Nothing in it.'}`;
  const out = [head];
  let kind = '';
  page.forEach((row, i) => {
    const n = o + i + 1;
    if (row.k && kind !== 'k') { kind = 'k'; out.push(`Branches (${n}-${Math.min(o + page.length, b.kids.length)} of ${b.kids.length}):`); }
    if (row.x && kind !== 'x') { kind = 'x'; const first = n - b.kids.length; out.push(`Items (${first}-${o + page.length - b.kids.length} of ${b.items.length}):`); }
    out.push(row.k ? `- ${row.k.name} (${row.k.total})${row.k.about ? `: ${row.k.about}` : ''}` : itemLine(row.x.item, row.x.label));
  });
  return out.join('\n') + more(o + page.length, rows.length > o + page.length);
}

export function lookupSearch(cfg, { query = '', path: p = '', offset = 0 } = {}, { all = null } = {}) {
  const list = all || trees(cfg);
  if (!list.length) return 'No knowledge pack is in use.';
  const q = qwords(query);
  if (!q.length) return 'search needs a query.';
  let scope = list.map(({ t }) => ({ t, under: '' })), where = '';
  if (String(p || '').trim()) {
    const r = resolve(list, p);
    if (r.missing) return `No pack called "${r.missing}". The packs in use: ${list.map(({ t }) => t.pack).join('; ')}.`;
    if (!r.root) { const under = r.item ? r.item.path : full(r.t, r.branch); scope = [{ t: r.t, under: key(under) }]; where = ` in ${under}`; }
  }
  const hits = [];
  for (const { t, under } of scope) {
    const n = t.items.length, df = new Map();
    for (const w of q) df.set(w, t.items.reduce((a, it) => a + (it.toks.has(w) ? 1 : 0), 0));
    for (const it of t.items) {
      const paths = [it.path, ...it.also];
      const at = under ? paths.find((x) => key(x) === under || key(x).startsWith(under + SEP)) : it.path;
      if (!at) continue;
      const name = new Set(words(it.name));
      let s = 0;
      for (const w of q) { const idf = Math.log(1 + n / (1 + (df.get(w) || 0))); if (name.has(w)) s += 3 * idf; else if (it.toks.has(w)) s += idf; }
      if (s > 0) hits.push({ it, at, s });
    }
  }
  hits.sort((a, b) => b.s - a.s || a.at.localeCompare(b.at));
  const o = off(offset), page = hits.slice(o, o + SEARCH_PAGE);
  if (!page.length) return hits.length ? `No more matches (after the first ${o}).` : `Nothing matches "${clean(query)}"${where}.`;
  return [`Matches for "${clean(query)}"${where} (${o + 1}-${o + page.length} of ${hits.length}):`, ...page.map((h) => itemLine(h.it, h.it.label, h.at))].join('\n') + more(o + page.length, hits.length > o + page.length);
}

function piecesOf(t) {
  if (!t.pieceMap) { t.pieceMap = new Map(); for (const p of t.pieces || (t.piecesFile ? readLines(t.piecesFile) : [])) if (p?.id) t.pieceMap.set(String(p.id), p); }
  return t.pieceMap;
}
// #156: the first page of open ends with up to 5 links, so following a few needs no related call; related has them all.
const openLinks = (t, it) => { const l = linksOf(t, it); return l.length ? `\nLinks:\n${l.slice(0, OPEN_LINKS).map((x) => linkLine(t, x)).join('\n')}${l.length > OPEN_LINKS ? `\n(+${l.length - OPEN_LINKS} more: related)` : ''}` : ''; };
const lastPart = (title) => { const s = clean(title).split(SEP); return s[s.length - 1] || ''; };

export function lookupOpen(cfg, { path: p = '', title = '', offset = 0, part = 0 } = {}, { all = null } = {}) {
  const list = all || trees(cfg);
  if (!list.length) return 'No knowledge pack is in use.';
  const asked = clean(p || title);
  if (!asked) return 'open needs a path (or a title).';
  let r = asked.includes(SEP.trim()) ? resolve(list, asked) : null;
  let t = r?.t, it = r?.item;
  if (r && !it && r.branch && !r.near) return lookupBrowse(cfg, { path: asked, offset }, { all: list });
  if (!it) {
    // a bare title: open it when only one item has that name
    const name = key(asked.split(SEP).pop());
    const same = list.flatMap(({ t: x }) => x.items.filter((i) => key(i.name) === name || key(i.label) === name).map((i) => ({ t: x, it: i })));
    if (same.length === 1) ({ t, it } = same[0]);
    else if (same.length > 1) return [`Several items are called "${asked}"; open one by its path:`, ...same.slice(0, SEARCH_PAGE).map((x) => itemLine(x.it, x.it.label, x.it.path))].join('\n') + (same.length > SEARCH_PAGE ? `\n(+${same.length - SEARCH_PAGE} more: use search with a path)` : '');
    else { const s = lookupSearch(cfg, { query: asked }, { all: list }); return `No item "${asked}".${/^Matches/.test(s) ? ` Closest:\n${s.split('\n').slice(1, 6).join('\n')}` : ''}`; }
  }
  const also = it.also.length ? `\nAlso in: ${it.also.map((a) => a.split(SEP).slice(0, -1).join(SEP)).join('; ')}` : '';
  if (it.passages.length) {
    const pm = piecesOf(t), parts = it.passages.map((id) => pm.get(id) || { id, title: '', text: '' });
    const n = Math.floor(Number(part) || 0);
    if (n >= 1) {
      if (n > parts.length) return `${it.path} has ${plural(parts.length, 'part')}; there is no part ${n}.`;
      const x = parts[n - 1];
      return `${it.path}, part ${n} of ${parts.length}${lastPart(x.title) ? `: ${lastPart(x.title)}` : ''}\n${clean(x.text) || '(this part has no text)'}${n < parts.length ? `\n(Next: call again with part ${n + 1}.)` : ''}`;
    }
    const first = parts[0];
    return `${it.path} (article, ${plural(parts.length, 'part')})${it.summary ? `: ${it.summary}` : ''}${also}${openLinks(t, it)}\nPart 1${lastPart(first.title) ? `: ${lastPart(first.title)}` : ''}\n${clean(first.text) || '(this part has no text)'}\nParts:\n${parts.map((x, i) => `${i + 1}. ${lastPart(x.title) || `Part ${i + 1}`}`).join('\n')}${parts.length > 1 ? '\n(Open a part: call again with part N.)' : ''}`;
  }
  const o = off(offset), fs1 = it.facts, page = fs1.slice(o, o + FACTS_PAGE);
  if (!fs1.length) return `${it.path}${it.summary ? `: ${it.summary}` : ''}${also}\n(no facts kept for it)${openLinks(t, it)}`;
  if (!page.length) return `${it.path}: no more facts (after the first ${o}).`;
  const line = (f) => `- ${propOf(f)}: ${valueOf(f)}${f.source ? ` (${clean(f.source)})` : ''}${f.disputed ? ' (sources disagree)' : ''}${lowNote(f)}`;
  return `${it.path}${it.id ? ` [${it.id}]` : ''} (${plural(fs1.length, 'fact')}, ${o + 1}-${o + page.length})${it.summary ? `: ${it.summary}` : ''}${also}\n${page.map(line).join('\n')}${o ? '' : openLinks(t, it)}${more(o + page.length, fs1.length > o + page.length)}`;
}

export function lookupRelated(cfg, { path: p = '', title = '', query = '', offset = 0 } = {}, { all = null } = {}) {
  const list = all || trees(cfg);
  if (!list.length) return 'No knowledge pack is in use.';
  const asked = clean(p || title);
  if (!asked) return 'related needs a path.';
  let t = null, it = null;
  const r = asked.includes(SEP.trim()) ? resolve(list, asked) : null;
  if (r?.item) ({ t, item: it } = r);
  else { const same = list.flatMap(({ t: x }) => x.items.filter((i) => key(i.name) === key(asked)).map((i) => ({ t: x, it: i }))); if (same.length === 1) ({ t, it } = same[0]); }
  if (!it) return `No item "${asked}". Open or search for it first, then use its path.`;
  const q = qwords(query);
  const fits = (other) => !q.length || q.some((w) => other.toks?.has(w) || words(other.why || '').includes(w));
  const mark = (ok) => (q.length && !ok ? ' (off the question)' : '');
  const dir = it.path.split(SEP).slice(0, -1).join(SEP);
  const b = t.branches.get(key(dir.split(SEP).slice(1).join(SEP)));
  const sibs = (b?.items || []).filter((x) => x.item !== it).map((x) => ({ x, ok: fits(x.item) })).sort((a, c) => Number(c.ok) - Number(a.ok));
  const links = linksOf(t, it, fits);
  const o = off(offset), page = links.slice(o, o + LINKS_PAGE);
  const shown = sibs.slice(0, LINKS_PAGE);
  const out = [`Next to ${it.label} in ${dir}: ${shown.length ? shown.map((s) => `${s.x.label}${mark(s.ok)}`).join(', ') : 'nothing else'}${sibs.length > shown.length ? ` (+${sibs.length - shown.length} more: browse ${dir})` : ''}`];
  out.push(links.length ? `Links (${o + 1}-${o + page.length} of ${links.length}):` : 'Links: none kept for it.');
  for (const l of page) out.push(`${linkLine(t, l)}${mark(l.ok)}`);
  return out.join('\n') + more(o + page.length, links.length > o + page.length);
}

// An item's links, both ways: links.jsonl, and a fact whose value is another item's name. `fits` ranks the ones that fit
// the question first (none are dropped).
function linksOf(t, it, fits = () => true) {
  const nk = key(it.name), byName = new Map(); for (const i of t.items) if (!byName.has(key(i.name))) byName.set(key(i.name), i);
  const links = [];
  const add = (name, why, incoming) => { const other = byName.get(key(name)); if (other === it || links.some((l) => key(l.name) === key(name) && l.incoming === incoming)) return; links.push({ name: clean(name), why: clean(why), incoming, other, ok: fits({ toks: other?.toks, why }) }); };
  for (const l of t.links) { if (key(l.from) === nk) add(l.to, l.why, false); else if (key(l.to) === nk) add(l.from, l.why, true); }
  for (const f of it.facts) if (byName.has(key(f.value))) add(f.value, f.property, false);
  return links.sort((a, c) => Number(c.ok) - Number(a.ok) || Number(a.incoming) - Number(c.incoming));
}
// One link, the look shared with Lightsmith: "- Ostmor (run by)". A link to this item from another says "links here";
// a name more than one item has gets its branch, so open by bare name or path both work.
function linkLine(t, l) {
  const many = l.other && t.items.filter((i) => key(i.name) === key(l.name)).length > 1;
  return `- ${seg(l.name)} (${[l.why, l.incoming ? 'links here' : ''].filter(Boolean).join(', ') || 'linked'})${many ? ` in ${l.other.path.split(SEP).slice(0, -1).join(SEP)}` : ''}`;
}
export const OPEN_LINKS = 5;

// The old lookup (a query and nothing else): the best things and their facts, 3 a page.
export function lookupFind(cfg, { query = '', offset = 0 } = {}) {
  if (!clean(query)) return 'lookup needs a query.';
  const pg = lookupActivePage(cfg, query, { offset });
  if (!pg.hits.length) return pg.offset ? `No more matching facts (after the first ${pg.offset}).` : 'No matching facts found in active packs.';
  const body = pg.hits.map((h) => `[${h.packName}] ${h.text}`).join('\n\n');
  return body + more(pg.offset + pg.hits.length, pg.more);
}

export const LOOKUP_ACTIONS = ['map', 'browse', 'search', 'open', 'related'];
export function lookupTool(getCfg) {
  const C = () => (typeof getCfg === 'function' ? getCfg() : getCfg);
  return {
    schema: { type: 'function', function: { name: 'lookup', description: 'Walk your knowledge packs like folders: map (top branches), browse a path, search (everywhere or in a path), open a path or unique title (facts; an article by part), related (neighbours and links). Copy paths ("Pack > Branch > Item") from replies. "(More: ... offset N.)" means more.', parameters: { type: 'object', properties: { action: { type: 'string', enum: LOOKUP_ACTIONS }, path: { type: 'string' }, query: { type: 'string', description: 'search: what to find; related: the question.' }, title: { type: 'string' }, offset: { type: 'integer' }, part: { type: 'integer' } } } } },
    run(a = {}) {
      const cfg = C();
      if (!cfg) return 'Knowledge isn\'t ready yet. Try again in a moment.';
      const act = String(a.action || '').toLowerCase();
      try {
        if (!act) return a.path ? lookupBrowse(cfg, a) : lookupFind(cfg, a);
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

// ---- tidy-up: once the lookup replies in a chat pass about 2,000 tokens, the older ones shrink to one line each, in
// one go, the newest two kept whole. The brain can call the same thing again to see it. ----
export const FOLD_CHARS = 8000, KEEP_WHOLE = 2;
export const FOLDED = /^\(Folded to save room: /;
export function foldLookups(msgs, summaryOf = null) {
  const calls = new Map();
  for (const m of msgs) for (const c of m?.tool_calls || []) if (c?.id) calls.set(c.id, c);
  const ours = msgs.filter((m) => m?.role === 'tool' && m.tool_name === 'lookup' && typeof m.content === 'string' && !FOLDED.test(m.content));
  const size = ours.reduce((a, m) => a + m.content.length, 0);
  if (size <= FOLD_CHARS || ours.length <= KEEP_WHOLE) return 0;
  const old = ours.slice(0, -KEEP_WHOLE);
  for (const m of old) {
    let args = {}; try { const c = calls.get(m.tool_call_id); args = typeof c?.function?.arguments === 'string' ? JSON.parse(c.function.arguments) : c?.function?.arguments || {}; } catch {}
    let what = ''; try { what = summaryOf ? summaryOf(args) : ''; } catch {}
    const first = m.content.split('\n').find((l) => l.trim() && !/^\[Outside text/.test(l)) || '';
    m.content = `(Folded to save room: ${what || 'a lookup'}${first ? `, which began "${first.slice(0, 120)}"` : ''}. Call it again to see it.)`;
  }
  return old.length;
}

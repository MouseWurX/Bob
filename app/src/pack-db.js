// Dec 10 2026 (To-Do #6): one read-only SQLite database (pack.db) per knowledge pack.
// Schema: meta, sources, things (with optional thing-level embedding), facts, things_fts (FTS5), facts_fts (FTS5).
// Two-stage lookup: Stage 1 finds the best matching things (FTS5 + optional thing embedding), Stage 2 fetches their facts.
// Uses Node's built-in node:sqlite (DatabaseSync) — zero native dependencies, fully local.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// Dec 13 2026: facts from a passage whose quality is under this are shown as low confidence (knowledge-worker.js too).
export const LOW_QUALITY = 0.7;
const STOP = new Set('a an the of in on at to for and or is are was were be by with what which who whom whose how when where why does do did define from as that this it its'.split(' '));
const normThing = (s) => String(s || '').toLowerCase().replace(/^the\s+/, '').replace(/\s+/g, ' ').trim();
// Dec 10 2026 (textbook A/B: "How does 𝐑 relate to 𝐂?" found nothing): a one-letter word is kept when it is a capital or a
// maths letter (𝐑, 𝐅, T), and the maths letter is also asked as printed, since the index keeps 𝐑 as 𝐑, not R.
const MATH_LETTER = /[\u{1D400}-\u{1D7FF}\u2102\u210D\u2115\u2119\u211A\u211D\u2124\u2110-\u2113\u2118\u212C\u2130\u2131\u2133]/u;
const queryTokens = (q) => {
  const out = [];
  for (const raw of String(q || '').match(/[\p{L}\p{N}]+/gu) || []) {
    const w = raw.normalize('NFKC').toLowerCase(), one = w.length === 1;
    if (STOP.has(w) && !(one && /^\p{Lu}$/u.test(raw))) continue;
    if (one && !/^\d$/.test(w) && !/^\p{Lu}$/u.test(raw) && !MATH_LETTER.test(raw)) continue;
    out.push(w);
    if (MATH_LETTER.test(raw) && raw.toLowerCase() !== w) out.push(raw.toLowerCase());
  }
  return [...new Set(out)];
};
export const _queryTokens = queryTokens;

const vecToBuf = (v) => {
  if (!v || !v.length) return null;
  const f = v instanceof Float32Array ? v : Float32Array.from(v);
  return Buffer.from(f.buffer, f.byteOffset, f.byteLength);
};
const bufToVec = (b) => {
  if (!b || b.byteLength < 4) return null;
  return new Float32Array(b.buffer, b.byteOffset, Math.floor(b.byteLength / 4));
};
const cosine = (a, b) => {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
};

// Build pack.db atomically inside `packDir`.
// `sources`: [{ fileKey, title, licence }]
// `facts`: [{ thing, property, value, unit, scope, values, piece, source, disputed }]
// `embedFn`: optional (text) => number[] | Float32Array — called once per unique thing, never per fact.
export function buildPackDb(packDir, { id = '', name = '', built = '', sources = [], facts = [], embedFn = null } = {}) {
  fs.mkdirSync(packDir, { recursive: true });
  const dbPath = path.join(packDir, 'pack.db');
  const tmpPath = `${dbPath}.${process.pid}.tmp`;
  try { fs.rmSync(tmpPath, { force: true }); } catch {}

  const db = new DatabaseSync(tmpPath);
  try {
    db.exec(`
      PRAGMA journal_mode = OFF;
      PRAGMA synchronous = OFF;
      CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE sources (id INTEGER PRIMARY KEY, file_key TEXT UNIQUE, title TEXT, licence TEXT);
      CREATE TABLE things (id INTEGER PRIMARY KEY, name TEXT NOT NULL, norm_name TEXT UNIQUE NOT NULL, summary TEXT, embedding BLOB);
      CREATE TABLE facts (
        id INTEGER PRIMARY KEY,
        thing_id INTEGER NOT NULL REFERENCES things(id),
        source_id INTEGER REFERENCES sources(id),
        property TEXT NOT NULL,
        value TEXT NOT NULL,
        unit TEXT DEFAULT '',
        scope TEXT DEFAULT '',
        values_json TEXT DEFAULT '',
        piece TEXT DEFAULT '',
        source TEXT DEFAULT '',
        disputed INTEGER DEFAULT 0,
        quality REAL DEFAULT 1.0
      );
      CREATE INDEX idx_facts_thing ON facts(thing_id);
      CREATE VIRTUAL TABLE things_fts USING fts5(name, summary, content='things', content_rowid='id');
      CREATE VIRTUAL TABLE facts_fts USING fts5(property, value, scope, content='facts', content_rowid='id');
    `);

    const insMeta = db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)');
    insMeta.run('id', String(id));
    insMeta.run('name', String(name));
    insMeta.run('built', String(built));
    insMeta.run('schema', '2'); // 2 (Dec 13 2026): facts.quality, from the passage each fact was read from

    const insSource = db.prepare('INSERT OR IGNORE INTO sources (file_key, title, licence) VALUES (?, ?, ?)');
    const sourceIds = new Map();
    for (const s of sources) {
      const fk = String(s.fileKey || s.title || '');
      if (!fk || sourceIds.has(fk)) continue;
      const r = insSource.run(fk, String(s.title || fk), String(s.licence || ''));
      sourceIds.set(fk, Number(r.lastInsertRowid));
    }

    // Group facts by normalized thing so we embed things, not single facts.
    const byThing = new Map();
    for (const f of facts) {
      const nn = normThing(f.thing);
      if (!nn) continue;
      if (!byThing.has(nn)) byThing.set(nn, { name: String(f.thing).trim(), props: new Set(), facts: [] });
      const g = byThing.get(nn);
      if (f.property) g.props.add(String(f.property));
      g.facts.push(f);
    }

    const insThing = db.prepare('INSERT INTO things (name, norm_name, summary, embedding) VALUES (?, ?, ?, ?)');
    const insFact = db.prepare('INSERT INTO facts (thing_id, source_id, property, value, unit, scope, values_json, piece, source, disputed, quality) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');

    db.exec('BEGIN');
    for (const [nn, g] of byThing) {
      const summary = [...g.props].slice(0, 24).join(', ');
      let emb = null;
      if (typeof embedFn === 'function') {
        try { emb = vecToBuf(embedFn(`${g.name}: ${summary}`)); } catch {}
      }
      const tr = insThing.run(g.name, nn, summary, emb);
      const thingId = Number(tr.lastInsertRowid);
      for (const f of g.facts) {
        const fk = String(f.piece || '').replace(/-\d+$/, '');
        const sid = sourceIds.get(fk) ?? null;
        insFact.run(
          thingId,
          sid,
          String(f.property || ''),
          String(f.value || ''),
          String(f.unit || ''),
          String(f.scope || ''),
          Array.isArray(f.values) && f.values.length ? JSON.stringify(f.values) : '',
          String(f.piece || ''),
          String(f.source || ''),
          f.disputed ? 1 : 0,
          Number.isFinite(f.quality) ? f.quality : 1
        );
      }
    }
    db.exec(`
      INSERT INTO things_fts(things_fts) VALUES('rebuild');
      INSERT INTO facts_fts(facts_fts) VALUES('rebuild');
      COMMIT;
      ANALYZE;
    `);
  } finally {
    db.close();
  }

  for (let i = 0; ; i++) {
    try { fs.renameSync(tmpPath, dbPath); break; }
    catch {
      if (i >= 10) { fs.copyFileSync(tmpPath, dbPath); try { fs.rmSync(tmpPath, { force: true }); } catch {} break; }
      const t = Date.now() + 50; while (Date.now() < t) {}
    }
  }
  return dbPath;
}

// Two-stage read-only lookup: Stage 1 finds top `limit` things (FTS5 + optional embedding), Stage 2 loads their facts.
export function lookupPackDb(packDir, query, { limit = 3, embedFn = null } = {}) {
  const dir = fs.existsSync(path.join(packDir, 'pack.db')) ? packDir : `${packDir}-facts`;
  const dbPath = path.join(dir, 'pack.db');
  if (!fs.existsSync(dbPath)) return null;

  const toks = queryTokens(query);
  if (!toks.length) return [];

  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const ftsQuery = toks.map((t) => `"${t.replace(/"/g, '""')}"`).join(' OR ');
    const scores = new Map(); // thing_id -> { id, name, score }

    // Stage 1a: FTS5 on things (name + summary)
    const thingRows = db.prepare(`
      SELECT t.id, t.name, -bm25(things_fts) AS s
      FROM things_fts
      JOIN things t ON t.id = things_fts.rowid
      WHERE things_fts MATCH ?
      ORDER BY bm25(things_fts)
      LIMIT ?
    `).all(ftsQuery, Math.max(limit * 4, 12));
    for (const r of thingRows) {
      const s = Math.max(0.1, Number(r.s) || 0.1) * 2;
      scores.set(r.id, { id: r.id, name: r.name, score: s });
    }

    // Stage 1b: Optional thing-level embedding similarity (never per-fact)
    if (typeof embedFn === 'function') {
      const qv = embedFn(String(query || ''));
      if (qv && qv.length) {
        const qf = qv instanceof Float32Array ? qv : Float32Array.from(qv);
        const embRows = db.prepare('SELECT id, name, embedding FROM things WHERE embedding IS NOT NULL').all();
        for (const r of embRows) {
          const sim = cosine(qf, bufToVec(r.embedding));
          if (sim <= 0.15) continue;
          const prev = scores.get(r.id);
          if (prev) prev.score += sim * 3;
          else scores.set(r.id, { id: r.id, name: r.name, score: sim * 3 });
        }
      }
    }

    // Stage 1c: FTS5 on the facts themselves, always (Dec 10 2026). One thing often has several names in a pack ("GPT-3
    // 13B", "13B model", "outlier features in 13B model"), and the name search alone missed the facts filed under the
    // others. Matching facts add to their thing's score, so a thing with the asked-for facts comes up by any name.
    {
      const factRows = db.prepare(`
        SELECT f.thing_id AS id, t.name, -bm25(facts_fts) AS s
        FROM facts_fts
        JOIN facts f ON f.id = facts_fts.rowid
        JOIN things t ON t.id = f.thing_id
        WHERE facts_fts MATCH ?
        ORDER BY bm25(facts_fts)
        LIMIT ?
      `).all(ftsQuery, Math.max(limit * 4, 12));
      for (const r of factRows) {
        const s = Math.max(0.05, Number(r.s) || 0.05);
        const prev = scores.get(r.id);
        if (prev) prev.score += s * 0.5;
        else scores.set(r.id, { id: r.id, name: r.name, score: s });
      }
    }

    const top = [...scores.values()].sort((a, b) => b.score - a.score).slice(0, limit);
    if (!top.length) return [];

    // Stage 2: Fetch all facts for the winning things
    const getFacts = db.prepare('SELECT * FROM facts WHERE thing_id = ?'); // * : a schema-1 pack.db has no quality
    return top.map((t) => {
      const rows = getFacts.all(t.id);
      const lines = rows.map((f) => {
        const prop = f.scope ? `${f.property} (${f.scope})` : f.property;
        const val = f.unit ? `${f.value} ${f.unit}` : f.value;
        const low = Number.isFinite(f.quality) && f.quality < LOW_QUALITY ? ' (low confidence: read from text that may be damaged)' : '';
        return `- ${prop}: ${val}${f.disputed ? ' (sources disagree)' : ''}${low}`;
      });
      return { thing: t.name, score: Math.round(t.score * 100) / 100, text: `${t.name}\n${lines.join('\n')}` };
    });
  } finally {
    db.close();
  }
}

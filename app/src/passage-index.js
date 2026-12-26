// Dec 26 2026 (Lightsmith's search, handoffs #156): a word index of a knowledge pack's passages (pieces.jsonl), so
// search finds an article by what its text says, not only by its name, and shows the sentence that matched.
// One SQLite FTS5 file beside the passages (passages.fts.db), made once and made again when pieces.jsonl changes. A
// small file is indexed on the spot; a big one (Wikipedia, gigabytes) in a worker thread, so Bob never waits on it:
// until it is ready, search still finds names and facts, and a search inside a branch reads that branch's passages
// itself. Node's own SQLite, nothing to install; nothing leaves the computer.
import fs from 'node:fs';
import path from 'node:path';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';

export const INDEX_NOW_BYTES = 64 * 1024 * 1024; // up to this, the index is made on the spot (a few seconds)
const wasWarn = process.emitWarning;
let DatabaseSync = null;
async function sqlite() {
  if (DatabaseSync) return DatabaseSync;
  process.emitWarning = () => {}; // node:sqlite says "experimental" once on the console
  try { ({ DatabaseSync } = await import('node:sqlite')); } finally { process.emitWarning = wasWarn; }
  return DatabaseSync;
}
await sqlite().catch(() => null);

const stampOf = (file) => { try { const s = fs.statSync(file); return `${s.size}:${Math.round(s.mtimeMs)}`; } catch { return ''; } };
export const indexFile = (piecesFile) => path.join(path.dirname(piecesFile), 'passages.fts.db');

// Reads pieces.jsonl line by line (it can be several gigabytes) and writes the index next to it, whole or not at all.
export function buildPassageIndex(piecesFile, dbFile = indexFile(piecesFile)) {
  if (!DatabaseSync) return false;
  const stamp = stampOf(piecesFile);
  if (!stamp) return false;
  const tmp = `${dbFile}.${process.pid}.${Date.now()}.tmp`;
  const db = new DatabaseSync(tmp);
  let ok = false;
  try {
    db.exec(`PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF;
      CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
      CREATE VIRTUAL TABLE p USING fts5(pid UNINDEXED, title, text, tokenize = 'unicode61 remove_diacritics 2');`);
    const ins = db.prepare('INSERT INTO p (pid, title, text) VALUES (?, ?, ?)');
    const fd = fs.openSync(piecesFile, 'r');
    db.exec('BEGIN');
    try {
      const buf = Buffer.alloc(1 << 22);
      let pos = 0, carry = '', n = 0;
      const line = (s) => {
        if (s.endsWith('\r')) s = s.slice(0, -1);
        if (!s.trim()) return;
        let o; try { o = JSON.parse(s); } catch { return; }
        if (o?.id === undefined || !o.text) return;
        ins.run(String(o.id), String(o.title || ''), String(o.text));
        if (++n % 20000 === 0) { db.exec('COMMIT'); db.exec('BEGIN'); }
      };
      for (;;) {
        const got = fs.readSync(fd, buf, 0, buf.length, pos);
        if (!got) break;
        pos += got;
        const s = carry + buf.toString('utf8', 0, got);
        const parts = s.split('\n');
        carry = parts.pop();
        for (const l of parts) line(l);
      }
      if (carry) line(carry);
      db.exec('COMMIT');
    } finally { fs.closeSync(fd); }
    db.prepare('INSERT INTO meta VALUES (?, ?)').run('stamp', stamp);
    ok = true;
  } catch { ok = false; } finally { try { db.close(); } catch {} }
  if (!ok) { try { fs.rmSync(tmp, { force: true }); } catch {} return false; }
  try { fs.renameSync(tmp, dbFile); return true; } catch { try { fs.rmSync(tmp, { force: true }); } catch {} return false; }
}

// Nothing is kept open between searches: Windows can't delete or replace a file that is open, and a pack's folder must
// stay free to be changed or removed. Each search opens the index, reads, and closes it.
const known = new Map(); // pieces file -> { stamp, ready } | { stamp, building: true }
// The index file for these passages when it is ready ('' while it is being made, or if it can't be).
export function passageIndex(piecesFile, { now = INDEX_NOW_BYTES, background = true } = {}) {
  if (!DatabaseSync || !piecesFile) return '';
  const stamp = stampOf(piecesFile);
  if (!stamp) return '';
  const had = known.get(piecesFile);
  if (had?.stamp === stamp) return had.ready || '';
  const dbFile = indexFile(piecesFile);
  const fits = () => { let db; try { db = new DatabaseSync(dbFile, { readOnly: true }); return db.prepare("SELECT value FROM meta WHERE key = 'stamp'").get()?.value === stamp; } catch { return false; } finally { try { db?.close(); } catch {} } };
  if (fits()) { known.set(piecesFile, { stamp, ready: dbFile }); return dbFile; }
  if (Number(stamp.split(':')[0]) <= now) {
    const ready = buildPassageIndex(piecesFile, dbFile) && fits() ? dbFile : '';
    known.set(piecesFile, { stamp, ready });
    return ready;
  }
  known.set(piecesFile, { stamp, building: true });
  if (background) {
    try {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: { piecesFile, dbFile } });
      w.on('exit', () => { const x = known.get(piecesFile); if (x?.building && x.stamp === stamp) known.delete(piecesFile); });
      w.on('error', () => {});
      w.unref();
    } catch {}
  }
  return '';
}

// Passages that hold any of the words, best first: { id, title, text }.
export function searchIndex(dbFile, qwords, limit = 200) {
  if (!DatabaseSync || !dbFile || !qwords.length) return [];
  const m = qwords.map((w) => `"${w.replace(/"/g, '""')}"`).join(' OR ');
  let db;
  try { db = new DatabaseSync(dbFile, { readOnly: true }); return db.prepare('SELECT pid AS id, title, text FROM p WHERE p MATCH ? ORDER BY bm25(p) LIMIT ?').all(m, limit); } catch { return []; } finally { try { db?.close(); } catch {} }
}

if (!isMainThread && workerData?.piecesFile) {
  await sqlite().catch(() => null);
  const ok = buildPassageIndex(workerData.piecesFile, workerData.dbFile);
  parentPort?.postMessage({ ok });
}

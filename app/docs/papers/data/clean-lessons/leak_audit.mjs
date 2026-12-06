// Read-only leak exposure audit. Same matching rule as out/lesson-review-all/sample500/scripts/pool.mjs:
// first user message, lowercased, whitespace collapsed; exact = equal text, near = same first 60 chars.
// Lists ALL matching rows per held-out item (not only the first file).
// Usage: node leak_audit.mjs <out dir for results> <folder holding "Agent 00/bob-model-lab">
import fs from 'fs'; import path from 'path'; import crypto from 'crypto';
const isHoldout = id => parseInt(crypto.createHash('md5').update(String(id)).digest('hex').slice(0, 8), 16) / 0xFFFFFFFF < 0.05; // forge/pod/data.py rule
const OUT = process.argv[2];
const ROOT = (process.argv[3] || '.').replace(/\\/g, '/').replace(/\/?$/, '/');
const LAB = ROOT + 'Agent 00/bob-model-lab/out/';
const H = LAB + 'lesson-review-all/heldout-534/';
const norm = s => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
const firstUser = l => { const m = (l?.messages || []).find(m => m.role === 'user'); return m ? norm(typeof m.content === 'string' ? m.content : JSON.stringify(m.content)) : ''; };
function* rows(p) { const L = fs.readFileSync(p, 'utf8').split('\n'); for (let i = 0; i < L.length; i++) { const t = L[i].trim(); if (!t) continue; let o; try { o = JSON.parse(t); } catch { continue; } yield [i + 1, o]; } }
const rel = f => path.relative(ROOT, f).replace(/\\/g, '/');
const plan = JSON.parse(fs.readFileSync(H + 'PLAN.json', 'utf8'));
const held = [];
for (const s of plan) {
  const src = path.resolve(ROOT + s.source); const L = fs.readFileSync(src, 'utf8').split('\n');
  for (const [, r] of rows(H + 'sets/' + s.set + '/index.jsonl')) held.push({ set: s.set, idea: r.idea, line: r.line, src, q: firstUser(JSON.parse(L[r.line - 1])) });
}
console.log('held items', held.length);
const byQ = new Map(), by60 = new Map();
held.forEach((h, k) => { (byQ.get(h.q) || byQ.set(h.q, []).get(h.q)).push(k); const p = h.q.slice(0, 60); (by60.get(p) || by60.set(p, []).get(p)).push(k); });
const V3 = ['lessons', 'lessons-coding-2', 'lessons-codefix', 'lessons-recover', 'lessons-clarify', 'lessons-notes', 'lessons-newtool', 'lessons-selfhelp', 'lessons-selfcheck', 'lessons-research', 'lessons-understand', 'lessons-formats', 'lessons-gamemaster', 'lessons-refusals', 'lessons-languages', 'lessons-reasoning'];
const BUILDS = { 'riker-v1-24Bob': ['lessons'], 'riker-v2': ['lessons', 'lessons-coding'], 'riker-v3-28Bob': V3 };
const cache = new Map();
const scan = f => { if (cache.has(f)) return cache.get(f); const out = [];
  for (const [i, l] of rows(f)) { const q = firstUser(l); if (!q) continue;
    for (const k of byQ.get(q) || []) out.push([k, 'exact', i, isHoldout(l.idea)]);
    for (const k of by60.get(q.slice(0, 60)) || []) if (held[k].q !== q) out.push([k, 'near', i, isHoldout(l.idea)]); }
  cache.set(f, out); return out; };
const detail = []; const summary = {};
for (const [b, dirs] of Object.entries(BUILDS)) {
  const files = dirs.flatMap(d => fs.readdirSync(LAB + d).filter(n => n.endsWith('.jsonl') && n !== 'ideas.jsonl').sort().map(n => path.resolve(LAB + d + '/' + n)));
  const per = new Map();
  for (const f of files) for (const [k, kind, i, ho] of scan(f)) {
    const h = held[k]; const e = per.get(k) || per.set(k, { exact: [], near: [], self: false, selfHash: null, trainable: 0 }).get(k);
    if (f === h.src && i === h.line) { e.self = true; e.selfHash = ho; continue; } // the held-out row itself (dropped by never-list at train time)
    e[kind].push(rel(f) + ':' + i + (ho ? ' (hash-holdout)' : '')); if (!ho) e.trainable++;
  }
  let ex = 0, nr = 0, selfAny = 0, trainItems = 0, selfTrained = 0; const bySet = {}, perFile = {};
  for (const [k, e] of per) { if (e.self) { selfAny++; if (!e.selfHash) selfTrained++; } if (e.trainable) trainItems++; if (e.exact.length) ex++; else if (e.near.length) nr++;
    if (e.exact.length || e.near.length) bySet[held[k].set] = (bySet[held[k].set] || 0) + 1;
    // Fixed 6 Dec: strip the "(hash-holdout)" label too, so keys are files, not rows.
    for (const x of new Set([...e.exact, ...e.near].map(p => p.replace(/:\d+( \(hash-holdout\))?$/, '')))) perFile[x] = (perFile[x] || 0) + 1;
    detail.push({ build: b, set: held[k].set, idea: held[k].idea, self_row_in_files: e.self, self_row_hash_holdout: e.selfHash, copies_not_hash_holdout: e.trainable, exact: e.exact, near: e.near }); }
  summary[b] = { dirs, files: files.map(rel), items: held.length, exposed_exact: ex, exposed_near_only: nr, exposed_total: ex + nr, heldout_row_itself_in_build_files: selfAny, heldout_row_itself_not_hash_holdout: selfTrained, items_with_a_copy_not_hash_holdout: trainItems, exposed_by_heldout_set: bySet, items_exposed_per_file: perFile };
  console.log(b, 'exact', ex, 'near-only', nr, 'total', ex + nr, 'self-row', selfAny, 'self-not-hash-held', selfTrained, 'items-with-trainable-copy', trainItems, JSON.stringify(bySet));
}
fs.writeFileSync(OUT + '/leak-all-matches.jsonl', detail.map(d => JSON.stringify(d)).join('\n') + '\n');
fs.writeFileSync(OUT + '/leak-exposure-by-build.json', JSON.stringify(summary, null, 1));
fs.writeFileSync(OUT + '/heldout-534-items.jsonl', held.map(h => JSON.stringify({ set: h.set, idea: h.idea, line: h.line, q: h.q })).join('\n') + '\n');

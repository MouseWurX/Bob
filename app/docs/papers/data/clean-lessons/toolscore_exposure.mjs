// Read-only: exposure of the 196 tool-score conversations (tool-score.mjs rule: out/lessons/lessons.jsonl rows whose
// idea is a 5% md5 hash-holdout and that have an assistant turn) inside each build's training-side lesson files.
// Same matching rule as the leak check: first user message, normalised; exact text or same first 60 chars.
// Usage: node toolscore_exposure.mjs <out dir for results> <folder holding "Agent 00/bob-model-lab">
import fs from 'fs'; import path from 'path'; import crypto from 'crypto';
const OUT = process.argv[2];
const ROOT = (process.argv[3] || '.').replace(/\\/g, '/').replace(/\/?$/, '/'); const LAB = ROOT + 'Agent 00/bob-model-lab/out/';
const isHoldout = id => parseInt(crypto.createHash('md5').update(String(id)).digest('hex').slice(0, 8), 16) / 0xFFFFFFFF < 0.05;
const norm = s => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
const firstUser = l => { const m = (l?.messages || []).find(m => m.role === 'user'); return m ? norm(typeof m.content === 'string' ? m.content : JSON.stringify(m.content)) : ''; };
function* rows(p) { const L = fs.readFileSync(p, 'utf8').split('\n'); for (let i = 0; i < L.length; i++) { const t = L[i].trim(); if (!t) continue; let o; try { o = JSON.parse(t); } catch { continue; } yield [i + 1, o]; } }
const rel = f => path.relative(ROOT, f).replace(/\\/g, '/');
const SRC = path.resolve(LAB + 'lessons/lessons.jsonl');
const conv = [];
for (const [i, l] of rows(SRC)) if (l.idea !== undefined && isHoldout(l.idea) && l.messages?.some(m => m.role === 'assistant')) conv.push({ id: String(l.idea), line: i, q: firstUser(l) });
console.log('tool-score conversations', conv.length);
const byQ = new Map(), by60 = new Map();
conv.forEach((c, k) => { (byQ.get(c.q) || byQ.set(c.q, []).get(c.q)).push(k); const p = c.q.slice(0, 60); (by60.get(p) || by60.set(p, []).get(p)).push(k); });
const V3 = ['lessons', 'lessons-coding-2', 'lessons-codefix', 'lessons-recover', 'lessons-clarify', 'lessons-notes', 'lessons-newtool', 'lessons-selfhelp', 'lessons-selfcheck', 'lessons-research', 'lessons-understand', 'lessons-formats', 'lessons-gamemaster', 'lessons-refusals', 'lessons-languages', 'lessons-reasoning'];
const BUILDS = { 'riker-v1-24Bob': ['lessons'], 'riker-v2': ['lessons', 'lessons-coding'], 'riker-v3-28Bob': V3 };
const summary = {}, detail = [];
for (const [b, dirs] of Object.entries(BUILDS)) {
  const files = dirs.flatMap(d => fs.readdirSync(LAB + d).filter(n => n.endsWith('.jsonl') && n !== 'ideas.jsonl').sort().map(n => path.resolve(LAB + d + '/' + n)));
  const per = new Map();
  for (const f of files) for (const [i, l] of rows(f)) { const q = firstUser(l); if (!q) continue;
    const hit = (k, kind) => { const c = conv[k]; if (f === SRC && i === c.line) return; const e = per.get(k) || per.set(k, { exact: [], near: [], trainable: 0 }).get(k); const ho = isHoldout(l.idea); e[kind].push(rel(f) + ':' + i + (ho ? ' (hash-holdout)' : '')); if (!ho) e.trainable++; };
    for (const k of byQ.get(q) || []) hit(k, 'exact');
    for (const k of by60.get(q.slice(0, 60)) || []) if (conv[k].q !== q) hit(k, 'near'); }
  let ex = 0, nr = 0, tr = 0;
  for (const [k, e] of per) { if (e.exact.length) ex++; else if (e.near.length) nr++; if (e.trainable) tr++; detail.push({ build: b, id: conv[k].id, line: conv[k].line, ...e }); }
  summary[b] = { conversations: conv.length, exposed_exact: ex, exposed_near_only: nr, exposed_total: ex + nr, with_copy_not_hash_holdout: tr };
  console.log(b, JSON.stringify(summary[b]));
}
fs.writeFileSync(OUT + '/toolscore-196-exposure.json', JSON.stringify({ rule: 'tool-score.mjs: out/lessons/lessons.jsonl, md5 hash-holdout 5%, has assistant turn; self row excluded', ids: conv.map(c => c.id), summary }, null, 1));
fs.writeFileSync(OUT + '/toolscore-196-matches.jsonl', detail.map(d => JSON.stringify(d)).join('\n') + '\n');

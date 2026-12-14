// Dec 10 2026 (the owner: "I also want bob to continue working through a job" and, at the end, list "the steps he
// made decisions for, and suggest other good solutions for the decisions, why you chose the way you did for each
// option, and difficulty in changing").
// Bob writes a decision he made on his own as one line:
//   Decision: <what he picked> | Others: <other good ways> | Why: <why this one> | To change: <easy, medium or hard, and how>
// (an older "Assumption: ..." line counts too). Each one is kept with the job (listed at its end) and in
// decisions.jsonl in Bob's data folder, newest last, for review later.
import fs from 'node:fs';
import path from 'node:path';

const LINE = /^\s*(?:[-*•]\s*|\d+[.)]\s*)?(?:\*\*)?\[?(decision|assumption(?: made)?|assumed)\]?(?:\*\*)?\s*[:\-–]\s*(?:\*\*)?\s*(.{3,900}?)\s*$/gim;
const FIELD = /^\s*(others?|other options?|alternatives?|why|reason|to change|change|undo)\s*[:=-]\s*/i;
const clean = (t) => String(t || '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
export function decisionsIn(text) {
  const out = [];
  for (const m of String(text || '').matchAll(LINE)) {
    const parts = m[2].split('|').map(clean).filter(Boolean);
    const d = { pick: '', others: '', why: '', change: '' };
    for (const p of parts) {
      const f = FIELD.exec(p);
      if (!f) { if (!d.pick) d.pick = p; else if (!d.others) d.others = p; else if (!d.why) d.why = p; else if (!d.change) d.change = p; continue; }
      const k = /^oth|^alt/i.test(f[1]) ? 'others' : /^why|^reason/i.test(f[1]) ? 'why' : 'change';
      d[k] = p.slice(f[0].length).trim();
    }
    if (d.pick && !out.some((o) => o.pick === d.pick)) out.push(d);
  }
  return out.slice(0, 20);
}
// "Confidence: 5/10" (or 5 out of 10) in a reply: the lowest one given, or null.
export function confidenceIn(text) {
  const all = [...String(text || '').matchAll(/\bconfidence\s*(?:level|score)?\s*[:=]?\s*(\d{1,2})\s*(?:\/|out of)\s*10\b/gi)].map((m) => Number(m[1])).filter((n) => n >= 0 && n <= 10);
  return all.length ? Math.min(...all) : null;
}
export const DECIDE_MIN = 7;
export const LOW_CONFIDENCE_NOTE = (n) => `[Bob note, not from the user: you rated your confidence ${n}/10, under ${DECIDE_MIN}. Don't act on it yet: look it up with a read-only tool (read, search, list, look at), then rate it again. Only at ${DECIDE_MIN} or more take the safest way that can be undone, with a Decision: line.]`;
export const DECIDE_FILE = 'decisions.jsonl';
const KEEP = 2000;
export function saveDecisions(cfg, rows) {
  if (!rows.length || !cfg?.dataDir) return;
  const f = path.join(cfg.dataDir, DECIDE_FILE);
  try {
    let old = []; try { old = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean); } catch {}
    fs.writeFileSync(f, [...old, ...rows.map((r) => JSON.stringify(r))].slice(-KEEP).join('\n') + '\n');
  } catch {}
}
export function decidedLine(list) {
  const rows = list.map((d, i) => [`${i + 1}. ${d.pick}`, d.why && `   Why: ${d.why}`, d.others && `   Other options: ${d.others}`, `   To change: ${d.change || 'not said'}`].filter(Boolean).join('\n'));
  return `📝 Decisions I made on my own (check these):\n${rows.join('\n')}`;
}
export const leftLine = (list) => `⏸ Left for your OK (nobody answered the card in time, so I kept going without ${list.length === 1 ? 'it' : 'them'}): ${list.map((a, i) => `${i + 1}. ${a}`).join(' ')} Press Carry on to be asked again.`;

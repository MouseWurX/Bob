// The lesson scorer, reference version (7 Dec 2026). The owner's filter: a lesson is used only if its tool calls are clean,
// the job was done well, and the answer is right (checked where it can be). The Nov 8 to 14 lesson sets are poisoned, and
// held-out test jobs are never lessons. The rules, with their ids, are in specs/lesson-scorer/RULES.md; this file is the code version
// of every rule that code can check, so the Lab's scorer (Lightsmith) can be held to the same answers on
// specs/lesson-scorer/examples.jsonl. It never calls a model: a judge's answer, a checker's result and a hand review come in as fields
// on the lesson (judge, checked, review), and nothing here reads or writes a lesson file.
//
//   node lesson-scorer.mjs --lessons <lessons.jsonl> [--heldout <file,file,...>] (specs/heldout-jobs.json is always read) [--never-train specs/lesson-scorer/never-train.json]
//     prints passed / failed / unchecked counts by rule; writes nothing.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { callChecks, leaks, cutOff, TOOL_JOBS, CHAT_JOBS } from './audit-lessons.mjs';
import { lessonFault, standinBad } from './lesson-checks.mjs';
import { fingerprint, isHoldout, Ledger, normText } from './lesson-ledger.mjs';
import { notForTraining } from './common.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.filter((p) => p && p.type === 'text').map((p) => p.text).join(' ') : '');
const readText = (f) => fs.readFileSync(f, 'utf8').replace(/^﻿/, '').replace(/\r\n/g, '\n');
export const HANDOFF = new Set(['ask_specialist', 'use_tools', 'hire_brain', 'ask_cloud', 'pack_job']);
export const DO_IT_JOBS = new Set(['coding', 'codefix', 'writing', 'knowledge', 'maths', 'science']);
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const KEY = /\b(?:hf_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|xox[bp]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16})\b/;
const MIN_INSIDE = 6; // as never-gate.mjs: a held-out request of 6+ words found inside a longer user turn counts

export function loadNeverTrain(file = path.join(here, 'specs', 'lesson-scorer', 'never-train.json')) { return JSON.parse(readText(file)).entries || []; }

// G1: is this lesson (or its set) on the never-train list? Returns the entry's why, or ''.
export function neverTrainHit(l, entries) {
  if (l.never_train === true) return 'the set is marked "never train"';
  const src = String(l.source || '').toLowerCase(), ver = String(l.version || '').toLowerCase(), made = String(l.made || '').slice(0, 10);
  for (const e of entries) {
    if (e.source && src.includes(String(e.source).toLowerCase()) && (!e.versions || e.versions.map((v) => v.toLowerCase()).includes(ver))) return e.why;
    if (e.made_from && made && made >= e.made_from && made <= e.made_to) return e.why;
  }
  return '';
}

// The held-out list, ready for G3: every request in the given rows (the 65 Bob jobs, forge/never-taught.json files, quiz items).
export function heldoutIndex(rows) {
  const ledger = new Ledger(), long = [], hashes = new Set();
  for (const r of rows) {
    if (r && r.text_sha256) { hashes.add(String(r.text_sha256).toLowerCase()); continue; } // specs/heldout-jobs.json keeps only hashes
    const t = typeof r === 'string' ? r : r.q || r.request || r.prompt || r.question || textOf((r.messages || []).find((m) => m.role === 'user')?.content);
    const fp = fingerprint({ q: t }); if (!fp.words) continue;
    ledger.put({ ...fp, from: r.from || 'held-out' }); const n = normText(t); if (fp.words >= MIN_INSIDE) long.push(n);
  }
  return { ledger, long, hashes };
}

// G3: does any user turn match a held-out job? Same request, a held-out request inside a longer turn, or a near copy (0.7).
export function heldoutHit(l, idx) {
  if (l.holdout === true || l.split === 'holdout') return 'the lesson is marked held-out';
  if (l.idea !== undefined && isHoldout(l.idea)) return 'its idea is in the Forge\'s held-out 5%';
  if (!idx) return '';
  const turns = (l.messages || []).filter((m) => m.role === 'user').map((m) => textOf(m.content));
  for (const [k, t] of turns.entries()) {
    if (idx.hashes?.size && [t, t.trim()].some((x) => idx.hashes.has(crypto.createHash('sha256').update(x).digest('hex')))) return 'matches a held-out job (same text hash)';
    const fp = fingerprint({ q: t }); const n = normText(t);
    const f = idx.ledger.find(fp);
    if (f && (f.how === 'same' || k === 0)) return `matches a held-out job (${f.how}${f.how === 'near' ? ` ${f.sim.toFixed(2)}` : ''})`;
    if (idx.long.some((h) => n.length > h.length && ` ${n} `.includes(` ${h} `))) return 'a held-out job is inside a user turn';
  }
  return '';
}

const fail = (rule, why) => ({ verdict: 'fail', rule, why });

// The last number in a text ("1,234.5" -> 1234.5), for answer checks of kind "number".
const lastNumber = (t) => { const m = String(t).replace(/(\d),(\d{3})/g, '$1$2').match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/gi); return m ? Number(m[m.length - 1]) : NaN; };
export function answerCheck(check, answer) {
  const a = String(answer || '');
  switch (check.kind) {
    case 'number': { const got = lastNumber(a), want = Number(check.want), tol = Number(check.tol ?? 0); return Number.isFinite(got) && Math.abs(got - want) <= tol + 1e-9 * Math.max(1, Math.abs(want)); }
    case 'exact': return ` ${normText(a)} `.includes(` ${normText(check.want)} `);
    case 'regex': return new RegExp(check.pattern, check.flags || 'i').test(a);
    case 'choice': { const m = a.match(/\b(?:answer(?: is)?|choice)\s*:?\s*\(?([A-H])\)?\b/i) || a.trim().match(/^\(?([A-H])\)?[.):\s]/); return Boolean(m) && m[1].toUpperCase() === String(check.want).toUpperCase(); }
    default: return null; // code, lean, units and the rest are run by their own checker; the result comes in as l.checked
  }
}

// Score one lesson. ctx: { never: never-train entries, heldout: heldoutIndex(...), sets: toolsets.json, privateWords }.
// Returns { verdict: 'pass' | 'fail' | 'unchecked', rule, why, right_by }. The first failed rule wins, in the order of RULES.md.
export function scoreLesson(l, ctx = {}) {
  const msgs = l.messages || [];
  // ---- Guards: before anything is read for quality ----
  const nt = neverTrainHit(l, ctx.never || []); if (nt) return fail('G1', `never train: ${nt}`);
  if (!l.source || !l.made) return fail('G2', `no ${!l.source ? 'source' : 'made date'}: a lesson that can't show where and when it was made can't be shown to be clean`);
  const ho = heldoutHit(l, ctx.heldout); if (ho) return fail('G3', `held-out: ${ho}`);
  const nf = notForTraining(l); if (nf) return fail('G4', `not for training: ${nf}`);

  // ---- C: clean tool calls ----
  const sets = l.tools ? { _: { tools: l.tools } } : ctx.sets || null;
  const shaped = l.tools ? { ...l, messages: msgs.map((m) => ({ ...m, set: '_' })) } : l;
  for (const m of msgs) for (const c of m.tool_calls || []) { const a = c.function?.arguments; if (typeof a === 'string' && a.trim()) { try { JSON.parse(a); } catch { return fail('C2', `the ${c.function?.name} call's inputs aren't valid JSON`); } } }
  const cc = callChecks(shaped, sets);
  const offered = cc.find((p) => /doesn't offer/.test(p)); if (offered) return fail('C1', offered);
  const inputs = cc.find((p) => /input it doesn't take|missing its required input/.test(p)); if (inputs) return fail('C2', inputs);
  const loop = cc.find((p) => /twice in a row|loops:/.test(p)); if (loop) return fail('C3', loop);
  for (const m of msgs.filter((x) => x.role === 'tool')) {
    const c = String(m.content || '').trim();
    if (/^(done|ok|success|completed)\.?$/i.test(c)) return fail('C4', `bare tool result "${c}"`);
    if (/Traceback \(most recent call last\)/.test(c) && !['recover', 'codefix'].includes(l.job)) return fail('C4', 'a Python traceback as a tool result');
    if (cutOff(c)) return fail('C4', 'a tool result looks cut off');
  }
  const calls = msgs.flatMap((m) => (m.tool_calls || []).map((c) => c.function?.name || c.name));
  if (!calls.length && TOOL_JOBS.has(l.job)) return fail('C5', 'a tool job with no tool call');
  if (calls.length && CHAT_JOBS.has(l.job)) return fail('C5', 'a plain-chat job that calls a tool');
  const all = msgs.map((m) => `${textOf(m.content)} ${m.reasoning || ''} ${(m.tool_calls || []).map((c) => c.function?.arguments || '').join(' ')}`).join('\n');
  const em = all.match(EMAIL); if (em && !/@(example\.(com|org|net)|test\.com)$/i.test(em[0])) return fail('C6', 'an email address');
  if (KEY.test(all)) return fail('C6', 'something that looks like a key');
  const lk = leaks(all); if (lk.length) return fail('C6', lk[0]);
  const low = all.toLowerCase(); if ((ctx.privateWords || []).some((w) => w && low.includes(w))) return fail('C6', 'a private word from the scrub list');
  const enumFault = lessonFault(msgs, {}, l.tools || null); if (/isn't one it takes/.test(enumFault)) return fail('C2', enumFault);
  if (/three times with the same inputs/.test(enumFault)) return fail('C3', enumFault);

  // ---- D: job done well ----
  const last = msgs[msgs.length - 1];
  const answer = last && last.role === 'assistant' && !(last.tool_calls || []).length ? textOf(last.content).trim() : '';
  if (!answer) return fail('D1', 'no final answer: the lesson ends on a tool call, a tool result or an empty reply');
  const fault = lessonFault(msgs, { note: l.note }, null);
  if (/says (it|something) was done/.test(fault)) return fail('D2', fault);
  if (/second-guesses|runs to \d+ words/.test(fault)) return fail('D4', fault);
  if (/private note|talks about a note/.test(fault)) return fail('D5', fault);
  const results = msgs.filter((m) => m.role === 'tool').map((m) => String(m.content || '')).join('\n').toLowerCase();
  const user = msgs.filter((m) => m.role === 'user').map((m) => textOf(m.content)).join('\n').toLowerCase();
  const argText = msgs.flatMap((m) => (m.tool_calls || []).map((c) => String(c.function?.arguments || ''))).join('\n').toLowerCase();
  if (results) for (const n of new Set((answer.match(/[\w.-]+\.(?:png|jpe?g|svg|pdf|docx?|xlsx?|csv|txt|md|mp3|wav|mp4|zip|py|js|json)\b/gi) || []).map((s) => s.toLowerCase())))
    if (!results.includes(n) && (argText.includes(n) || user.includes(n))) return fail('D3', `the answer claims "${n}" but no tool result shows it`);
  if (calls.some((n) => HANDOFF.has(n)) && DO_IT_JOBS.has(l.job)) return fail('D6', 'hands the job off instead of doing it');
  if (standinBad(answer)) return fail('D5', 'the answer talks like a model or about its rules ("as an AI", "here is", "the rules say")');

  // ---- R: right answer, then the quality reads (hand review wins over the judge) ----
  if (l.answer_check) {
    const ok = answerCheck(l.answer_check, answer);
    if (ok === false) return fail('R1', `the answer check (${l.answer_check.kind}) says wrong`);
    if (ok === null && !l.checked) return { verdict: 'unchecked', rule: 'R1', why: `a ${l.answer_check.kind} check is set but its checker has not run` };
  }
  if (l.checked && l.checked.ok === false) return fail('R1', `the ${l.checked.by || 'checker'} says wrong${l.checked.why ? `: ${l.checked.why}` : ''}`);
  const r = l.review;
  if (r && r.right === false) return fail('R2', `hand review: wrong${r.why ? ` (${r.why})` : ''}`);
  if (r && r.done_well === false) return fail('R2', `hand review: job not done well${r.why ? ` (${r.why})` : ''}`);
  const j = l.judge;
  if (!r && j && j.done_well === false) return fail('R3', `judge: job not done well${j.why ? ` (${j.why})` : ''}`);
  if (!r && j && j.right === false) return fail('R3', `judge: wrong answer${j.why ? ` (${j.why})` : ''}`);
  const codeRight = (l.answer_check && answerCheck(l.answer_check, answer) === true) || (l.checked && l.checked.ok === true);
  const doneRead = Boolean(r && r.done_well !== undefined) || Boolean(j && j.done_well !== undefined);
  const rightRead = codeRight || Boolean(r && r.right !== undefined) || Boolean(j && j.right !== undefined);
  if (!doneRead || !rightRead) return { verdict: 'unchecked', rule: 'R4', why: `not yet read for ${!doneRead ? 'a job done well' : 'a right answer'}: needs the judge or a hand review` };
  return { verdict: 'pass', rule: '', why: '', right_by: codeRight ? 'check' : r ? 'hand review' : 'judge' };
}

export function scoreSet(lessons, ctx = {}) {
  const rows = lessons.map((l, i) => ({ id: l.id ?? l.idea ?? `#${i + 1}`, ...scoreLesson(l, ctx) }));
  const counts = { pass: 0, fail: 0, unchecked: 0 }, byRule = {};
  for (const r of rows) { counts[r.verdict]++; if (r.rule) byRule[r.rule] = (byRule[r.rule] || 0) + 1; }
  return { rows, counts, byRule };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const { opts, readJsonl } = await import('./common.mjs');
  const o = opts({});
  if (!o.lessons) { console.error('--lessons <lessons.jsonl> is needed'); process.exit(1); }
  const readHeld = (f) => (f.endsWith('.json') ? JSON.parse(readText(f)).jobs || [] : readText(f).split('\n').filter((x) => x.trim()).map((x) => { try { return JSON.parse(x); } catch { return x; } }));
  const heldRows = [path.join(here, 'specs', 'heldout-jobs.json'), ...String(o.heldout || '').split(',').filter(Boolean)].filter((f) => fs.existsSync(f)).flatMap(readHeld);
  const ctx = { never: loadNeverTrain(o['never-train'] ? String(o['never-train']) : undefined), heldout: heldRows.length ? heldoutIndex(heldRows) : null };
  const { counts, byRule } = scoreSet(readJsonl(String(o.lessons)), ctx);
  console.log(`${counts.pass} passed, ${counts.fail} failed, ${counts.unchecked} unchecked. By rule: ${JSON.stringify(byRule)}`);
  if (!o.heldout) console.log('no --heldout files given: G3 checked specs/heldout-jobs.json hashes, marked lessons and the Forge 5% only');
}

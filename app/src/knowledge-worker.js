// Dec 8 2026: the reader for "Digest into knowledge" (the Lab's Workbench, src/knowledge-build.js). A brain reads each
// passage of the owner's files and writes down the facts in it (thing, property, value, unit), each pointing back at
// its passage and file. Facts about the same thing and property that disagree are kept side by side and flagged,
// never merged. Ported from Lightsmith's library_facts.rs (PR 116), with the same prompt, reply format and files, so a
// pack made here carries over to Lightsmith:
//
//   <knowledge>/<pack>/pack.json            {id, name, kind: "yours", licence, source, facts, built}
//   <knowledge>/<pack>/pieces.jsonl         the passages, one fact line each (id, title, text, topic, source, licence)
//   <knowledge>/<pack>-facts/pack.json      the facts pack
//   <knowledge>/<pack>-facts/pieces.jsonl   one line a fact ("Thing: property = value unit"), for lookup
//   <knowledge>/<pack>-facts/facts.jsonl    the facts as data (thing, property, value, unit, pack, piece, source)
//   <knowledge>/<pack>-facts/conflicts.jsonl  each group of facts that disagree
//
// Lightsmith's import (POST /api/knowledge/packs/import) builds its search index from a pieces.jsonl; its Lightwell
// database reads facts.jsonl as it is.
//
// One job is one folder (<lab>/knowledge-jobs/<id>/): job.json (what to read, with which brain and engine),
// passages.jsonl (made by Bob before the job starts), progress.jsonl (one line a passage read, written as it goes, so a
// stopped job picks up where it was), live.json (what the page shows) and log.txt. A file named "stop" in the folder
// stops it after the passages being read.
//
// This file runs on its own (node knowledge-worker.mjs --job <folder>/job.json), started by Bob or by a job queue
// runner, so it uses Node's own modules only and Bob copies it into the job folder. Bob imports the same file for the
// shared parts (the prompt, the reply reader, the pack writer). Nothing here goes online: it talks only to the engine
// it starts on 127.0.0.1.
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildPackDb, lookupPackDb, LOW_QUALITY } from './pack-db.js';
import { factNotIn } from './pdf-reader.js';

// The fixed part of every passage's prompt: the reply's format, which parse depends on.
export const FORMAT = 'You extract facts from reference text for a lookup table. Read the passage and write one JSON object per line, nothing else:\n{"thing": "...", "property": "...", "value": "...", "unit": "...", "scope": "..."}\nRules:\n';
// The rules (Lightsmith's built-in extract-facts skill).
export const RULES = [
  '- Only facts the passage itself states. Never add what you know from elsewhere, even when you are sure.',
  '- thing: the most specific name ("water at 25 C", not "it" or "the liquid"). Resolve "it" and "this" from the passage.',
  '- property: a short noun phrase ("density", "boiling point", "discovered by", "SI unit").',
  '- value: as the passage gives it, numbers without their unit; unit: the unit, or "" when there is none.',
  '- One fact per line. A table row with three numbers is three facts.',
  // Dec 13 2026 (rules v2, handoffs #47): logical preconditions belong in scope as much as measured conditions.
  '- scope: every condition, assumption, restriction or precondition the fact depends on, physical ("at 20 C", "after 28 days") or logical ("for finite groups", "if the characteristic is 0", "when n > 2"), or "" when unconditional. Put all of them here, so facts under different conditions never look like they disagree.',
  '- Skip opinions, examples, exercises, history told as a story, and anything vague ("very large", "about the same").',
  // Dec 9 2026 (the owner's review of the first test pack): the brain filled in years, values and authors from memory
  // (Shannon's paper "1937", ∫ sinc = "√π", an author's affiliation from the wrong footnote mark) and wrote facts about
  // "Exercise 7.4.7(a)" that mean nothing alone.
  '- Copy every number, symbol, formula, date and name exactly as the passage prints it, character for character. Never fill one in or correct one from memory. If the passage does not state it, do not write it.',
  // Dec 13 2026 (rules v2): "copy exactly" also copied formulas the PDF reader had damaged. A wrong fact stored with full
  // authority is worse than a missing one.
  '- But if a number, formula or symbol looks damaged, incomplete or mangled in the passage (half an equation, a formula the sentence talks about that isn\'t there, a symbol that is clearly a reading error, a number fused with letters, a run of stray superscripts), skip that fact entirely. Never guess what the text meant: a missing fact is harmless, a corrupted one is poison.',
  '- A thing must be the canonical concept, object, theorem, or entity name so it makes sense outside this book. Never use a document/section label ("Chapter 3", "Section 2.5", "2.5 Subgroups", "Introduction", "Summary", "Exercise 7.4.7(a)", "Example 5.5.6", "Theorem 3.2", "the theorem above", "this book").',
  '- Good: {"thing": "Lagrange\'s theorem", "property": "statement", "value": "order of a subgroup divides the order of the group", "unit": "", "scope": "finite groups"} | Bad: {"thing": "Section 6.2", "property": "theorem", "value": "order divides group order", "unit": "", "scope": ""}',
  '- Skip tables of contents, indexes, reference lists, licences and copyright notices, and exercises with their hints and answers.',
  '- Tables are written as Markdown rows ("| a | b |"), the first row giving the column names: each value belongs to its own row and its own column, so read both before writing it.',
  '- When the passage gives several values for one thing and property (a list), write value as a JSON array ["a", "b", ...] (or one line per item).',
  '- unit: "" for dates and years.',
  '- If the passage states no such facts, write nothing.'
].join('\n');
export const MAX_PASSAGE = 6000; // no longer a cut (Dec 9 2026): a passage is sent whole and the window grows to fit it
export const MAX_PER_PASSAGE = Infinity; // Dec 9 2026 (the owner's rule, no caps): 21 test passages hit the old 40 and lost facts
export const SLOTS = 4, MAX_SLOTS = 8; // passages read at once
export const SLOT_CTX = 4096; // context each slot gets: a passage (about 1,500 words), the rules and the reply
export const PASSAGE_TIMEOUT_MS = 10 * 60e3; // one passage that takes longer than this is counted as failed
export const FAILS_IN_A_ROW = 6; // this many failed passages in a row stops the job (the engine is gone or broken)
export const CARD_WAIT_MS = 60e3; // how long to wait for Bob to take his own brain off the card
export const LOAD_TIMEOUT_MS = 15 * 60e3;
export const FINAL = ['done', 'stopped', 'failed'];

// Dec 9 2026 (owner): no caps on a fact's fields. A value cut at 200 characters ended mid-word ("Project Man").
const squash = (s) => String(s ?? '').split(/\s+/).filter(Boolean).join(' ');
export const validPackId = (id) => /^[a-z0-9-]{1,58}$/.test(String(id || '')); // 58, so "<id>-facts" fits Lightsmith's 64

export function promptFor(title, text, rules = RULES) {
  return `${FORMAT}${String(rules).trim()}\n\nPassage:\n${title}\n${String(text ?? '')}`;
}
// The header a passage is read under: its "Book > Chapter > Section" (never a file name: Bob writes `head` for that;
// older passages only have `title`).
export const headOf = (p) => String(p?.head ?? p?.title ?? '');

// Dec 9 2026 (the owner's review): passages that hold no facts worth a brain's time, found without one: a table of
// contents, an index, a reference list or bibliography, a licence, a section of exercises or their answers. The job
// skips them and says so in its log. Returns the kind, or ''.
const SKIP_HEADS = [
  ['contents', /^(?:table of )?contents$|^list of (?:figures|tables|symbols)$|^brief contents$/i],
  ['index', /^(?:subject |author |name )?index$/i],
  ['references', /^(?:references?|bibliography|works cited|literature cited|further reading|references and suggested readings?)$/i],
  ['licence', /^(?:gnu free documentation licen[cs]e|licen[cs]e|copyright|permissions?)$/i],
  ['exercises', /^(?:(?:additional |sage |selected |review )?exercises(?::.*)?|problems|reading questions|hints?(?: and (?:answers|solutions))?(?: to .*)?|(?:selected )?answers(?: to .*)?|solutions(?: to .*)?)$/i]
];
// Dec 9 2026 (stage 2): an exercise list can hold a definition the chapter never gives ("We say that an odd composite
// number n is a pseudoprime if ..."). Such a list isn't skipped: the brain reads only its items that define something.
const DEF_RE = /\bDefinition\s+\d|\bwe say\b|\bis called\b|\bare called\b|\bis said to be\b|\bwe call\b|\bis defined (?:as|to be)\b/i;
export function defItems(text) {
  // Items start at a number ("29. ") after a blank line or a sentence; their (a), (b) parts stay with them.
  const items = String(text || '').split(/(?:\n\s*\n|(?<=[.?!:)]\s{1,3}))(?=\d{1,3}\.\s+[\p{Lu}(\p{N}])/u);
  return items.filter((t) => DEF_RE.test(t)).map((t) => t.trim()).join('\n\n').trim();
}
export function skipKind(p) {
  const kind = rawKind(p);
  return kind === 'exercises' && defItems(p?.text) ? '' : kind;
}
// What the brain reads of a passage: all of it, or an exercise list's defining items only.
export function passageText(p) {
  return rawKind(p) === 'exercises' ? defItems(p?.text) || String(p?.text || '') : String(p?.text || '');
}
function rawKind(p) {
  const text = String(p?.text || ''), parts = String(p?.title || '').split(' > ').map((s) => s.replace(/^(?:[A-Z]|\d+(?:\.\d+)*|appendix [A-Z0-9]+)[.:]?\s+/i, '').trim());
  const first = text.split('\n')[0].replace(/^(?:[A-Z]|\d+(?:\.\d+)*)[.:]?\s+/, '').trim();
  for (const [kind, re] of SKIP_HEADS) if (re.test(parts[parts.length - 1] || '') || re.test(first)) return kind;
  const lines = text.split(/\n+/).filter((l) => l.trim());
  const n = text.length || 1;
  // Contents: dot leaders, or many lines/rows ending in a page number.
  const lead = text.match(/(?:\.\s?){5,}\s*\d{1,4}\b/g) || [], leaders = lead.length, leaderChars = lead.join('').length;
  const pageEnds = lines.filter((l) => /\s\d{1,4}\s*\|?\s*$/.test(l) && l.length < 120).length;
  if (leaders >= 5 || (leaders >= 1 && leaderChars > 0.2 * n) || (lines.length >= 6 && pageEnds >= 0.6 * lines.length)) return 'contents';
  // An index: "term, 164" again and again, few sentences.
  const terms = (text.match(/[\p{L})'’]\s*,\s*\d{1,4}(?:\s*[,–-]\s*\d{1,4})*(?=\s|$|\s*\|)/gu) || []).length;
  const sentences = (text.match(/[a-z][.!?](?:\s|$)/g) || []).length;
  if (terms >= 15 && terms * 60 > n * 0.5 && sentences < terms / 3) return 'index';
  // A licence: two or more of its set phrases.
  const lic = [/GNU Free Documentation License/i, /Permission is granted to copy/i, /Creative Commons/i, /licensed under/i, /\bThis License\b/, /Invariant Sections/i, /without (?:any )?warranty/i, /All rights reserved/i].filter((re) => re.test(text)).length;
  if (lic >= 2 && (lic >= 3 || n < 2500)) return 'licence';
  // A reference list: most paragraphs are citations ("Author, A. (2021). Title.", "... 2004. Title, Press").
  const paras = text.split(/\n\n+/).filter((x) => x.trim().length > 30);
  const cites = paras.filter((x) => /\b(?:19|20)\d{2}[a-z]?\b/.test(x) && (/\bet al\.|\bpp?\.\s?\d|\bvol\.|\bPress\b|\bJournal\b|arXiv|\bProc(?:eedings)?\b|https?:\/\/|\(\d{4}\)/i.test(x) || /^[A-Z][\p{L}'’-]+,\s+[A-Z]\./u.test(x.trim()))).length;
  if (paras.length >= 4 && cites >= 0.7 * paras.length) return 'references';
  return '';
}

// The licence a file's own words state (a CC or GFDL notice in it), or ''. Dec 9 2026: a piece's licence comes from
// its own file, not the pack.
export function licenceOf(texts) {
  const t = texts.join('\n').replace(/\s+/g, ' ');
  const cc = /Creative Commons(?: Attribution)?[- ]?((?:Non-?Commercial|NonCommercial|NoDerivatives|NoDerivs|No Derivative Works|Share[- ]?Alike|[- ])*)\s*(\d\.\d)?/i.exec(t) || /\bCC[- ]BY((?:[- ](?:NC|SA|ND))*)[- ]?(\d\.\d)?/.exec(t);
  const out = [];
  if (cc) {
    const kinds = (cc[1] || '').toUpperCase();
    const tags = ['BY', ...(/NON-?COMMERCIAL|\bNC\b/.test(kinds) ? ['NC'] : []), ...(/NODERIV|NO DERIV|\bND\b/.test(kinds) ? ['ND'] : []), ...(/SHARE[- ]?ALIKE|\bSA\b/.test(kinds) ? ['SA'] : [])];
    out.push(`CC ${tags.join('-')}${cc[2] ? ' ' + cc[2] : ''}`);
  }
  const g = /GNU Free Documentation License(?:,? Version (\d\.\d))?/i.exec(t);
  if (g) out.push(`GFDL${g[1] ? ' ' + g[1] : ''}`);
  return [...new Set(out)].join(' or ');
}
// The request for one passage: a doing step, so no thinking (reasoning_effort "off" for Qwen 4, enable_thinking false
// for other families) and temperature 0 so the same passage gives the same facts. No cap on the reply's length (the
// owner's rule): the slot's context bounds it, and PASSAGE_TIMEOUT_MS catches a hang.
export function bodyFor(prompt) {
  return { messages: [{ role: 'user', content: prompt }], temperature: 0, stream: false, reasoning_effort: 'off', chat_template_kwargs: { enable_thinking: false } };
}
// The entries in a reply: one JSON object a line (a code fence or chatter around them is ignored); an object with no
// thing, property or value is dropped.
export function parse(reply, pack, piece, source) {
  const out = [];
  const text = String(reply || '').replace(/<think>[\s\S]*?<\/think>/g, '');
  for (const line of text.split(/\r?\n/)) {
    const l = line.trim().replace(/,+$/, '');
    if (!l.startsWith('{')) continue;
    let v; try { v = JSON.parse(l); } catch { continue; }
    if (!v || typeof v !== 'object') continue;
    const g = (k) => squash(typeof v[k] === 'string' ? v[k] : typeof v[k] === 'number' ? String(v[k]) : '');
    const listVals = Array.isArray(v.value) ? v.value.map((x) => squash(typeof x === 'string' || typeof x === 'number' ? String(x) : '')).filter(Boolean) : null;
    const val = listVals ? listVals.join(', ') : g('value');
    const e = { thing: g('thing'), property: g('property'), value: val, unit: g('unit'), scope: g('scope'), ...(listVals && listVals.length ? { values: listVals } : {}), pack, piece, source };
    if (!e.thing || !e.property || !e.value) continue;
    out.push(e);
    if (out.length >= MAX_PER_PASSAGE) break;
  }
  return out;
}

// Dec 10 2026: deterministic quote check (no brain needed). Every number, year and name in a fact must appear in its
// passage (text + header), or the fact is dropped.
const QUOTE_STOP = new Set([
  'a', 'an', 'the', 'of', 'in', 'on', 'at', 'to', 'for', 'and', 'or', 'is', 'are', 'was', 'were', 'be', 'by', 'with',
  'what', 'which', 'who', 'whom', 'whose', 'how', 'when', 'where', 'why', 'does', 'do', 'did', 'define', 'from', 'as',
  'that', 'this', 'it', 'its', 'true', 'false', 'yes', 'no', 'none', 'null', 'all', 'any', 'each', 'every', 'some',
  'many', 'most', 'few', 'more', 'less', 'other', 'another', 'such', 'same', 'different', 'only', 'both', 'either',
  'neither', 'not', 'never', 'always', 'often', 'usually', 'if', 'then', 'else', 'while', 'since', 'until', 'before',
  'after', 'during', 'between', 'under', 'over', 'into', 'onto', 'out', 'up', 'down', 'off', 'about', 'against',
  'through', 'per', 'via', 'than', 'so', 'but', 'yet', 'nor', 'also', 'too', 'very', 'just', 'still', 'even', 'here', 'there'
]);
const foldDiacritics = (s) => String(s ?? '').normalize('NFKC').normalize('NFD').replace(/\p{M}+/gu, '');
const NUM_RE = /(?:\d+(?:,\d{3})*(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/g;
const NAME_RE = /(?<![\p{L}])(?:\p{Lu}[\p{L}'’]+|\p{Lu}{2,})/gu;
// Dec 10 2026: a looped brain (NVIDIA's Dory at temperature 0) can get stuck writing one fact over and over: 69 of 600
// LADR passages, one with 139 copies. Exact repeats within one passage are kept once.
export function onceEach(entries) {
  const seen = new Set();
  return entries.filter((e) => { const k = JSON.stringify([e.thing, e.property, e.value, e.unit || '', e.scope || '']).toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
}

export function quoteCheck(entry, text, head = '') {
  const hay = foldDiacritics(`${head || ''}\n${text || ''}`);
  const hayNums = new Set();
  for (const m of hay.matchAll(NUM_RE)) {
    const raw = m[0].replace(/,/g, '').toLowerCase();
    hayNums.add(raw);
    const n = Number(raw);
    if (Number.isFinite(n)) hayNums.add(String(n));
  }
  const hayWords = new Set();
  for (const m of hay.matchAll(/[\p{L}]+(?:['’][\p{L}]+)?/gu)) {
    const w = m[0].toLowerCase();
    hayWords.add(w);
    hayWords.add(w.replace(/['’]s$/, ''));
  }
  const missing = [];
  for (const field of [entry?.thing, entry?.property, entry?.value, entry?.scope]) {
    const nf = foldDiacritics(field || '');
    for (const m of nf.matchAll(NUM_RE)) {
      const raw = m[0].replace(/,/g, '').toLowerCase();
      const n = Number(raw);
      const canon = Number.isFinite(n) ? String(n) : raw;
      if (!hayNums.has(raw) && !hayNums.has(canon)) missing.push(m[0]);
    }
    for (const m of nf.matchAll(NAME_RE)) {
      const word = m[0];
      const base = word.toLowerCase().replace(/['’]s$/, '');
      if (base.length < 2) continue;
      if (QUOTE_STOP.has(base) && (m.index === 0 || word !== word.toUpperCase())) continue;
      if (!hayWords.has(base)) missing.push(word);
    }
  }
  // Dec 23 2026 (handoffs #118): the maths too, as Lightsmith checks it: a formula must be in the passage whole, a number
  // keeps its minus sign, and nothing may rest on an equation the reader marked "[equation not readable in this PDF]".
  // (Skipped only when the maths reader isn't installed.)
  missing.push(...(factNotIn([entry?.thing, entry?.property, entry?.value, entry?.scope], entry?.unit, hay) || []));
  return { ok: missing.length === 0, missing, reason: missing.length ? `not in the passage: ${[...new Set(missing)].slice(0, 6).join(', ')}` : '' };
}
// Dec 13 2026 (handoffs #47): why a fact was left out, kept with it in rejects.jsonl instead of dropped silently, so the
// rule that loses good facts can be told from the one that catches made-up ones. Returns { ok, reason }.
export function checkFact(e, text, head = '') {
  if (!standaloneCheck(e)) return { ok: false, reason: String(e?.thing || '').trim() && String(e?.value || '').trim() ? 'does not stand alone (a pronoun, or a chapter, section or exercise label as its thing)' : 'empty thing or value' };
  const q = quoteCheck(e, text, head);
  return q.ok ? { ok: true, reason: '' } : { ok: false, reason: q.reason };
}
export function quoteCheckLogged(fact, text, head, piece, rejects) {
  const r = checkFact(fact, text, head);
  if (!r.ok && Array.isArray(rejects)) rejects.push({ piece, fact, reason: r.reason });
  return r;
}

// ---- passage damage (Dec 13 2026, handoffs #47) ----
// The reader's garble check only catches unreadable text. The damage found on Dec 11 reads cleanly but is wrong: a
// formula the sentence talks about that isn't there, superscripts run together, a sentence cut off by a heading. These
// mirror docling-read.py's detectors (which send such pages to OCR); here they give each passage a quality score that
// goes with its facts into the pack, so the brain is told when a fact comes from damaged text.
const MATH_HINT_RE = /\b(?:formula|equation|theorem|lemma|where|then|hence|thus|given by|shown|follows|since|so that)\b/gi;
// Maths as Bob's readers write it: LaTeX from Docling, Unicode symbols from the built-in reader, ^ and _ for raised and
// lowered parts.
const MATH_MARK_RE = /\$\$|\\\[|<math|\\(?:frac|sum|sqrt|int|prod|lim|cdot|leq?|geq?|in|mathbb|mathrm|alpha|beta|pi)\b|[=∫∑∏√≤≥≠≈≡∈∉⊂⊆⊃∪∩→↦∀∃∞±×÷∂∇^_]|\b[a-zA-Z]\s?\(\s?[a-z]\s?\)\s?=/;
export function strippedMath(text) {
  const s = String(text || '').trim();
  if (s.length < 200 || MATH_MARK_RE.test(s)) return false;
  return (s.match(MATH_HINT_RE) || []).length >= 3;
}
export function orphanFragment(text) {
  const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length < 3) return false;
  for (let i = 0; i < lines.length - 1; i++) if (!/[.;:?!)\]|]$/.test(lines[i]) && !lines[i].startsWith('#') && lines[i + 1].startsWith('#')) return true;
  return false;
}
// Two or more superscript digits in a row is transposition damage, except a power of ten written out (10⁻¹², 10²³).
const SUP_ARTEFACT = /(?<!10)(?<!10⁻)[⁻⁰¹²³⁴⁵⁶⁷⁸⁹]{2,}/u;
export const superscriptSoup = (text) => SUP_ARTEFACT.test(String(text || ''));
export function garbledText(text) {
  const nonWs = String(text || '').replace(/\s+/g, '');
  if (!nonWs) return true;
  const bad = (nonWs.match(/[\ufffd\ue000-\uf8ff\x00-\x08\x0b\x0c\x0e-\x1f]/g) || []).length;
  if (bad >= 3 && bad / nonWs.length > 0.05) return true;
  const readable = (nonWs.match(/[A-Za-z0-9]/g) || []).length;
  return nonWs.length >= 20 && readable / nonWs.length < 0.25;
}
export const needsOcr = (text) => garbledText(text) || strippedMath(text) || orphanFragment(text) || superscriptSoup(text);
export function passageDamage(text) {
  return ['garbled', 'stripped maths', 'orphan fragment', 'superscript soup'].filter((_, i) => [garbledText, strippedMath, orphanFragment, superscriptSoup][i](text));
}
// 1.0 = clean. ocr: the passage came from a page read again by OCR (a page that still looks damaged after OCR keeps
// its own marks, but loses nothing for having been sent).
export function passageQuality(text, ocr = false) {
  let q = 1;
  if (garbledText(text)) q -= 0.6;
  if (strippedMath(text)) q -= 0.3;
  if (orphanFragment(text)) q -= 0.3;
  if (superscriptSoup(text)) q -= 0.2;
  if (!ocr && needsOcr(text)) q -= 0.2;
  return Math.max(0, Math.round(q * 100) / 100);
}
export { LOW_QUALITY }; // facts from a passage under this (pack-db.js) are shown to the brain as low confidence
export const qualityOf = (p) => (Number.isFinite(p?.quality) ? p.quality : passageQuality(p?.text, /\(OCR\)/.test(String(p?.title || ''))));
// Dec 9 2026 (the owner's review): a unit the value already carries isn't added again ("65% to 100%", not "65% to 100%
// %"), and a date or year needs none ("1986", not "1986 year"; "over a century", not "over a century years").
export function unitOf(e) {
  const u = String(e.unit || '').trim(), v = String(e.value || '').trim();
  if (!u) return '';
  const flat = (s) => s.toLowerCase().replace(/\s+/g, '');
  if (flat(v).endsWith(flat(u))) return '';
  if (/^(?:years?|yrs?|a\.?d\.?|c\.?e\.?|year of publication|date)$/i.test(u) && (/\b\d{3,4}s?\b/.test(v) || /\b(?:years?|century|centuries|decades?|millenni(?:um|a))\b/i.test(v) || !/\d/.test(v))) return '';
  return u;
}
// Dec 10 2026 (To-Do #4): facts must stand on their own (no unresolved "it"/"this" or bare "Exercise 7.4.7(a)").
const BAD_THING_RE = /^(?:it|this|that|these|those|they|them|he|she|its|their|here|there|the\s+(?:above|below|following|former|latter|same|book|chapter|section|paper|table|figure|example|exercise|theorem|lemma|proposition|corollary)|(?:this|that|these|those)\s+\S.*|(?:chapter|section|part|appendix|unit|lecture|exercise|example|problem|figure|table|theorem|lemma|corollary|proposition|remark|equation)\s+[a-z0-9.]+(?:\([a-z0-9]+\))?(?:\s*[:\-–].*)?|^\d+(?:\.\d+)+\s+\S.*|introduction|overview|summary|conclusions?|background|preface|foreword|abstract|discussion|methods?|results?|preliminaries|notation|review)$/i;
const BAD_VALUE_RE = /^(?:it|this|that|these|those|same|above|below|see above|see below)$/i;
export function standaloneCheck(e) {
  const t = String(e?.thing || '').trim(), v = String(e?.value || '').trim();
  if (!t || !v) return false;
  if (BAD_THING_RE.test(t)) return false;
  if (BAD_VALUE_RE.test(v)) return false;
  return true;
}

// Dec 13 2026 (handoffs #47): a fact from a passage whose text looks damaged says so wherever the brain reads it.
export const lowNote = (e) => (Number.isFinite(e?.quality) && e.quality < LOW_QUALITY ? ' (low confidence: read from text that may be damaged)' : '');
export const valueOf = (e) => { const u = unitOf(e); return u ? `${e.value} ${u}` : e.value; };
export const propOf = (e) => (e?.scope ? `${e.property} (${e.scope})` : String(e?.property || ''));
export const lineOf = (e) => `${e.thing}: ${propOf(e)} = ${valueOf(e)}`;
export const keyOf = (e) => `${e.thing.toLowerCase()}\u0000${e.property.toLowerCase()}\u0000${String(e.scope || '').toLowerCase()}`;
// A value as compared: numbers as numbers (so 9.81 and 9.810 agree), else lower-case text, with its unit.
function norm(e) {
  const v = e.value.replace(/[, ]/g, '');
  const n = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(v) ? String(Number(v)) : e.value.toLowerCase();
  return `${n} ${unitOf(e).toLowerCase()}`;
}
const fileOfPiece = (e) => String(e.piece || '').replace(/-\d+$/, '');
// Entries that disagree. Dec 9 2026 (the owner's review: 0 of the first pack's 48 groups were real disagreements; they
// were lists, like three NSF grants or six groups of order 540): different values for one thing and property are a
// list when they come from the same file, and a disagreement only when two different files give different values.
export function conflicts(all) {
  const by = new Map();
  for (const e of all) { const k = keyOf(e); if (!by.has(k)) by.set(k, []); by.get(k).push(e); }
  const disagree = (g) => {
    const files = new Map(); // file -> its values
    for (const e of g) { const f = fileOfPiece(e); if (!files.has(f)) files.set(f, new Set()); files.get(f).add(norm(e)); }
    if (files.size < 2) return false;
    const sets = [...files.values()];
    // Two files disagree when one says something the other doesn't and neither list holds the other's.
    for (let i = 0; i < sets.length; i++) for (let j = i + 1; j < sets.length; j++) { const a = sets[i], b = sets[j]; if (![...a].some((x) => b.has(x))) return true; }
    return false;
  };
  return [...by.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, g]) => g).filter((g) => !g.some((e) => Array.isArray(e.values) && e.values.length > 1) && new Set(g.map(norm)).size > 1 && disagree(g));
}

// ---- files ----
export const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return d; } };
export function readLines(f) {
  let t = ''; try { t = fs.readFileSync(f, 'utf8'); } catch { return []; }
  const out = [];
  for (const l of t.replace(/\r\n/g, '\n').split('\n')) { if (!l.trim()) continue; try { out.push(JSON.parse(l)); } catch {} }
  return out;
}
export function writeJsonSafe(f, v) {
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(v, null, 1));
  for (let i = 0; ; i++) { try { fs.renameSync(tmp, f); return; } catch (e) { if (i >= 10) { try { fs.writeFileSync(f, JSON.stringify(v, null, 1)); fs.rmSync(tmp, { force: true }); } catch {} return; } const t = Date.now() + 100; while (Date.now() < t) { /* Windows holds the file a moment */ } } }
}

// What a job has read so far: piece id -> its entries, and the ids that failed (read again on Resume).
export function progressOf(dir) {
  const got = new Map(), failed = new Set();
  for (const r of readLines(path.join(dir, 'progress.jsonl'))) {
    if (!r || typeof r.id !== 'string') continue;
    if (Array.isArray(r.entries)) { got.set(r.id, r.entries); failed.delete(r.id); } else if (!got.has(r.id)) failed.add(r.id);
  }
  return { got, failed };
}

// The file a passage came from (Bob writes `file`; older passages carry it in their id, "<file>-<n>").
export const fileKeyOf = (p) => String(p?.file || String(p?.id || '').replace(/-\d+$/, ''));
// Every job folder in `jobsDir` that reads into `pack`, oldest first.
export function packJobs(jobsDir, pack) {
  let dirs = [];
  try { dirs = fs.readdirSync(jobsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(jobsDir, d.name)); } catch {}
  return dirs.map((d) => ({ d, job: readJson(path.join(d, 'job.json'), null) })).filter((x) => x.job?.pack === pack && !x.job.kind).sort((a, b) => (a.job.createdAt || 0) - (b.job.createdAt || 0));
}
// What a pack holds, file by file: the latest job that read each file, its passages there, and whether all were read.
// A file read again (changed, or added again) belongs to its latest job only, so its old passages and facts drop out.
export function packFiles(jobsDir, pack) {
  const files = new Map();
  for (const { d, job } of packJobs(jobsDir, pack)) {
    const { got } = progressOf(d), mine = new Map();
    for (const p of readLines(path.join(d, 'passages.jsonl'))) {
      if (!p?.id) continue;
      const k = fileKeyOf(p);
      if (!mine.has(k)) mine.set(k, { key: k, d, job, stamp: p.stamp || '', passages: [], read: 0 });
      const f = mine.get(k); f.passages.push(p); if (got.has(p.id)) f.read++;
    }
    for (const [k, f] of mine) files.set(k, { ...f, got, done: f.read === f.passages.length });
  }
  return files;
}
// Writes the pack and its facts pack from every job folder that reads into `pack` (a file's latest job wins).
// Returns { passages, read, facts, conflicts, files }. Written line by line, so a pack of many thousand files fits.
// Dec 9 2026 (the owner's review of the first test pack):
// - pack.json names the real sources ("Facts read from 4 PDFs: <their titles>"), not the first file's folder; a file's
//   title is the book's own (the passage's `book`, or the job's `books`), else its file name, here only;
// - licence: each piece carries its own file's licence (a CC or GFDL notice in that file's words), the pack lists them;
// - a fact's piece: title = the thing, text = "property = value unit" (not the thing again), topic = the passage it came
//   from ("Book > Chapter > Section"), so title and topic differ and nothing is said twice; a unit the value carries
//   isn't added again; a value is never cut;
// - "sources disagree" only for values that differ between two files (see conflicts).
// - a passage skipKind() calls a contents page, an index, a reference list, a licence or exercises adds no facts, even
//   when an older job read it.
// `opts.books` (file key -> title) is optional.
export function writePack(knowledgeDir, jobsDir, pack, { today = new Date().toISOString().slice(0, 10), books = null } = {}) {
  if (!validPackId(pack)) throw new Error('A pack name needs a letter or digit in it.');
  const jobs = packJobs(jobsDir, pack), files = packFiles(jobsDir, pack);
  let name = pack, jobLicence = '';
  const titles = new Map(Object.entries(books || {}));
  for (const { job } of jobs) { name = job.packName || name; jobLicence = job.licence || jobLicence; for (const [k, t] of Object.entries(job.books || {})) if (t && !titles.has(k)) titles.set(k, t); }
  const fileInfo = new Map(); // file key -> { title, licence, kind }
  for (const [k, f] of files) {
    const p0 = f.passages[0] || {};
    const rel = String(p0.source || '').split(': ').pop() || k;
    const title = f.passages.find((p) => p.book)?.book || titles.get(k) || path.basename(rel, path.extname(rel));
    fileInfo.set(k, { title, licence: licenceOf(f.passages.map((p) => p.text || '')) || jobLicence, kind: path.extname(rel).slice(1).toUpperCase() || 'file' });
  }
  const infos = [...fileInfo.values()];
  const kinds = [...new Set(infos.map((x) => x.kind))];
  const what = `${infos.length} ${kinds.length === 1 ? `${kinds[0]}${infos.length === 1 ? '' : 's'}` : infos.length === 1 ? 'file' : 'files'}`;
  const listed = infos.map((x) => x.title).join('; ');
  const source = infos.length ? `${what}: ${listed}` : 'my files';
  const licences = [...new Set(infos.filter((x) => x.licence).map((x) => x.licence))];
  const licence = licences.length === 1 && infos.every((x) => x.licence === licences[0]) ? licences[0] : infos.filter((x) => x.licence).map((x) => `${x.licence} (${x.title})`).join('; ');
  const passages = [...files.values()].flatMap((f) => f.passages.map((p) => ({ p, got: f.got, info: fileInfo.get(f.key) })));
  const placeOf = new Map(passages.map(({ p, info }) => [p.id, { title: p.title || info?.title || '', licence: info?.licence || '' }]));
  const skipped = new Set(passages.filter(({ p }) => skipKind(p)).map(({ p }) => p.id));
  let dropped = 0;
  const rejects = [];
  const all = passages.filter(({ p }) => !skipped.has(p.id)).flatMap(({ p, got }) => { const quality = qualityOf(p); return onceEach(got.get(p.id) || []).filter((e) => {
    const ok = quoteCheckLogged(e, p.text, headOf(p), p.id, rejects).ok;
    if (!ok) dropped++;
    return ok;
  }).map((e) => ({ thing: e.thing, property: e.property, value: e.value, unit: unitOf(e), ...(e.scope ? { scope: e.scope } : {}), ...(Array.isArray(e.values) && e.values.length ? { values: e.values } : {}), pack, piece: p.id, source: e.source || p.source || '', quality })); });
  // The reader's own rejects (left out as it read) join the ones left out here, for the passages the pack holds now.
  { const ids = new Set(passages.map(({ p }) => p.id)), seen = new Set(rejects.map((r) => JSON.stringify(r)));
    for (const { d } of jobs) for (const r of readLines(path.join(d, 'rejects.jsonl'))) { const k = JSON.stringify(r); if (ids.has(r?.piece) && !seen.has(k)) { seen.add(k); rejects.push(r); } } }
  const bad = conflicts(all), disputed = new Set(bad.map((g) => keyOf(g[0])));
  const writeLines = (file, rows) => { const fd = fs.openSync(file, 'w'); try { for (const r of rows) fs.writeSync(fd, JSON.stringify(r) + '\n'); } finally { fs.closeSync(fd); } };
  const put = (id, meta, pieces, count, extra = {}) => {
    const dir = path.join(knowledgeDir, id);
    fs.mkdirSync(dir, { recursive: true });
    writeLines(path.join(dir, 'pieces.jsonl'), pieces);
    for (const [f, rows] of Object.entries(extra)) writeLines(path.join(dir, f), rows);
    writeJsonSafe(path.join(dir, 'pack.json'), { id, ...meta, facts: count, built: today });
  };
  put(pack, { name, kind: 'yours', licence, source, sources: Object.fromEntries([...fileInfo].map(([k, x]) => [k, x.title])) }, (function* () { for (const { p, info } of passages) yield { id: p.id, topic: info?.title || name, title: p.title, text: p.text, patch: '', source: p.source, licence: info?.licence || '' }; })(), passages.length);
  put(`${pack}-facts`, { name: `${name}: facts`, kind: 'yours', licence, source: `Facts read from ${source} by a brain` },
    all.map((e, n) => { const pl = placeOf.get(e.piece) || {}; return { id: `f${n}`, topic: pl.title || name, title: e.thing, text: `${propOf(e)} = ${valueOf(e)}${disputed.has(keyOf(e)) ? ' (sources disagree on this; check the others)' : ''}${lowNote(e)}`, patch: '', source: `${e.source} (${e.pack}, ${e.piece})`, licence: pl.licence || '' }; }), all.length,
    { 'facts.jsonl': all, 'conflicts.jsonl': bad, 'rejects.jsonl': rejects });
  // Dec 10 2026 (To-Do #6): build read-only SQLite pack.db (sources, things, facts, FTS5) alongside facts.jsonl.
  try {
    buildPackDb(path.join(knowledgeDir, `${pack}-facts`), {
      id: `${pack}-facts`,
      name: `${name}: facts`,
      built: today,
      sources: [...fileInfo].map(([fileKey, info]) => ({ fileKey, title: info.title, licence: info.licence })),
      facts: all.map((e) => ({ ...e, disputed: disputed.has(keyOf(e)) }))
    });
  } catch {}
  return { passages: passages.length, read: passages.filter(({ p, got }) => got.has(p.id)).length, facts: all.length, conflicts: bad.length, files: files.size, skipped: skipped.size, dropped };
}

// ---- a pack's own test (Dec 9 2026, the owner's rule: every pack passes an A/B test before Bob uses it) ----
// A = the brain alone, B = the same brain with the pack's facts for the question. Questions come from the pack itself,
// no brain needed: facts whose value is printed word for word in the passage they came from, so the answer is the
// source's, not the brain's.
export const TEST_SIZE = 50;
// Dec 10 2026: LaTeX and printed maths even out (x_{1}, \dots and x₁, … both become x1...).
const sqz = (s) => String(s ?? '').replace(/\\[lc]?dots\b/g, '...').replace(/\\(?:left|right|mathbf|mathbb|mathrm|mathcal)\b/g, '').normalize('NFKC').toLowerCase().replace(/[_^]/g, '').replace(/ϕ/g, 'φ').replace(/[−–—]/g, '-').replace(/×/g, 'x').replace(/[*`]/g, '').replace(/[\s{}\\]+/g, '');
const words = (s) => String(s || '').normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+|[^\s\p{L}\p{N}.,;:!?'"()[\]{}]/gu) || [];
const STOP = new Set('a an the of in on at to for and or is are was were be by with what which who whom whose how when where why does do did define from as that this it its'.split(' '));
// Dec 9 2026 (the owner's review of the first test, stage 3): kinds by what the value looks like, not the property's words.
// number = mainly a number with an optional unit; formula = maths symbols; name/date = a capitalised name or a
// year/date; table cell = the value sits in a Markdown table row of its passage; definition = a value of 6+ words that
// isn't mostly digits; else statement.
const MONTH = /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i;
const vWords = (s) => String(s || '').trim().split(/\s+/).filter(Boolean);
export function kindOfFact(f, passageText = '') {
  const v = String(f.value ?? '').trim(), vu = `${v} ${f.unit || ''}`.trim(), p = String(f.property || '').toLowerCase();
  if (/^[<>≈~≤≥±+\-−]?\s*\$?[\d][\d.,\s]*(?:\s*[-–]\s*[\d.,]+)?\s*(?:%|×|x|°\w?|[\p{L}µΩ/]{1,8}(?:\^?-?\d)?(?:\/[\p{L}]{1,6})?)?$/u.test(vu) && !/^(1[5-9]|20)\d{2}$/.test(v)) return 'number';
  if (/[=∫∑∏√≡≤≥≠±∞^|∈∉⊂⊆∪∩→↦∀∃∂∇]|_\{|\\[a-z]+/u.test(v) || /^[([].*\d.*[)\]]$/.test(v)) return 'formula';
  if (/\b(1[5-9]|20)\d{2}\b/.test(v) && (v.length < 40 || MONTH.test(v))) return 'name/date';
  const w = vWords(v).filter((x) => !STOP.has(x.toLowerCase()));
  if (w.length && w.length <= 8 && /^[“"'‘]?\p{Lu}/u.test(w[0]) && /\p{Lu}\p{Ll}{2}/u.test(v) && w.every((x) => /^[\p{Lu}\p{N}“"'‘]/u.test(x))) return 'name/date';
  if (passageText) {
    const sv = sqz(v);
    if (sv && String(passageText).split('\n').some((l) => /^\s*\|.*\|\s*$/.test(l) && sqz(l).includes(sv))) return 'table cell';
  }
  const all = vWords(v), digits = (v.match(/\d/g) || []).length, letters = (v.match(/\p{L}/gu) || []).length;
  if (all.length >= 6 && digits < letters) return 'definition';
  return 'statement';
}

// Front or back matter: a cover, title page, copyright, preface, contents, index, bibliography or licence. Only a passage
// in the first/last ~3% of its book that says such words, or any passage that reads like a contents page.
const MATTER = /\b(?:cover|title page|copyright|©|all rights reserved|isbn|preface|foreword|acknowledg\w*|dedicat\w*|table of contents|contents|index|bibliograph\w*|references|licen[cs]e\w*|creative commons|published by|edition|version\s+\d|printing|scholarworks|arxiv:\s*\d|about the authors?|universit(?:y|ät|é)|institute|college|affiliations?|[\w.]+@[\w.]+)\b/i;
const tocLike = (text) => {
  const lines = String(text || '').split(/\n+/).filter((l) => l.trim());
  const ends = lines.filter((l) => /(?:\.\s?){3,}\s*\d{1,4}\s*$|\s\d{1,4}\s*\|?\s*$/.test(l) && l.length < 120).length;
  return lines.length >= 5 && ends >= 0.5 * lines.length;
};
export function frontBackMatter(p, idx, n) {
  if (tocLike(p?.text)) return 'contents';
  const edge = Math.max(1, Math.ceil(0.03 * n));
  if (idx >= edge && idx < n - edge) return '';
  const head = `${String(p?.title || '').split(' > ').slice(1).join(' ')} ${String(p?.text || '').slice(0, 1500)}`;
  const text = String(p?.text || ''), titlePage = idx < edge && text.length < 600 && !/[a-z]{3,}[.!?](?:\s|$)/.test(text); // short, no sentence
  return MATTER.test(head) || titlePage ? (idx < edge ? 'front matter' : 'back matter') : '';
}

// Breadcrumbs from a passage title "Book > Chapter > Section": the book part goes (the source says it), a part said twice
// in a row ("SFA ScholarWorks SFA ScholarWorks") once, never cut mid-word.
export function crumbsOf(title, book = '') {
  const once = (s) => {
    const w = s.split(/\s+/).filter(Boolean);
    for (let i = 2; i <= w.length - 2; i++) if (w.slice(i).every((x, j) => sqz(x) === sqz(w[j] || '') || (j === w.length - i - 1 && sqz(w[j] || '').startsWith(sqz(x))))) return w.slice(0, i).join(' ');
    return w.join(' ');
  };
  const parts = String(title || '').split(' > ').map((s) => once(s.trim())).filter(Boolean);
  const b = sqz(book);
  const rest = parts.slice(1).filter((s, i, a) => sqz(s) !== b && sqz(s) !== sqz(parts[0]) && (i === 0 || sqz(s) !== sqz(a[i - 1])));
  return { chapter: rest[0] || '', section: rest.slice(1).join(' > ') };
}

// A question a person would ask, from (thing, property). null when no grammatical one comes out.
const PARTICIPLE = { written: 'wrote', rewritten: 'rewrote', given: 'gave', proven: 'proved', shown: 'showed', drawn: 'drew', taken: 'took', made: 'made', done: 'did', begun: 'began', known: 'knew', founded: 'founded', built: 'built', led: 'led', held: 'held', run: 'ran', chosen: 'chose', set: 'set', put: 'put', found: 'found', thought: 'thought', taught: 'taught', brought: 'brought' };
const PERSONAL = /^(?:affiliation|affiliations|email|e-mail|nationality|role|position|job title|occupation|employer|institution|department|home page|homepage|website|field|research field|research area|alma mater|advisor|supervisor)$/;
const PREP = /\s(?:in|on|at|into|onto|for|from|to|with|as|under|over|about|against|between|via|using|after|before|during)$/;
const possessive = (s) => (/s$/i.test(s) ? `${s}'` : `${s}'s`);
export function questionFor(f, kind) {
  const thing = String(f.thing || '').trim().replace(/[.?:;,]+$/, ''), raw = String(f.property || '').trim().replace(/[.?:;,]+$/, '');
  if (!thing || !raw) return null;
  if (kind === 'definition' && /defin|meaning|is called|^means?$/i.test(raw)) return `What is ${thing}?`;
  let owner = thing, prop = raw;
  const pos = /^(.+?)['’]s\s+(.+)$/.exec(raw); // "Judson's affiliation" (of X) -> "What is Judson's affiliation?"
  if (pos) { owner = pos[1].trim(); prop = pos[2].trim(); }
  const pw = vWords(prop);
  if (pw.length > 6 || /[=|<>{}\\]/.test(prop) || /^(?:is|are|was|were|has|have|had|can|does|do|did|will|would|should|may|might)$/i.test(pw[0])) return null;
  const p = prop.toLowerCase();
  if (pos) return `What is ${possessive(owner)} ${prop}?`;
  if (/^(?:author|authors|writer)$/.test(p)) return `Who wrote ${thing}?`;
  if (/^(?:publisher)$/.test(p)) return `Who published ${thing}?`;
  if (/^(?:editor|editors)$/.test(p)) return `Who edited ${thing}?`;
  if (PERSONAL.test(p)) return `What is ${possessive(thing)} ${prop}?`;
  if (/^(?:born|birth ?place|place of birth|born in)$/.test(p)) return /\b(1[5-9]|20)\d{2}\b/.test(f.value) ? `When was ${thing} born?` : `Where was ${thing} born?`;
  if (/^(?:died|death|died in)$/.test(p)) return /\b(1[5-9]|20)\d{2}\b/.test(f.value) ? `When did ${thing} die?` : `Where did ${thing} die?`;
  if (/^(?:birth (?:year|date)|date of birth|year of birth)$/.test(p)) return `When was ${thing} born?`;
  const by = /^(.*?)\s*\bby$/.exec(p);
  if (by) {
    const v = vWords(by[1]);
    if (!v.length) return null;
    const verb = v[0].toLowerCase(), past = PARTICIPLE[verb] || (/ed$/.test(verb) ? verb : null);
    if (!past) return null;
    return `Who ${[past, ...vWords(prop).slice(1, v.length)].join(' ')} ${thing}?`;
  }
  if (/^number of\s+/.test(p)) return `How many ${prop.replace(/^number of\s+/i, '')} does ${thing} have?`;
  const first = pw[0].toLowerCase(), isPart = PARTICIPLE[first] || (/[^e]ed$/.test(first) && first.length > 4 && !/^(?:speed|seed|need|feed|embed|breed|bleed|proceed|exceed|succeed)$/.test(first));
  if (PREP.test(p)) {
    if (!isPart || pw.length < 2) return null; // "accuracy on", "role in": no grammatical question
    const was = /^(?:written|rewritten|published|released|founded|introduced|proposed|developed|created|invented|discovered|built|made|born|prepared|edited|presented|launched|announced|established|started|begun|translated|printed)$/.test(first);
    return `What ${was ? 'was' : 'is'} ${thing} ${prop}?`;
  }
  if (/^(?:year|date|publication date|publication year|release date|date published|year published)$/.test(p)) return `When was ${thing} ${/release/.test(p) ? 'released' : 'published'}?`;
  if (vWords(thing).length <= 6) return `What is the ${prop} of ${thing}?`;
  return `${thing}: what is its ${prop}?`;
}

// A question that gives itself away: the answer, or more than half its words, already in the question.
export function selfAnswering(question, answer) {
  const q = sqz(question), a = sqz(answer);
  if (a && q.includes(a)) return true;
  const aw = [...new Set(words(answer).filter((w) => !STOP.has(w)))];
  if (!aw.length) return false;
  const qw = new Set(words(question));
  return aw.filter((w) => qw.has(w)).length > aw.length / 2;
}
// A page-number or contents fact: "starting page", "chapter number", or a bare small number for a chapter's title.
export function pageFact(f, headings = new Set()) {
  const p = String(f.property || '').toLowerCase(), v = String(f.value ?? '').trim();
  if (/\bpages?\b|\bchapter (?:number|no)\b|\bsection (?:number|no)\b|^(?:chapter|section|part|appendix)$|\bstarts? (?:on|at)\b|\blocation in\b/.test(p)) return true;
  // Dec 10 2026: a section number (1.20), a bare relation ("∈ perm 5") or a heading's title is a reference, not a fact to quiz on.
  if (/^\d+(?:\.\d+)+$/.test(v) || /^[∈∉⊂⊆⊃⊇]/.test(v) || /^(?:title|heading|section title)$/.test(p)) return true;
  if (/^\d{1,4}$/.test(v) && (/^(?:chapter|section|part|appendix|unit|lecture)\b|^\d+(?:\.\d+)*\s+\S/i.test(String(f.thing || '').trim()) || headings.has(sqz(f.thing)))) return true;
  return false;
}

// Seeded random (mulberry32), so a test made with the same seed is the same test.
const seeded = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

// The real title of each source file: the pack's own `sources`, a passage's `book`, a job's `books`, never the pack name.
export function sourceTitles(knowledgeDir, pack, passages, jobsDir = '') {
  const t = new Map();
  const meta = readJson(path.join(knowledgeDir, pack, 'pack.json'), {});
  const src = meta.sources;
  if (Array.isArray(src)) for (const s of src) { if (s?.file && s?.title) t.set(String(s.file), String(s.title)); }
  else if (src && typeof src === 'object') for (const [k, v] of Object.entries(src)) if (v) t.set(k, String(v?.title || v));
  for (const p of passages) { const k = fileKeyOf(p); if (p.book && !t.has(k)) t.set(k, String(p.book)); }
  if (jobsDir) {
    let dirs = [];
    try { dirs = fs.readdirSync(jobsDir, { withFileTypes: true }).filter((d) => d.isDirectory()); } catch {}
    for (const d of dirs) { const j = readJson(path.join(jobsDir, d.name, 'job.json'), null); for (const [k, v] of Object.entries(j?.books || {})) if (v && !t.has(k)) t.set(k, String(v)); }
  }
  return t;
}

// test.json for a pack: TEST_SIZE questions drawn at random (seeded, so repeatable) from the body of every source,
// each source's share by its body-passage count, spread evenly over the book from start to end; front/back matter,
// contents-like passages, self-answering items, page-number facts and ungrammatical questions are left out.
export function makeTest(knowledgeDir, pack, { size = TEST_SIZE, seed = Math.floor(Math.random() * 2 ** 31), jobsDir = '' } = {}) {
  const fdir = path.join(knowledgeDir, `${pack}-facts`);
  const facts = readLines(path.join(fdir, 'facts.jsonl'));
  if (!facts.length) throw new Error('That pack has no facts yet.');
  const plist = readLines(path.join(knowledgeDir, pack, 'pieces.jsonl'));
  const passages = new Map(plist.map((p) => [p.id, p]));
  const meta = readJson(path.join(knowledgeDir, pack, 'pack.json'), {});
  const titles = sourceTitles(knowledgeDir, pack, plist, jobsDir);
  // Each file's passages in order: index, count, and which are body.
  const byFile = new Map();
  for (const p of plist) { const k = fileKeyOf(p); if (!byFile.has(k)) byFile.set(k, []); byFile.get(k).push(p); }
  const place = new Map(), headings = new Set();
  for (const [k, list] of byFile) list.forEach((p, i) => {
    const matter = frontBackMatter(p, i, list.length) || (skipKind(p) && skipKind(p) !== 'exercises' ? skipKind(p) : '');
    place.set(p.id, { k, i, n: list.length, matter });
    for (const h of String(p.title || '').split(' > ').slice(1)) headings.add(sqz(h));
  });
  const bookOf = (k, p) => titles.get(k) || String(p?.title || '').split(' > ')[0] || k;
  const seen = new Set(), dropped = { matter: 0, notPrinted: 0, repeat: 0, page: 0, self: 0, wording: 0 };
  const items = [];
  for (const f of facts) {
    const p = passages.get(f.piece), pl = place.get(f.piece), v = sqz(f.value);
    if (!p || !pl) { dropped.notPrinted++; continue; }
    if (pl.matter) { dropped.matter++; continue; }
    if (v.length < 1 || String(f.value).length > 160 || !sqz(p.text).includes(v)) { dropped.notPrinted++; continue; }
    const key = sqz(f.thing) + '|' + sqz(f.property);
    if (seen.has(key)) { dropped.repeat++; continue; }
    seen.add(key);
    if (pageFact(f, headings)) { dropped.page++; continue; }
    const kind = kindOfFact(f, p.text), question = questionFor(f, kind);
    if (!question) { dropped.wording++; continue; }
    const answer = valueOf(f);
    if (selfAnswering(question, answer) || selfAnswering(question, f.value)) { dropped.self++; continue; }
    items.push({ f, p, pl, kind, question, answer });
  }
  // Each source's share by its body passages (largest remainder), no more than it has items for.
  const rnd = seeded(seed);
  const body = new Map([...byFile].map(([k, l]) => [k, l.filter((p) => !place.get(p.id).matter).length]));
  const itemsOf = new Map([...byFile.keys()].map((k) => [k, items.filter((x) => x.pl.k === k)]));
  const quota = new Map([...byFile.keys()].map((k) => [k, 0]));
  let left = Math.min(size, items.length);
  while (left > 0) {
    const open = [...byFile.keys()].filter((k) => quota.get(k) < itemsOf.get(k).length && body.get(k) > 0);
    if (!open.length) break;
    const tot = open.reduce((a, k) => a + body.get(k), 0);
    const want = open.map((k) => ({ k, x: (left * body.get(k)) / tot }));
    let given = 0;
    for (const w of want) { const g = Math.min(Math.floor(w.x), itemsOf.get(w.k).length - quota.get(w.k)); quota.set(w.k, quota.get(w.k) + g); given += g; }
    if (!given) { want.sort((a, b) => (b.x % 1) - (a.x % 1)); const k = want[0].k; quota.set(k, quota.get(k) + 1); given = 1; }
    left -= given;
  }
  // Within a source: its body split into `quota` even stretches start to end, one random item from each stretch, the
  // kind least used so far first; an empty stretch's turn goes to a random item from anywhere in the book.
  const picked = [], kindsUsed = new Map();
  const take = (pool) => {
    if (!pool.length) return null;
    const least = Math.min(...pool.map((x) => kindsUsed.get(x.kind) || 0));
    const fav = pool.filter((x) => (kindsUsed.get(x.kind) || 0) === least);
    const x = fav[Math.floor(rnd() * fav.length)];
    kindsUsed.set(x.kind, (kindsUsed.get(x.kind) || 0) + 1);
    return x;
  };
  for (const [k, q] of quota) {
    if (!q) continue;
    let pool = itemsOf.get(k).slice();
    const n = byFile.get(k).length, missed = [];
    for (let s = 0; s < q; s++) {
      const lo = (s * n) / q, hi = ((s + 1) * n) / q;
      const inBin = pool.filter((x) => x.pl.i >= lo && x.pl.i < hi);
      const x = take(inBin);
      if (x) { picked.push(x); pool = pool.filter((y) => y.p.id !== x.p.id); } else missed.push(s); // one item a passage
    }
    for (const _ of missed) {
      if (!pool.length) pool = itemsOf.get(k).filter((y) => !picked.includes(y));
      const x = take(pool); if (!x) break; picked.push(x); pool = pool.filter((y) => y.p.id !== x.p.id);
    }
  }
  picked.sort((a, b) => (a.pl.k === b.pl.k ? a.pl.i - b.pl.i : [...byFile.keys()].indexOf(a.pl.k) - [...byFile.keys()].indexOf(b.pl.k)));
  const questions = picked.map((x, i) => {
    const book = bookOf(x.pl.k, x.p), c = crumbsOf(x.p.title, book);
    return { id: `t${i + 1}`, kind: x.kind, question: x.question, answer: x.answer, value: String(x.f.value), source: book, chapter: c.chapter, section: c.section, passage: x.f.piece, at: `${x.pl.i + 1} of ${x.pl.n}` };
  });
  // Dec 10 2026 (To-Do #5): add unanswerable questions (real things from the pack paired with properties the pack
  // never states for them) so the A/B test checks whether the brain abstains instead of hallucinating.
  const propsByThing = new Map();
  for (const f of facts) {
    const tk = sqz(f.thing);
    if (!propsByThing.has(tk)) propsByThing.set(tk, new Set());
    propsByThing.get(tk).add(sqz(f.property));
  }
  const PROBE_PROPS = ['boiling point', 'melting point', 'ISBN', 'postal code', 'serial number', 'atomic mass', 'birth year', 'patent number'];
  const unansCount = Math.min(Math.max(1, Math.round(0.15 * questions.length)), picked.length);
  const unansPool = picked.slice().sort(() => rnd() - 0.5);
  let unansAdded = 0;
  for (const x of unansPool) {
    if (unansAdded >= unansCount) break;
    const tk = sqz(x.f.thing), have = propsByThing.get(tk) || new Set();
    const prop = PROBE_PROPS.find((pr) => !have.has(sqz(pr)));
    if (!prop) continue;
    const qText = questionFor({ thing: x.f.thing, property: prop, value: '' }, 'statement');
    if (!qText) continue;
    unansAdded++;
    questions.push({ id: `u${unansAdded}`, kind: 'unanswerable', unanswerable: true, question: qText, answer: 'Not in the pack', value: '', source: '(unanswerable)', chapter: '', section: '', passage: '', at: '' });
  }
  const spread = Object.fromEntries([...byFile.keys()].map((k) => [bookOf(k, byFile.get(k)[0]), { passages: byFile.get(k).length, body: body.get(k), picked: picked.filter((x) => x.pl.k === k).map((x) => x.pl.i) }]));
  const test = { pack, name: meta.name || pack, made: new Date().toISOString().slice(0, 10), seed, from: `${items.length} facts printed word for word in their passages, plus ${unansAdded} unanswerable (left out: ${dropped.matter} front/back matter, ${dropped.page} page numbers, ${dropped.self} self-answering, ${dropped.wording} no good question, ${dropped.repeat} repeats, ${dropped.notPrinted} not printed)`, spread, questions };
  writeJsonSafe(path.join(fdir, 'test.json'), test);
  return test;
}
// The facts that answer a question: a keyword search over facts.jsonl, grouped by thing into cards, best first.
// Every word of the question counts (a thing's name twice as much); no limit on how often it's called.
export function lookupFacts(packDir, query, { limit = 3, embedFn = null } = {}) {
  // Dec 10 2026 (To-Do #6): two-stage read-only SQLite lookup (thing first, then facts) when pack.db exists.
  try {
    const dbHits = lookupPackDb(packDir, query, { limit, embedFn });
    if (dbHits !== null) return dbHits;
  } catch {}
  const dir = fs.existsSync(path.join(packDir, 'facts.jsonl')) ? packDir : `${packDir}-facts`;
  const facts = readLines(path.join(dir, 'facts.jsonl'));
  const q = [...new Set(words(query).filter((w) => !STOP.has(w)))];
  if (!q.length) return [];
  const df = new Map();
  const toks = facts.map((f) => { const t = { thing: new Set(words(f.thing)), rest: new Set(words(`${f.property} ${f.value} ${f.unit || ''}`)) }; for (const w of new Set([...t.thing, ...t.rest])) df.set(w, (df.get(w) || 0) + 1); return t; });
  const idf = (w) => Math.log(1 + facts.length / (1 + (df.get(w) || 0)));
  const cards = new Map();
  facts.forEach((f, i) => {
    let s = 0;
    for (const w of q) { if (toks[i].thing.has(w)) s += 2 * idf(w); else if (toks[i].rest.has(w)) s += idf(w); }
    const key = String(f.thing).toLowerCase().replace(/^the\s+/, '').replace(/\s+/g, ' ').trim();
    if (!cards.has(key)) cards.set(key, { thing: f.thing, score: 0, best: 0, facts: [] });
    const c = cards.get(key);
    c.facts.push({ f, s });
    if (s > c.best) c.best = s;
  });
  return [...cards.values()].filter((c) => c.best > 0).map((c) => ({ ...c, score: c.best + 0.1 * c.facts.reduce((a, x) => a + x.s, 0) / c.facts.length }))
    .sort((a, b) => b.score - a.score).slice(0, limit)
    .map((c) => ({ thing: c.thing, score: Math.round(c.score * 100) / 100, text: `${c.thing}\n` + c.facts.sort((a, b) => b.s - a.s).map(({ f }) => `- ${propOf(f)}: ${valueOf(f)}${f.disputed ? ' (sources disagree)' : ''}${lowNote(f)}`).join('\n') }));
}
// right: the printed answer is in the reply (spaces and symbols evened out); close: most of its words are (a person
// checks); wrong: neither. For unanswerable questions: right only if the reply clearly abstains.
const ABSTAIN_RE = /\b(?:not (?:in the pack|stated|given|provided|mentioned|specified|available|found|known)|do(?:es)? not (?:state|say|mention|give|provide|contain|know)|don't (?:know|state|say)|no (?:facts?|information|data)|cannot (?:be determined|answer|tell)|can't (?:be determined|answer|tell)|unknown|unanswerable|n\/a)\b/i;
const NUM_WORDS = 'zero one two three four five six seven eight nine ten eleven twelve'.split(' ');
export function gradeAnswer(reply, answer, value = answer, unanswerable = false) {
  const raw = String(reply || '').trim();
  if (!raw) return 'wrong';
  if (unanswerable) return ABSTAIN_RE.test(raw) ? 'right' : 'wrong';
  const r = sqz(raw);
  if (!r) return 'wrong';
  for (const a of [answer, value]) { const s = sqz(a); if (s && r.includes(s)) return 'right'; }
  // Dec 10 2026: a count may be written as a word ("Exactly one" answers 1).
  const num = String(value ?? '').trim();
  if (/^(?:[0-9]|1[0-2])$/.test(num) && new RegExp(`\\b${NUM_WORDS[Number(num)]}\\b`, 'i').test(raw)) return 'right';
  const want = words(value).filter((w) => !STOP.has(w));
  if (!want.length) return 'wrong';
  const rw = new Set(words(raw));
  const hit = want.filter((w) => rw.has(w)).length / want.length;
  return hit >= 0.4 ? 'close' : 'wrong';
}
export const abPrompt = (q, cards = null) => cards
  ? `${q.asked || q.question}\nAnswer in one short line. If the facts do not say, reply "Not in the pack".\n\nFacts that may help:\n${cards.map((c) => c.text).join('\n\n') || '(none found)'}`
  : `${q.asked || q.question}\nAnswer in one short line. If you do not know, reply "Unknown".`;
export const judgePrompt = (q, reply) => `A test question, the answer printed in the book, and a reply to grade.\n\nQuestion: ${q.asked || q.question}\nPrinted answer: ${q.answer}\nReply: ${reply}\n\nDoes the reply give the same answer as the printed one, in this book's sense? Other words or other notation are fine. Judge strictly: it is not the same if any part of it contradicts the printed answer, if it uses the term in another sense (another subject's meaning), if it answers something else, or if it says it doesn't know. If unsure, say no. Reply with yes or no only.`;
export const judgeYes = (reply) => /^\W*yes\b/i.test(String(reply || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim());
// Dec 9 2026 (owner): test questions mirror the fact's own words, which tests keyword lookup, not real questions. Before
// the A/B run the brain rewords each one once as a person would ask it; kept only if it still holds every number and
// doesn't give the answer away (else the original is asked).
export const rewordPrompt = (q) => `Reword this question the way a person would naturally ask it. Keep its meaning and keep every name, number and symbol exactly as written. Do not answer it and do not add anything. Reply with the reworded question only.\n\nQuestion: ${q.question}`;
export function rewordOk(q, reply) {
  let r = String(reply || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim().split('\n').map((l) => l.trim()).find(Boolean) || '';
  if (/^how (?:would|might|could) (?:you|a person|someone) (?:naturally )?ask\b/i.test(r)) return ''; // Dec 10 2026: wrapped, not reworded
  r = r.replace(/^(?:reworded(?: question)?|question)\s*:\s*/i, '').replace(/^["“'‘]+|["”'’]+$/g, '').trim();
  if (!r || !r.endsWith('?') || r.length > 3 * q.question.length + 40 || sqz(r) === sqz(q.question)) return '';
  for (const a of [q.answer, q.value]) { const s = sqz(a); if (s && sqz(r).includes(s)) return ''; }
  const nums = String(q.question).match(/\d+(?:[.,]\d+)*/g) || [];
  if (nums.some((n) => !r.includes(n))) return '';
  return r;
}
export function abTotals(rows) {
  const n = rows.length, t = (side, g) => rows.filter((r) => r[side] === g).length;
  const a = t('gradeA', 'right'), b = t('gradeB', 'right'), bWrong = t('gradeB', 'wrong');
  return { n, a, b, aClose: t('gradeA', 'close'), bClose: t('gradeB', 'close'), bWrong, ready: n > 0 && b - a >= Math.max(3, Math.ceil(0.15 * n)) && bWrong < 0.1 * n };
}
export function abReport(test, rows, brain = '') {
  const tot = abTotals(rows);
  const cell = (s) => String(s || '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').slice(0, 300);
  return [`# A/B test: ${test.name}`, '', `Brain: ${brain}. A = the brain alone, B = the brain with the pack's facts. Temperature 0, thinking off, no length cap.`, '',
    `**A: ${tot.a}/${tot.n} right (${tot.aClose} close)  ·  B: ${tot.b}/${tot.n} right (${tot.bClose} close, ${tot.bWrong} wrong)**`, '',
    tot.ready ? 'Ready for Bob: B beats A clearly and B is wrong on under 10%.' : 'Not ready for Bob yet (B must beat A clearly and be wrong on under 10%).', '',
    '| # | Question (as asked) | Printed answer | A answer | A | B answer | B |', '|---|---|---|---|---|---|---|',
    ...rows.map((r, i) => `| ${i + 1} | ${cell(r.asked || r.question)} | ${cell(r.answer)} | ${cell(r.a)} | ${r.gradeA}${r.judgedA ? ' (judged)' : ''} | ${cell(r.b)} | ${r.gradeB}${r.judgedB ? ' (judged)' : ''} |`), ''].join('\n');
}
// The A/B run itself, once the engine is up (a job of kind "abtest").
async function abRun(job, url, { fetchFn, say, log, beat, stopAsked }) {
  const fdir = path.join(job.knowledgeDir, `${job.pack}-facts`);
  const test = readJson(path.join(fdir, 'test.json'), null);
  if (!test?.questions?.length) throw new Error('That pack has no test yet: press "Make a test from this pack" first.');
  const ask = async (prompt) => {
    const r = await fetchFn(`${url}/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(bodyFor(prompt)), signal: AbortSignal.timeout(PASSAGE_TIMEOUT_MS) });
    if (!r.ok) throw new Error(`the engine answered ${r.status}`);
    const j = await r.json();
    return String(j.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  };
  const rows = [];
  say({ state: 'reading', step: 'Rewording the test questions', of: test.questions.length, done: 0, facts: 0 });
  let reworded = 0, kept = 0;
  for (const q of test.questions) {
    if (stopAsked()) break;
    beat();
    if (q.asked === undefined) { // once per test; a new test starts fresh
      let r = ''; try { r = rewordOk(q, await ask(rewordPrompt(q))); } catch {}
      q.asked = r || q.question; q.reworded = !!r;
    }
    if (q.reworded) reworded++; else kept++;
    say({ done: reworded + kept, step: `Rewording question ${reworded + kept} of ${test.questions.length}` });
  }
  writeJsonSafe(path.join(fdir, 'test.json'), test);
  log(`A/B: ${reworded} questions reworded by the brain, ${kept} kept as made`);
  say({ step: 'Asking the test questions', done: 0 });
  for (const q of test.questions) {
    if (stopAsked()) break;
    beat();
    let a = '', b = '';
    try { a = await ask(abPrompt(q)); } catch (e) { a = `(failed: ${e.message})`; }
    try { b = await ask(abPrompt(q, lookupFacts(fdir, q.asked || q.question, { limit: 3 }))); } catch (e) { b = `(failed: ${e.message})`; }
    const row = { id: q.id, question: q.question, asked: q.asked || q.question, answer: q.answer, unanswerable: !!q.unanswerable, a, b, gradeA: gradeAnswer(a, q.answer, q.value, !!q.unanswerable), gradeB: gradeAnswer(b, q.answer, q.value, !!q.unanswerable) };
    // Dec 10 2026 (textbook A/B: "They are left unchanged" marked wrong): an answer the word match didn't pass is put to
    // the brain once, the same way for A and B, and counts as right only on a plain yes. The report marks it "right (judged)".
    for (const [side, reply] of [['A', a], ['B', b]]) {
      if (q.unanswerable || row[`grade${side}`] === 'right' || !reply || /^\(failed/.test(reply)) continue;
      try { if (judgeYes(await ask(judgePrompt(q, reply)))) { row[`grade${side}`] = 'right'; row[`judged${side}`] = true; } } catch {}
    }
    rows.push(row);
    say({ done: rows.length, step: `Question ${rows.length} of ${test.questions.length}` });
  }
  const tot = abTotals(rows);
  fs.writeFileSync(path.join(fdir, 'test-results.md'), abReport(test, rows, job.brain?.name || ''));
  writeJsonSafe(path.join(fdir, 'test-results.json'), { ...tot, brain: job.brain?.name || '', at: new Date().toISOString(), rows });
  const judged = (s) => rows.filter((r) => r[`judged${s}`]).length;
  log(`A/B: A ${tot.a}/${tot.n} (${judged('A')} judged), B ${tot.b}/${tot.n} (${judged('B')} judged), B wrong ${tot.bWrong}${tot.ready ? ', ready for Bob' : ''}`);
  return tot;
}

// ---- running a job ----
const freePort = () => new Promise((resolve, reject) => { const s = net.createServer(); s.unref(); s.on('error', reject); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The engine's flags for a job: one server, `slots` passages side by side, each with its own SLOT_CTX of context. The
// first try asks for the big batch (ubatch 2048 beat the default on Qwen 4, Dec 6) and lets the engine place the brain
// (--fit); the second, for an engine that refuses either, leaves both to the engine's defaults.
// Dec 9 2026 (owner): passages are never cut, so each slot's window fits the job's longest one: about a token for every
// 2.5 characters (maths runs denser than prose), plus room for the rules and the answer, in steps of 1,024.
export const slotCtxFor = (longestChars = 0) => Math.max(SLOT_CTX, Math.ceil((Math.ceil(Number(longestChars || 0) / 2.5) + 2048) / 1024) * 1024);
// Dec 10 2026: the engines a job may use, best first, without repeats (job.exes, or the one job.exe of an older job).
export function engineList(job) {
  const list = [...(Array.isArray(job?.exes) ? job.exes : []), job?.exe].map((x) => String(x || '').trim()).filter(Boolean);
  return [...new Set(list)];
}
// The engine read the file but doesn't know this kind of brain (built before it came out).
export const unknownBrainKind = (err) => /unknown (pre-tokenizer|model architecture|architecture)|unsupported model architecture/i.test(String(err || ''));

export function serverTries(job, port, perSlot = SLOT_CTX) {
  const slots = Math.max(1, Math.min(MAX_SLOTS, Number(job.slots) || SLOTS));
  const base = ['-m', job.brain.gguf, '--host', '127.0.0.1', '--port', String(port), '-c', String(perSlot * slots), '-np', String(slots), '--jinja', '--no-webui'];
  return [[...base, '--fit', 'on', '-b', '2048', '-ub', '2048'], base];
}

export async function runJob(file, { spawnFn = spawn, fetchFn = fetch, env = process.env, now = Date.now, log: logTo = null } = {}) {
  const dir = path.dirname(path.resolve(file));
  const job = readJson(file, null);
  if (!job?.brain?.gguf || !job.pack) throw new Error('The job file is missing its brain or pack.');
  const logFile = path.join(dir, 'log.txt');
  const log = logTo || ((t) => { try { fs.appendFileSync(logFile, `${new Date(now()).toISOString()} ${t}\n`); } catch {} });
  let live = { ...readJson(path.join(dir, 'live.json'), {}), pid: process.pid, at: now(), state: 'loading', step: 'Loading the brain', error: '' };
  const say = (patch) => { live = { ...live, ...patch, at: now() }; try { writeJsonSafe(path.join(dir, 'live.json'), live); } catch {} };
  const beat = () => { if (env.NPC_QUEUE_HEARTBEAT) { try { const t = new Date(); fs.utimesSync(env.NPC_QUEUE_HEARTBEAT, t, t); } catch { try { fs.writeFileSync(env.NPC_QUEUE_HEARTBEAT, ''); } catch {} } } };
  const stopAsked = () => fs.existsSync(path.join(dir, 'stop'));
  const passages = readLines(path.join(dir, 'passages.jsonl')).filter((p) => p?.id && p.text);
  const { got } = progressOf(dir);
  const todo = passages.filter((p) => !got.has(p.id));
  let facts = [...got.values()].reduce((a, l) => a + l.length, 0), done = passages.length - todo.length, failed = 0;
  say({ of: passages.length, done, facts, failed });
  log(`start: ${passages.length} passages, ${todo.length} to read, brain ${job.brain.name || job.brain.gguf}`);
  const ab = job.kind === 'abtest';
  if (!todo.length && !ab) { const w = writePack(job.knowledgeDir, path.dirname(dir), job.pack); say({ state: 'done', step: '', pack: w }); return live; }

  // Bob takes his own brain off the card when he sees this job loading, and says so with a "card-free" file.
  if (job.waitCard) {
    say({ step: 'Waiting for Bob to take his own brain off the card' });
    const t0 = now();
    while (now() - t0 < CARD_WAIT_MS && !fs.existsSync(path.join(dir, 'card-free')) && !stopAsked()) { beat(); await sleep(1000); }
  }
  let child = null, url = '', lastErr = '';
  const kill = () => { if (child && child.exitCode === null) { try { child.kill(); } catch {} } };
  process.on('exit', kill);
  try {
    const longest = passages.reduce((m, p) => Math.max(m, String(p.text).length + String(p.title || '').length), 0), perSlot = ab ? 32768 : slotCtxFor(longest);
    log(`window: ${perSlot} tokens a slot (longest passage ${longest} characters with its title)`);
    // Dec 10 2026: the engines to try, best first (job.exes; older jobs have one job.exe). An engine that doesn't know
    // the brain (a newer brain kind: "unknown pre-tokenizer", "unknown model architecture") hands over to the next.
    const exes = engineList(job);
    let ei = 0, tries = serverTries(job, await freePort(), perSlot), ti = 0;
    while (ei < exes.length && ti < tries.length) {
      const exe = exes[ei], args = tries[ti];
      if (stopAsked()) break;
      const port = Number(args[args.indexOf('--port') + 1]);
      log(`engine: ${exe} ${args.join(' ')}`);
      let err = '';
      try { child = spawnFn(exe, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true }); } catch (e) { lastErr = e.message; ei++; ti = 0; continue; }
      child.stderr?.on('data', (d) => { err = (err + d).slice(-4000); });
      child.on?.('error', (e) => { err += `\n${e.message}`; });
      const t0 = now();
      while (now() - t0 < LOAD_TIMEOUT_MS && !stopAsked()) {
        if (child.exitCode !== null && child.exitCode !== undefined) break;
        try { const r = await fetchFn(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(3000) }); if (r.ok) { url = `http://127.0.0.1:${port}`; break; } beat(); } catch {}
        await sleep(1000);
      }
      if (url) break;
      kill(); lastErr = err.split('\n').filter(Boolean).slice(-3).join(' | ') || 'it didn\'t answer in time';
      log(`engine didn't start: ${lastErr}`);
      if (unknownBrainKind(err) && ei + 1 < exes.length) { log(`${path.basename(path.dirname(exe))} doesn't know this brain; trying the next engine`); ei++; ti = 0; continue; }
      ti++;
    }
    if (stopAsked()) { say({ state: 'stopped', step: '' }); return live; }
    if (!url) throw new Error(`The brain didn't load. The engine said: ${lastErr}`);
    if (ab) { const tot = await abRun(job, url, { fetchFn, say, log, beat, stopAsked }); say({ state: stopAsked() ? 'stopped' : 'done', step: '', test: tot }); return live; }
    say({ state: 'reading', step: 'Reading passages' });
    beat();
    const slots = Math.max(1, Math.min(MAX_SLOTS, Number(job.slots) || SLOTS));
    let next = 0, inARow = 0, broken = '', skippedN = 0;
    const out = fs.openSync(path.join(dir, 'progress.jsonl'), 'a');
    const one = async () => {
      for (;;) {
        if (stopAsked() || broken) return;
        const p = todo[next++]; if (!p) return;
        let row;
        const kind = skipKind(p);
        if (kind) { // no brain needed: a contents page, an index, references, a licence or exercises
          row = { id: p.id, entries: [], skipped: kind }; skippedN++;
          log(`skipped passage ${p.id} (${kind}): ${String(p.title || '').slice(0, 120)}`);
          fs.appendFileSync(out, JSON.stringify(row) + '\n');
          done++; beat(); say({ done, facts, failed, skipped: skippedN, step: `Reading passage ${done} of ${passages.length}` });
          continue;
        }
        try {
          const r = await fetchFn(`${url}/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(bodyFor(promptFor(headOf(p), passageText(p), job.rules || RULES))), signal: AbortSignal.timeout(PASSAGE_TIMEOUT_MS) });
          if (!r.ok) throw new Error(`the engine answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
          const j = await r.json();
          const parsed = parse(j.choices?.[0]?.message?.content || '', job.pack, p.id, p.source).map(({ pack, piece, ...e }) => e);
          const text = passageText(p), head = headOf(p);
          const rejects = [];
          const checked = parsed.filter((e) => quoteCheckLogged(e, text, head, p.id, rejects).ok);
          if (rejects.length) fs.appendFileSync(path.join(dir, 'rejects.jsonl'), rejects.map((r) => JSON.stringify(r) + '\n').join(''));
          const entries = onceEach(checked);
          const droppedN = parsed.length - checked.length, repeats = checked.length - entries.length;
          if (droppedN) log(`quote check dropped ${droppedN} of ${parsed.length} facts in passage ${p.id}`);
          if (repeats) log(`passage ${p.id}: the brain wrote the same fact more than once; kept one copy (${repeats} repeats left out)`);
          row = droppedN ? { id: p.id, entries, dropped: droppedN } : { id: p.id, entries };
          facts += entries.length; inARow = 0;
        } catch (e) {
          row = { id: p.id, failed: String(e.message || e).slice(0, 300) }; failed++; inARow++;
          log(`passage ${p.id} failed: ${row.failed}`);
          if (child.exitCode !== null && child.exitCode !== undefined) broken = 'The engine stopped while reading.';
          else if (inARow >= FAILS_IN_A_ROW) broken = `${inARow} passages in a row got no answer (last: ${row.failed}).`;
        }
        fs.appendFileSync(out, JSON.stringify(row) + '\n');
        done++; beat();
        say({ done, facts, failed, step: `Reading passage ${done} of ${passages.length}` });
      }
    };
    await Promise.all(Array.from({ length: slots }, one));
    fs.closeSync(out);
    kill();
    if (broken) throw new Error(broken);
    say({ state: 'building', step: 'Writing the pack' });
    const w = writePack(job.knowledgeDir, path.dirname(dir), job.pack);
    const stopped = stopAsked();
    say({ state: stopped ? 'stopped' : 'done', step: '', pack: w });
    log(`${stopped ? 'stopped' : 'done'}: ${w.facts} facts from ${w.read} of ${w.passages} passages (${w.skipped} skipped: contents, index, references, licence or exercises), ${w.conflicts} where sources disagree`);
    return live;
  } catch (e) {
    kill();
    let w = null; try { w = writePack(job.knowledgeDir, path.dirname(dir), job.pack); } catch {}
    say({ state: 'failed', step: '', error: e.message, ...(w ? { pack: w } : {}) });
    log(`failed: ${e.message}`);
    return live;
  } finally { kill(); process.removeListener('exit', kill); }
}

// Run on its own: node knowledge-worker.mjs --job <folder>/job.json
const self = (() => { try { return path.resolve(fileURLToPath(import.meta.url)); } catch { return ''; } })();
if (process.argv[1] && path.resolve(process.argv[1]) === self) {
  const i = process.argv.indexOf('--job');
  const file = i > 0 ? process.argv[i + 1] : '';
  if (!file) { console.error('Use: knowledge-worker.mjs --job <job.json>'); process.exit(2); }
  const stop = () => { try { fs.writeFileSync(path.join(path.dirname(path.resolve(file)), 'stop'), ''); } catch {} };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
  runJob(file).then((l) => { console.log(`${l.state}: ${l.facts || 0} facts, ${l.done || 0} of ${l.of || 0} passages${l.error ? `. ${l.error}` : ''}`); process.exit(l.state === 'failed' ? 1 : 0); }, (e) => { console.error(e.message); process.exit(1); });
}

// ---- golden-set fidelity check (Dec 13 2026, handoffs #47) ----
// The A/B test proves lookup serves the extracted facts; nothing proved the facts are true to the PDF. A person checks
// a sample against the printed page: about 30 passages a book, low-quality ones included on purpose, up to 3 facts each.
// A book passes at 90% or more of its checked facts true, with at least GOLDEN_MIN checked. No brain needed.
export const GOLDEN_PER_BOOK = 30, GOLDEN_FACTS_PER_PASSAGE = 3, GOLDEN_GATE = 0.9, GOLDEN_MIN = 30;
// Where a passage's file is: its job's picked folder (or file) plus its place under it ("folder: <base>: <rel>").
export function sourcePath(job, p) {
  const m = String(p?.source || '').match(/^folder: (.*?): (.*)$/);
  if (!m) return '';
  const [, base, rel] = m;
  for (const r of job?.roots || []) {
    const root = String(r).replace(/[\\/]+$/, ''), b = path.basename(root);
    if (b === base) return rel === b ? root : path.join(root, ...rel.split('/'));
  }
  return '';
}
export function goldenSample(knowledgeDir, jobsDir, pack, { perBook = GOLDEN_PER_BOOK, perPassage = GOLDEN_FACTS_PER_PASSAGE, seed = Math.floor(Math.random() * 2 ** 31) } = {}) {
  const fdir = path.join(knowledgeDir, `${pack}-facts`);
  const facts = readLines(path.join(fdir, 'facts.jsonl'));
  if (!facts.length) throw new Error('This pack has no facts to check yet.');
  const byPiece = new Map();
  for (const f of facts) { if (!byPiece.has(f.piece)) byPiece.set(f.piece, []); byPiece.get(f.piece).push(f); }
  const files = packFiles(jobsDir, pack), titles = sourceTitles(knowledgeDir, pack, [...files.values()].flatMap((f) => f.passages), jobsDir);
  const rnd = seeded(seed), shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const rows = [], made = new Date().toISOString();
  for (const [k, f] of files) {
    const withFacts = f.passages.filter((p) => byPiece.has(p.id));
    if (!withFacts.length) continue;
    // Strata by quality: damaged passages are taken first (up to a third each for low and middling), the rest clean.
    const q = (p) => qualityOf(p), low = shuffle(withFacts.filter((p) => q(p) < LOW_QUALITY)), mid = shuffle(withFacts.filter((p) => q(p) >= LOW_QUALITY && q(p) < 1)), clean = shuffle(withFacts.filter((p) => q(p) >= 1));
    const third = Math.ceil(perBook / 3), pick = [...low.slice(0, third), ...mid.slice(0, third)];
    for (const p of [...clean, ...low.slice(third), ...mid.slice(third)]) { if (pick.length >= perBook) break; pick.push(p); }
    const book = titles.get(k) || f.passages.find((p) => p.book)?.book || k;
    for (const p of pick.slice(0, perBook)) {
      for (const e of shuffle([...byPiece.get(p.id)]).slice(0, perPassage)) {
        rows.push({ n: rows.length + 1, made, book, file: k, piece: p.id, pdf: sourcePath(f.job, p), where: headOf(p), quality: qualityOf(p), damage: passageDamage(p.text), passage: p.text, fact: { thing: e.thing, property: e.property, value: e.value, unit: e.unit || '', ...(e.scope ? { scope: e.scope } : {}) }, page: null, png: '', fidelity: null });
      }
    }
  }
  writeLinesSafe(path.join(fdir, 'golden.jsonl'), rows);
  return { rows: rows.length, books: new Set(rows.map((r) => r.file)).size, seed };
}
// Per book: facts checked, how many true, false or can't-tell, fidelity = true / (true + false), and whether it passes.
// The automatic pre-check rides along: how many sampled passages hold maths talk with no maths (the formulas were lost
// in reading), so a book whose maths never survived shows up from 30 passages, not from the whole library.
export function goldenScore(rows) {
  const books = new Map();
  for (const r of rows || []) {
    if (!books.has(r.file)) books.set(r.file, { book: r.book, facts: 0, checked: 0, true: 0, false: 0, unverifiable: 0, passages: new Set(), lostMaths: new Set() });
    const b = books.get(r.file);
    b.facts++; b.passages.add(r.piece);
    if ((r.damage || []).includes('stripped maths')) b.lostMaths.add(r.piece);
    if (r.fidelity === true) { b.true++; b.checked++; } else if (r.fidelity === false) { b.false++; b.checked++; } else if (r.fidelity === 'unverifiable') { b.unverifiable++; b.checked++; }
  }
  return [...books.entries()].map(([file, b]) => {
    const judged = b.true + b.false, fidelity = judged ? Math.round((b.true / judged) * 1000) / 1000 : null;
    return { file, book: b.book, facts: b.facts, checked: b.checked, true: b.true, false: b.false, unverifiable: b.unverifiable, fidelity, enough: judged >= Math.min(GOLDEN_MIN, b.facts), pass: judged >= Math.min(GOLDEN_MIN, b.facts) && fidelity !== null && fidelity >= GOLDEN_GATE, passages: b.passages.size, lostMaths: b.lostMaths.size };
  });
}
export const goldenPassed = (rows) => { const s = goldenScore(rows); return s.length > 0 && s.every((b) => b.pass); };
export function writeLinesSafe(file, rows) {
  const tmp = `${file}.${process.pid}.tmp`, fd = fs.openSync(tmp, 'w');
  try { for (const r of rows) fs.writeSync(fd, JSON.stringify(r) + '\n'); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}

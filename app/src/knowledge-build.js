// Dec 8 2026: "Digest into knowledge", a Workbench tool in the Lab (the owner: Lightsmith isn't done, so Bob needs it
// now). Pick files or folders, the pack they go in and the brain that reads them; Start. Bob reads the words out of
// the files here (text, Markdown, web pages, Word, OpenDocument, RTF, e-books and PDFs, src/doc-text.js), cuts them
// into passages of 300 to 600 words (src/lab-build-read.js), and hands the job to src/knowledge-worker.js, which loads
// the brain in its own engine and writes down the facts in each passage. The packs it writes are Lightsmith's packs
// (see knowledge-worker.js), so they carry over.
//
// Where it runs: if the Lab has a job queue folder (the npc job queue: a JSON file in <queue>\jobs, the runner starts
// it when the card is free and keeps status.txt), the job goes there, with the owner's go: pressing Start (or asking
// Bob in chat) is that go, and Resume reuses it. With no queue folder it starts here at once. Either way Bob takes his
// own brain off the card first (pressing Start agrees to that), Stop stops it after the passages being read, and
// Resume reads only what's left. Nothing here goes online and nothing is deleted.
//
// Routes: GET /api/lab/knowledge, POST /api/lab/knowledge/check, start, stop, resume, queue, chat. Chat: build_knowledge,
// offered only while the tool's "Let Bob start these from chat" is ticked (off by default).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { labDir, labOn, readJson, writeJson } from './lab-measure.js';
import { listFiles, chunk, stripHtml, stripMarkdown } from './lab-build-read.js';
import { docText, isDoc, pdfLayout, pdfTitle, MAX_DOC_BYTES, fixQuotes } from './doc-text.js';
import { readBook, unreadableCount, UNREADABLE_EQUATION } from './pdf-reader.js';
import { nodeCmd } from './selftools.js';
import { alive } from './lab-forge.js';
import { validPackId, writePack, progressOf, readLines, packFiles, makeTest, lookupFacts, passageQuality, passageDamage, goldenSample, goldenScore, goldenPassed, writeLinesSafe, GOLDEN_GATE, FINAL, SLOTS, MAX_SLOTS } from './knowledge-worker.js';

export const ROUTES = ['/api/lab/knowledge', '/api/lab/knowledge/golden', '/api/lab/knowledge/goldenview', '/api/lab/knowledge/goldenmark', '/api/lab/knowledge/engine', '/api/lab/knowledge/formulas', '/api/lab/knowledge/check', '/api/lab/knowledge/start', '/api/lab/knowledge/stop', '/api/lab/knowledge/resume', '/api/lab/knowledge/queue', '/api/lab/knowledge/chat', '/api/lab/knowledge/clear', '/api/lab/knowledge/open', '/api/lab/knowledge/maketest', '/api/lab/knowledge/abtest', '/api/lab/knowledge/usebob'];
export const SECONDS_PER_PASSAGE = 4.2; // the npc trial: 200 passages in 14 minutes with Qwen 4 35B (Lightsmith, Dec 8)
export const MAX_ROOTS = 50;
const JOB_RE = /^[a-z0-9-]{1,90}$/;
const QUEUE_DIRS = ['jobs', 'running', 'done', 'failed', 'rejected'];
export const knowledgeDir = (cfg) => path.join(cfg.agentDir, 'knowledge');
export const jobsDir = (cfg) => path.join(labDir(cfg), 'knowledge-jobs');
const stateFile = (cfg) => path.join(labDir(cfg), 'knowledge.json');
export const workerFile = () => path.join(path.dirname(fileURLToPath(import.meta.url)), 'knowledge-worker.js');
// Dec 13 2026: the reader runs from the job's own folder, and since Dec 10 it imports pack-db.js, which was never copied
// there, so a job could not start. Both go in as .mjs (a .js file there would load as CommonJS), the import pointed at it.
export function copyWorker(dir) {
  const src = path.dirname(workerFile());
  fs.writeFileSync(path.join(dir, 'knowledge-worker.mjs'), fs.readFileSync(workerFile(), 'utf8').replace(/from '\.\/pack-db\.js'/g, "from './pack-db.mjs'").replace(/from '\.\/pdf-reader\.js'/g, "from './pdf-reader.mjs'"));
  fs.copyFileSync(path.join(src, 'pack-db.js'), path.join(dir, 'pack-db.mjs'));
  // Dec 23 2026: the maths reader's fact check (pdf-reader.js and its .wasm) goes with it.
  fs.writeFileSync(path.join(dir, 'pdf-reader.mjs'), fs.readFileSync(path.join(src, 'pdf-reader.js')));
  fs.writeFileSync(path.join(dir, 'pdf-reader.wasm'), fs.readFileSync(path.join(src, 'pdf-reader.wasm')));
}
export const packIdOf = (name) => String(name || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 58).replace(/-+$/, '');

// The job queue folder the Lab sends jobs to ('' = run here). Kept in the Lab's own file, not Settings.
export const queueDir = (cfg) => String(readJson(stateFile(cfg), {}).queueDir || '');
// "Let Bob start these from chat" (the tool's own tick box, off until ticked): offers build_knowledge to the brain.
export const chatOn = (cfg) => { try { return labOn(cfg) && readJson(stateFile(cfg), {}).chat === true; } catch { return false; } };
export function setChat(cfg, on) { fs.mkdirSync(labDir(cfg), { recursive: true }); writeJson(stateFile(cfg), { ...readJson(stateFile(cfg), {}), chat: on === true }); return on === true; }
// Dec 10 2026 (the owner: "it should just install the latest lamplight by default, and let you point to an engine of
// your choice if you wish"): by default Bob's own Brain Engine reads (installed by Bob, pinned to the latest Lamplight
// release); the Lab page can point at any llama-server of your choice instead. Empty goes back to the default.
export function setEngine(cfg, file, { exists = fs.existsSync } = {}) {
  const f = String(file || '').trim().replace(/^"|"$/g, '');
  if (f && !(path.isAbsolute(f) && /^llama-server(?:\.exe)?$/i.test(path.basename(f)) && exists(f))) throw new Error('That isn\'t a llama-server on this computer. Give the full path to llama-server.exe, or leave it empty for Bob\'s Brain Engine.');
  fs.mkdirSync(labDir(cfg), { recursive: true });
  writeJson(stateFile(cfg), { ...readJson(stateFile(cfg), {}), engine: f });
  return f;
}
export const chosenEngine = (cfg) => String(readJson(stateFile(cfg), {})?.engine || '');
// Dec 15 2026 (the owner's test of PaddleOCR-VL against Docling on maths): the Python that has PaddleOCR-VL set up.
// Given, it reads every formula Docling finds in a PDF (src/formula-paddle.py), Docling's own reading kept beside it.
// Empty = Docling's formula model, as before. Kept on the tool, like the engine.
export function setFormulaPython(cfg, file, { exists = fs.existsSync } = {}) {
  const f = String(file || '').trim().replace(/^"|"$/g, '');
  if (f && !(path.isAbsolute(f) && /^python(?:3(?:\.\d+)?)?(?:\.exe)?$/i.test(path.basename(f)) && exists(f))) throw new Error('That isn\'t a Python on this computer. Give the full path to the python.exe that has PaddleOCR-VL set up, or leave it empty for Docling\'s own formula reader.');
  fs.mkdirSync(labDir(cfg), { recursive: true });
  writeJson(stateFile(cfg), { ...readJson(stateFile(cfg), {}), formulaPython: f });
  return f;
}
export const formulaPython = (cfg) => String(readJson(stateFile(cfg), {})?.formulaPython || '');
export function setQueueDir(cfg, dir, { exists = fs.existsSync } = {}) {
  const d = String(dir || '').trim().replace(/[\\/]+$/, '');
  if (d && !(path.isAbsolute(d) && exists(path.join(d, 'jobs')))) throw new Error('That folder has no "jobs" folder in it, so it isn\'t a job queue.');
  fs.mkdirSync(labDir(cfg), { recursive: true });
  writeJson(stateFile(cfg), { ...readJson(stateFile(cfg), {}), queueDir: d });
  return d;
}

// The brain that reads by default: the owner's uncensored Qwen 4 35B (the IQ4_XS file first), else the brain Bob runs.
export function defaultBrain(brains, mainId = '') {
  const q4 = brains.filter((b) => /qwen.?4/i.test(`${b.id} ${b.name}`) && /35b/i.test(`${b.id} ${b.name}`));
  const pick = q4.find((b) => /uncensor|heretic|abliter/i.test(`${b.id} ${b.name} ${b.gguf}`) && /iq4_xs/i.test(b.gguf || '')) || q4.find((b) => /uncensor|heretic|abliter/i.test(`${b.id} ${b.name} ${b.gguf}`)) || q4[0];
  return pick || brains.find((b) => b.id === mainId) || brains[0] || null;
}

// The facts changed after the A/B test ran (facts.jsonl written later than the test's time).
export function testStale(factsDir, at) {
  const t = Date.parse(String(at || ''));
  if (!Number.isFinite(t)) return false;
  try { return fs.statSync(path.join(factsDir, 'facts.jsonl')).mtimeMs > t + 1000; } catch { return false; }
}

// The packs in the knowledge folder, each with its facts pack's numbers.
// Dec 10 2026: the brain that read a pack (its newest reading job), shown beside its A/B result.
function readByOf(cfg, pack) {
  let best = null;
  try { for (const d of fs.readdirSync(jobsDir(cfg))) { const j = readJson(path.join(jobsDir(cfg), d, 'job.json'), null); if (j?.pack === pack && j.kind !== 'abtest' && (!best || (j.createdAt || 0) > (best.createdAt || 0))) best = j; } } catch {}
  return best?.brain?.name ? `${best.brain.name}${best.formulaReader === 'paddleocr-vl' ? ', formulas by PaddleOCR-VL' : ''}` : '';
}
function goldenSummary(file) {
  const rows = readLines(file);
  if (!rows.length) return null;
  // Read again since (files added or changed): the check is out of date, like an A/B test.
  const stale = testStale(path.dirname(file), rows[0].made);
  return { rows: rows.length, left: rows.filter((r) => r.fidelity === null).length, passed: goldenPassed(rows) && !stale, stale, books: goldenScore(rows).map((b) => ({ book: b.book, checked: b.checked, facts: b.facts, fidelity: b.fidelity, pass: b.pass, lostMaths: b.lostMaths, passages: b.passages })) };
}
export function listPacks(cfg) {
  const dir = knowledgeDir(cfg); let names = [];
  try { names = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && validPackId(d.name) && !d.name.endsWith('-facts')).map((d) => d.name); } catch {}
  return names.map((id) => {
    const p = readJson(path.join(dir, id, 'pack.json'), null), f = readJson(path.join(dir, `${id}-facts`, 'pack.json'), null);
    if (!p) return null;
    const fd = path.join(dir, `${id}-facts`), test = readJson(path.join(fd, 'test.json'), null), res = readJson(path.join(fd, 'test-results.json'), null), use = readJson(path.join(fd, 'use-in-bob.json'), null);
    return { id, name: p.name || id, passages: p.facts || 0, facts: f?.facts || 0, conflicts: readLines(path.join(fd, 'conflicts.jsonl')).length, built: f?.built || p.built || '', folder: fd,
      test: test ? { questions: test.questions?.length || 0, made: test.made || '' } : null,
      // Dec 10 2026: a pack read again after its A/B test (more files added) needs a new test before it counts as ready.
      results: res ? { n: res.n, a: res.a, b: res.b, aClose: res.aClose, bClose: res.bClose, bWrong: res.bWrong, ready: !!res.ready && !testStale(fd, res.at), stale: testStale(fd, res.at), at: res.at, brain: res.brain } : null,
      inBob: !!use?.on, readBy: readByOf(cfg, id), golden: goldenSummary(path.join(fd, 'golden.jsonl')) };
  }).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
}

// ---- reading the files ----
const hash = (s) => crypto.createHash('sha1').update(String(s).toLowerCase()).digest('hex').slice(0, 10);
export function fileText(file, { read = fs.readFileSync } = {}) {
  const ext = path.extname(file).slice(1).toLowerCase();
  if (['txt', 'text', 'md', 'markdown'].includes(ext)) { const t = read(file, 'utf8').replace(/\r\n/g, '\n'); return ext === 'txt' || ext === 'text' ? t : stripMarkdown(t); }
  if (['html', 'htm'].includes(ext)) return stripHtml(read(file, 'utf8'));
  if (isDoc(file)) return docText(file);
  return null;
}
// Every passage in the picked files and folders: { passages, files, unreadable, skipped }. A file's passages keep its
// place under the folder it was picked from, which becomes the fact's place in Lightsmith's topic tree. Each passage
// carries its file (`file`, a short hash of its path) and that file's size and time (`stamp`), so adding to a pack
// skips a file it has already read whole (`skip(key, stamp)` says so) without opening it, and reads a changed one again.
// Dec 9 2026 (npc): a PDF's passages, from where its lines sit on the page (doc-text.js pdfLayout), no brain needed.
// Before, each page was a passage: definitions were cut in half at page ends and long pages lost their tails past the
// worker's 6,000 characters. Now (owner, Dec 9):
// - running page headers and footers (the same line at the top or bottom of many pages, "CHAPTER 4. CYCLIC GROUPS 47")
//   and bare page numbers are dropped;
// - headings are found (a bigger font, "Chapter N", a bold or big "N.N Title") and lines are joined into paragraphs: a
//   new paragraph starts after a gap clearly bigger than the line spacing, at a first-line indent, or after a short line
//   ending a sentence; a paragraph running over a page break stays whole;
// - a passage never crosses a chapter or section heading and never splits a paragraph. A whole section is one passage
//   when it fits (PDF_MAX, a bit more rather than leave a short tail); a longer one is split between paragraphs into
//   roughly even parts. One paragraph longer than PDF_MAX is a passage on its own, whole: the worker widens its reading
//   window to fit the longest passage of the job;
// - each passage's title is "Book > Chapter > Section" (it goes into the prompt), the book being the PDF's own title
//   or its file name; a passage after the first of a section starts with the last paragraph before it when that is at
//   most PDF_OVERLAP characters. No text is dropped but the running headers and page numbers.
export const PDF_MIN = 3000, PDF_MAX = 6000, PDF_OVERLAP = 300;
const ENDS = /(?:[.!?:]["'”’)\]]*|[□■∎])$/;
const CHAPTER = /^(chapter|part|unit|module|lecture|appendix)\s+([0-9]+|[ivxlcdm]+|[a-z]|one|two|three|four|five|six|seven|eight|nine|ten)\b/i;
const NUMBERED = /^(\d+(?:\.\d+){0,3})\.?\s+\S/;
const mode = (vals) => { const m = new Map(); for (const [v, w] of vals) m.set(v, (m.get(v) || 0) + w); let best = null, n = -1; for (const [v, c] of m) if (c > n) { best = v; n = c; } return best; };
const median = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

// Dec 9 2026 (npc, owner): footnotes tied to their spot in the text. Per page, the footnote lines are the small-font
// lines (under 0.92 of the body size) below the last body line, a note starting with a mark: a smaller-font digit,
// symbol or letter, or a plain "1"/"*"/"†" and a space before a word. Lines after it without a mark continue it; a
// page whose footnote area starts without a mark continues the last note of the page before when that one didn't end
// a sentence. Each note goes into the body text right after its mark (a smaller-font span that is just the mark, after
// a word or punctuation; else the same digit or symbol glued to a word's end) as " [Note: ...]", and leaves the page
// bottom. A note whose mark isn't found goes at the end of the paragraph holding the page's last body line. No note is
// dropped. Lines are changed in place; returns { skip: Set of footnote lines, found, tied, appended, joined, samples }.
const FN_MARK = /^(?:\d{1,3}|[*†‡§¶‖#]|[a-z])$/u;
export function tieFootnotes(pages, drop, body) {
  const out = { skip: new Set(), found: 0, tied: 0, appended: 0, joined: 0, samples: [] };
  const small = (sz) => sz < body * 0.92;
  const join = (a, b) => (/\p{Ll}-$/u.test(a) && /^\p{Ll}/u.test(b) ? a.slice(0, -1) + b : a + ' ' + b);
  const wordy = (t) => { const n = (t.match(/\p{L}/gu) || []).length; return n >= 8 && n >= 0.5 * t.replace(/\s/g, '').length && (t.match(/\p{L}{3,}/gu) || []).length >= 2; };
  const starts = (t) => /^(?:[\p{Lu}\d"“‘(]|https?:|www\.)/u.test(t); // a note starts like a sentence or a link
  const opens = (l, plain) => { // { mark, text } when l starts a footnote
    const sp = l.spans?.length ? l.spans : [[l.text, l.size]];
    const first = sp[0][0].trim();
    if (sp.length > 1 && FN_MARK.test(first) && sp[0][1] < sp[1][1] * 0.9) { const text = sp.slice(1).map((x) => x[0]).join('').replace(/\s+/g, ' ').trim(); if ((text.match(/\p{L}/gu) || []).length >= 4 && starts(text)) return { mark: first, text }; } // a raised mark: a short note is fine
    const m = plain && /^(\d{1,2}|[*†‡§¶])\s+(?=[\p{L}"“(])/u.exec(l.text);
    if (m) { const text = l.text.slice(m[0].length).trim(); if (wordy(text)) return { mark: m[1], text }; }
    return null;
  };
  let last = null; // the last note of the page before, for one running over a page break
  const notesOf = pages.map((p) => {
    const kept = p.filter((l) => !drop.has(l));
    const bodyY = kept.filter((l) => Math.abs(l.size - body) < 0.6 && Number.isFinite(l.y)).map((l) => l.y);
    if (!bodyY.length) { last = null; return []; }
    const lowY = Math.min(...bodyY), floor = lowY - 0.3 * body;
    const cand = kept.map((l, i) => [l, i]).filter(([l]) => Number.isFinite(l.y) && l.y < floor && small(l.size)).sort((a, b) => b[0].y - a[0].y || a[1] - b[1]).map(([l]) => l);
    // Footnotes sit apart from the body (a gap of a line or more); small print right under an "Exercises" heading is the
    // exercises.
    const lowest = kept.find((l) => l.y === lowY && Math.abs(l.size - body) < 0.6);
    if (cand.length && (lowY - cand[0].y < body || /^(exercises|problems|questions|homework)\b/i.test(lowest?.text || ''))) cand.length = 0;
    const notes = [];
    let cur = null;
    cand.forEach((l, i) => {
      // A page whose small print below the body is long (more than 15 lines) is small-print exercises or a table, not
      // footnotes: there only a symbol mark (*, †) opens a note. A plain "1 Text" opens one only in a small area.
      const o = opens(l, cand.length <= 15);
      // Numbered notes count up down a page: a smaller number under note 6 is a subscript (j₁(x)) in note 6's text.
      const back = o && cur && /^\d+$/.test(o.mark) && /^\d+$/.test(cur.mark) && Number(o.mark) <= Number(cur.mark);
      if (o && (back || cand.length > 15 && !/^[*†‡§¶‖#]$/u.test(o.mark))) { if (cur) { cur.text = join(cur.text, l.text); out.skip.add(l); } return; }
      if (o) { cur = { ...o, line: l }; notes.push(cur); out.skip.add(l); }
      else if (cur) { cur.text = join(cur.text, l.text); out.skip.add(l); }
      else if (i === 0 && last && !ENDS.test(last.text) && /^\p{Ll}/u.test(l.text) || i === 0 && last && !ENDS.test(last.text) && wordy(l.text) && !/^[\p{Lu}]/u.test(l.text)) { last.text = join(last.text, l.text); out.skip.add(l); out.joined++; cur = last; cur.cont = true; }
    });
    last = notes.length ? notes[notes.length - 1] : cur?.cont ? cur : null;
    return notes;
  });
  pages.forEach((p, pi) => {
    const notes = notesOf[pi];
    if (!notes.length) return;
    out.found += notes.length;
    const lines = p.filter((l) => !drop.has(l) && !out.skip.has(l));
    const used = new Set();
    for (const n of notes) {
      // What may come right before a mark: a word of 3+ letters, a letter and punctuation, or a symbol. A 2-letter
      // word is tried last, since "ax²" in algebra looks the same.
      const AFTER3 = /(?:\p{L}{3}|\p{L}[.,;:!?"'”’]|[\p{Sm}\p{So}\p{Pf}])\s?$/u, AFTER2 = /\p{L}{2}\s?$/u;
      const spanHit = (ok) => { // a smaller-font span that is just the mark
        for (const [li, l] of lines.entries()) {
          const sp = l.spans || [];
          if (l.size < body * 0.92) continue;
          let before = sp.length > 1 ? lines[li - 1]?.text || '' : ''; // a raised mark can start the line after its word
          for (let j = 0; j < sp.length; j++) {
            const [t, sz] = sp[j], near = Math.max(sp[j - 1]?.[1] || 0, sp[j + 1]?.[1] || 0, l.size);
            if ((j || before) && (t.trim() === n.mark || t.trim() === '[' + n.mark + ']') && sz < near * 0.85 && ok.test(before) && !used.has(l.text + '#' + j)) return { l, j };
            before += t;
          }
        }
        return null;
      };
      const ownHit = (ok) => { // the mark on a line of its own (raised enough to leave its line)
        for (const [i, l] of lines.entries()) if (l.text === n.mark && l.size < body * 0.85 && !used.has(l) && i && ok.test(lines[i - 1].text)) return { l, own: true };
        return null;
      };
      let hit = spanHit(AFTER3) || ownHit(AFTER3);
      if (!hit && !/^[a-z]$/.test(n.mark)) { // the same digit or symbol glued to a word's end
        const re = new RegExp('(?<=\\p{L}{3}|\\p{L}[.,;:!?”’"])' + n.mark.replace(/[*#]/g, '\\$&') + '(?=[\\s.,;:)]|$)', 'u');
        for (const l of lines) {
          const sp = l.spans?.length ? l.spans : null;
          if (!sp) continue;
          for (let j = 0; j < sp.length && !hit; j++) { const m = re.exec(sp[j][0]); if (m && !used.has(l.text + '#g' + j)) hit = { l, j, at: m.index + m[0].length }; }
          if (hit) break;
        }
      }
      if (!hit) hit = spanHit(AFTER2) || ownHit(AFTER2);
      const note =n.text.replace(/\s+/g, ' ').trim();
      if (hit?.own) { used.add(hit.l); hit.l.text = n.mark + ' [Note: ' + note + ']'; out.tied++; if (out.samples.length < 40) out.samples.push({ page: pi + 1, how: 'tied', mark: n.mark, text: lines[lines.indexOf(hit.l) - 1]?.text + ' ' + hit.l.text }); }
      else if (hit) {
        const sp = hit.l.spans;
        used.add(hit.l.text + (hit.at != null ? '#g' : '#') + hit.j);
        if (hit.at != null) { const t = sp[hit.j][0]; sp[hit.j] = [t.slice(0, hit.at) + ' [Note: ' + note + '] ' + t.slice(hit.at), sp[hit.j][1]]; }
        else sp.splice(hit.j + 1, 0, [' [Note: ' + note + '] ', hit.l.size]);
        hit.l.text = sp.map((x) => x[0]).join('').replace(/\s+/g, ' ').trim();
        out.tied++;
        if (out.samples.length < 40) out.samples.push({ page: pi + 1, how: 'tied', mark: n.mark, text: hit.l.text });
      } else {
        const low = lines.filter((l) => Math.abs(l.size - body) < 0.6 && Number.isFinite(l.y)); // the page's lowest body line
        const host = low.length ? low.reduce((a, b) => (b.y < a.y ? b : a)) : [...lines].reverse().find((l) => !small(l.size)) || lines[lines.length - 1];
        if (host) (host.notesAfter ||= []).push(note);
        else { n.line.text = '[Note: ' + note + ']'; out.skip.delete(n.line); } // a page of only notes: the note stays as a paragraph
        out.appended++;
        if (out.samples.length < 40) out.samples.push({ page: pi + 1, how: 'appended', mark: n.mark, text: (host?.text || '') + ' [Note: ' + note + ']' });
      }
    }
  });
  return out;
}

// Dec 9 2026 (the owner's review): tables. A row of a table comes from the PDF reader as one line with cells (doc-text.js
// marks a gap of most of an em between two pieces of a line). Three or more lines in a row with two or more cells each
// (two of them with three or more), set close together, are a table. Its columns are where the cells of its fullest
// rows sit; every other row's cells go to the column they overlap most, so an empty cell stays empty ("209M | | | 0% |
// 16.74", not "209M 0% 16.74"). The first row (two, when the first is a spanning header) is the header. A short line
// just above (a spanning label like "Is 8-bit") comes first, as text. The table becomes one Markdown table: one
// paragraph, never split between passages, rows on their own lines. Returns Map(first line -> { md, lines, cols }).
// Dot leaders (". . . . 21" in a contents page) aren't cells, and a line with a piece longer than 60 characters is
// prose that a link or a stretched space broke up, not a table row.
export function findTables(lines, body, isHead = () => false) {
  const out = new Map();
  const LEADER = /(?:\s*[.·…]){3,}\s*/g;
  const cellsOf = new Map();
  for (const l of lines) {
    if (!Array.isArray(l?.cells)) continue;
    const cs = l.cells.map((c) => ({ ...c, text: c.text.replace(LEADER, ' ').trim() })).filter((c) => c.text && !/^[.·…]$/.test(c.text));
    if (cs.length >= 2 && cs.every((c) => c.text.length <= 60)) cellsOf.set(l, cs);
  }
  const multi = (l) => cellsOf.has(l) && !isHead(l);
  lines = lines.map((l) => (cellsOf.has(l) ? Object.assign(Object.create(null), { orig: l, y: l.y, text: l.text, cells: cellsOf.get(l) }) : { orig: l, y: l.y, text: l?.text || '' }));
  const multiOf = (x) => multi(x.orig);
  const cellOf = (s) => s.replace(/\|/g, '/').trim();
  for (let i = 0; i < lines.length;) {
    if (!multiOf(lines[i])) { i++; continue; }
    let j = i + 1;
    while (j < lines.length && multiOf(lines[j]) && !(Number.isFinite(lines[j - 1].y) && Number.isFinite(lines[j].y) && lines[j - 1].y - lines[j].y > 2.2 * body)) j++;
    const rows = lines.slice(i, j);
    if (rows.length < 3 || rows.filter((l) => l.cells.length >= 3).length < 2) { i = j; continue; }
    const maxC = Math.max(...rows.map((l) => l.cells.length));
    const full = rows.filter((l) => l.cells.length === maxC);
    let bands = Array.from({ length: maxC }, (_, k) => ({ x0: Math.min(...full.map((l) => l.cells[k].x0)), x1: Math.max(...full.map((l) => l.cells[k].x1)) }));
    const place = (l) => {
      const row = bands.map(() => []);
      for (const c of l.cells) {
        let best = -1, score = -Infinity;
        bands.forEach((b, k) => { const ov = Math.min(b.x1, c.x1) - Math.max(b.x0, c.x0); const s = ov > 0 ? ov : -Math.abs((b.x0 + b.x1) / 2 - (c.x0 + c.x1) / 2) - 1000; if (s > score) { score = s; best = k; } });
        row[best].push(cellOf(c.text));
      }
      return row.map((r) => r.join(' '));
    };
    const firstFull = rows.findIndex((l) => l.cells.length === maxC);
    const nHead = firstFull >= 0 && firstFull <= 1 ? firstFull + 1 : 1;
    const head = bands.map(() => []);
    for (const l of rows.slice(0, nHead)) place(l).forEach((t, k) => { if (t) head[k].push(t); });
    const md = ['| ' + head.map((h) => h.join(' ')).join(' | ') + ' |', '|' + bands.map(() => ' --- |').join('')];
    for (const l of rows.slice(nHead)) md.push('| ' + place(l).join(' | ') + ' |');
    // A short label line right above the table (no sentence end, up to four words) belongs to it.
    let start = i;
    const above = lines[i - 1];
    if (above && !multiOf(above) && !/[.:;]$/.test(above.text) && above.text.split(/\s+/).length <= 4 && Number.isFinite(above.y) && above.y - lines[i].y < 2.2 * body) { start = i - 1; md.unshift(above.text); }
    out.set(lines[start].orig, { md: md.join('\n'), lines: new Set(lines.slice(start, j).map((x) => x.orig)), cols: maxC, rows: rows.length - nHead });
    i = j;
  }
  return out;
}

// The paragraphs and headings of a PDF: { items: [{ kind: 'h', level: 1|2, text } | { kind: 'p', text }], dropped }.
export function pdfStructure(layout) {
  const pages = (layout?.pages || []).map((p) => p.filter((l) => l && l.text));
  const lines = pages.flat();
  if (!lines.length) return { items: [], dropped: 0, body: 0 };
  const body = mode(lines.map((l) => [Math.round(l.size * 2) / 2, l.text.length])) || 10;
  // Running headers and footers: the top two and bottom two lines of a page, not in a big font, whose words (digits
  // aside) come back on many pages.
  const keyOf = (t) => t.toLowerCase().replace(/\d+/g, '#').replace(/[^\p{L}#]+/gu, ' ').trim();
  const edge = pages.map((p) => {
    const ys = p.map((l) => l.y).filter(Number.isFinite);
    if (!ys.length) return new Set();
    const top = [...new Set(ys)].sort((a, b) => b - a), out = new Set();
    for (const l of p) if (Number.isFinite(l.y) && (l.y >= top[Math.min(1, top.length - 1)] - 0.5 || l.y <= top[Math.max(0, top.length - 2)] + 0.5)) out.add(l);
    return out;
  });
  const count = new Map();
  edge.forEach((set) => { const seen = new Set(); for (const l of set) { const k = keyOf(l.text); if (k && !seen.has(k)) { seen.add(k); count.set(k, (count.get(k) || 0) + 1); } } });
  const need = Math.max(3, Math.ceil(pages.length * 0.02));
  const drop = new Set();
  edge.forEach((set) => {
    for (const l of set) {
      if (l.size >= body * 1.15) continue;
      const t = l.text.trim(), k = keyOf(t), c = count.get(k) || 0;
      if (/^(page\s+)?(\d{1,4}|[ivxlcdm]{1,7})$/i.test(t) || (c >= need && (/\d/.test(t) || c >= pages.length * 0.1))) drop.add(l);
    }
  });
  const notes = tieFootnotes(pages, drop, body);
  for (let i = 0; i < pages.length; i++) pages[i] = pages[i].filter((l) => !notes.skip.has(l));
  // Line spacing in body text, as a share of the font size.
  const gaps = [];
  for (const p of pages) for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i]; const dy = a.y - b.y; if (Math.abs(a.size - body) < 0.6 && Math.abs(b.size - body) < 0.6 && dy > 0.5 * body && dy < 3 * body) gaps.push(dy / body); }
  const lead = median(gaps) || 1.2;
  // Headings by style (font size against the body, bold), since every book marks them its own way. A section style is
  // one whose lines are mostly numbered "2.5 Title" (or "I.1 Title"); without one, the commonest big title-like style.
  // A chapter style is bigger than the section styles and rarer; "Chapter N" in a big or bold font is a chapter too.
  // Other big lines (boxes like "Example 5", "Try It", "Learning Objectives") start a paragraph, not a section.
  const styleOf = (l) => `${Math.round((l.size / body) * 20) / 20}${l.bold ? 'B' : ''}`;
  const ratioOf = (k) => parseFloat(k);
  const SECNUM = /^(?:\d+|[IVX]+)\.\d+(?:\.\d+)?\.?\s*\p{L}/u;
  const titleLike = (l) => {
    const t = l.text;
    if (t.length > 90 || /[.,;]$/.test(t) || /\s\.{2,}|\.{3,}|\s\d{1,4}$/.test(t) && !CHAPTER.test(t)) return false; // contents lines end with a page number
    const letters = (t.match(/\p{L}/gu) || []).length;
    return letters >= 3 && letters >= 0.5 * t.replace(/\s/g, '').length && /^[\p{Lu}\d]/u.test(t);
  };
  const cand = (l) => (l.size >= body * 1.1 || l.bold) && titleLike(l);
  const styles = new Map();
  pages.forEach((p) => { for (const l of p) { if (drop.has(l) || !cand(l)) continue; const k = styleOf(l); const s = styles.get(k) || { n: 0, num: 0, chap: 0 }; s.n++; if (SECNUM.test(l.text)) s.num++; if (CHAPTER.test(l.text)) s.chap++; styles.set(k, s); } });
  let secStyles = [...styles].filter(([k, s]) => s.num >= 3 && s.num >= 0.3 * s.n && (ratioOf(k) >= 1.1 || k.endsWith('B'))).map(([k]) => k);
  if (!secStyles.length) { const best = [...styles].filter(([k, s]) => ratioOf(k) >= 1.15 && s.n >= 10).sort((a, b) => b[1].n - a[1].n)[0]; if (best) secStyles = [best[0]]; }
  const secN = secStyles.reduce((n, k) => n + styles.get(k).n, 0), secTop = Math.max(0, ...secStyles.map(ratioOf));
  const chapStyles = [...styles].filter(([k, s]) => !secStyles.includes(k) && s.n >= 2 && (s.chap >= 0.5 * s.n || (ratioOf(k) >= 1.3 && ratioOf(k) > secTop + 0.05 && (!secN || s.n <= secN / 2)))).map(([k]) => k);
  const headingOf = (l) => {
    if (!cand(l)) return 0;
    const k = styleOf(l);
    if (CHAPTER.test(l.text) && (l.size >= body * 1.15 || l.bold)) return 1;
    if (chapStyles.includes(k)) return 1;
    if (secStyles.includes(k)) return 2;
    return 0;
  };
  const startsPara = (l) => cand(l) && l.size >= body * 1.15; // a big line that isn't a section heading: a box title
  const items = [];
  let para = null, prev = null, prevPage = -1, prevWide = 0, lastHead = null;
  const flush = () => { if (para && (para.notes || []).length) para.text += para.notes.map((n) => ' [Note: ' + n + ']').join(''); if (para && para.text.trim()) items.push({ kind: 'p', text: fixQuotes(para.text.replace(/\s+/g, ' ').trim()) }); para = null; };
  let tablesFound = 0, tableRows = 0;
  pages.forEach((p, pi) => {
    const kept = p.filter((l) => !drop.has(l));
    const xs = kept.filter((l) => Math.abs(l.size - body) < 0.6 && Number.isFinite(l.x)).map((l) => [Math.round(l.x), l.text.length]);
    const margin = xs.length ? mode(xs) : 0;
    const wide = Math.max(1, median(kept.filter((l) => l.text.length > 20).map((l) => l.text.length)) || 60);
    const tables = findTables(kept, body, (l) => headingOf(l) > 0), inTable = new Set([...tables.values()].flatMap((t) => [...t.lines]));
    for (const l of kept) {
      if (inTable.has(l)) {
        const t = tables.get(l);
        if (!t) continue; // a later row of a table already written
        flush();
        tablesFound++; tableRows += t.rows;
        const top = items[items.length - 1];
        // A table carried over a page break (same columns, nothing between): its rows join the first part.
        if (top?.table && top.cols === t.cols && top.page === pi - 1) { top.text += '\n' + t.md.split('\n').filter((r) => r.startsWith('| ')).slice(1).join('\n'); top.page = pi; tablesFound--; }
        else items.push({ kind: 'p', text: t.md, table: true, cols: t.cols, page: pi });
        for (const n of [...t.lines].flatMap((x) => x.notesAfter || [])) items.push({ kind: 'p', text: '[Note: ' + n + ']' });
        prev = null; prevPage = pi;
        continue;
      }
      const lvl = headingOf(l);
      if (lvl) {
        flush();
        const near = lastHead && lastHead.page === pi && Number.isFinite(lastHead.y) && Math.abs(lastHead.y - l.y) < 4 * Math.max(l.size, body);
        const top = items[items.length - 1];
        if (top?.kind === 'h' && near && top.level === lvl && top.text.length + l.text.length < 140) { top.text = `${top.text} ${l.text}`; top.level = Math.min(top.level, lvl); }
        else items.push({ kind: 'h', level: lvl, text: l.text });
        lastHead = { page: pi, y: l.y }; prev = null; prevPage = pi;
        for (const n of l.notesAfter || []) items.push({ kind: 'p', text: '[Note: ' + n + ']' }); // a note whose page ends on a heading
        continue;
      }
      let brk = !para || startsPara(l) || (prev && startsPara(prev));
      if (para && prev) {
        const sz = Math.max(body, Math.min(prev.size, l.size));
        const indented = Number.isFinite(l.x) && l.x - margin > 0.8 * sz && l.x - margin < 4 * sz && Math.abs(prev.x - margin) < 0.8 * sz && /^[\p{Lu}\d"“(‘']/u.test(l.text);
        const shortEnd = ENDS.test(prev.text) && prev.text.length < 0.7 * (prevPage === pi ? wide : prevWide) && !/^\p{Ll}/u.test(l.text);
        if (prevPage === pi) {
          const dy = prev.y - l.y;
          brk = indented || shortEnd || (Number.isFinite(dy) && dy > 1.6 * lead * sz && /^[\p{Lu}\d"“(‘']/u.test(l.text));
        } else brk = indented || shortEnd; // over a page break: only an indent or a short last line ends the paragraph
      }
      if (brk) { flush(); para = { text: l.text }; }
      else if (/\p{Ll}-$/u.test(para.text) && /^\p{Ll}/u.test(l.text)) para.text = para.text.slice(0, -1) + l.text;
      else para.text += ' ' + l.text;
      if (l.notesAfter) (para.notes ||= []).push(...l.notesAfter);
      prev = l; prevPage = pi; prevWide = wide;
    }
  });
  flush();
  return { items, dropped: drop.size, body, tables: { found: tablesFound, rows: tableRows }, notes: { found: notes.found, tied: notes.tied, appended: notes.appended, joined: notes.joined, samples: notes.samples } };
}

// Passages from a PDF's structure: [{ text, title, chapter, section, whole, long, ends }].
export function pdfSections(structure, book) {
  const out = [];
  let chapter = '', section = '', paras = [], heads = [];
  const len = (ps) => ps.reduce((n, x) => n + x.length, 0) + 2 * Math.max(0, ps.length - 1);
  const emit = () => {
    if (!paras.length) return;
    const title = [book, chapter, section].filter(Boolean).join(' > ');
    const first = heads.length ? [heads.join(' ')] : [];
    heads = [];
    const total = len(paras);
    const groups = [];
    if (total <= PDF_MAX * 1.15) groups.push(paras);
    else {
      const k = Math.ceil(total / PDF_MAX), target = total / k;
      let cur = [];
      for (const p of paras) {
        if (p.length > PDF_MAX) { if (cur.length) groups.push(cur); groups.push([p]); cur = []; continue; }
        if (cur.length) {
          const now = len(cur), next = now + 2 + p.length;
          if (next > PDF_MAX || (next > target && target - now < next - target)) { groups.push(cur); cur = []; }
        }
        cur.push(p);
      }
      if (cur.length) { const last = groups[groups.length - 1]; if (last && len(cur) < 600 && last.length && last[0].length <= PDF_MAX && len(last) + 2 + len(cur) <= PDF_MAX * 1.15) last.push(...cur); else groups.push(cur); }
    }
    groups.forEach((g, i) => {
      const prevLast = i ? groups[i - 1][groups[i - 1].length - 1] : '';
      const lap = prevLast && prevLast.length <= PDF_OVERLAP ? [prevLast] : [];
      const body = [...(i ? [] : first), ...lap, ...g];
      out.push({ text: body.join('\n\n'), title, chapter, section, whole: groups.length === 1, long: g.length === 1 && g[0].length > PDF_MAX, ends: ENDS.test(g[g.length - 1]), lap: lap.length ? prevLast.length : 0, heads: i ? 0 : len(first) });
    });
    paras = [];
  };
  for (const it of structure.items) {
    if (it.kind === 'h') {
      emit();
      if (it.level === 1) { chapter = it.text; section = ''; } else section = it.text;
      const n = /^(\d+)\.\d/.exec(it.text)?.[1]; // a section numbered 7.5 belongs to chapter 7, whatever heading came before
      if (it.level === 2 && n && !new RegExp('(^|\\D)' + n + '(\\D|$)').test(chapter)) chapter = 'Chapter ' + n;
      heads.push(it.text);
    } else paras.push(it.text);
  }
  emit();
  if (heads.length && out.length) out[out.length - 1].text += '\n\n' + heads.join(' '); // headings at the very end (an index heading)
  return out;
}

// Dec 9 2026 (the owner's review): the book's name never comes from the file or folder name. The brain read the slug
// "abstract-algebra-theory-and-applications-stephen-f-austin-state-university" as the book's title and wrote 33 facts
// saying Stephen F. Austin wrote it. The name is the PDF's own /Title when it is a real one, else the title printed on
// its first page (its biggest lines), else nothing: passages are then titled "Chapter > Section".
export function firstPageTitle(layout) {
  // The first three pages (a library's cover sheet can come first); the page with the biggest print is the title page,
  // and its title is its biggest lines from the top (a subtitle in somewhat smaller print too), three at most.
  const lines = (layout?.pages || []).slice(0, 12).flat();
  if (!lines.length) return '';
  const body = mode(lines.map((l) => [Math.round(l.size * 2) / 2, l.text.length])) || 10;
  const half = (t) => { const w = t.split(' '), n = w.length / 2; return Number.isInteger(n) && w.slice(0, n).join(' ') === w.slice(n).join(' ') ? w.slice(0, n).join(' ') : t; }; // text drawn twice
  let best = null;
  for (const p of (layout?.pages || []).slice(0, 3)) {
    const big = p.filter((l) => l.size >= body * 1.3 && !/^arxiv:|^doi\b|^https?:|^www\./i.test(l.text) && (l.text.match(/\p{L}/gu) || []).length >= 4);
    if (!big.length) continue;
    const top = Math.max(...big.map((l) => l.size));
    if (!best || top > best.top) best = { top, big };
  }
  if (!best) return '';
  const pick = best.big.filter((l) => l.size >= best.top * 0.65).sort((a, b) => (Number.isFinite(b.y) && Number.isFinite(a.y) ? b.y - a.y : 0)).slice(0, 3);
  return pick.map((l, i) => (i && l.size < pick[i - 1].size * 0.9 ? ': ' : i ? ' ' : '') + half(l.text)).join('').replace(/\s+/g, ' ').trim().slice(0, 200);
}
export const bookName = (title, file, layout = null) => (title && /\s/.test(title) ? title : firstPageTitle(layout));
export const pdfPassages = (layout, file) => pdfSections(pdfStructure(layout), bookName(layout?.title, file, layout));
const pdfLayoutOf = (file) => { const size = fs.statSync(file).size; if (size > MAX_DOC_BYTES) throw new Error(`That file is ${Math.round(size / 1048576)} MB. Bob reads documents up to ${MAX_DOC_BYTES / 1048576} MB.`); return pdfLayout(fs.readFileSync(file)); };

// Dec 10 2026 (To-Do #2): Docling layout reader for PDFs (tables, matrices, overlines, big bars, formulas).
// Runs locally via Python + src/docling-read.py; falls back to Bob's built-in pdfLayout when unavailable.
// Dec 13 2026: Python can't read a script inside Bob.exe's app.asar; the build keeps these unpacked beside it.
export const pyScript = (name) => path.join(path.dirname(fileURLToPath(import.meta.url)), name).replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked');
let cachedPython;
export function findPython({ spawnSyncFn = spawnSync } = {}) {
  if (cachedPython !== undefined) return cachedPython;
  const cands = ['python', 'python3'];
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    const base = path.join(process.env.LOCALAPPDATA, 'Programs', 'Python');
    try {
      for (const d of fs.readdirSync(base).filter((n) => /^Python3\d+$/i.test(n)).sort().reverse()) {
        const exe = path.join(base, d, 'python.exe');
        if (fs.existsSync(exe)) cands.push(exe);
      }
    } catch {}
  }
  for (const cmd of cands) {
    try {
      const r = spawnSyncFn(cmd, ['--version'], { encoding: 'utf8', timeout: 5000, windowsHide: true });
      if (r && r.status === 0 && /Python 3\./i.test(`${r.stdout || ''}${r.stderr || ''}`)) { cachedPython = cmd; return cmd; }
    } catch {}
  }
  cachedPython = '';
  return '';
}

// Dec 10 2026 (To-Do #3): fast deterministic garbled-text check (mirrors docling-read.py's is_garbled).
export function isGarbledText(text) {
  const s = String(text || '').trim();
  if (!s) return true;
  const nonWs = s.replace(/\s+/g, '');
  if (!nonWs) return true;
  const bad = (nonWs.match(/[\ufffd\ue000-\uf8ff\x00-\x08\x0b\x0c\x0e-\x1f]/g) || []).length;
  if (bad >= 3 && bad / nonWs.length > 0.05) return true;
  const readable = (nonWs.match(/[A-Za-z0-9]/g) || []).length;
  if (nonWs.length >= 20 && readable / nonWs.length < 0.25) return true;
  return false;
}

// Dec 10 2026: run without blocking (a textbook takes Docling 10 minutes and more; spawnSync froze all of Bob that long),
// and with a long limit (10 minutes cut textbooks off, and they quietly fell back to the plain reader's garbled maths).
// why(text): says why Docling gave nothing, so a fallback is never silent.
export function doclingRead(file, { python = findPython(), visionUrl = '', formulaPython: fpy = '', timeout = 3 * 3600e3, spawnFn = spawn, why = () => {} } = {}) {
  if (!python) { why('Python isn\'t on this computer'); return Promise.resolve(null); }
  const script = pyScript('docling-read.py');
  if (!fs.existsSync(script)) return Promise.resolve(null);
  const args = [script, file, ...(visionUrl ? ['--vision-url', visionUrl] : []), ...(fpy ? ['--formula-python', fpy] : [])];
  return new Promise((resolve) => {
    let out = '', err = '', done = false, c;
    const end = (v, w = '') => { if (done) return; done = true; clearTimeout(timer); if (!v && w) why(w); resolve(v); };
    try { c = spawnFn(python, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { end(null, e.message); return; }
    const timer = setTimeout(() => { try { c.kill(); } catch {} end(null, `Docling took longer than ${Math.round(timeout / 60e3)} minutes`); }, timeout);
    c.stdout?.on('data', (d) => { out += d; });
    c.stderr?.on('data', (d) => { err = (err + d).slice(-2000); });
    c.on('error', (e) => end(null, e.message));
    c.on('close', (code) => {
      if (code !== 0 || !out) { end(null, `Docling stopped: ${err.split('\n').filter(Boolean).slice(-1)[0] || `code ${code}`}`.slice(0, 200)); return; }
      try { const o = JSON.parse(out.trim()); end(o && typeof o.markdown === 'string' && o.markdown.trim() ? o : null, 'Docling read no words'); } catch { end(null, 'Docling\'s answer wasn\'t readable'); }
    });
  });
}

// Structured Markdown (e.g. from Docling) -> pdfSections-compatible { items }, keeping tables and math blocks whole.
export function markdownStructure(markdown) {
  const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n');
  const items = [];
  let para = [], table = [], inMath = false, math = [];
  const flushPara = () => { if (para.length) { items.push({ kind: 'p', text: fixQuotes(para.join(' ').replace(/\s+/g, ' ').trim()) }); para = []; } };
  const flushTable = () => { if (table.length) { items.push({ kind: 'p', text: table.join('\n'), table: true }); table = []; } };
  const flushMath = () => { if (math.length) { items.push({ kind: 'p', text: math.join('\n').trim() }); math = []; } };
  for (const raw of lines) {
    const l = raw.trim();
    if (inMath) {
      math.push(raw);
      if (l.endsWith('$$')) { inMath = false; flushMath(); }
      continue;
    }
    if (l.startsWith('$$')) {
      flushPara(); flushTable();
      if (l.length > 2 && l.endsWith('$$')) items.push({ kind: 'p', text: l });
      else { inMath = true; math.push(raw); }
      continue;
    }
    if (/^\|.*\|$/.test(l)) {
      flushPara();
      table.push(l);
      continue;
    }
    flushTable();
    if (!l) { flushPara(); continue; }
    const hm = /^(#{1,6})\s+(.+?)\s*#*$/.exec(l);
    if (hm) {
      flushPara();
      items.push({ kind: 'h', level: hm[1].length <= 1 ? 1 : 2, text: fixQuotes(hm[2].trim()) });
      continue;
    }
    para.push(l);
  }
  flushMath(); flushTable(); flushPara();
  return { items };
}

export function doclingPassages(doc, file) {
  const st = markdownStructure(doc?.markdown || '');
  const firstH1 = st.items.find((x) => x.kind === 'h' && x.level === 1)?.text || st.items.find((x) => x.kind === 'h')?.text || '';
  const rawTitle = String(doc?.title || '').trim();
  const book = (rawTitle && /\s/.test(rawTitle) ? rawTitle : firstH1);
  return { book, passages: pdfSections(st, book) };
}

// A PDF read as plain text only (no line positions): pages joined, paragraphs packed whole up to PDF_MAX.
export function pdfParagraphs(text) {
  const pages = String(text || '').replace(/\r\n/g, '\n').split(/\n\s*\n/);
  let all = '', endsPara = true;
  for (const page of pages) {
    const lines = page.split('\n').map((l) => l.trim()).filter(Boolean);
    while (lines.length && /^\d{1,4}$/.test(lines[lines.length - 1])) lines.pop();
    while (lines.length && /^\d{1,4}$/.test(lines[0])) lines.shift();
    if (!lines.length) continue;
    const wide = Math.max(...lines.map((l) => l.length)), short = (l) => l.length < 0.75 * wide;
    let p = '';
    lines.forEach((l, i) => {
      if (!i) { p = l; return; }
      const prev = lines[i - 1];
      if (/[a-z]-$/.test(p) && /^[a-z]/.test(l)) { p = p.slice(0, -1) + l; return; }
      p += ENDS.test(prev) && short(prev) ? '\n\n' + l : ' ' + l;
    });
    if (!all) all = p;
    else if (/[a-z]-$/.test(all) && /^[a-z]/.test(p)) all = all.slice(0, -1) + p;
    else all += endsPara && !/^[a-z]/.test(p) ? '\n\n' + p : ' ' + p;
    const last = lines[lines.length - 1];
    endsPara = ENDS.test(last) && (short(last) || lines.length === 1);
  }
  return all.split(/\n\n+/).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
}
export function cutPdf(text) {
  return pdfSections({ items: pdfParagraphs(text).map((t) => ({ kind: 'p', text: t })) }, '').map((p) => p.text);
}
// Dec 23 2026 (handoffs #118): the maths reader (src/pdf-reader.js, Lightsmith's reader built into Bob). It reads PDFs
// first, and a book's own source (LaTeX, the publisher's XML or web pages, Markdown, reStructuredText). Its pieces are
// never cut inside an equation, a derivation, a table or code, so they go into Bob's sections whole: a section that fits
// is one passage, a longer one is split only between pieces. An equation it can't read is marked
// "[equation not readable in this PDF]", never guessed, and the job's notes say how many.
export const SOURCE_EXT = ['tex', 'cnxml', 'xhtml', 'html', 'htm', 'md', 'markdown', 'rst'];
const extOfFile = (f) => path.extname(String(f)).slice(1).toLowerCase();
// Formats only the maths reader reads; web pages and Markdown go to it only when they hold maths (MathML or TeX), so
// plain notes read as before.
const NEW_SOURCE = ['tex', 'cnxml', 'xhtml', 'rst'];
export const hasMaths = (file, { read = fs.readFileSync } = {}) => { try { return /<math[\s>]|\$\$|\\\(|\\\[|\\begin\{|\$[^$\s][^$\n]{0,200}?[\\^_=][^$\n]{0,200}?\$/.test(read(file, 'utf8').slice(0, 2_000_000)); } catch { return false; } };
const stemOf = (f) => path.join(path.dirname(f), path.basename(f, path.extname(f))).toLowerCase();
export function mathsRead(file, { read = fs.readFileSync, reader = readBook } = {}) {
  const buf = read(file);
  if (buf.length > MAX_DOC_BYTES) return { ok: false, error: `That file is ${Math.round(buf.length / 1048576)} MB. Bob reads documents up to ${MAX_DOC_BYTES / 1048576} MB.` };
  const ext = extOfFile(file), r = reader(buf, ext);
  if (!r?.ok) return r || { ok: false, error: 'the maths reader gave nothing' };
  let title = '';
  if (ext === 'pdf') try { title = pdfTitle(buf) || ''; } catch {}
  return { ...r, title };
}
// The reader's pieces as Bob's PDF structure: a heading where it changes, each piece one paragraph (never split).
export function mathsStructure(pieces) {
  const items = [];
  let last = null;
  for (const [h, body] of pieces || []) {
    const head = String(h || '').trim();
    if (head && head !== last) items.push({ kind: 'h', level: /^(?:chapter|part|appendix)\b|^\d+(?:\.)?\s/i.test(head) && !/^\d+\.\d/.test(head) ? 1 : 2, text: head });
    last = head || last;
    if (String(body || '').trim()) items.push({ kind: 'p', text: String(body).trim() });
  }
  return { items };
}
export function mathsPassages(r, file) {
  const t = String(r?.title || '').trim();
  const book = t && /\s/.test(t) ? t : '';
  return { book, passages: pdfSections(mathsStructure(r?.pieces), book) };
}
export const fileKey = (file) => hash(file);
export const stampOf = (f) => `${f.bytes}:${Math.round(f.mtime || 0)}`;
// quick: no Docling (Check only counts; Start reads properly). onFile(name, i): progress for the job's page.
export async function readPassages(roots, { list = listFiles, text = fileText, layout = pdfLayoutOf, docling = doclingRead, maths = mathsRead, skip = () => false, quick = false, onFile = () => {}, formulaPython: fpy = '' } = {}) {
  if (quick) docling = null;
  const passages = [], unreadable = [], seen = new Set(), formulas = [], notes = [];
  let files = 0, skipped = 0;
  for (const root of roots.slice(0, MAX_ROOTS)) {
    const base = path.basename(String(root).replace(/[\\/]+$/, '')) || String(root);
    const all = list([root]).files;
    // A book's own source beats its PDF (Dec 23 2026): a PDF with a source file of the same name beside it is left out.
    const sources = new Map(maths ? all.filter((x) => SOURCE_EXT.includes(extOfFile(x.path))).map((x) => [stemOf(x.path), x]) : []);
    for (const f of all) {
      if (seen.has(f.path.toLowerCase())) continue; seen.add(f.path.toLowerCase());
      const ext = extOfFile(f.path), fromSource = maths && SOURCE_EXT.includes(ext) && (NEW_SOURCE.includes(ext) || hasMaths(f.path));
      if (!['text', 'office'].includes(f.kind) && !isDoc(f.path) && !fromSource) continue;
      const src = ext === 'pdf' ? sources.get(stemOf(f.path)) : null;
      if (src) { notes.push({ file: f.path, why: `Read from its source file ${src.name} instead, which keeps every equation as written.` }); continue; }
      const key = fileKey(f.path), stamp = stampOf(f);
      if (skip(key, stamp)) { skipped++; continue; }
      let t = null, laid = null, book = '';
      onFile(f.name || path.basename(f.path), files + skipped + unreadable.length);
      // The maths reader first. A PDF whose formulas you asked PaddleOCR-VL to read ("Formulas read by") goes to Docling.
      if (maths && (fromSource || (ext === 'pdf' && !fpy))) {
        let r;
        try { r = maths(f.path); } catch (e) { r = { ok: false, error: String(e.message || e) }; }
        if (r?.ok && r.pieces?.length) {
          const mp = mathsPassages(r, f.path);
          if (mp.passages.length) {
            book = mp.book; laid = mp.passages; t = laid.map((x) => x.text).join('\n\n');
            const lost = unreadableCount(t);
            if (lost) notes.push({ file: f.path, lost, why: `${lost} equation${lost === 1 ? '' : 's'} couldn't be read for certain, so ${lost === 1 ? 'it is' : 'they are'} marked "${UNREADABLE_EQUATION}" and no fact is made from ${lost === 1 ? 'it' : 'them'}.` });
          }
        } else if (r && !r.ok && r.error) notes.push({ file: f.path, why: `The maths reader couldn't read it (${String(r.error).slice(0, 160)}), so ${ext === 'pdf' ? 'Docling or the plain reader' : 'the plain reader'} read it instead.` });
      }
      if (/\.pdf$/i.test(f.path) && docling && !laid) {
        let why = '';
        try {
          const d = await docling(f.path, { why: (w) => { why = w; }, ...(fpy ? { formulaPython: fpy } : {}) });
          if (d && fpy) {
            for (const row of d.formulas || []) formulas.push({ file: key, name: f.name || path.basename(f.path), ...row });
            for (const w of d.formulaProblems || []) unreadable.push({ file: f.path, why: `${w}. Docling's own formula reading was kept.` });
          }
          if (d?.markdown) {
            const dp = doclingPassages(d, f.path);
            if (dp.passages.length) { book = dp.book; laid = dp.passages; t = laid.map((x) => x.text).join('\n\n'); }
          }
        } catch (e) { why = e.message; }
        // Dec 10 2026: the plain reader garbles maths fonts; say so when Docling didn't read a PDF, never fall back quietly.
        if (!laid && why) unreadable.push({ file: f.path, why: `Read without Docling (${why}), so tables and formulas may be garbled.` });
      }
      if (/\.pdf$/i.test(f.path) && !laid && layout) {
        try {
          const L = layout(f.path);
          book = bookName(L?.title, f.path, L);
          laid = pdfPassages(L, f.path); t = laid.map((x) => x.text).join('\n\n');
          // Dec 9 2026 (the owner's review): a page that gave no words, or only garble, is never dropped silently: it goes
          // on the job's unreadable list with its page numbers (a blank page or a page that is only a picture too).
          const list = (a) => (a.length > 12 ? `${a.slice(0, 12).join(', ')} and ${a.length - 12} more` : a.join(', '));
          if (L?.empty?.length) unreadable.push({ file: f.path, pages: L.empty, why: `Page${L.empty.length > 1 ? 's' : ''} ${list(L.empty)} of ${L.pageCount}: no words read (blank, or only a picture).` });
          if (L?.garbled?.length) unreadable.push({ file: f.path, pages: L.garbled, why: `Page${L.garbled.length > 1 ? 's' : ''} ${list(L.garbled)} of ${L.pageCount}: the words came out garbled (a font Bob can't map), so they may be wrong.` });
        } catch (e) { if (e?.constructor?.name === 'DocError') { unreadable.push({ file: f.path, why: String(e.message || e).slice(0, 200) }); continue; } unreadable.push({ file: f.path, why: `Page layout couldn't be read (${String(e.message || e).slice(0, 120)}), so it was read as plain text.` }); laid = null; }
      }
      if (!laid) try { t = text(f.path); } catch (e) { unreadable.push({ file: f.path, why: String(e.message || e).slice(0, 200) }); continue; }
      if (typeof t !== 'string') { unreadable.push({ file: f.path, why: 'Bob can\'t read the words out of this kind of file.' }); continue; }
      const rel = path.relative(String(root), f.path).split(path.sep).join('/') || f.name;
      let parts = laid ? laid.map((x) => ({ text: x.text, title: x.title })) : /\.pdf$/i.test(f.path) ? cutPdf(t).map((x) => ({ text: x })) : chunk(t);
      const flat = t.replace(/\s+/g, ' ').trim();
      if (!parts.length && flat) parts = [{ text: flat }]; // a short file (a few lines, a list, a table) is one passage, however short
      if (!parts.length) { unreadable.push({ file: f.path, why: /\.pdf$/i.test(f.path) ? 'No words found. A scanned PDF is only pictures of pages.' : 'The file is empty.' }); continue; }
      files++;
      // `title` (where the passage sits, for Lightsmith) may fall back on the file's name; `head`, what the brain reads the
      // passage under, never does: a PDF's "Book > Chapter > Section", else nothing (Dec 9 2026).
      // Dec 13 2026 (handoffs #47): each passage's quality (1 = clean; lower = a formula the text talks about is missing,
      // superscripts run together, a sentence cut off) goes with its facts into the pack.
      parts.forEach((p, i) => { const ocr = /\(OCR\)/.test(String(p.title || '')), damage = passageDamage(p.text); passages.push({ id: `${key}-${i}`, title: p.title || rel, head: p.title || '', text: p.text, source: `folder: ${base}: ${rel}`, file: key, stamp, book, quality: passageQuality(p.text, ocr), ...(damage.length ? { damage } : {}), ...(ocr ? { ocr } : {}) }); });
      await new Promise((r) => setImmediate(r)); // let Bob answer other things between files
    }
  }
  return { passages, files, unreadable, skipped, formulas, notes };
}
// Adding to a pack: the files it already holds whole, unchanged. A file it read only partly (a stopped job) is left to
// that job's Resume, so it isn't read twice either.
export function skipperFor(cfg, pack) {
  if (!validPackId(pack)) return () => false;
  const have = packFiles(jobsDir(cfg), pack);
  return (key, stamp) => { const f = have.get(key); return Boolean(f) && (f.stamp === stamp || !f.stamp) && (f.done || ['stopped', 'failed', 'new', 'queued', 'loading', 'reading', 'building'].includes(readJson(path.join(f.d, 'live.json'), {}).state)); };
}
export const guessMinutes = (passages, slots = SLOTS) => Math.ceil((passages * SECONDS_PER_PASSAGE * (SLOTS / Math.max(1, slots))) / 60) + 3;

// ---- jobs ----
// Dec 10 2026: knowledge's engines, best first: the one picked on the Lab page, cfg.knowledgeEngine (a llama-server
// path), Brain Engine, the Lab's own. exists: fs.existsSync (a fake in tests).
export function knowledgeEngines(cfg, tools = {}, exists = fs.existsSync, chosen = '') {
  const set = String(cfg?.knowledgeEngine || '').trim();
  // Dec 10 2026: no fixed paths here; Settings (knowledgeEngine) or Bob's own Brain Engine, which installs the latest Lamplight.
  const list = [chosen && exists(chosen) ? chosen : '', set && exists(set) ? set : '', tools.brainEngine && exists(tools.brainEngine) ? tools.brainEngine : '', tools.server?.found ? tools.server.path : ''];
  return [...new Set(list.filter(Boolean))];
}

// Dec 10 2026 (owner: run the brain comparisons from the Lab): any .gguf on this computer can read or answer, not only
// the brains in Bob's list (a test quant, a brain from Hugging Face...). A path only; its first part of a split file is fine.
export function brainFileOf(file) {
  const f = String(file || '').trim().replace(/^"|"$/g, '');
  if (!f || !path.isAbsolute(f) || !/\.gguf$/i.test(f)) return null;
  try { if (!fs.statSync(f).isFile()) return null; } catch { return null; }
  const name = path.basename(f).replace(/\.gguf$/i, '').replace(/-0+1-of-\d+$/i, '');
  return { id: `file-${hash(f)}`, name, gguf: f };
}

function cleanPlan(lab, b = {}) {
  const roots = [...new Set((Array.isArray(b.roots) ? b.roots : []).map((r) => String(r || '').trim()).filter(Boolean))];
  const packName = String(b.packName || '').trim().slice(0, 80);
  const pack = validPackId(b.pack) ? b.pack : packIdOf(packName);
  const brains = lab.brains();
  const brain = brainFileOf(b.brainFile) || brains.find((x) => x.id === b.brain) || (b.brain ? null : defaultBrain(brains, lab.cfg.models?.bob));
  const slots = Math.max(1, Math.min(MAX_SLOTS, Number(b.slots) || SLOTS));
  const problems = [];
  if (!labOn(lab.cfg)) problems.push('The Computer Science Lab is off. Turn it on in Settings, How Bob works, Brains.');
  if (!roots.length) problems.push('Add a file or a folder to read.');
  if (roots.length > MAX_ROOTS) problems.push(`Up to ${MAX_ROOTS} files and folders at a time.`);
  for (const r of roots) if (!path.isAbsolute(r) || !fs.existsSync(r)) problems.push(`${r} isn't there.`);
  if (!validPackId(pack)) problems.push('Name the pack (letters or digits).');
  if (b.brainFile && !brainFileOf(b.brainFile)) problems.push(`${String(b.brainFile).slice(0, 200)} isn't a .gguf brain file on this computer.`);
  else if (!brain) problems.push(b.brain ? 'That brain isn\'t on this computer any more.' : 'There\'s no brain on this computer to read with. Get one first.');
  // Dec 10 2026: the engines to read with, best first. A newer brain kind (Qwen 4's 'qwen4' pre-tokenizer) needs a newer
  // engine than the Lab's own, so: the engine set for knowledge (Settings, knowledgeEngine), then Brain Engine, then
  // the Lab's llama-server. The worker moves on when an engine doesn't know the brain (knowledge-worker.js engineList).
  const picked = chosenEngine(lab.cfg);
  if (picked && !fs.existsSync(picked)) problems.push(`The engine picked here, ${picked.slice(0, 200)}, isn't there any more. Pick another, or clear it for Bob's Brain Engine.`);
  const exes = knowledgeEngines(lab.cfg, lab.tools(), fs.existsSync, picked);
  if (!exes.length) problems.push('The Lab\'s engine (llama-server) isn\'t here. Get it in Settings, Engines.');
  const existing = listPacks(lab.cfg).find((x) => x.id === pack);
  return { roots, pack, packName: existing?.name || packName || pack, brain, slots, exe: exes[0] || '', exes, problems };
}

export async function check(lab, b, { read = readPassages } = {}) {
  const plan = cleanPlan(lab, b);
  const there = plan.roots.filter((x) => fs.existsSync(x));
  // Dec 10 2026: Check counts with the quick reader (Docling takes minutes a book); Start reads with Docling.
  const r = there.length ? await read(there, { skip: skipperFor(lab.cfg, plan.pack), quick: true }) : { passages: [], files: 0, unreadable: [], skipped: 0 };
  if (there.length && !r.passages.length) plan.problems.push(r.skipped ? `Nothing new: the pack already holds ${r.skipped === 1 ? 'that file' : `all ${r.skipped} files`}.` : 'Nothing to read in those files.');
  const q = queueDir(lab.cfg);
  return { ok: !plan.problems.length, problems: plan.problems, files: r.files, skipped: r.skipped || 0, adding: listPacks(lab.cfg).some((x) => x.id === plan.pack), passages: r.passages.length, unreadable: r.unreadable.slice(0, 20), unreadableCount: r.unreadable.length, notes: (r.notes || []).slice(0, 20), notesCount: (r.notes || []).length, minutes: guessMinutes(r.passages.length, plan.slots), brain: plan.brain ? { id: plan.brain.id, name: plan.brain.name } : null, pack: plan.pack, packName: plan.packName, where: q ? 'queue' : 'here' };
}

const localIso = (ms) => { const d = new Date(ms), off = -d.getTimezoneOffset(), s = off >= 0 ? '+' : '-', a = Math.abs(off); return `${new Date(ms + off * 60e3).toISOString().slice(0, 19)}${s}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`; };
const stamp14 = (ms) => { const d = new Date(ms + -new Date(ms).getTimezoneOffset() * 60e3).toISOString(); return `${d.slice(0, 4)}${d.slice(5, 7)}${d.slice(8, 10)}-${d.slice(11, 13)}${d.slice(14, 16)}${d.slice(17, 19)}`; };

// RAM the queue holds for a job. The engine maps the brain's file instead of loading it, so the part that isn't on the card
// is read from the drive as needed and Windows can drop it again: it isn't memory the job keeps. Lightsmith's same run on
// a 31 GB Qwen 4 asked for 8 GB and ran; asking for the spill (23 GB) left it waiting forever on a 32 GB PC.
export const ramFor = (gb = 0) => Math.max(2, Math.min(8, Math.ceil(Number(gb) || 0) + 2));
// The queue's job file for one run of a job (README of the npc job queue). `go` is the owner's go, given once.
export function queueEntry(job, dir, { node = nodeCmd(), now = Date.now(), todo = 0, gb = 0 } = {}) {
  const q = (s) => `"${String(s).replace(/%/g, '%%')}"`;
  const run = `${q(node.file)} ${q(path.join(dir, 'knowledge-worker.mjs'))} --job ${q(path.join(dir, 'job.json'))}`;
  const est = guessMinutes(todo, job.slots);
  return {
    name: `Bob: knowledge ${job.pack}`.slice(0, 80), project: 'Bob', thread: 'Lab: Digest into knowledge', queued_by: 'Bob (the app)',
    command: node.env?.ELECTRON_RUN_AS_NODE ? `set "ELECTRON_RUN_AS_NODE=1" & ${run}` : run,
    workdir: dir, gpu: true, ram_gb: ramFor(gb), disk_gb: 1,
    est_minutes: est, max_minutes: Math.max(60, est * 3 + 20), heartbeat_minutes: 15,
    go: job.go, queued_at: localIso(now)
  };
}
// Where a queued run is: waiting (with how many are ahead), running, done, failed or refused (with why).
export function queueState(qdir, qid) {
  if (!qdir || !qid) return null;
  for (const d of QUEUE_DIRS) {
    const f = path.join(qdir, d, `${qid}.json`);
    if (!fs.existsSync(f)) continue;
    const j = readJson(f, {});
    if (d === 'jobs') { let ahead = 0; try { ahead = fs.readdirSync(path.join(qdir, 'jobs')).filter((x) => x.endsWith('.json') && x < `${qid}.json`).length; } catch {} return { where: 'waiting', ahead }; }
    return { where: d, why: j.refused || j.result || '' };
  }
  return null;
}

function launch(lab, id, { spawnFn = spawn, now = Date.now() } = {}) {
  const dir = path.join(jobsDir(lab.cfg), id), file = path.join(dir, 'job.json'), job = readJson(file, null);
  copyWorker(dir);
  for (const f of ['stop', 'card-free']) fs.rmSync(path.join(dir, f), { force: true });
  const { got } = progressOf(dir), todo = readLines(path.join(dir, 'passages.jsonl')).filter((p) => !got.has(p.id)).length;
  const q = queueDir(lab.cfg);
  const live = readJson(path.join(dir, 'live.json'), {});
  if (q) {
    let gb = 0; try { gb = fs.statSync(job.brain.gguf).size / 1e9; } catch {}
    const qid = `${stamp14(now)}-knowledge-${job.pack}`.slice(0, 100);
    const entry = queueEntry(job, dir, { now, todo, gb });
    const tmp = path.join(q, 'jobs', `${qid}.json.part`);
    fs.writeFileSync(tmp, JSON.stringify(entry, null, 1)); fs.renameSync(tmp, path.join(q, 'jobs', `${qid}.json`));
    writeJson(file, { ...job, waitCard: true, queue: { dir: q, id: qid } });
    writeJson(path.join(dir, 'live.json'), { ...live, state: 'queued', step: 'Waiting in the job queue', pid: 0, at: now, error: '' });
  } else {
    writeJson(file, { ...job, waitCard: false, queue: null });
    const { file: node, env } = nodeCmd();
    const fd = fs.openSync(path.join(dir, 'out.txt'), 'a');
    const c = spawnFn(node, [path.join(dir, 'knowledge-worker.mjs'), '--job', file], { cwd: dir, stdio: ['ignore', fd, fd], detached: true, windowsHide: true, env: { ...process.env, ...env } });
    c.unref?.(); fs.closeSync(fd);
    writeJson(path.join(dir, 'live.json'), { ...live, state: 'loading', step: 'Starting', pid: c.pid, at: now, error: '' });
  }
  return id;
}

// Start: read the files into passages, write the job, take Bob's brain off the card (here) and hand it on.
// background (Dec 10 2026): Start answers at once and the files are read after (Docling takes minutes a book, and a big
// library hours); the job shows "Reading the files" meanwhile, then goes on as before. Without it (tests), it waits.
export async function start(lab, b, { read = readPassages, spawnFn = spawn, now = Date.now, go = null, unload = null, background = false } = {}) {
  const plan = cleanPlan(lab, b);
  if (plan.problems.length) throw new Error(plan.problems.join(' '));
  if (jobsView(lab).some((j) => j.active && j.pack === plan.pack)) throw new Error(`A job is already reading into ${plan.packName}. Wait for it, or stop it.`);
  const t = now(), id = `${plan.pack}-${stamp14(t).replace('-', '')}`.slice(0, 90);
  const dir = path.join(jobsDir(lab.cfg), id);
  const fpy = formulaPython(lab.cfg);
  const head = { id, pack: plan.pack, packName: plan.packName, formulaReader: fpy ? 'paddleocr-vl' : 'docling', roots: plan.roots, brain: { id: plan.brain.id, name: plan.brain.name, gguf: plan.brain.gguf }, exe: plan.exe, exes: plan.exes || [plan.exe], slots: plan.slots, knowledgeDir: knowledgeDir(lab.cfg), createdAt: t, go: { by: 'owner', at: localIso(t), note: go || 'pressed Start on Digest into knowledge in Bob\'s Lab' } };
  const readThen = async () => {
    const r = await read(plan.roots, { skip: skipperFor(lab.cfg, plan.pack), ...(fpy ? { formulaPython: fpy } : {}), onFile: (name, i) => { if (background) writeJson(path.join(dir, 'live.json'), { state: 'opening', step: `Reading the files: ${name}`, of: 0, done: i, facts: 0, failed: 0, at: Date.now(), pid: process.pid }); } });
    if (!r.passages.length) throw new Error(r.skipped ? 'Nothing new: the pack already holds those files.' : 'Nothing to read in those files.');
    fs.mkdirSync(dir, { recursive: true });
    const fd = fs.openSync(path.join(dir, 'passages.jsonl'), 'w'); // line by line: thousands of PDFs make a big file
    try { for (const p of r.passages) fs.writeSync(fd, JSON.stringify(p) + '\n'); } finally { fs.closeSync(fd); }
    // Dec 15 2026: each formula as Docling and as PaddleOCR-VL read it, side by side, to compare by eye.
    const fm = r.formulas || [];
    if (fm.length) fs.writeFileSync(path.join(dir, 'formulas.jsonl'), fm.map((x) => JSON.stringify(x)).join('\n') + '\n');
    writeJson(path.join(dir, 'job.json'), { ...head, files: r.files, skipped: r.skipped || 0, unreadable: r.unreadable.slice(0, 50), ...((r.notes || []).length ? { notes: r.notes.slice(0, 50) } : {}), ...(fm.length ? { formulas: { read: fm.length, byPaddle: fm.filter((x) => x.used === 'paddle').length, differ: fm.filter((x) => x.paddle && x.paddle.replace(/\s+/g, '') !== String(x.docling || '').replace(/\s+/g, '')).length } } : {}), books: Object.fromEntries(r.passages.filter((p) => p.book).map((p) => [p.file, p.book])) });
    writeJson(path.join(dir, 'live.json'), { state: 'new', of: r.passages.length, done: 0, facts: 0, failed: 0, at: t });
    if (fs.existsSync(path.join(dir, 'stop'))) { writeJson(path.join(dir, 'live.json'), { state: 'stopped', step: '', of: r.passages.length, done: 0, facts: 0, failed: 0, at: Date.now() }); return; } // Stop pressed while the files were read
    if (!queueDir(lab.cfg)) await (unload || freeCard)(lab);
    launch(lab, id, { spawnFn, now: t });
  };
  if (!background) { await readThen(); return jobView(lab, id); }
  fs.mkdirSync(dir, { recursive: true });
  writeJson(path.join(dir, 'job.json'), { ...head, files: 0, skipped: 0, unreadable: [], books: {} });
  writeJson(path.join(dir, 'live.json'), { state: 'opening', step: 'Reading the files', of: 0, done: 0, facts: 0, failed: 0, at: t, pid: process.pid });
  readThen().catch((e) => { writeJson(path.join(dir, 'live.json'), { state: 'failed', step: '', error: String(e?.message || e).slice(0, 300), of: 0, done: 0, facts: 0, failed: 0, at: Date.now() }); });
  return jobView(lab, id);
}
export async function resume(lab, id, { spawnFn = spawn, now = Date.now, unload = null, slots = 0 } = {}) {
  const j = jobView(lab, id);
  if (!j) throw new Error('There\'s no job by that name.');
  if (j.active) throw new Error('That job is still going.');
  // Passages at once as the page has it now (fewer, when the brain ran out of memory)
  if (Number(slots) > 0) writeJson(path.join(jobsDir(lab.cfg), id, 'job.json'), { ...j.job, slots: Math.max(1, Math.min(MAX_SLOTS, Number(slots))) });
  if (!fs.existsSync(j.job.brain?.gguf || '')) throw new Error(`${j.job.brain?.name || 'Its brain'} isn't on this computer any more.`);
  if (!fs.existsSync(path.join(jobsDir(lab.cfg), id, 'passages.jsonl'))) throw new Error('Bob stopped while reading the files for this job. Start it again from the Digest page.'); // Dec 10 2026: background reading
  if (!queueDir(lab.cfg)) await (unload || freeCard)(lab);
  launch(lab, id, { spawnFn, now: now() });
  return jobView(lab, id);
}
// Stop: a waiting run leaves the queue now; a running one stops after the passages it's reading, so they're kept.
export function stop(lab, id) {
  const j = jobView(lab, id);
  if (!j) throw new Error('There\'s no job by that name.');
  if (!j.active) throw new Error('That job isn\'t going.');
  const dir = path.join(jobsDir(lab.cfg), id);
  fs.writeFileSync(path.join(dir, 'stop'), String(Date.now()));
  if (j.queue?.where === 'waiting' && j.job.queue?.dir) { try { fs.writeFileSync(path.join(j.job.queue.dir, 'cancel', j.job.queue.id), ''); } catch {} }
  if (!j.running) settle(lab, id, 'stopped');
  return jobView(lab, id);
}
// Dec 9 2026 (npc only): Clear job. Removes a job that isn't going and the facts it made: its folder under
// lab\knowledge-jobs, then the pack is written again from the jobs left, or (none left) the pack's folders under
// knowledge\ go. The files the job read are never touched: every path is checked to be inside those two folders.
// Removed folders go to the Recycle Bin when Bob runs as Bob.exe.
const inside = (dir, p) => { const r = path.relative(path.resolve(dir), path.resolve(p)); return Boolean(r) && !r.startsWith('..') && !path.isAbsolute(r); };
async function removeDir(base, p) {
  if (!inside(base, p)) throw new Error(`Refused: ${p} isn't inside ${base}.`);
  if (!fs.existsSync(p)) return;
  const sh = globalThis.bobShell;
  if (sh?.trashItem) { try { await sh.trashItem(p); return; } catch {} }
  fs.rmSync(p, { recursive: true, force: true });
}
export async function clear(lab, id) {
  const j = jobView(lab, id);
  if (!j) throw new Error('There\'s no job by that name.');
  if (j.active) throw new Error('Stop the job first.');
  const jobs = jobsDir(lab.cfg), know = knowledgeDir(lab.cfg);
  await removeDir(jobs, path.join(jobs, id));
  const left = jobsView(lab).filter((x) => x.pack === j.pack && x.id !== id && !x.job.kind);
  if (validPackId(j.pack) && !j.job.kind) {
    if (left.length) { try { writePack(know, jobs, j.pack); } catch {} }
    else { await removeDir(know, path.join(know, j.pack)); await removeDir(know, path.join(know, `${j.pack}-facts`)); }
  }
  return { ok: true, pack: j.pack, packLeft: left.length > 0, note: 'Removed this job and its facts from Bob. Your own files aren\'t touched.' };
}
// Dec 9 2026 (the owner's rule): a pack is tested before Bob uses it. Make a test (no brain), run the A/B test (a job like
// a knowledge job: the brain alone, then with the pack's facts), and only a pack that passed can be marked for Bob.
export function packTest(lab, pack, from = '') {
  if (!validPackId(pack) || !listPacks(lab.cfg).some((x) => x.id === pack)) throw new Error('No pack by that name.');
  // Dec 10 2026: the same questions as another pack of the same files, so two brains' packs are compared fairly.
  if (from) {
    const src = listPacks(lab.cfg).find((x) => x.id === from);
    if (!src?.test || from === pack) throw new Error('That pack has no test to copy.');
    const know = knowledgeDir(lab.cfg), t = readJson(path.join(know, `${from}-facts`, 'test.json'), null);
    if (!t?.questions?.length) throw new Error('That pack has no test to copy.');
    writeJson(path.join(know, `${pack}-facts`, 'test.json'), { ...t, pack, copiedFrom: from, made: new Date().toISOString().slice(0, 10) });
    try { fs.rmSync(path.join(know, `${pack}-facts`, 'test-results.json'), { force: true }); } catch {}
    return { ok: true, questions: t.questions.length, sample: t.questions.slice(0, 5), note: `Copied the ${t.questions.length} questions of ${src.name}, so the two packs are tested on the same questions.` };
  }
  const t = makeTest(knowledgeDir(lab.cfg), pack, { jobsDir: jobsDir(lab.cfg) }); // a new seed each press
  return { ok: true, questions: t.questions.length, sample: t.questions.slice(0, 5), note: `Made a test of ${t.questions.length} questions from the pack's own facts (answers printed word for word in its files).` };
}
export async function startAbTest(lab, b, { spawnFn = spawn, now = Date.now, unload = null } = {}) {
  const pack = String(b.pack || ''), pk = listPacks(lab.cfg).find((x) => x.id === pack);
  if (!pk) throw new Error('No pack by that name.');
  if (!pk.test) throw new Error('Make a test from this pack first.');
  if (jobsView(lab).some((j) => j.active && j.pack === pack)) throw new Error(`A job is already going on ${pk.name}. Wait for it, or stop it.`);
  // Dec 10 2026: the brain that answers the questions is picked apart from the one that read the pack (by default the
  // suggested brain, Qwen 4 35B), so packs read by different brains are judged by the same answering brain.
  const plan = cleanPlan(lab, { roots: [], pack, packName: pk.name, brain: b.answerBrain ?? b.brain, brainFile: b.answerFile ?? b.brainFile });
  const problems = plan.problems.filter((x) => !/Add a file or a folder/.test(x));
  if (!plan.brain) problems.push('Pick a brain.');
  if (problems.length) throw new Error(problems.join(' '));
  const t = now(), id = `${pack}-abtest-${stamp14(t).replace('-', '')}`.slice(0, 90), dir = path.join(jobsDir(lab.cfg), id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'passages.jsonl'), '');
  writeJson(path.join(dir, 'job.json'), { id, kind: 'abtest', pack, packName: `${pk.name} (A/B test)`, roots: [], brain: { id: plan.brain.id, name: plan.brain.name, gguf: plan.brain.gguf }, exe: plan.exe, exes: plan.exes || [plan.exe], slots: 1, knowledgeDir: knowledgeDir(lab.cfg), createdAt: t, files: 0, go: { by: 'owner', at: localIso(t), note: 'pressed Run the A/B test on Digest into knowledge in Bob\'s Lab' } });
  writeJson(path.join(dir, 'live.json'), { state: 'new', of: pk.test.questions, done: 0, facts: 0, failed: 0, at: t });
  if (!queueDir(lab.cfg)) await (unload || freeCard)(lab);
  launch(lab, id, { spawnFn, now: t });
  return jobView(lab, id);
}
// ---- golden-set fidelity check (Dec 13 2026, handoffs #47) ----
// "Check facts against the pages" picks about 30 passages a book (damaged ones on purpose), up to 3 facts each, and
// pictures of their printed pages (Python with pypdfium2). The owner marks each fact true, false or can't tell; a book
// passes at 90%, and a pack is only used in Bob once every book passed.
const goldenFile = (cfg, pack) => path.join(knowledgeDir(cfg), `${pack}-facts`, 'golden.jsonl');
export function goldenPages(rows, { python = findPython(), spawnFn = spawn, timeout = 3600e3 } = {}) {
  if (!python) return Promise.resolve({ pages: null, why: 'Python isn\'t on this computer, so there are no page pictures: check each fact against the PDF itself.' });
  const script = pyScript('golden-pages.py');
  return new Promise((resolve) => {
    let out = '', err = '', done = false, c;
    const end = (v) => { if (done) return; done = true; clearTimeout(timer); resolve(v); };
    try { c = spawnFn(python, [script], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); } catch (e) { end({ pages: null, why: e.message }); return; }
    const timer = setTimeout(() => { try { c.kill(); } catch {} end({ pages: null, why: 'Making the page pictures took too long.' }); }, timeout);
    c.stdout?.on('data', (d) => { out += d; });
    c.stderr?.on('data', (d) => { err = (err + d).slice(-2000); });
    c.on('error', (e) => end({ pages: null, why: e.message }));
    c.on('close', (code) => { try { end({ pages: JSON.parse(out.trim()), why: code ? err.split('\n').filter(Boolean).slice(-1)[0] || '' : '' }); } catch { end({ pages: null, why: `No page pictures (${err.split('\n').filter(Boolean).slice(-1)[0] || `Python stopped, code ${code}`}). Is pypdfium2 installed?`.slice(0, 240) }); } });
    try { c.stdin?.end(JSON.stringify({ rows: rows.filter((r) => r.pdf && /\.pdf$/i.test(r.pdf)).map((r) => ({ n: r.n, pdf: r.pdf, passage: r.passage, png: r.png })) })); } catch {}
  });
}
export async function makeGolden(lab, pack, { pages = goldenPages } = {}) {
  const pk = listPacks(lab.cfg).find((x) => x.id === pack);
  if (!pk) throw new Error('No pack by that name.');
  if (jobsView(lab).some((j) => j.active && j.pack === pack)) throw new Error(`A job is already going on ${pk.name}. Wait for it, or stop it.`);
  const g = goldenSample(knowledgeDir(lab.cfg), jobsDir(lab.cfg), pack);
  const file = goldenFile(lab.cfg, pack), dir = path.join(path.dirname(file), 'golden');
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  fs.mkdirSync(dir, { recursive: true });
  const rows = readLines(file).map((r) => ({ ...r, png: path.join(dir, `${String(r.n).padStart(4, '0')}.png`) }));
  const got = await pages(rows);
  const at = new Map((got.pages || []).map((x) => [x.n, x.page]));
  for (const r of rows) { r.page = at.get(r.n) ?? null; if (!r.page || !fs.existsSync(r.png)) r.png = ''; }
  writeLinesSafe(file, rows);
  const pics = rows.filter((r) => r.png).length;
  return { ok: true, rows: rows.length, books: g.books, pictures: pics, note: `Picked ${rows.length} facts from ${g.books} book${g.books === 1 ? '' : 's'} to check against the printed pages${pics ? ` (${pics} with a picture of the page)` : ''}.${got.why ? ` ${got.why}` : ''}` };
}
// One fact to check (the first not yet marked, or number n), with its page picture, and the scores so far.
export function goldenView(lab, pack, n = 0) {
  const rows = readLines(goldenFile(lab.cfg, pack));
  if (!rows.length) return { rows: 0, score: [], row: null };
  const r = (n && rows.find((x) => x.n === Number(n))) || rows.find((x) => x.fidelity === null) || null;
  let img = '';
  if (r?.png) try { img = `data:image/png;base64,${fs.readFileSync(r.png).toString('base64')}`; } catch {}
  return { rows: rows.length, left: rows.filter((x) => x.fidelity === null).length, score: goldenScore(rows), passed: goldenPassed(rows), row: r ? { n: r.n, book: r.book, where: r.where, page: r.page, quality: r.quality, damage: r.damage || [], passage: r.passage, fact: r.fact, fidelity: r.fidelity, img } : null };
}
export function goldenMark(lab, pack, n, fidelity) {
  const v = fidelity === true || fidelity === 'true' ? true : fidelity === false || fidelity === 'false' ? false : fidelity === 'unverifiable' ? 'unverifiable' : null;
  const file = goldenFile(lab.cfg, pack), rows = readLines(file), r = rows.find((x) => x.n === Number(n));
  if (!r) throw new Error('No such fact in this check.');
  r.fidelity = v;
  writeLinesSafe(file, rows);
  return goldenView(lab, pack);
}
export function useInBob(lab, pack, on = true) {
  const pk = listPacks(lab.cfg).find((x) => x.id === pack);
  if (!pk) throw new Error('No pack by that name.');
  if (on && !pk.results?.ready) throw new Error('Only a pack that passed its A/B test can be used in Bob.');
  if (on && !pk.golden?.passed) throw new Error(pk.golden ? `Every book must pass the check against the printed pages first (${Math.round(GOLDEN_GATE * 100)}% of its checked facts true).` : 'Check its facts against the printed pages first (Check facts against the pages).');
  writeJson(path.join(knowledgeDir(lab.cfg), `${pack}-facts`, 'use-in-bob.json'), { on: !!on, at: localIso(Date.now()), results: pk.results });
  return { ok: true, inBob: !!on, note: on ? `${pk.name} is now active in Bob (two-stage pack.db lookup enabled).` : `${pk.name} is no longer active in Bob.` };
}
// Dec 10 2026 (To-Do #6): two-stage read-only pack.db lookup across all packs marked "Use in Bob".
export const activePacks = (cfg) => listPacks(cfg).filter((p) => p.inBob && p.results?.ready && p.golden?.passed); // Dec 13 2026: and its facts checked against the pages // Dec 10 2026: read again since its A/B test: out until tested again
export function lookupActivePacks(cfg, query, { limit = 3, embedFn = null } = {}) {
  return lookupActivePage(cfg, query, { limit, embedFn }).hits;
}
// Dec 26 2026 (handoffs #153, the owner: the brain must be able to see past the first results): one page of results,
// skipping the first `offset`, and whether more matched. Each pack is asked for one more than the page needs, so "more"
// is known without reading everything.
export const LOOKUP_PAGE = 3, LOOKUP_MAX_OFFSET = 60;
export function lookupActivePage(cfg, query, { offset = 0, limit = LOOKUP_PAGE, embedFn = null } = {}) {
  const skip = Math.max(0, Math.min(LOOKUP_MAX_OFFSET, Math.floor(Number(offset) || 0)));
  const hits = [];
  for (const pk of activePacks(cfg)) {
    for (const c of lookupFacts(pk.folder, query, { limit: skip + limit + 1, embedFn })) hits.push({ ...c, pack: pk.id, packName: pk.name });
  }
  hits.sort((a, b) => b.score - a.score);
  return { hits: hits.slice(skip, skip + limit), offset: skip, more: hits.length > skip + limit };
}
// Whether the chat has any pack to look things up in (the lookup is offered then, tick box or not). Read at most every
// 30 seconds, since the tool list is made every turn.
let anyMemo = { key: '', at: 0, on: false };
export function lookupReady(cfg, { now = Date.now() } = {}) {
  let key = ''; try { key = knowledgeDir(cfg); } catch { return false; } // no Bob folder (some tests): no packs
  if (anyMemo.key === key && now - anyMemo.at < 30e3) return anyMemo.on;
  let on = false; try { on = labOn(cfg) && activePacks(cfg).length > 0; } catch {}
  anyMemo = { key, at: now, on };
  return on;
}
// Forget the 30-second answer, after packs were switched on or off by code (model-lab's loop test does, between cases).
export const forgetLookupReady = () => { anyMemo = { key: null, at: 0, on: false }; };
export const knowledgeToolOn = (cfg) => chatOn(cfg) || lookupReady(cfg);
export function openPack(lab, pack) {
  if (!validPackId(pack)) throw new Error('No pack by that name.');
  const know = knowledgeDir(lab.cfg), dir = path.join(know, `${pack}-facts`);
  if (!inside(know, dir) || !fs.existsSync(dir)) throw new Error('That pack\'s folder isn\'t there.');
  const sh = globalThis.bobShell;
  if (sh?.openPath) { sh.openPath(dir); return { ok: true, folder: dir }; }
  spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'explorer.exe'), [dir], { detached: true, stdio: 'ignore' }).unref();
  return { ok: true, folder: dir };
}
// A job whose reader is gone (stopped before it started, or Bob closed, or the queue stopped it): its pack is written
// from what it read, and it says stopped.
function settle(lab, id, state, why = '') {
  const dir = path.join(jobsDir(lab.cfg), id), job = readJson(path.join(dir, 'job.json'), {}), live = readJson(path.join(dir, 'live.json'), {});
  let w = null; if (!job.kind) { try { w = writePack(knowledgeDir(lab.cfg), jobsDir(lab.cfg), job.pack); } catch {} }
  writeJson(path.join(dir, 'live.json'), { ...live, state, step: '', error: why, at: Date.now(), ...(w ? { pack: w } : {}) });
}

export function jobView(lab, id) {
  const dir = path.join(jobsDir(lab.cfg), id);
  const job = readJson(path.join(dir, 'job.json'), null);
  if (!job) return null;
  const live = readJson(path.join(dir, 'live.json'), {});
  const queue = job.queue ? queueState(job.queue.dir, job.queue.id) : null;
  const final = FINAL.includes(live.state);
  // With a queue, the queue's folders say where the run is; a moment between two folders (not found) counts as waiting.
  const running = !final && (job.queue ? queue?.where === 'running' : ['opening', 'loading', 'reading', 'building'].includes(live.state) && alive(live.pid));
  const waiting = !final && Boolean(job.queue) && (queue?.where === 'waiting' || (!queue && live.state === 'queued'));
  const active = !final && live.state !== 'new' && (running || waiting);
  const state = final ? live.state : running ? (live.state === 'queued' ? 'loading' : live.state) : waiting ? 'queued' : live.state === 'new' ? 'new' : 'stopped';
  return { id, pack: job.pack, packName: job.packName, brain: job.brain?.name || '', job, live, queue, running, waiting, active, state };
}
export function jobsView(lab) {
  let ids = []; try { ids = fs.readdirSync(jobsDir(lab.cfg)).filter((x) => JOB_RE.test(x)); } catch {}
  return ids.map((id) => jobView(lab, id)).filter(Boolean).sort((a, b) => (b.job.createdAt || 0) - (a.job.createdAt || 0));
}

// Bob's own brain leaves the card (pressing Start, or asking in chat, agreed to it).
export async function freeCard(lab) {
  const e = lab.brain?.engine;
  if (!e?.loaded) return;
  const loaded = (await e.loaded().catch(() => [])).filter((m) => m.vram > 0 || m.onCard || m.usesCard);
  if (loaded.length) await e.unloadAll().catch(() => {});
}
// Every 15 seconds while a job is going: a queued job that has just started loading gets the card (Bob's brain off,
// then "card-free"), and a job whose reader is gone gets its pack written and says stopped.
export async function tick(lab, { unload = freeCard } = {}) {
  for (const j of jobsView(lab)) {
    const dir = path.join(jobsDir(lab.cfg), j.id);
    if (j.live.state === 'loading' && j.job.waitCard && !fs.existsSync(path.join(dir, 'card-free'))) { await unload(lab); fs.writeFileSync(path.join(dir, 'card-free'), String(Date.now())); }
    if (j.state === 'stopped' && !FINAL.includes(j.live.state) && j.live.state !== 'new') settle(lab, j.id, 'stopped', j.queue?.why ? `The queue says: ${j.queue.why}` : j.queue?.where === 'rejected' ? 'Cancelled in the queue before it started (Stop was pressed while it waited).' : '');
  }
}
let timer = null;
export function watchJobs(lab) { if (timer) return; timer = setInterval(() => { tick(lab).catch(() => {}); }, 15e3); timer.unref?.(); }

export function knowledgeView(lab, { local = true } = {}) {
  const brains = lab.brains(), def = defaultBrain(brains, lab.cfg.models?.bob);
  const jobs = jobsView(lab).slice(0, 12).map((j) => ({ id: j.id, pack: j.pack, packName: j.packName, brain: j.brain, state: j.state, active: j.active, queue: j.queue, live: j.live, files: j.job.files || 0, unreadable: (j.job.unreadable || []).length, ...(j.job.formulas ? { formulas: j.job.formulas } : {}) }));
  const packs = listPacks(lab.cfg);
  return { engine: chosenEngine(lab.cfg), on: labOn(lab.cfg), brains: brains.map((b) => ({ id: b.id, name: b.name })), defaultBrain: def?.id || '', slots: SLOTS, maxSlots: MAX_SLOTS, secondsPerPassage: SECONDS_PER_PASSAGE, jobs, packs: local ? packs : packs.map(({ folder: _f, ...p }) => p), queueDir: local ? queueDir(lab.cfg) : '', formulaPython: local ? formulaPython(lab.cfg) : '', chat: chatOn(lab.cfg), folder: local ? knowledgeDir(lab.cfg) : '' };
}

export async function knowledgeRoute({ req, res, p, isLocal, lab, body, send, read, spawnFn, unload }) {
  if (!ROUTES.includes(p)) return false;
  watchJobs(lab);
  if (req.method === 'GET') { send(res, 200, knowledgeView(lab, { local: isLocal })); return true; }
  if (!isLocal) { send(res, 403, { error: 'Knowledge jobs can only be started on this replicant matrix itself.' }); return true; }
  const b = await body(req);
  try {
    if (p === '/api/lab/knowledge/check') { send(res, 200, await check(lab, b, read ? { read } : {})); return true; }
    if (p === '/api/lab/knowledge/start') { send(res, 200, { job: await start(lab, b, { ...(read ? { read } : {}), ...(spawnFn ? { spawnFn } : {}), ...(unload ? { unload } : {}), background: !read }) }); return true; }
    if (p === '/api/lab/knowledge/resume') { send(res, 200, { job: await resume(lab, String(b.id || ''), { slots: Number(b.slots) || 0, ...(spawnFn ? { spawnFn } : {}), ...(unload ? { unload } : {}) }) }); return true; }
    if (p === '/api/lab/knowledge/stop') { send(res, 200, { job: stop(lab, String(b.id || '')) }); return true; }
    if (p === '/api/lab/knowledge/clear') { send(res, 200, await clear(lab, String(b.id || ''))); return true; }
    if (p === '/api/lab/knowledge/open') { send(res, 200, openPack(lab, String(b.pack || ''))); return true; }
    if (p === '/api/lab/knowledge/maketest') { send(res, 200, packTest(lab, String(b.pack || ''), String(b.from || ''))); return true; }
    if (p === '/api/lab/knowledge/abtest') { send(res, 200, { job: await startAbTest(lab, b, { ...(spawnFn ? { spawnFn } : {}), ...(unload ? { unload } : {}) }) }); return true; }
    if (p === '/api/lab/knowledge/golden') { send(res, 200, await makeGolden(lab, String(b.pack || ''))); return true; }
    if (p === '/api/lab/knowledge/goldenview') { send(res, 200, goldenView(lab, String(b.pack || ''), Number(b.n) || 0)); return true; }
    if (p === '/api/lab/knowledge/goldenmark') { send(res, 200, goldenMark(lab, String(b.pack || ''), Number(b.n), b.fidelity)); return true; }
    if (p === '/api/lab/knowledge/usebob') { send(res, 200, useInBob(lab, String(b.pack || ''), b.on !== false)); return true; }
    if (p === '/api/lab/knowledge/chat') { send(res, 200, { chat: setChat(lab.cfg, b.on) }); return true; }
    if (p === '/api/lab/knowledge/engine') { send(res, 200, { engine: setEngine(lab.cfg, b.engine) }); return true; }
    if (p === '/api/lab/knowledge/formulas') { send(res, 200, { formulaPython: setFormulaPython(lab.cfg, b.python) }); return true; }
    if (p === '/api/lab/knowledge/queue') { send(res, 200, { queueDir: setQueueDir(lab.cfg, b.dir) }); return true; }
  } catch (e) { send(res, 400, { error: e.message }); return true; }
  return false;
}

// The chat tool: Bob queues folders through the same job (Lab on only).
const say = (j) => `${j.packName}: ${j.state}${j.live.of ? `, ${j.live.done || 0} of ${j.live.of} passages read, ${j.live.facts || 0} facts` : ''}${j.queue?.where === 'waiting' ? `, ${j.queue.ahead} job(s) ahead in the queue` : ''}${j.live.error ? `. ${j.live.error}` : ''}`;
export function knowledgeTool(labOrGet, { spawnFn = spawn } = {}) { // spawnFn: tests pass a fake
  const L = () => (typeof labOrGet === 'function' ? labOrGet() : labOrGet);
  return {
    schema: { type: 'function', function: { name: 'build_knowledge', description: 'Turn {{USER}}\'s files or folders into a knowledge pack, check/stop jobs, or look up facts in active packs (action: lookup with query).', parameters: { type: 'object', properties: { action: { type: 'string', enum: ['start', 'status', 'stop', 'lookup'] }, paths: { type: 'array', items: { type: 'string' }, description: 'Full paths.' }, pack: { type: 'string', description: 'Pack name; an existing pack gets the new facts.' }, query: { type: 'string', description: 'lookup: what to look up in active packs.' }, offset: { type: 'integer', description: 'lookup: skip this many results, to see the next ones.' } }, required: ['action'] } } },
    async run({ action, paths = [], pack = '', query = '', offset = 0 } = {}) {
      const lab = L();
      if (!lab) return 'The Lab isn\'t ready yet. Try again in a moment.';
      if (action === 'lookup') {
        if (!String(query || '').trim()) return 'lookup needs a query.';
        const pg = lookupActivePage(lab.cfg, query, { offset });
        if (!pg.hits.length) return pg.offset ? `No more matching facts (after the first ${pg.offset}).` : 'No matching facts found in active packs.';
        const body = pg.hits.map((h) => `[${h.packName}] ${h.text}`).join('\n\n');
        const next = pg.offset + pg.hits.length;
        return pg.more ? `${body}\n\n(More: call again with offset ${next}.)` : body;
      }
      if (!chatOn(lab.cfg)) return 'Building knowledge from chat is off. It\'s in the Lab: Workbench, Digest into knowledge, "Let Bob start these from chat".';
      if (action === 'status') { const js = jobsView(lab).slice(0, 5); return js.length ? js.map(say).join('\n') : 'No knowledge jobs yet.'; }
      if (action === 'stop') { const j = jobsView(lab).find((x) => x.active && (!pack || x.pack === packIdOf(pack) || x.packName === pack)); if (!j) return 'No knowledge job is going.'; return `Stopping. ${say(stop(lab, j.id))}. Resume it in the Lab (Workbench, Digest into knowledge).`; }
      if (action !== 'start') return 'action must be start, status, stop or lookup.';
      const existing = listPacks(lab.cfg).find((x) => x.name.toLowerCase() === String(pack).trim().toLowerCase() || x.id === packIdOf(pack));
      const j = await start(lab, { roots: [].concat(paths || []), pack: existing?.id || '', packName: existing ? '' : pack }, { go: 'asked Bob in chat to build knowledge from these files', spawnFn, background: !spawnFn });
      const when = j.state === 'opening' ? 'First it reads the files (Docling takes a few minutes a book), then the brain reads the passages; status says how far it is.' : `${j.queue ? 'It waits its turn in the job queue.' : 'It runs here now.'} About ${guessMinutes(j.live.of, j.job.slots)} minutes.`; // Dec 10 2026
      return `Started. ${say(j)}. ${when} Facts go in the pack "${j.packName}" (folder ${path.join(knowledgeDir(lab.cfg), `${j.pack}-facts`)}).`;
    },
    summary: ({ action, pack, query, offset }) => (action === 'lookup' ? `knowledge: look up "${String(query || '').slice(0, 80)}"${Number(offset) > 0 ? ` (from ${Math.floor(Number(offset))})` : ''}` : `knowledge: ${action}${pack ? ` ${pack}` : ''}`)
  };
}

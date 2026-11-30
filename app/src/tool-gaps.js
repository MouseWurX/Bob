// Gap fixes from the Nov 16 real-jobs read (opus-read of 50 sampled asks, plus the 800-job read). Each one is a
// switch in Settings, How Bob works, 🧰 More tools, under "Gap fixes", and each is off until an A/B shows a gain
// (more-tools.js GAP_KEYS). Nothing here reads the real computer by itself: the printer is a function passed in.
//
//   forgetMemory    "forget budget" had no tool: remember only replaced a line, forget_topic is for chat topics.
//                   Three of 50 asks failed that way, and each time Bob said the memory was gone.
//   makeFolders     no make-folder action, so a brain moved Bob's own working folder to fake one.
//   readOnlyFiles   no read-only action, so a brain sent the file to the Recycle Bin by mistake.
//   printFiles      no print action, so Bob offered to cancel print jobs with no printing tool.
//   realXlsx        save_spreadsheet made only a CSV in the ledger, never the .xlsx on the Desktop that was asked for.
//   pictureFromFile make_image took only shelf names, so a PNG in the user's folder couldn't be painted from.
//   honestNothing   "it's wiped" after a tool said nothing matched; a card promised that never showed.
//   ownHelpFiles    the user named their own help.txt or settings guide, and Bob only looked in his own Help.
import fs from 'node:fs';
import path from 'node:path';
import { factText } from './recall.js';
import { toolOn } from './more-tools.js';

export const gapOn = (cfg, key) => toolOn(cfg, key);

// ---------------------------------------------------------------- forget one memory line

const STOP = new Set(['the', 'a', 'an', 'about', 'my', 'your', 'that', 'this', 'memory', 'memories', 'entry', 'line', 'note', 'fact', 'topic', 'remembered', 'remember', 'forget', 'delete', 'remove', 'please', 'of', 'on', 'for', 'to', 'i', 'me', 'it', 'what', 'you', 'thing', 'stuff', 'called', 'named']);
const squash = (t) => String(t || '').toLowerCase().replace(/[‘’]/g, '\'').replace(/[^\p{L}\p{N}' ]+/gu, ' ').replace(/\s+/g, ' ').trim();
const wordsOf = (t) => squash(t).split(' ').filter((w) => w.length > 1 && !STOP.has(w));

// The memory lines that the words point at. Word for word first, then the phrase inside a line, then every
// meaningful word inside a line. Returns the matching raw lines (with their index in the file's lines).
export function memoryMatches(text, said) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const want = String(said || '').replace(/^\s*[-*]\s*/, '').replace(/^["'“]|["'”]$/g, '').trim();
  const items = lines.map((raw, at) => ({ raw, at, fact: factText(raw) })).filter((l) => /^\s*[-*]\s/.test(l.raw) && l.fact.length > 1);
  if (!want) return [];
  const exact = items.filter((l) => squash(l.fact) === squash(factText(want)) || l.raw.trim() === want);
  if (exact.length) return exact;
  const phrase = squash(factText(want));
  const inside = phrase.length >= 3 ? items.filter((l) => squash(l.fact).includes(phrase)) : [];
  if (inside.length) return inside;
  const ws = wordsOf(want);
  if (!ws.length) return [];
  return items.filter((l) => { const f = ` ${squash(l.fact)} `; return ws.every((w) => f.includes(` ${w} `) || f.includes(` ${w}s `) || (w.length >= 5 && f.includes(w))); });
}

// Takes one line out of the memory text. Returns { text, gone, matches } where gone is the removed line, or ''
// when nothing (or more than one line) matched.
export function forgetMemoryLine(text, said) {
  const matches = memoryMatches(text, said);
  if (matches.length !== 1) return { text, gone: '', matches };
  const lines = String(text).replace(/\r\n/g, '\n').split('\n');
  lines.splice(matches[0].at, 1);
  return { text: lines.join('\n'), gone: matches[0].raw, matches };
}

// The words a brain is given back. Nothing removed always says so, in words a reply can't read as "done".
export function forgetReply({ said, gone, matches }, who = 'the user') {
  if (gone) return `Forgot this memory line: "${factText(gone)}". It's out of my memory now (a copy is kept in forgotten-memories.md in my own folder, in case ${who} wants it back).`;
  if (matches.length > 1) return `Nothing removed yet: ${matches.length} memory lines match "${said}": ${matches.slice(0, 6).map((m) => `"${factText(m.raw)}"`).join('; ')}. Ask ${who} which one, then call remember with action forget and that line word for word.`;
  return '';
}

// The removed line is kept, with the day, so it can be put back by hand.
export function keepForgotten(cfg, line, day) {
  const file = path.join(cfg.dataDir, 'forgotten-memories.md');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${String(line).trim()} [forgotten: ${day}]\n`);
  return file;
}

// ---------------------------------------------------------------- a real .xlsx, with no outside program

const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const colName = (n) => { let s = ''; for (n += 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const NUMBER = /^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/;

// CSV text to rows (quotes and commas inside quotes kept together).
export function csvRows(csv) {
  const rows = []; let row = [], cell = '', q = false;
  const t = String(csv || '').replace(/^﻿/, '').replace(/\r\n/g, '\n');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; continue; }
    if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => String(x).trim()));
}

// The files of a one-sheet workbook. Numbers stay numbers; a cell starting with = is a formula; the rest is text.
export function xlsxEntries(rows, sheetName = 'Sheet1') {
  const sheet = rows.map((r, y) => `<row r="${y + 1}">${r.map((v, x) => {
    const ref = `${colName(x)}${y + 1}`, s = String(v ?? '').trim();
    if (s.startsWith('=') && s.length > 1) return `<c r="${ref}"><f>${xmlEsc(s.slice(1))}</f></c>`;
    if (NUMBER.test(s)) return `<c r="${ref}"><v>${s.replace(/,/g, '')}</v></c>`;
    return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v ?? '')}</t></is></c>`;
  }).join('')}</row>`).join('');
  const name = xmlEsc(String(sheetName).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Sheet1');
  const now = new Date();
  const f = (n, s) => ({ name: n, data: Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${s}`, 'utf8'), size: 0, mtime: now });
  return [
    f('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'),
    f('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
    f('xl/workbook.xml', `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    f('xl/_rels/workbook.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
    f('xl/worksheets/sheet1.xml', `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheet}</sheetData></worksheet>`)
  ];
}

// ---------------------------------------------------------------- printing

// How to send one file to the default printer on each system. The path goes in an environment key on Windows, so
// no file name is ever read as a command. Android has no printing here.
export function printCommand(file, platform = process.platform) {
  if (platform === 'win32') return { cmd: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-Command', 'Start-Process -FilePath $env:BOB_PRINT_FILE -Verb Print'], env: { BOB_PRINT_FILE: file } };
  if (platform === 'darwin' || platform === 'linux') return { cmd: 'lp', args: ['--', file], env: {} };
  return null;
}

// ---------------------------------------------------------------- honest: nothing found, cards never shown

// A tool result that says nothing was found, matched or removed. Such a step can't back "it's gone".
const NOTHING = /^(?:nothing (?:in memory |was |removed|matches|to )|there'?s no (?:topic|memory|reminder|line|file|item)|no (?:memory|line|topic|reminder|item|file|match)(?:es)? (?:like|matches|called|with)|not found|didn't find|couldn't find|nothing removed)/i;
export const saysNothing = (text) => NOTHING.test(String(text || '').trim()) || /\b(?:so )?nothing was (?:removed|deleted|forgotten|changed)\b/i.test(String(text || ''));

// "The budget memory is gone", "quantum physics is wiped", "I've forgotten that": said about memory or a topic.
const GONE = /\b(?:(?:is|are|has been|have been|was|were|now)\s+(?:now\s+|all\s+|completely\s+)?(?:gone|wiped|deleted|removed|erased|forgotten|cleared)|I(?:'ve| have)?\s+(?:now\s+|just\s+)?(?:forgotten|forgot|wiped|erased|removed|deleted|cleared))\b/i;
const ABOUT_MEMORY = /\b(?:memor(?:y|ies)|remember(?:ed)?|topic|entry|entries|line|note|forgotten|forget)\b/i;
const FORGET_TOOLS = /^(?:remember|forget_topic|notes|take_note|memory)$/;

// The sentences that say a memory is gone with no step that really removed one. actions: { name, ok, args, text }.
export function goneWithoutStep(sentences, actions = []) {
  const removed = actions.some((a) => a && a.ok !== false && FORGET_TOOLS.test(String(a.name || '')) && !saysNothing(a.text) && /\b(?:forgot|gone|removed|earlier line it corrects is gone)\b/i.test(String(a.text || '')));
  if (removed) return [];
  return sentences.filter((s) => GONE.test(s) && ABOUT_MEMORY.test(s) && !/\?\s*$/.test(s) && !/\b(?:not|n't|never|couldn't|can't|wasn't)\b/i.test(s));
}

// "A card is under the chat" / "press Set it up": only when a step this turn really put a card up.
const CARD_CLAIM = /\b(?:(?:a|the)\s+(?:setup |set-up |one-button |"set it up" )?card\s+(?:is |has been |now )*(?:under|below|in|on)\b|press(?:ing)? (?:the )?(?:"?set it up"?|"?switch it on"?|"?use it"?)(?: button)?|(?:put|added|shown|showed|placed)\s+(?:a|the)\s+(?:setup |set-up )?card)/i;
export function cardWithoutStep(sentences, actions = []) {
  const shown = actions.some((a) => a && a.ok !== false && (a.card === true || (/\bcard\b/i.test(String(a.text || '')) && !/^(?:not done|not here|there's no setting|that setting is already on)/i.test(String(a.text || '').trim()))));
  if (shown) return [];
  return sentences.filter((s) => CARD_CLAIM.test(s) && !/\b(?:if|once|when|could|would|can't|cannot|no card)\b/i.test(s));
}

// ---------------------------------------------------------------- the user's own help files

export const OWN_HELP_LINE = ' This is your own Help, not {{USER}}\'s. When {{USER}} names a help, guide, manual, readme or settings file of their own, or one sits in their folders, read that file with read_file (or find it with search_files) instead.';

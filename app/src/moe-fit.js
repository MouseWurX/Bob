// Dec 8 2026: "Fit a big brain", the plan and the plain helpers (handoffs issue 33, from Lightsmith, asked by the owner:
// run a brain made of experts that's too big for the PC, by itself). Built-ins only: the job folder gets a copy.
//
// Where the experts go (lossless, the words don't change):
//   card      the whole brain fits on the graphics card: nothing to do.
//   card+ram  it fits on the card and in RAM together: the busiest experts on the card (the copy cache), the rest in RAM.
//   drive     it doesn't fit in both: the hot experts stay on the card and in RAM, and cold ones are read straight from
//             the SSD when picked (Lamplight's drive tier, 0050, with the RAM floor, 0054, so Windows never runs short).
//             The brain file stays memory-mapped, never locked in RAM.
// Rerouting (lossy, Lamplight 0043/0053): an expert that would have to come from the drive (or over to the card) is
// replaced for that word by the best-scored expert already loaded. The words change, so in daily use it stays behind
// Turbo; the Lab job tests it on and off and shows the difference.
import fs from 'node:fs';
import path from 'node:path';

export const GiB = 1024 ** 3;
export const STREAM_ENV = { LLAMA_MOE_DRIVE: '1', LLAMA_MOE_RAM_FLOOR_MIB: '512' };
export const REROUTE_ENV = { drive: { LLAMA_MOE_STANDIN: 'drive' }, cache: { LLAMA_MOE_STANDIN: 'rank', LLAMA_MOE_STANDIN_MAX: '2' } };
// RAM kept for Windows, Bob and everything else: 15% of it, at least 4 GB.
export const keepRamBytes = (ramBytes) => Math.max(4 * GiB, 0.15 * ramBytes);

// The brain's files: a split brain's other parts (name-00001-of-00003.gguf) come too. A table file passed with --ple
// (Qwen 4's phrase table) stays on the drive by itself and isn't counted.
export function brainParts(gguf, { exists = fs.existsSync } = {}) {
  const m = String(gguf).match(/^(.*-)(\d{5})-of-(\d{5})\.gguf$/i);
  if (!m) return [gguf];
  const n = Number(m[3]);
  return Array.from({ length: n }, (_, i) => `${m[1]}${String(i + 1).padStart(5, '0')}-of-${m[3]}.gguf`).filter((f) => exists(f));
}

export function fitPlan({ bodyBytes = 0, cardBytes = 0, ramBytes = 0, experts = 0 } = {}) {
  const gb = (b) => Math.round((b / GiB) * 10) / 10;
  const roomRam = Math.max(0, ramBytes - keepRamBytes(ramBytes)), roomCard = 0.9 * cardBytes;
  const base = { bodyGB: gb(bodyBytes), cardGB: gb(cardBytes), ramGB: gb(ramBytes), roomGB: gb(roomCard + roomRam), experts };
  if (!experts) return { ...base, where: 'none', stream: false, why: 'This brain isn\'t made of experts, so there\'s nothing to stream or reroute.' };
  if (bodyBytes <= roomCard) return { ...base, where: 'card', stream: false, reroute: 'cache', why: `It fits on the card (${base.bodyGB} of ${base.cardGB} GB), so every expert is already loaded.` };
  if (bodyBytes <= roomCard + roomRam) return { ...base, where: 'card+ram', stream: false, reroute: 'cache', why: `It fits on the card and in RAM together (${base.bodyGB} GB in ${base.roomGB} GB of room), so the busiest experts sit on the card and the rest in RAM. Nothing comes from the SSD.` };
  return { ...base, where: 'drive', stream: true, reroute: 'drive', why: `It's bigger than the card and RAM together (${base.bodyGB} GB, ${base.roomGB} GB of room), so the hot experts stay loaded and the cold ones are read from the SSD when picked.` };
}
export const streamEnv = (plan) => (plan?.stream ? { ...STREAM_ENV } : {});
export const rerouteEnv = (plan) => ({ ...(REROUTE_ENV[plan?.reroute] || REROUTE_ENV.cache) });

// ---- the test: short jobs with one right answer, the same for everyone; nobody's chats go in ----
export const FIT_PROMPTS = [
  { id: 'sum', ask: 'What is 17 times 23? Answer with the number only.', check: '\\b391\\b' },
  { id: 'code', ask: 'Write a JavaScript function isPrime(n) that returns true when n is a prime number. Only the code, in one code block.', check: 'function\\s+isPrime|isPrime\\s*=' },
  { id: 'fact', ask: 'Which planet is closest to the Sun? One word.', check: 'mercury' },
  { id: 'json', ask: 'Give a JSON object with the keys "name" (the string "Bob") and "legs" (the number 2). Only the JSON.', check: '"name"\\s*:\\s*"Bob"[\\s\\S]*"legs"\\s*:\\s*2|"legs"\\s*:\\s*2[\\s\\S]*"name"\\s*:\\s*"Bob"' },
  { id: 'order', ask: 'Sort these words in alphabetical order, comma separated: pear, apple, fig, banana.', check: 'apple,\\s*banana,\\s*fig,\\s*pear' },
  { id: 'logic', ask: 'Tom is taller than Ann. Ann is taller than Sue. Who is the shortest? One word.', check: '\\bsue\\b' },
  { id: 'unit', ask: 'How many minutes are in 3.5 hours? Number only.', check: '\\b210\\b' },
  { id: 'explain', ask: 'In two sentences, explain what a hash map is.', check: 'key' }
];
export const passes = (p, text) => new RegExp(p.check, 'i').test(String(text || '').replace(/<think>[\s\S]*?<\/think>/g, ''));

// Same words as the first test? The first place two answers part.
export function sameWords(a, b) {
  const x = String(a ?? ''), y = String(b ?? '');
  if (x === y) return { same: true, at: -1, share: 1 };
  let i = 0; while (i < x.length && i < y.length && x[i] === y[i]) i++;
  return { same: false, at: i, share: Math.max(x.length, y.length) ? i / Math.max(x.length, y.length) : 1 };
}
// A loop guard instead of a cap on words (the owner: no caps on test answers): the last 600 characters are one
// 30 to 200 character piece said 4 times over.
export function looping(text) {
  const t = String(text || '').slice(-600);
  if (t.length < 240) return false;
  for (let n = 30; n <= 200; n++) { const piece = t.slice(-n); if (piece.trim().length > 8 && t.endsWith(piece.repeat(4))) return true; }
  return false;
}
const median = (a) => { const s = a.filter((v) => Number.isFinite(v)).sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };

// The engine's own totals, from its log: stand-ins (0043/0053) and the drive tier.
export function engineTotals(log) {
  const t = String(log || ''), out = {};
  const s = [...t.matchAll(/stood in \(([a-z]+), at most (\d+) a layer a word\): (\d+) stand-ins in (\d+) of (\d+) words/g)].pop();
  if (s) Object.assign(out, { way: s[1], standins: Number(s[3]), wordsWith: Number(s[4]), words: Number(s[5]), perWord: Number(s[5]) ? Number(s[3]) / Number(s[5]) : 0 });
  const d = [...t.matchAll(/drive stand-ins: (\d+) misses on the drive alone, (\d+) stood in/g)].pop();
  if (d) Object.assign(out, { driveMisses: Number(d[1]), driveStood: Number(d[2]) });
  if (/!!! LLAMA_MOE_STANDIN=\S+ NOT USED/.test(t)) out.notUsed = 'The engine didn\'t take the rerouting setting (it needs Lamplight 32 or newer).';
  if (!s) { // a stopped engine on Windows never prints its totals: add up the lines it writes every 64 words
    let n = 0, w = 0; for (const m of t.matchAll(/stand-ins, words (\d+)-(\d+): (\d+),/g)) { n += Number(m[3]); w += Number(m[2]) - Number(m[1]) + 1; }
    if (w) Object.assign(out, { standins: n, words: w, perWord: n / w });
  }
  const lora = t.match(/failed to apply lora adapter|failed to load lora|lora.*incorrect shape[^\n]*/i);
  if (lora) out.adapterError = lora[0].slice(0, 200);
  return out;
}

// One test's line in the table, from its answers.
export function armSummary(arm, rows, first = null) {
  const ok = rows.filter((r) => !r.error);
  const sw = first ? rows.map((r) => { const f = first.find((x) => x.id === r.id); return f && !f.error && !r.error ? sameWords(f.text, r.text) : null; }).filter(Boolean) : [];
  return {
    arm, answered: ok.length, of: rows.length, passed: rows.filter((r) => r.pass).length,
    write: median(ok.map((r) => r.write)), read: median(ok.map((r) => r.read)),
    sameAsFirst: first ? sw.filter((x) => x.same).length : null, compared: first ? sw.length : null,
    looped: rows.filter((r) => r.looped).length, errors: rows.filter((r) => r.error).map((r) => `${r.id}: ${r.error}`).slice(0, 4)
  };
}

// ---- the adapter slot: which heal adapter a brain loads with (kept in the Lab's own file, not Settings) ----
export const adaptersFile = (cfg) => path.join(cfg.dataDir, 'lab', 'adapters.json');
export const adaptersDir = (cfg) => path.join(cfg.dataDir, 'lab', 'adapters');
const readJ = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return d; } };
export const adapterPicks = (cfg) => { if (!cfg?.dataDir) return {}; const j = readJ(adaptersFile(cfg), {}); return j && typeof j === 'object' && !Array.isArray(j) ? j : {}; };
export const cleanScale = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 && n <= 2 ? Math.round(n * 100) / 100 : 1; };
// The adapters made for a brain (by its file name), newest first.
export function adaptersFor(cfg, gguf) {
  const dir = path.join(adaptersDir(cfg)), stem = path.basename(String(gguf || '')).replace(/(-\d{5}-of-\d{5})?\.gguf$/i, '').toLowerCase();
  let names = []; try { names = fs.readdirSync(dir).filter((n) => n.toLowerCase().startsWith(`${stem}.`) && n.endsWith('.gguf')); } catch {}
  return names.map((n) => { const f = path.join(dir, n); let st = null; try { st = fs.statSync(f); } catch {} const meta = readJ(f.replace(/\.gguf$/, '.json'), {}); return st ? { file: f, name: n, bytes: st.size, made: st.mtimeMs, ...meta } : null; }).filter(Boolean).sort((a, b) => b.made - a.made);
}
export const adapterName = (gguf, stamp) => `${path.basename(String(gguf)).replace(/(-\d{5}-of-\d{5})?\.gguf$/i, '').toLowerCase()}.heal-${stamp}.gguf`;
export function setAdapter(cfg, model, file, scale) {
  const picks = adapterPicks(cfg);
  if (!file) delete picks[model];
  else {
    if (!fs.existsSync(file)) throw new Error('That adapter file isn\'t there any more.');
    if (path.dirname(path.resolve(file)) !== path.resolve(adaptersDir(cfg))) throw new Error('Only adapters the Lab made can go in the slot.');
    picks[model] = { file, scale: cleanScale(scale) };
  }
  fs.mkdirSync(path.dirname(adaptersFile(cfg)), { recursive: true });
  fs.writeFileSync(adaptersFile(cfg), JSON.stringify(picks, null, 1));
  return picks[model] || null;
}
// The engine flags for the brain's adapter, if one is in its slot and still there.
export function adapterArgs(cfg, model, { exists = fs.existsSync, args = [] } = {}) {
  const a = adapterPicks(cfg)[model];
  if (!a?.file || !exists(a.file) || args.includes('--lora') || args.includes('--lora-scaled')) return [];
  return ['--lora-scaled', a.file, String(cleanScale(a.scale))];
}
// "Stream from the SSD" for a brain the job showed doesn't fit (lossless; kept beside its adapter pick).
export const streamOn = (cfg, model) => adapterPicks(cfg)[`stream:${model}`] === true;
export function setStream(cfg, model, on) {
  const picks = adapterPicks(cfg);
  if (on) picks[`stream:${model}`] = true; else delete picks[`stream:${model}`];
  fs.mkdirSync(path.dirname(adaptersFile(cfg)), { recursive: true });
  fs.writeFileSync(adaptersFile(cfg), JSON.stringify(picks, null, 1));
  return on === true;
}

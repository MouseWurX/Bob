// Find models already on this computer's drives and link them into Bob's models folder (Dec 14 2026, the owner: "parse
// the locations of models on the drive, in the way that Everything does, and he can make links to them in his folders").
// Bob never copies, moves or deletes the files he finds. Each one gets a link in <Bob's models folder>\found\:
//   - a hard link when it is on the same drive (no admin needed; deleting the link never touches the file),
//   - else a file symbolic link (Windows allows it with Developer Mode on, or as admin; Mac and Linux always),
//   - else no link: the file's folder is remembered in found\links.json and Bob's model scan looks there too.
// No folder junctions on purpose: a file deleted through a junction is the real file.
// How it looks: with voidtools Everything running and its es.exe command line there (Windows), one quick question to
// Everything's index. Otherwise a walk of every drive that skips Windows' own folders, program caches and the like,
// with a time limit so it can't run on for ever. Everything that touches the computer comes in as `deps` (tests use fakes).
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { driveRoots } from './read-roots.js';

export const FIND_EXT = new Set(['.gguf', '.safetensors']);
export const FIND_MIN_BYTES = 20e6;
// Folders never worth walking: the system, recycle bins, code libraries and temp folders. Names compared in lower case.
const SKIP_DIRS = new Set(['windows', '$recycle.bin', 'system volume information', '$windows.~bt', '$windows.~ws', 'recovery', 'perflogs',
  'node_modules', '.git', '__pycache__', 'site-packages', 'venv', '.venv', 'temp', 'tmp', 'proc', 'sys', 'dev', 'run', 'snap']);
const DOT_OK = new Set(['.lmstudio', '.cache', '.ollama']); // LM Studio and Hugging Face keep models in dot folders

export const foundDir = (cfg) => path.join(cfg.bobModelsDir || path.join(cfg.agentDir || '', 'models', 'bob'), 'found');
export const linksFile = (cfg) => path.join(foundDir(cfg), 'links.json');

export function readLinks(cfg) {
  try { const j = JSON.parse(fs.readFileSync(linksFile(cfg), 'utf8').replace(/^\uFEFF/, '')); return j && Array.isArray(j.links) ? j : null; } catch { return null; }
}
// Folders Bob's model scan should also walk: the homes of files that couldn't be linked.
export function foundPlaces(cfg) {
  return [...new Set((readLinks(cfg)?.links || []).filter((l) => l.how === 'place').map((l) => path.dirname(l.from)))];
}

const isModel = (name) => FIND_EXT.has(path.extname(name).toLowerCase()) && !/\.part$/i.test(name);

// Everything's es.exe: the paths of every .gguf and .safetensors over 20 MB, from its index. null when it isn't there
// or Everything isn't running (es.exe then fails with "IPC not found").
export async function askEverything({ platform = process.platform, run = execFileText, esPaths } = {}) {
  if (platform !== 'win32') return null;
  const tries = esPaths || ['es.exe', 'C:\\Program Files\\Everything\\es.exe', 'C:\\Program Files (x86)\\Everything\\es.exe'];
  for (const es of tries) {
    const out = await run(es, ['-n', '20000', 'ext:gguf;safetensors', 'size:>20mb']).catch(() => null);
    if (out != null) return out.split(/\r?\n/).map((s) => s.trim()).filter((s) => s && isModel(s));
  }
  return null;
}
function execFileText(file, args) {
  return new Promise((resolve, reject) => execFile(file, args, { timeout: 60e3, windowsHide: true, maxBuffer: 64 << 20 }, (e, out) => (e ? reject(e) : resolve(String(out)))));
}

// Walk the drives for model files. Returns [{ path, name, size }]; `budgetMs` stops it early (says so with `cut`).
export async function walkDrives({ roots = driveRoots(), skipUnder = [], budgetMs = 5 * 60e3, maxFiles = 5000, maxDepth = 14, readdir = (d) => fsp.readdir(d, { withFileTypes: true }), stat = (p) => fsp.stat(p), now = Date.now } = {}) {
  const files = []; const t0 = now(); let cut = false;
  const skip = skipUnder.map((s) => path.resolve(s).toLowerCase());
  const under = (p) => { const l = path.resolve(p).toLowerCase(); return skip.some((s) => l === s || l.startsWith(s + path.sep)); };
  const walk = async (dir, depth) => {
    if (cut || depth > maxDepth) return;
    if (now() - t0 > budgetMs || files.length >= maxFiles) { cut = true; return; }
    let entries; try { entries = await readdir(dir); } catch { return; }
    for (const e of entries) {
      const p = path.join(dir, e.name); const low = e.name.toLowerCase();
      if (e.isDirectory()) { // a link to a folder is never followed (no loops, no walking another drive twice)
        if (SKIP_DIRS.has(low) || (low.startsWith('.') && !DOT_OK.has(low)) || under(p)) continue;
        await walk(p, depth + 1); if (cut) return; continue;
      }
      if (!(e.isFile() || e.isSymbolicLink()) || !isModel(e.name)) continue;
      try { const st = await stat(p); if (st.isFile() && st.size >= FIND_MIN_BYTES) files.push({ path: p, name: e.name, size: st.size }); } catch {}
    }
  };
  for (const r of roots) { await walk(r, 0); if (cut) break; }
  return { files, cut };
}

// Make the links. `files` from askEverything/walkDrives; `into` is <models>\found. Returns what was done, one line each.
export function linkFiles(files, into, { skipUnder = [], fsx = fs } = {}) {
  const out = []; const seen = new Set();
  try { fsx.mkdirSync(into, { recursive: true }); } catch {}
  let intoDev = null; try { intoDev = fsx.statSync(into).dev; } catch {}
  const skip = skipUnder.map((s) => path.resolve(s).toLowerCase());
  for (const f of files) {
    const from = path.resolve(f.path);
    const low = from.toLowerCase();
    if (skip.some((s) => low === s || low.startsWith(s + path.sep))) continue; // already Bob's
    let st; try { st = fsx.statSync(from); } catch { continue; }
    const key = `${st.dev}:${st.ino}:${st.size}`;
    if (st.ino && seen.has(key)) continue; // the same file twice (a link to it, or Everything listing both)
    seen.add(key);
    const link = path.join(into, path.basename(from));
    let there = null; try { there = fsx.statSync(link); } catch {}
    if (there) {
      if (there.dev === st.dev && there.ino === st.ino && there.size === st.size) { out.push({ from, link, how: 'already' }); continue; }
      out.push({ from, link, how: 'name-taken' }); continue; // another file has that name: left alone, never replaced
    }
    if (intoDev != null && st.dev === intoDev) {
      try { fsx.linkSync(from, link); out.push({ from, link, how: 'hard' }); continue; } catch {}
    }
    try { fsx.symlinkSync(from, link, 'file'); out.push({ from, link, how: 'symlink' }); continue; } catch {}
    out.push({ from, link: '', how: 'place' }); // Bob's scan looks in its folder instead
  }
  return out;
}

// The whole job: look, link, write found\links.json. `deps` replaces the computer for tests.
export async function findAndLink(cfg, deps = {}) {
  const into = foundDir(cfg);
  const mine = cfg.bobModelsDir || path.dirname(into);
  const started = new Date().toISOString();
  let files = null; let via = 'everything'; let cut = false;
  const es = await (deps.askEverything || askEverything)(deps.everything || {});
  if (es && es.length) {
    files = [];
    for (const p of es) { try { const st = (deps.fsx || fs).statSync(p); if (st.isFile() && st.size >= FIND_MIN_BYTES) files.push({ path: p, name: path.basename(p), size: st.size }); } catch {} }
  } else {
    via = 'walk';
    const w = await (deps.walkDrives || walkDrives)({ skipUnder: [mine], ...(deps.walk || {}) });
    files = w.files; cut = w.cut;
  }
  const links = linkFiles(files, into, { skipUnder: [mine], fsx: deps.fsx || fs });
  const done = { at: new Date().toISOString(), started, via, cut, found: files.length, links };
  try { (deps.fsx || fs).writeFileSync(linksFile(cfg), JSON.stringify(done, null, 1)); } catch {}
  return done;
}

// One line for the chat or the Brains page.
export function findSummary(r) {
  if (!r) return 'Not looked yet.';
  const n = (how) => r.links.filter((l) => l.how === how).length;
  const linked = n('hard') + n('symlink'); const places = n('place'); const already = n('already'); const taken = n('name-taken');
  const bits = [`Found ${r.found} model file${r.found === 1 ? '' : 's'} on your drives${r.via === 'everything' ? ' (from Everything\'s index)' : ''}.`];
  if (linked) bits.push(`Linked ${linked} into Bob's models folder (nothing copied).`);
  if (already) bits.push(`${already} were linked already.`);
  if (places) bits.push(`${places} couldn't be linked on this drive, so Bob reads ${places === 1 ? 'it' : 'them'} where ${places === 1 ? 'it is' : 'they are'}.`);
  if (taken) bits.push(`${taken} share a name with another file and were left out.`);
  if (r.cut) bits.push('The look stopped at its time limit; press Find on my drives again to look further.');
  return bits.join(' ');
}

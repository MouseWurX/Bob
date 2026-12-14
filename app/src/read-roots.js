// Where Bob may read and look (Dec 6 2026). Before, only the folders listed in Settings (plus the Hands folders, 1.5.239)
// could be read or listed, so with Autonomy on he still stopped and said "I'm not allowed to look in ...". The owner: with
// Autonomy on, reading files and looking in folders happens without asking, anywhere on this computer. The hard limit
// "Keep secret files private" still holds (each tool checks isSensitive), and writing still goes by the Hands folders.
import fs from 'node:fs';
import path from 'node:path';
import { handOn, handsSettings, freeOn } from './hands-settings.js';

// The tops of this computer's drives: every drive letter there is on Windows, / elsewhere. `exists` is for tests.
export function driveRoots(platform = process.platform, exists = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } }) {
  if (platform !== 'win32') return [path.posix.sep];
  const out = [];
  for (let c = 67; c <= 90; c++) { const d = `${String.fromCharCode(c)}:\\`; if (exists(d)) out.push(d); } // C to Z (A and B are floppy letters)
  return out;
}

// The folders Bob may read from right now. `drives` is for tests (so they never read the real computer).
export function readableRoots(cfg, { drives = driveRoots } = {}) {
  const hands = handOn(cfg, 'files') || handOn(cfg, 'sort') ? handsSettings(cfg).folders || [] : [];
  const mine = [...new Set([...(cfg.readRoots || []), ...hands])];
  return freeOn(cfg) ? [...new Set([...mine, ...drives()])] : mine;
}

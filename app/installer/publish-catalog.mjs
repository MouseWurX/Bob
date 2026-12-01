#!/usr/bin/env node
// Nov 30 2026: puts Bob's brain list out for Bobs that are already installed, so a new brain reaches them without a new
// version of Bob. Run by .github/workflows/catalog-publish.yml on main; by hand (from the app folder):
//   node installer/publish-catalog.mjs --source catalog.json --out <folder holding the published catalog.json>
// It refuses (and publishes nothing) when the list would be refused by Bob himself (src/catalog-update.js checkList):
// a file not pinned to an exact Hugging Face commit with its size and sha256, a brain claiming its own folder or to be
// Bob's own, a bad date or minBob. An entry that ships with Bob in a form those rules don't cover (voices pinned by size,
// a brain with its own folder) may only go out unchanged from the list already published. A changed list must carry a
// newer `updated` date, or the Bobs out there would say "Nothing newer than what I have" and keep the old one.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkList } from '../src/catalog-update.js';

export function publishPlan(source, previous) {
  const same = previous && JSON.stringify({ u: previous.updated, m: previous.models, b: previous.bigBrains || [] }) === JSON.stringify({ u: source.updated, m: source.models, b: source.bigBrains || [] });
  if (same) return { ok: true, changed: false, why: `Already published: the list from ${source.updated}.` };
  if (previous && !(String(source.updated || '') > String(previous.updated || ''))) {
    return { ok: false, why: `The brain list changed but its "updated" date (${source.updated}) isn't newer than the published one (${previous.updated}). Put today's date in app/catalog.json.` };
  }
  // First publish: nothing to compare with, so the list is checked against itself (exceptions as they ship).
  const r = checkList(source, { shipped: previous || source });
  if (!r.ok) return { ok: false, why: r.why };
  return { ok: true, changed: true, why: `Publishing the list from ${source.updated}: ${source.models.length} brains, ${(source.bigBrains || []).length} really big ones.` };
}

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : ''; };
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const src = arg('--source'), out = arg('--out');
  if (!src || !out) { console.error('Use: node installer/publish-catalog.mjs --source catalog.json --out <folder>'); process.exit(2); }
  const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, ''));
  const source = read(src);
  const prevFile = path.join(out, 'catalog.json');
  const previous = fs.existsSync(prevFile) ? read(prevFile) : null;
  const plan = publishPlan(source, previous);
  console.log(plan.why);
  if (!plan.ok) process.exit(1);
  if (plan.changed) {
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(prevFile, JSON.stringify(source, null, 2) + '\n');
    fs.writeFileSync(path.join(out, 'README.md'), '# Bob\'s published brain list\n\nWritten only by the "Publish the brain list" workflow from `app/catalog.json` on main, after the same checks Bob makes. Installed Bobs read `catalog.json` here once a day (Settings, Going online, Auto-update the brain list). Do not edit this branch by hand.\n');
  }
}

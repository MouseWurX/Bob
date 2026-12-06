// Dec 6 (the owner: "why didn't GUPPI use those levers?"): a Lamplight engine built from its own source tree (the
// llama-server in <tree>/build/bin, set by hand in Settings, Engines) has no bob-brainengine.json beside it, so Bob read
// it as plain llama.cpp: the Conductor stood back ("needs Brain Engine 43"), the copy cache never filled the card, live
// dials were off and --fit was left out. The tree says which Lamplight it is: lamplight/VERSION (its number) and
// lamplight/BASE (the llama.cpp build it sits on). Read only, and only for an exe inside such a tree.
import fs from 'node:fs';
import path from 'node:path';

const cache = new Map();

export function sideBuild(exe, { read = (f) => fs.readFileSync(f, 'utf8') } = {}) {
  if (!exe) return null;
  if (cache.has(exe)) return cache.get(exe);
  let out = null;
  // <tree>/build/bin/llama-server(.exe), and <tree>/build/bin/Release/ for multi-config builds
  let dir = path.dirname(exe);
  for (let up = 0; up < 4 && !out; up++) {
    dir = path.dirname(dir);
    try {
      const n = Number(String(read(path.join(dir, 'lamplight', 'VERSION'))).replace(/^﻿/, '').trim());
      if (Number.isInteger(n) && n > 0) {
        let base = 0;
        try { base = Number((String(read(path.join(dir, 'lamplight', 'BASE'))).replace(/^﻿/, '').trim().split(/\s+/)[0] || '').replace(/^b/, '')) || 0; } catch {}
        out = { n, base, tree: dir };
      }
    } catch {}
  }
  cache.set(exe, out);
  return out;
}

export function forgetSideBuilds() { cache.clear(); }

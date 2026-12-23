// Card size test: before anything is rented, look up every file the pods will download, at the exact revision each
// one names, and its size (Dec 23: run 2 stopped on every card because one file name was a guess). No file is fetched:
// one HEAD request each. Run with no card, from the kit's checkout:
//   node app/model-lab/forge/pod/tier/check-downloads.mjs [plan]
// Checks: the extra brain's files (plan.extra_brain, pinned commit), every brain Bob's sets can give his bob slot
// (catalog.json, with the files it lists), the engine release (plan.engine), llama.cpp's Linux files it goes on top of,
// and Node. Prints one line each and the disk a pod needs; exit 1 if any is missing.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), app = path.resolve(here, '..', '..', '..', '..');
const plan = JSON.parse(fs.readFileSync(process.argv[2] || path.join(here, '..', '..', 'plans', 'tier-sweep.json'), 'utf8'));
const catalog = JSON.parse(fs.readFileSync(path.join(app, 'catalog.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(app, 'package.json'), 'utf8'));
const pod = fs.readFileSync(path.join(here, 'tier-sweep-pod.sh'), 'utf8');

async function head(url) { // size from the first answer (Hugging Face's x-linked-size), else after redirects
  try {
    const r = await fetch(url, { method: 'HEAD', redirect: 'manual' });
    if (r.status >= 300 && r.status < 400) {
      const linked = r.headers.get('x-linked-size');
      if (linked) return { ok: true, size: Number(linked), commit: r.headers.get('x-repo-commit') };
      const r2 = await fetch(new URL(r.headers.get('location'), url), { method: 'HEAD' });
      return { ok: r2.ok, size: Number(r2.headers.get('content-length')) || null, status: r2.status };
    }
    return { ok: r.ok, size: Number(r.headers.get('x-linked-size') || r.headers.get('content-length')) || null, status: r.status, commit: r.headers.get('x-repo-commit') };
  } catch (e) { return { ok: false, why: e.message }; }
}

const rows = [], gb = (n) => n ? `${(n / 1e9).toFixed(2)} GB` : '?';
async function check(what, url, { commit } = {}) {
  const r = await head(url);
  const bad = !r.ok ? `MISSING (${r.status || r.why})` : commit && r.commit && r.commit !== commit ? `wrong revision ${r.commit}` : '';
  rows.push({ what, url, bad, size: r.size });
  console.log(`${bad ? 'FAIL' : 'ok  '} ${what}: ${bad || gb(r.size)}`);
  return r;
}

// the extra brain, as the pod script names it (its defaults are what the pods use)
const def = (k) => (pod.match(new RegExp(`${k}=\\$\\{${k}:-([^}]*)\\}`)) || [])[1];
const xRepo = def('EXTRA_REPO'), xRev = def('EXTRA_REV'), xFiles = (def('EXTRA_FILES') || '').split(',').filter(Boolean);
let extra = 0;
if (plan.extra_brain?.on !== false && xRepo) {
  if (!/^[0-9a-f]{40}$/.test(xRev || '')) rows.push({ what: 'extra brain revision', bad: `not a pinned commit: ${xRev}` }), console.log(`FAIL extra brain revision is not a commit: ${xRev}`);
  for (const spec of xFiles) { const src = spec.split('=')[0]; const r = await check(`extra brain ${src}`, `https://huggingface.co/${xRepo}/resolve/${xRev}/${src}`, { commit: xRev }); extra += r.size || 0; }
}
// every brain Bob's sets put in the bob slot, with all its files
let biggest = 0;
for (const id of [...new Set(catalog.packs.flatMap((p) => Object.entries(p.slots || {}).filter(([, s]) => s.includes('bob')).map(([k]) => k)))]) {
  const m = catalog.models.find((x) => x.id === id); let n = 0;
  for (const f of m?.files || []) { const u = typeof f === 'string' ? f : f.url; if (u) n += (await check(`Bob's ${id} ${u.split('/').pop()}`, u)).size || 0; }
  biggest = Math.max(biggest, n);
}
// the engine and what it goes on top of
const tag = plan.engine?.tag || pkg.bob.brainEngine.tag, base = pkg.bob.bundledLlamaTag;
await check(`engine ${tag} linux-x64`, `https://github.com/${plan.engine?.repo || pkg.bob.brainEngine.repo}/releases/download/${tag}/${tag}-linux-x64.tar.gz`);
for (const a of ['ubuntu-x64', 'ubuntu-vulkan-x64', 'ubuntu-cuda-12.8-x64']) await check(`llama.cpp ${base} ${a}`, `https://github.com/ggml-org/llama.cpp/releases/download/${base}/llama-${base}-bin-${a}.tar.gz`);
const nodeV = def('NODE_V'); if (nodeV) await check(`Node ${nodeV}`, `https://nodejs.org/dist/${nodeV}/node-${nodeV}-linux-x64.tar.xz`);

const bad = rows.filter((r) => r.bad);
console.log(`\ndisk a pod needs for brains: about ${gb(extra + biggest)} (extra brain ${gb(extra)} + Bob's biggest pick ${gb(biggest)}), plus engines and Bob`);
console.log(bad.length ? `DOWNLOAD CHECK FAILED: ${bad.length} of ${rows.length}` : `DOWNLOAD CHECK OK: all ${rows.length} files are there`);
process.exit(bad.length ? 1 : 0);

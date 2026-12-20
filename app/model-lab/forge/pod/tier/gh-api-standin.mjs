// Card size test, CLOUD DRY RUN ONLY (MOCK=1 with GH_API_STANDIN=1; never on a pod, never part of Bob). The cloud
// container that dry-runs the kit can download GitHub release files but may not call api.github.com, so Bob's own
// installer can't look a release up there. Loaded with node --import, this answers only
// https://api.github.com/repos/<owner>/<repo>/releases/tags/<tag> for the files listed in GH_API_STANDIN_FILES
// (owner/repo/tag/name, comma-separated). Each file is downloaded once from github.com into GH_API_STANDIN_CACHE to get
// its real size and sha256, so Bob's own checksum check still runs on the real bytes. Every other request goes out
// unchanged.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const cache = process.env.GH_API_STANDIN_CACHE || '/tmp/gh-api-standin';
const files = String(process.env.GH_API_STANDIN_FILES || '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => { const [owner, repo, tag, ...n] = s.split('/'); return { owner, repo, tag, name: n.join('/') }; });
const real = globalThis.fetch;

async function facts(f) {
  const url = `https://github.com/${f.owner}/${f.repo}/releases/download/${f.tag}/${f.name}`;
  const p = path.join(cache, f.owner, f.repo, f.tag, f.name), j = p + '.json';
  if (fs.existsSync(j)) return JSON.parse(fs.readFileSync(j, 'utf8'));
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const r = await real(url, { redirect: 'follow' });
  if (!r.ok) throw new Error(`stand-in: ${url} answered ${r.status}`);
  const b = Buffer.from(await r.arrayBuffer());
  const out = { name: f.name, size: b.length, digest: 'sha256:' + crypto.createHash('sha256').update(b).digest('hex'), browser_download_url: url, updated_at: '2026-12-01T00:00:00Z' };
  fs.writeFileSync(j, JSON.stringify(out));
  return out;
}

globalThis.fetch = async (u, opts) => {
  const m = String(u?.url || u).match(/^https:\/\/api\.github\.com\/repos\/([^/]+)\/([^/]+)\/releases\/tags\/([^/?]+)$/);
  if (!m) return real(u, opts);
  const want = files.filter((f) => f.owner.toLowerCase() === m[1].toLowerCase() && f.repo.toLowerCase() === m[2].toLowerCase() && f.tag === m[3]);
  if (!want.length) return new Response(JSON.stringify({ message: 'Not Found (dry-run stand-in)' }), { status: 404 });
  const assets = [];
  for (const f of want) assets.push(await facts(f));
  return new Response(JSON.stringify({ tag_name: m[3], prerelease: m[2].toLowerCase() === 'lamplight', draft: false, published_at: '2026-12-01T00:00:00Z', assets }), { status: 200, headers: { 'content-type': 'application/json' } });
};

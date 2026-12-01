// Nov 26 "our own copy of llama.cpp": llama.cpp's tested release (bundledLlamaTag) is saved on our own GitHub as
// the pre-release llama.cpp-<tag>. Since Dec 1 2026 that is Lamplight's repo (its .github/workflows/llama-copy.yml and
// the workflow's own checks in lamplight/tests/bob-checks.mjs). Bob asks ggml-org first and our copy only when
// ggml-org fails; rental pods and the Android build use our copy first. No real network here.
// Run: node test/run-llama-copy-test.js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findRelease, ENGINES, engineFor, TESTED_LLAMA, LLAMA_COPY_REPO } from '../src/engines.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.join(here, '..');
const read = (f) => fs.readFileSync(path.join(app, f), 'utf8').replace(/\r\n/g, '\n');
let failures = 0;
const check = (ok, name) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); if (!ok) failures++; };

const pkg = JSON.parse(read('package.json'));
check(/^[0-9a-f]{40}$/.test(pkg.bob.bundledLlamaSha || ''), `the tested llama.cpp commit is pinned in full (${pkg.bob.bundledLlamaSha})`);
check(LLAMA_COPY_REPO === 'MouseWurX/Lamplight', 'our saved copy lives on Lamplight\'s GitHub, with the engine');

// A Windows llama.cpp entry, whatever computer runs the test.
const e = { ...engineFor(ENGINES.find((x) => x.id === 'llamacpp'), 'win', 'x64'), tag: TESTED_LLAMA };
const zip = { name: `llama-${TESTED_LLAMA}-bin-win-vulkan-x64.zip`, size: 1, digest: 'sha256:' + 'a'.repeat(64), browser_download_url: 'https://github.com/x/y/releases/download/t/z.zip' };
const fake = (upOk, oursOk) => {
  const asked = [];
  const f = async (u) => {
    asked.push(String(u));
    const ours = String(u).includes(`/repos/${LLAMA_COPY_REPO}/releases/tags/llama.cpp-`);
    const ok = ours ? oursOk : upOk;
    return { ok, status: ok ? 200 : 404, json: async () => ({ tag_name: ours ? `llama.cpp-${TESTED_LLAMA}` : TESTED_LLAMA, prerelease: ours, assets: [zip] }) };
  };
  return { asked, f };
};
const run = async (upOk, oursOk, entry = e) => { const { asked, f } = fake(upOk, oursOk); try { return { asked, r: await findRelease(entry, false, undefined, f) }; } catch (err) { return { asked, err }; } };

{
  const { asked, r } = await run(true, true);
  check(asked.length === 1 && asked[0].includes('/repos/ggml-org/llama.cpp/releases/tags/') && !r.rel.savedCopy, 'ggml-org answers: Bob never asks our copy');
}
{
  const { asked, r } = await run(false, true);
  check(asked.length === 2 && asked[1].endsWith(`/repos/${LLAMA_COPY_REPO}/releases/tags/llama.cpp-${TESTED_LLAMA}`), 'ggml-org fails: Bob asks our saved copy next');
  check(r?.rel.tag_name === TESTED_LLAMA && r.rel.savedCopy === true && r.asset.name === zip.name && r.asset.digest === zip.digest, 'and takes the same file, with its checksum, still named as the tested build');
}
{
  const { asked, err } = await run(false, false);
  check(asked.length === 2 && /GitHub didn't answer for llama\.cpp \(404\)/.test(err?.message || ''), 'both fail: the error is ggml-org\'s, as before');
}
{
  const { asked, err } = await run(false, true, { ...e, tag: 'b9999' });
  check(asked.length === 1 && err, 'another tag (not the tested one) has no saved copy to ask');
}
{
  const sd = { ...engineFor(ENGINES.find((x) => x.id === 'sdcpp'), 'win', 'x64'), tag: 'master-1' };
  const { asked } = await run(false, true, sd);
  check(asked.length === 1, 'other engines never ask our copy');
}

// The workflow that saves the copy, and the engine build's own fetch, moved to Lamplight (lamplight/tests/bob-checks.mjs).
for (const f of ['model-lab/forge/pod/llama-tools.sh']) {
  const t = read(f);
  check(t.indexOf('MouseWurX/Lamplight/releases/download/llama.cpp-') > 0 && t.indexOf('MouseWurX/Lamplight/releases/download/llama.cpp-') < t.indexOf('github.com/ggml-org/llama.cpp', t.indexOf('MouseWurX/Lamplight/releases/download/llama.cpp-')), `${path.basename(f)} tries our copy first`);
}
for (const f of ['android/tools/fetch-llama.sh', 'android/tools/fetch-llama.ps1']) check(/MouseWurX\/Lamplight\/releases\/download\/llama\.cpp-b\d+\/llama\.cpp-b\d+\.bundle/.test(read(f)) && !/MouseWurX\/Bob\/releases\/download\/llama\.cpp-/.test(read(f)), `${path.basename(f)} falls back to our copy on Lamplight`);
check(!fs.existsSync(path.join(app, 'engine')) && !fs.existsSync(path.join(app, 'docs', 'llama-cpp-map.md')), 'the engine and its llama.cpp code map live in Lamplight now, not in Bob');

console.log(failures ? `\n${failures} check(s) failed` : '\nAll llama.cpp copy checks passed.');
process.exit(failures ? 1 : 0);

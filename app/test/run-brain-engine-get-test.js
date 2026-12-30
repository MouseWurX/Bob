// 1.5.157 Get Brain Engine (Settings, Engines). 1.5.169: listed for everyone and the default engine for brains. The official llama.cpp build of the tested
// tag goes in its own brain-engine folder with Brain Engine's own files on top, both checked against GitHub's sha256;
// Bob's everyday llama.cpp folder is never touched. Fake GitHub, real archives.
// Run: node test/run-brain-engine-get-test.js
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { installEngine, engineStatus, TESTED_LLAMA, ENGINES, engineFor, pickAsset, engineRepo } from '../src/engines.js';
import { OS } from '../src/platform.js';
import { pickLlamaExe, repickLlamaExe } from '../src/config.js';
import { enginesFor } from '../public/equip.js';

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); if (!ok) failures++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-be-'));
const cfg = { agentDir: path.join(tmp, 'Agent'), computerLab: true };
fs.mkdirSync(cfg.agentDir, { recursive: true });

const st = engineStatus({ agentDir: cfg.agentDir }).find((e) => e.id === 'brainengine');
check(st && st.name === 'Brain Engine' && /own engine for brains/.test(st.what) && /not an official llama\.cpp build/.test(st.what) && !st.pinned, 'it is listed with the Lab off too, as the default engine, not official llama.cpp, with a Check for updates (rebuilds keep the name)');
{ const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const be = ENGINES.find((e) => e.id === 'brainengine');
  check(be.tag === pkg.bob.brainEngine.tag && be.linux.tag === pkg.bob.brainEngine.tag, 'Bob downloads the Brain Engine release his pin names (its own version, not one made from the llama.cpp tag)'); }
check(/^(?:brain-engine-(?:v\d+|\d+b\d+)|lamplight-\d+b\d+)$/.test(ENGINES.find((e) => e.id === 'brainengine').tag) && ENGINES.find((e) => e.id === 'brainengine').base === 'llamacpp' && ENGINES.find((e) => e.id === 'llamacpp').tested === TESTED_LLAMA, 'it is pinned to its own numbered pre-release, on top of the tested llama.cpp build');

// Nov 28: Lamplight's own repo. Bob's own GitHub until the pin names Lamplight's; nothing else is ever accepted.
check(engineRepo(undefined) === 'MouseWurX/Bob' && engineRepo({ tag: 'brain-engine-46b12359' }) === 'MouseWurX/Bob', 'no repo in the pin: Bob\'s own GitHub, as before');
check(engineRepo({ repo: 'MouseWurX/Lamplight' }) === 'MouseWurX/Lamplight', 'the pin can name Lamplight\'s own repo');
check(engineRepo({ repo: 'someone/else' }) === 'MouseWurX/Bob', 'any other repo in the pin is refused');
{ const be = ENGINES.find((e) => e.id === 'brainengine'), a = (name) => ({ name, size: 1, browser_download_url: 'https://github.com/x' });
  check(pickAsset([a('lamplight-47b12359-win-x64.zip')], be, false)?.name === 'lamplight-47b12359-win-x64.zip', 'a Lamplight-named Windows file is picked');
  check(!pickAsset([a('lamplight-47b12359-win-x64-vulkan.zip')], be, false), 'the Vulkan side file is never picked as the main one'); }

// 1.5.169: which llama-server Bob runs brains on (fake folders, no real computer).
{
  const A = path.join('X', 'Agent'), win = (p) => p;
  const here = (...files) => (p) => files.includes(p);
  const be = path.join(A, 'brain-engine', 'llama-server.exe'), lc = path.join(A, 'llama.cpp', 'llama-server.exe'), mine = path.join('D', 'tools', 'llama-server.exe');
  check(pickLlamaExe(lc, A, { platform: 'win32', exists: here(be, lc) }) === be, 'Brain Engine here: brains run on it, even when config names Bob\'s own llama.cpp folder');
  check(pickLlamaExe(undefined, A, { platform: 'win32', exists: here(be, lc) }) === be, 'nothing set by hand: Brain Engine');
  check(pickLlamaExe(lc, A, { brainEngine: false, platform: 'win32', exists: here(be, lc) }) === lc, 'switched off in Settings: plain llama.cpp');
  check(pickLlamaExe(be, A, { brainEngine: false, platform: 'win32', exists: here(be, lc) }) === lc, 'switched off while config still names Brain Engine: plain llama.cpp');
  check(pickLlamaExe(mine, A, { platform: 'win32', exists: here(be, lc, mine) }) === mine, 'a llama-server set by hand somewhere else always wins');
  check(pickLlamaExe(undefined, A, { platform: 'win32', exists: here(lc) }) === lc, 'no Brain Engine (a Mac, an ARM board, not downloaded): llama.cpp as before');
  check(win(pickLlamaExe(undefined, A, { platform: 'linux', exists: here(path.join(A, 'brain-engine', 'llama-server')) })) === path.join(A, 'brain-engine', 'llama-server'), 'Linux: the program has no .exe');
  // Dec 23 2026: Brain Engine fetched while Bob runs (a no-card PC): he picks it again, no restart
  { const cfg = { agentDir: A, llamacpp: { exe: lc } };
    check(repickLlamaExe(cfg, { platform: 'win32', exists: here(be) }) === be && cfg.llamacpp.exe === be, 'Brain Engine fetched after Bob started: he runs it next, not the empty llama.cpp folder');
    const hand = { agentDir: A, llamacpp: { exe: mine } };
    check(repickLlamaExe(hand, { platform: 'win32', exists: here(be, mine) }) === mine, '...a llama-server set by hand still wins'); }
  const gguf = { files: [{ role: 'gguf' }] };
  const beE = { id: 'brainengine', available: true, installed: false }, lcE = { id: 'llamacpp', available: true, installed: false };
  check(enginesFor([gguf], [lcE, beE]).join() === 'engine:brainengine', 'Get Bob ready gets Brain Engine for brains');
  check(enginesFor([gguf], [{ ...lcE, installed: true }, beE]).join() === 'engine:brainengine', '...even beside the llama.cpp that came with Bob');
  check(enginesFor([gguf], [lcE, { ...beE, installed: true }]).length === 0, 'Brain Engine here: nothing more to get');
  check(enginesFor([gguf], [lcE, { ...beE, available: false }]).join() === 'engine:llamacpp', 'no Brain Engine build for this computer: llama.cpp');
  check(enginesFor([gguf], [lcE]).join() === 'engine:llamacpp', 'an engine list without Brain Engine: llama.cpp');
}

const e = engineFor(ENGINES.find((x) => x.id === 'brainengine'));
if (e.unavailable) {
  check(/no .*build yet/.test(e.unavailable), `on this replicant matrix it says why there's no build (${OS})`);
} else {
  // Two real archives: the "official" build and Brain Engine's own files (same names, different contents).
  const exe = OS === 'win' ? 'llama-server.exe' : 'llama-server';
  const lib = OS === 'win' ? 'llama.dll' : 'libllama.so';
  const mk = (name, files) => {
    const d = path.join(tmp, 'src-' + name); fs.mkdirSync(d, { recursive: true });
    for (const [f, t] of Object.entries(files)) fs.writeFileSync(path.join(d, f), t);
    const out = path.join(tmp, name);
    if (name.endsWith('.zip')) execFileSync('tar', ['-a', '-cf', out, '-C', d, '.']); else execFileSync('tar', ['-czf', out, '-C', d, '.']);
    const buf = fs.readFileSync(out);
    return { name, size: buf.length, browser_download_url: `https://github.com/x/${name}`, digest: 'sha256:' + crypto.createHash('sha256').update(buf).digest('hex'), buf };
  };
  // Dec 29 (handoffs #198 follow-up): Lamplight's download is a whole engine and goes in by itself; llama.cpp's tested
  // release only gives the CUDA runtime on an NVIDIA card, and nothing else of it is kept.
  const win = OS === 'win';
  const cudaPart = win ? 'ggml-cuda.dll' : 'libggml-cuda.so', vkPart = win ? 'ggml-vulkan.dll' : 'libggml-vulkan.so', basePart = win ? 'ggml-base.dll' : 'libggml-base.so';
  const rt = win ? ['cudart64_99.dll', 'cublas64_99.dll', 'cublasLt64_99.dll'] : ['libcudart.so.99', 'libcublas.so.99', 'libcublasLt.so.99'];
  const baseName = win ? `llama-${TESTED_LLAMA}-bin-win-cuda-99.1-x64.zip` : `llama-${TESTED_LLAMA}-bin-ubuntu-cuda-99.1-x64.tar.gz`;
  const rtName = `${ENGINES.find((e) => e.id === 'brainengine').tag}-cudart-${win ? 'win' : 'linux'}-cuda-99.1-x64.${win ? 'zip' : 'tar.gz'}`; // Lamplight 61+: its own release
  // the pinned release, from the repo the pin names (Lamplight's own GitHub from Lamplight 47)
  const pinned = ENGINES.find((e) => e.id === 'brainengine');
  const ownTag = pinned.tag;
  const ownName = win ? `${ownTag}-win-x64.zip` : `${ownTag}-linux-x64.tar.gz`;
  const official = { [exe]: 'official server', [lib]: 'official llama', [basePart]: 'official ggml', 'libmtmd-leftover': 'official only', ...Object.fromEntries(rt.map((n) => [n, 'cuda runtime'])) };
  const base = mk(baseName, official);
  const rtZip = mk(rtName, { ...Object.fromEntries(rt.map((n) => [n, 'cuda runtime'])), 'LICENSE-nvidia-cuda.txt': 'NVIDIA terms', 'README-other.txt': 'x' });
  const own = mk(ownName, { [exe]: 'brain engine server', [lib]: 'brain engine llama', [basePart]: 'lamplight ggml', [cudaPart]: rt.map((n) => n + '\0').join(''), [vkPart]: 'lamplight vulkan', 'lamplight-vulkan.json': '{}', 'LICENSE-llama.cpp': 'MIT' });
  let corrupt = false, llamaAsked = false;
  const asked = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u) => {
    u = String(u);
    if (u.includes('/repos/ggml-org/llama.cpp/releases/tags/')) { llamaAsked = true; return { ok: true, json: async () => ({ tag_name: TESTED_LLAMA, assets: [base] }) }; } // llama.cpp's release: never asked for now
    if (u.includes(`/repos/${pinned.repo}/releases/tags/${ownTag}`)) return { ok: true, json: async () => ({ tag_name: ownTag, prerelease: true, assets: [own, rtZip] }) };
    const a = [base, rtZip, own].find((x) => x.browser_download_url === u);
    if (!a) return { ok: false, status: 404 };
    asked.push(a.name);
    const body = corrupt && a === own ? Buffer.from('nope') : a.buf;
    return { ok: true, url: u, body: (async function* () { yield body; })() };
  };
  const everyday = path.join(cfg.agentDir, 'llama.cpp'); fs.mkdirSync(everyday); fs.writeFileSync(path.join(everyday, exe), 'everyday');
  const dir = path.join(cfg.agentDir, 'brain-engine');
  const read = (f) => { try { return fs.readFileSync(path.join(dir, f), 'utf8'); } catch { return ''; } };
  // no NVIDIA card: Lamplight's download alone
  let r = await installEngine(cfg, 'brainengine', { nvidia: false, pub: {}, tick: () => {} }).catch((err) => ({ error: err.message }));
  check(!r.error && r.version === ownTag, `it installs (${r.error || r.version})`);
  check(JSON.stringify(asked) === JSON.stringify([ownName]), 'no NVIDIA card: only Lamplight\'s own download is fetched', asked.join());
  check(read(exe) === 'brain engine server' && read(lib) === 'brain engine llama' && read(basePart) === 'lamplight ggml', 'Lamplight\'s own server, llama and ggml files');
  check(!read('libmtmd-leftover') && !read(cudaPart) && read(vkPart) === 'lamplight vulkan', 'nothing of the official build is in its folder; its CUDA part (no runtime here) stays out, its Vulkan part stays');
  check(Boolean(read('LICENSE-llama.cpp')), 'the llama.cpp licence comes with it');
  check(fs.readFileSync(path.join(everyday, exe), 'utf8') === 'everyday', 'Bob\'s everyday llama.cpp folder is not touched');
  check(engineStatus(cfg).find((x) => x.id === 'brainengine').installed, 'Engines shows it as installed');
  // an NVIDIA card: its CUDA part, and only the CUDA runtime files from llama.cpp's tested release
  asked.length = 0;
  r = await installEngine(cfg, 'brainengine', { nvidia: true, pub: {}, tick: () => {} }).catch((err) => ({ error: err.message }));
  check(!r.error && JSON.stringify(asked) === JSON.stringify([ownName, rtName]) && !llamaAsked, `NVIDIA: Lamplight, then the CUDA runtime from Lamplight's own release (llama.cpp's isn't asked) for the version its CUDA part names (${r.error || asked.join()})`);
  check(read(exe) === 'brain engine server' && read(lib) === 'brain engine llama' && read(basePart) === 'lamplight ggml' && Boolean(read(cudaPart)) && !read(vkPart) && rt.every((n) => read(n) === 'cuda runtime') && read('LICENSE-nvidia-cuda.txt') === 'NVIDIA terms' && !read('README-other.txt') && !read('libmtmd-leftover'), 'NVIDIA: Lamplight\'s files and CUDA part, the runtime beside it, no Vulkan part (the card would show twice), nothing else of llama.cpp\'s');
  corrupt = true;
  const bad = await installEngine(cfg, 'brainengine', { nvidia: false, pub: {}, tick: () => {} }).then(() => '', (err) => err.message);
  check(/damaged/.test(bad) && read(exe) === 'brain engine server' && !fs.existsSync(dir + '.new'), 'a damaged download is refused and the working copy stays');
  globalThis.fetch = realFetch;
}
fs.rmSync(tmp, { recursive: true, force: true });
// 1.5.185: the graphics runtime file is never taken for the engine itself, whichever comes first in GitHub's list
{
  const W = engineFor(ENGINES.find((x) => x.id === 'llamacpp'), 'win', 'x64');
  const names = ['cudart-llama-bin-win-cuda-12.4-x64.zip', 'llama-b12032-bin-win-cuda-12.4-x64.zip', 'llama-b12032-bin-win-vulkan-x64.zip', 'llama-b12032-bin-win-cpu-x64.zip'];
  const list = names.map((name) => ({ name }));
  check(pickAsset(list, W, true)?.name === 'llama-b12032-bin-win-cuda-12.4-x64.zip' && pickAsset([...list].reverse(), W, true)?.name === 'llama-b12032-bin-win-cuda-12.4-x64.zip', 'on an NVIDIA card the engine file is picked, never the cudart runtime, in either order');
  check(W.runtime('llama-b12032-bin-win-cuda-12.4-x64.zip').test('cudart-llama-bin-win-cuda-12.4-x64.zip'), 'the runtime is still found beside it');
  check(pickAsset([{ name: 'cudart-llama-bin-win-cuda-12.4-x64.zip' }], W, true) === null, 'a release with only the runtime gives no engine at all');
  const src = fs.readFileSync(new URL('../src/engines.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  check(src.indexOf('holdIncomplete(cfg, e, stage') > 0 && /async function installOverlay[\s\S]*?if \(!fs\.existsSync\(path\.join\(stage, e\.exe\)\)\) throw[\s\S]*?swapIn\(folder, stage\)/.test(src), 'Brain Engine is never swapped in without its own server');
}

console.log(failures ? `\n${failures} failed` : '\nAll passed');
process.exit(failures ? 1 : 0);

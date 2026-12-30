// 1.5.185 An engine update is only put in when it has all its files (the owner's rule: "if update has all files it can
// be applied, else do not apply and offer to download missing files"). On an NVIDIA card a Brain Engine update had come
// with the CUDA runtime and no llama.cpp files, so no brain loaded. Fake asset lists, folders and downloads only.
// Run: node test/run-engine-libs-test.js
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cudaRuntimeNeedsWin, runtimeAssetFor, pickAsset, missingParts, partsText, incompleteUpdate, incompleteDir, fetchMissing, engineStatus, removeEngine, ENGINES, engineFor } from '../src/engines.js';
import { publicText } from './source-text.js';

let failures = 0, passed = 0;
const check = (ok, name) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); if (ok) passed++; else failures++; };
const llamaW = engineFor(ENGINES.find((e) => e.id === 'llamacpp'), 'win', 'x64');
const raw = (id) => ENGINES.find((e) => e.id === id);

// The Windows files of llama.cpp b12032, as GitHub lists them (alphabetical: the runtime zip comes first).
const names = ['cudart-llama-bin-win-cuda-12.4-x64.zip', 'cudart-llama-bin-win-cuda-13.1-x64.zip', 'llama-b12032-bin-win-cpu-arm64.zip', 'llama-b12032-bin-win-cpu-x64.zip',
  'llama-b12032-bin-win-cuda-12.4-x64.zip', 'llama-b12032-bin-win-cuda-13.1-x64.zip', 'llama-b12032-bin-win-hip-radeon-x64.zip', 'llama-b12032-bin-win-sycl-x64.zip', 'llama-b12032-bin-win-vulkan-x64.zip'];
const assets = names.map((name, id) => ({ id, name }));
for (const [label, list] of [['GitHub\'s order', assets], ['reversed', [...assets].reverse()]]) {
  check(pickAsset(list, llamaW, true)?.name === 'llama-b12032-bin-win-cuda-13.1-x64.zip', `NVIDIA card, ${label}: the llama.cpp build, never the CUDA runtime zip`);
  check(pickAsset(list, llamaW, false)?.name === 'llama-b12032-bin-win-vulkan-x64.zip', `other cards, ${label}: the Vulkan build`);
}

// What "all its files" means.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-libs-'));
const folder = (files, d = fs.mkdtempSync(path.join(tmp, 'e-'))) => { fs.mkdirSync(d, { recursive: true }); for (const f of files) fs.writeFileSync(path.join(d, f), 'x'); return d; };
const be = { ...raw('brainengine'), exe: 'llama-server.exe' };
const npcGot = ['llama-server.exe', 'llama.dll', 'cudart64_13.dll', 'cublas64_13.dll', 'cublasLt64_13.dll', 'bob-brainengine.json']; // what the PC got
check(JSON.stringify(missingParts(folder(npcGot), be, 'win')) === '["llama"]', 'Windows: the PC\'s broken update is missing the llama.cpp library files (ggml)');
const whole = ['llama-server.exe', 'llama.dll', 'ggml.dll', 'ggml-base.dll', 'ggml-cpu.dll', 'ggml-cuda.dll', 'cudart64_13.dll', 'cublas64_13.dll'];
check(missingParts(folder(whole), be, 'win').length === 0, 'Windows: a whole CUDA build is complete');
check(JSON.stringify(missingParts(folder(whole.filter((f) => !f.startsWith('cudart'))), be, 'win')) === '["runtime"]', 'Windows: a CUDA build without the CUDA runtime is missing it');
check(missingParts(folder(['llama-server.exe', 'ggml.dll', 'ggml-base.dll', 'ggml-vulkan.dll']), be, 'win').length === 0, 'Windows: a Vulkan build needs no CUDA runtime');
check(JSON.stringify(missingParts(folder(['ggml.dll']), be, 'win')) === '["exe"]', 'no llama-server: missing the engine program');
const lin = { ...raw('llamacpp'), exe: 'llama-server' };
check(missingParts(folder(['llama-server', 'libggml-base.so', 'libllama.so']), lin, 'linux').length === 0 && missingParts(folder(['llama-server']), lin, 'linux').includes('llama'), 'Linux: libggml*.so needed');
// Dec 20 (card size test): a Linux CUDA part names the runtime it needs (Lamplight 51/52: .so.13). Each counts as there
// when it's in the folder or the system has it; the system list is passed in, never read from this computer.
{
  const needs13 = 'ELF\0libcudart.so.13\0libcublas.so.13\0libcublasLt.so.13\0libggml-base.so\0';
  const lf = (files, cuda = needs13) => { const d = folder(files); fs.writeFileSync(path.join(d, 'libggml-cuda.so'), cuda); return d; };
  const base = ['llama-server', 'libggml-base.so', 'libllama.so'];
  const none = { systemLibs: () => '' };
  check(JSON.stringify(missingParts(lf(base), lin, 'linux', none)) === '["runtime"]', 'Linux CUDA: no runtime in the folder or on the system is missing it');
  check(missingParts(lf([...base, 'libcudart.so.13', 'libcublas.so.13', 'libcublasLt.so.13']), lin, 'linux', none).length === 0, 'Linux CUDA: the runtime files it names, in the folder, count');
  check(JSON.stringify(missingParts(lf([...base, 'libcudart.so.12', 'libcublas.so.12', 'libcublasLt.so.12']), lin, 'linux', none)) === '["runtime"]', 'Linux CUDA: a runtime of the wrong version does not count');
  check(JSON.stringify(missingParts(lf([...base, 'libcudart.so.13']), lin, 'linux', none)) === '["runtime"]', 'Linux CUDA: cudart alone is not enough when it also needs cublas');
  const sys = { systemLibs: () => '\tlibcublas.so.13 (libc6,x86-64) => /usr/local/cuda/lib64/libcublas.so.13\n\tlibcublasLt.so.13 (libc6,x86-64) => /x\n' };
  check(missingParts(lf([...base, 'libcudart.so.13']), lin, 'linux', sys).length === 0, 'Linux CUDA: the parts the system already has (a CUDA install) count');
  let asked = 0; missingParts(lf([...base, 'libcudart.so.13', 'libcublas.so.13', 'libcublasLt.so.13']), lin, 'linux', { systemLibs: () => { asked++; return ''; } });
  check(asked === 0, 'Linux CUDA: the system is not asked when the folder has everything');
  check(JSON.stringify(missingParts(lf(base, 'old'), lin, 'linux', none)) === '["runtime"]' && missingParts(lf([...base, 'libcudart.so'], 'old'), lin, 'linux', none).length === 0, 'Linux CUDA: a part that names no runtime falls back to any libcudart in the folder');
}
check(missingParts(folder(['llama-server', 'libggml.dylib']), lin, 'mac').length === 0 && missingParts(folder(['llama-server']), lin, 'mac').includes('llama'), 'Mac: libggml*.dylib needed');
check(missingParts(folder(['sd-cli.exe']), raw('sdcpp'), 'win').length === 0, 'other engines aren\'t held to it');
check(/llama\.cpp library files \(ggml\) and the CUDA runtime files/.test(partsText(['llama', 'runtime'])), 'what\'s missing, in plain words');

// Dec 29: which CUDA runtime Lamplight's CUDA part needs, and the llama.cpp file that carries it (Windows and Linux)
{ const buf = Buffer.from('MZ..KERNEL32.dll\0cudart64_13.dll\0cublas64_13.dll\0cublasLt64_13.dll\0ggml-base.dll\0');
  check(JSON.stringify(cudaRuntimeNeedsWin('x', () => buf)) === JSON.stringify(['cublas64_13.dll', 'cublaslt64_13.dll', 'cudart64_13.dll']), 'Windows: the runtime names are read from the CUDA part itself');
  const as = ['lamplight-61b1-cudart-win-cuda-12.4-x64.zip', 'lamplight-61b1-cudart-win-cuda-13.1-x64.zip', 'lamplight-61b1-cudart-win-cuda-13.5-x64.zip', 'lamplight-61b1-cudart-win-cuda-13.5-x64.zip.sha256', 'lamplight-61b1-win-x64.zip', 'cudart-llama-bin-win-cuda-13.9-x64.zip', 'lamplight-61b1-cudart-linux-cuda-12.8-x64.tar.gz', 'lamplight-61b1-cudart-linux-cuda-13.1-x64.tar.gz', 'llama-b1-bin-ubuntu-cuda-12.9-x64.tar.gz'].map((name) => ({ name }));
  check(runtimeAssetFor(as, '13', 'win')?.name === 'lamplight-61b1-cudart-win-cuda-13.5-x64.zip' && runtimeAssetFor(as, '12', 'win')?.name === 'lamplight-61b1-cudart-win-cuda-12.4-x64.zip' && runtimeAssetFor(as, '11', 'win') === null, 'Windows: Lamplight\'s own cudart zip of the same CUDA major, newest minor (never llama.cpp\'s, never the .sha256); none for a major the release lacks');
  check(runtimeAssetFor(as, '12', 'linux')?.name === 'lamplight-61b1-cudart-linux-cuda-12.8-x64.tar.gz' && runtimeAssetFor(as, '', 'linux')?.name === 'lamplight-61b1-cudart-linux-cuda-13.1-x64.tar.gz', 'Linux: Lamplight\'s own cudart file of that major (not llama.cpp\'s Ubuntu build), else the newest'); }

// An update kept aside; the engine shows it; Download the missing files fetches only those and swaps it in.
{
  const A = path.join(tmp, 'Agent');
  const e = engineFor(raw('brainengine'));
  if (!e.unavailable) {
    const exe = e.exe, lib = process.platform === 'win32' ? ['ggml.dll', 'ggml-base.dll'] : ['libggml-base.so', 'libggml.so'];
    const cfg = { agentDir: A };
    const live = folder([exe, ...lib], path.join(A, e.dir)); fs.writeFileSync(path.join(live, `bob-${e.id}.json`), JSON.stringify({ version: 'brain-engine-old' }));
    const win = process.platform === 'win32';
    const cudaPart = win ? 'ggml-cuda.dll' : 'libggml-cuda.so', rtNames = win ? ['cudart64_12.dll', 'cublas64_12.dll', 'cublasLt64_12.dll'] : ['libcudart.so.12', 'libcublas.so.12', 'libcublasLt.so.12'];
    const held = folder([exe, ...lib, 'brain-engine-own.txt'], incompleteDir(cfg, e));
    fs.writeFileSync(path.join(held, cudaPart), rtNames.map((n) => n + '\0').join('')); // names its runtime, like the real one
    fs.writeFileSync(path.join(held, 'bob-incomplete.json'), JSON.stringify({ id: e.id, missing: ['runtime'], mark: { version: 'brain-engine-new', print: 'p' } }));
    check(incompleteUpdate(cfg, e)?.missing[0] === 'runtime', 'the kept-aside update says what it lacks');
    { const f = path.join(incompleteDir(cfg, e), 'bob-incomplete.json'); const keep = fs.readFileSync(f, 'utf8'); fs.writeFileSync(f, '\uFEFF' + keep); check(incompleteUpdate(cfg, e)?.missing[0] === 'runtime', 'a note that starts with a BOM (saved by a Windows editor) is still read'); fs.writeFileSync(f, keep); }
    const st = engineStatus(cfg).find((x) => x.id === e.id);
    check(st.incomplete?.what === 'the CUDA runtime files' && st.incomplete.version === 'brain-engine-new' && st.version === 'brain-engine-old', 'Settings, Engines shows the old one still in use and what the update is missing');
    const fetched = [];
    const rtAsset = win ? 'lamplight-61b1-cudart-win-cuda-12.4-x64.zip' : 'lamplight-61b1-cudart-linux-cuda-12.4-x64.tar.gz';
    const find = async () => ({ rel: { tag_name: 'b1', assets: [{ name: 'lamplight-61b1-cudart-win-cuda-13.1-x64.zip' }, { name: 'lamplight-61b1-cudart-linux-cuda-13.1-x64.tar.gz' }, { name: 'cudart-llama-bin-win-cuda-12.9-x64.zip' }, { name: rtAsset, size: 5 }] }, asset: { name: 'llama-b1-bin.zip', size: 5 } });
    const get = async (a, dir) => { fetched.push(a.name); const sub = path.join(dir, 'build', 'bin'); fs.mkdirSync(sub, { recursive: true }); for (const f of [exe, ...lib, 'llama-cli', ...rtNames]) fs.writeFileSync(path.join(sub, f), f === exe ? 'BASE' : 'official'); };
    const r = await fetchMissing(cfg, e.id, { nvidia: true, pub: {}, tick: () => {}, find, get, systemLibs: () => '' });
    check(JSON.stringify(fetched) === JSON.stringify([rtAsset]), 'only the CUDA runtime is downloaded, for the CUDA version Lamplight\'s CUDA part names (12, not the newer 13)', fetched.join());
    const ver = JSON.parse(fs.readFileSync(path.join(A, e.dir, `bob-${e.id}.json`), 'utf8')).version;
    const has = (f) => fs.existsSync(path.join(A, e.dir, f)), txt = (f) => fs.readFileSync(path.join(A, e.dir, f), 'utf8');
    check(r.version === 'brain-engine-new' && ver === 'brain-engine-new' && rtNames.every(has), 'once whole, the new build takes the old one\'s place, with the runtime files beside it');
    check(txt(exe) === 'x' && lib.every((f) => txt(f) === 'x') && !has('llama-cli') && has('brain-engine-own.txt'), 'nothing of llama.cpp\'s own goes in: not its server, its ggml files or its tools (Lamplight is whole by itself)');
    check(fs.existsSync(path.join(A, e.dir + '.previous')) && !incompleteUpdate(cfg, e) && !fs.existsSync(path.join(A, e.dir, 'bob-incomplete.json')), 'the old one is kept for Go back, and nothing is left waiting');

    // Its own library files missing: llama.cpp's can't stand in for them; the half download goes, the engine stays.
    folder([exe], incompleteDir(cfg, e)); fs.writeFileSync(path.join(incompleteDir(cfg, e), 'bob-incomplete.json'), JSON.stringify({ id: e.id, missing: ['llama'], mark: { version: 'v3' } }));
    let err = null;
    try { await fetchMissing(cfg, e.id, { pub: {}, tick: () => {}, find, get: async () => { throw new Error('fetched'); } }); } catch (x) { err = x; }
    check(/Check for updates/.test(err?.message || '') && !incompleteUpdate(cfg, e) && JSON.parse(fs.readFileSync(path.join(A, e.dir, `bob-${e.id}.json`), 'utf8')).version === 'brain-engine-new', 'its own files missing: nothing is fetched from llama.cpp, and the engine in use isn\'t touched');
    // Still missing after the fetch: stays aside, the engine you have stays.
    folder([exe], incompleteDir(cfg, e)); fs.writeFileSync(path.join(incompleteDir(cfg, e), cudaPart), rtNames.map((n) => n + '\0').join(''));
    fs.writeFileSync(path.join(incompleteDir(cfg, e), 'bob-incomplete.json'), JSON.stringify({ id: e.id, missing: ['runtime'], mark: { version: 'v3' } }));
    err = null;
    try { await fetchMissing(cfg, e.id, { nvidia: true, pub: {}, tick: () => {}, find, get: async () => {}, systemLibs: () => '' }); } catch (x) { err = x; }
    check(/still missing/.test(err?.message || '') && incompleteUpdate(cfg, e) && JSON.parse(fs.readFileSync(path.join(A, e.dir, `bob-${e.id}.json`), 'utf8')).version === 'brain-engine-new', 'still not whole: it stays aside, and the engine in use isn\'t touched');
    removeEngine(cfg, e.id);
    check(!fs.existsSync(incompleteDir(cfg, e)), 'Remove also clears an update kept aside');
  } else check(true, 'no Brain Engine build on this replicant matrix: the kept-aside checks are for Windows and Linux');
}

// Both install paths hold an incomplete update before the swap; Downloads doesn't retry it; the window offers the button.
const src = fs.readFileSync(new URL('../src/engines.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const overlay = src.slice(src.indexOf('async function installOverlay'), src.indexOf('export async function fetchMissing'));
check(overlay.indexOf('holdIncomplete(cfg, e, stage') > 0 && overlay.indexOf('holdIncomplete(cfg, e, stage') < overlay.indexOf('swapIn(folder, stage)'), 'Brain Engine: checked before it swaps in');
const inst = src.slice(src.indexOf('export async function installEngine'), src.indexOf('async function installOverlay'));
check(inst.indexOf('holdIncomplete(cfg, e, stage') > 0 && inst.indexOf('holdIncomplete(cfg, e, stage') < inst.indexOf('swapIn(folder, stage)'), 'llama.cpp: checked before it swaps in');
const models = fs.readFileSync(new URL('../src/models.js', import.meta.url), 'utf8');
check(/hopeless = \/[^\n]*is missing the/.test(models) && /missing \? await fetchMissing/.test(models), 'an incomplete download isn\'t retried three times; engine:<id>@missing fetches only the missing files');
const cellar = publicText('cellar.js');
check(/data-missing="1">Download the missing files</.test(cellar) && /@missing/.test(cellar), 'Settings, Engines offers Download the missing files');

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${passed} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);

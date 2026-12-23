// Card size test (Dec 20 2026): put the Vulkan engine in Bob's engine folder, with Bob's OWN installer, so a card is
// tested through Vulkan the way an AMD or Intel PC runs Bob: llama.cpp's Ubuntu Vulkan download for the tested tag with
// Lamplight's files on top (its own libggml-vulkan.so and lamplight-vulkan.json, no CUDA file). Bob is stopped first;
// his settings, brains and hardware check stay as they are, only the engine's backend changes.
//   node vk-engine.mjs --rel <Bob app folder> [--backend vulkan|cuda] [--check]   (BOB_AGENT_DIR, BOB_CONFIG as for Bob)
// --backend cuda installs Bob's NVIDIA pick instead (only the cloud dry run needs it: on a pod Bob does it himself).
// --check only lists the folder and says which backend it carries. Exit 0 = the folder carries the wanted backend
// (vulkan: Vulkan only; cuda: CUDA, without Bob's Vulkan file).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const argv = process.argv.slice(2);
const A = Object.fromEntries(argv.map((a, i) => a.startsWith('--') ? [a.slice(2), argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true] : null).filter(Boolean));
const rel = path.resolve(A.rel || '.');
const { loadConfig } = await import(pathToFileURL(path.join(rel, 'src', 'config.js')).href);
const cfg = loadConfig();
const dir = path.join(cfg.agentDir, 'brain-engine');
const want = A.backend === 'cuda' ? 'cuda' : 'vulkan';

export function backendOf(files) {
  const vk = files.some((f) => /^libggml-vulkan\.so/.test(f)), cu = files.some((f) => /^libggml-cuda\.so/.test(f));
  return cu && vk ? 'cuda+vulkan' : cu ? 'cuda' : vk ? 'vulkan' : 'cpu';
}
const list = () => { try { return fs.readdirSync(dir); } catch { return []; } };

if (A.check !== true) {
  const { installEngine } = await import(pathToFileURL(path.join(rel, 'src', 'engines.js')).href);
  const pub = { done: 0, total: 0 };
  let last = 0;
  const tick = () => { if (Date.now() - last > 15000) { last = Date.now(); console.log(`vk-engine: ${pub.phase || ''} ${pub.file || ''} ${(pub.done / 1048576).toFixed(0)} / ${(pub.total / 1048576).toFixed(0)} MB`); } };
  const r = await installEngine(cfg, 'brainengine', { nvidia: want === 'cuda', pub, tick });
  console.log(`vk-engine: installed ${r.version} (${r.asset}) with Bob's own installer, as on a PC ${want === 'cuda' ? 'with' : 'without'} an NVIDIA card`);
}
const files = list(), be = backendOf(files);
let mark = null; try { mark = JSON.parse(fs.readFileSync(path.join(dir, 'bob-brainengine.json'), 'utf8')); } catch {}
console.log(`vk-engine: ${dir}: backend ${be}; lamplight-vulkan.json ${files.includes('lamplight-vulkan.json') ? 'yes' : 'no'}; marker ${mark ? JSON.stringify({ version: mark.version, base: mark.base }) : 'none'}`);
process.exit(be === want ? 0 : 1);

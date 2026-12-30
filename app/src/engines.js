// Bob's engines (the programs that run models): llama.cpp, stable-diffusion.cpp, whisper.cpp, Piper.
// Fetched from their official GitHub releases, only when someone clicks "Get" in the cellar.
import { deadline as withDeadline, quietGuard } from './hang-guard.js'; // item 212: every network call has a deadline
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile, execFileSync } from 'node:child_process';
import { hostAllowed } from './models.js';
import { setupWorkshop, setupVoice, audioReady, voicesReady } from './audio.js';
import { findOffice, findFfmpeg } from './office.js';
import { OS, exeName, onPath } from './platform.js';
import { unzip } from './zip.js';
import { brainEngineBuilt } from './config.js';
import { fileURLToPath } from 'node:url';
import { tryEngine, noteBlocked, clearBlocked } from './app-control.js';
import { findOpenscad, openscadPins, openscadAllowed } from './parts3d.js';
import { setupModel3d, model3dReady, model3dWhy } from './model3d.js';

// The opt-in office helpers are pinned to exact versions and checksums (src/office-pins.json, installer/pin-office.js).
export function officePins() {
  try { return JSON.parse(fs.readFileSync(new URL('./office-pins.json', import.meta.url), 'utf8')); } catch { return {}; }
}
const PIN = officePins();
// 🧊 OpenSCAD for "3D parts" (parts3d.js): one checked version per computer (src/openscad-pins.json,
// filled in by installer/pin-openscad.js). Until a computer's pin is filled in there's no Get button for it.
const SCAD_PIN = openscadPins();
export const scadPinFor = (key, pins = SCAD_PIN) => { const p = pins?.[key]; return p && openscadAllowed(p.url) && /^[0-9a-f]{64}$/.test(p.sha256 || '') ? { version: pins.version || '', ...p } : null; };
const SCAD_SELF = 'Install it from openscad.org yourself and Bob finds it by himself.';
const scadWhy = (key) => (scadPinFor(key) ? undefined : `OpenSCAD isn't pinned to a checked download for this replicant matrix in this build of Bob yet. ${SCAD_SELF}`);
// Piper's ARM Linux file has no GitHub checksum; this pin was computed in CI (installer/check-linux-engines.js, 2026-11-04).
const PIPER_ARM64_SHA = 'fea0fd2d87c54dbc7078d0f878289f404bd4d6eea6e7444a77835d1537ab88eb';
// 1.5.83: the llama.cpp release every speed test and brain race used (package.json bob.bundledLlamaTag, also the one
// bundled in the download). Get and Get Bob ready install this one; "Check for a newer build" can still fetch the newest.
// Brain Engine has its own version numbers (1.5.203: Brain Engine 3, built on llama.cpp bundledLlamaTag); Bob downloads
// the release his pin names (bob.brainEngine.tag). Builds from before then were named after their llama.cpp tag.
// From build 5 a release is named N1bN2 (brain-engine-5b12282: build 5 on llama.cpp b12282; public/engine-name.js).
const PIN_TAG = (() => { try { return JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).bob?.brainEngine?.tag || ''; } catch { return ''; } })();
// Dec 7 2026 Quiet uv: the maker's uv sends this computer's details (system, CPU, Python, libc) with every download,
// and has no switch for it. Bob's own trimmed uv (installer/quiet-uv, built by .github/workflows/quiet-uv.yml) sends
// only "uv/<version>". Once the owner publishes that build, package.json bob.quietUv.tag names its release and every
// uv Bob gets comes from it. Empty until then: the maker's uv, as before.
import { QUIET_UV_TAG } from './quiet-tools.js';
export { QUIET_UV_TAG };
const UV_FROM = QUIET_UV_TAG ? { repo: 'MouseWurX/Bob', tag: QUIET_UV_TAG, quietUv: true } : { repo: 'astral-sh/uv' };
// Nov 28: where the engine's release lives. Builds up to 46 are pre-releases on Bob's own GitHub; Lamplight now has its
// own repo (MouseWurX/Lamplight: llama.cpp with each patch as a commit). bob.brainEngine.repo names it once a Lamplight
// release there is proven; only these two repos are ever accepted, anything else falls back to Bob's own.
export const ENGINE_REPOS = ['MouseWurX/Bob', 'MouseWurX/Lamplight'];
export const engineRepo = (pin) => (ENGINE_REPOS.includes(pin?.repo) ? pin.repo : 'MouseWurX/Bob');
const PIN_REPO = (() => { try { return engineRepo(JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).bob?.brainEngine); } catch { return 'MouseWurX/Bob'; } })();
export const TESTED_LLAMA = (() => { try { return JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).bob?.bundledLlamaTag || ''; } catch { return ''; } })();
// Where our saved copy of llama.cpp's tested release lives (app/docs/llama-cpp-map.md).
export const LLAMA_COPY_REPO = 'MouseWurX/Bob';
// LibreOffice comes from The Document Foundation's own archive, not GitHub.
const TDF_HOSTS = [/^downloadarchive\.documentfoundation\.org$/, /^download\.documentfoundation\.org$/];
const tdfAllowed = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && TDF_HOSTS.some((r) => r.test(x.hostname)); } catch { return false; } };

export const ENGINES = [
  {
    id: 'llamacpp', name: 'llama.cpp', what: 'Thinking engine: runs the chat and coding brains without Ollama.', repo: 'ggml-org/llama.cpp', tested: TESTED_LLAMA, dir: 'llama.cpp', exe: 'llama-server.exe',
    nvidia: [/bin-win-cuda-?(\d+(?:\.\d+)?)-x64\.zip$/], other: [/bin-win-vulkan-x64\.zip$/, /bin-win-cpu-x64\.zip$/],
    runtime: (asset) => { const m = asset.match(/cuda-?(\d+(?:\.\d+)?)/); return m ? new RegExp(`^cudart-.*cuda-?${m[1].replace('.', '\\.')}-x64\\.zip$`) : null; },
    // Apple Silicon: one build, with Metal (the Mac's graphics) built in.
    mac: { other: [/bin-macos-arm64\.(?:zip|tar\.gz)$/] },
    // Linux (checked against the real releases in CI, installer/check-linux-engines.js): Ubuntu CUDA builds with a
    // separate CUDA runtime file, like on Windows (newest CUDA first, x64 only), else Vulkan (any card), else the processor.
    linux: {
      nvidia: [/bin-ubuntu-cuda-?(\d+(?:\.\d+)?)-x64\.(?:zip|tar\.gz)$/], other: [/bin-ubuntu-vulkan-x64\.(?:zip|tar\.gz)$/, /bin-ubuntu-x64\.(?:zip|tar\.gz)$/],
      runtime: (asset) => { const m = asset.match(/ubuntu-cuda-?(\d+(?:\.\d+)?)-x64/); return m ? new RegExp(`^cudart-.*ubuntu-cuda-?${m[1].replace('.', '\\.')}-x64\\.(?:zip|tar\\.gz)$`) : null; }
    },
    // ARM Linux (Raspberry Pi 5 and other 64-bit ARM boards): the processor build only. A Pi's graphics are slower than
    // its processor for brains, so there's no Vulkan pick here.
    linuxArm64: { other: [/bin-ubuntu-arm64\.(?:zip|tar\.gz)$/] }
  },
  {
    // 1.5.157 Brain Engine: Bob's own fork of llama.cpp (engine/README.md) with the expert switch. Its pre-release on
    // Bob's own GitHub holds only the llama and server files, so it goes on top of the official llama.cpp build of the
    // same tag (base), in its own folder: Bob's built-in llama.cpp is never touched. 1.5.169: the default engine for
    // brains, listed for everyone (not only while the Lab is on). When it's here Bob runs his brains on it
    // (config.js pickLlamaExe); Settings, Engines can switch back to plain llama.cpp.
    id: 'brainengine', name: 'Brain Engine', what: 'Bob\'s own engine for brains, made to give him more room to work with them (it can switch experts off without reloading, for the Lab). Built on the open-source llama.cpp, not an official llama.cpp build. When it\'s here, Bob runs his brains on it. It has its own folder, so the plain llama.cpp that came with Bob stays as it is.',
    repo: PIN_REPO, tag: PIN_TAG || (TESTED_LLAMA ? `brain-engine-${TESTED_LLAMA}` : ''), base: 'llamacpp', dir: 'brain-engine', exe: 'llama-server.exe',
    nvidia: [], other: [/^(?:brain-engine|lamplight)-.*-win-x64\.zip$/], runtime: () => null,
    mac: { unavailable: 'Brain Engine has no Mac build yet.' },
    linux: { tag: PIN_TAG || (TESTED_LLAMA ? `brain-engine-${TESTED_LLAMA}` : ''), other: [/^(?:brain-engine|lamplight)-.*-linux-x64\.tar\.gz$/] },
    linuxArm64: { unavailable: 'Brain Engine has no ARM Linux build yet.' }
  },
  {
    id: 'sdcpp', name: 'stable-diffusion.cpp', what: 'Painter: makes pictures and clips without ComfyUI.', repo: 'leejet/stable-diffusion.cpp', dir: 'sd.cpp', exe: 'sd-cli.exe', aka: ['sd.exe'],
    nvidia: [/bin-win-cuda-?(\d+)[^-]*-x64\.zip$/], other: [/bin-win-vulkan-x64\.zip$/, /bin-win-avx2-x64\.zip$/],
    runtime: () => /^cudart-.*-x64\.zip$/,
    // Apple Silicon builds are named for the macOS they were built on (sd-master-...-bin-Darwin-macOS-15.x-arm64.zip).
    mac: { other: [/bin-Darwin-macOS-[\d.]+-arm64\.(?:zip|tar\.gz)$/i, /-bin-(?:darwin|macos)[^/]*-arm64\.(?:zip|tar\.gz)$/i] },
    // Linux: Vulkan (NVIDIA, AMD and Intel cards all run it; there is no Linux CUDA build), else the processor build.
    linux: { nvidia: [/bin-Linux-Ubuntu-[\d.]+-x86_64-vulkan\.(?:zip|tar\.gz)$/i], other: [/bin-Linux-Ubuntu-[\d.]+-x86_64-vulkan\.(?:zip|tar\.gz)$/i, /bin-Linux-Ubuntu-[\d.]+-x86_64\.(?:zip|tar\.gz)$/i] },
    // stable-diffusion.cpp posts no ARM Linux build, and a Raspberry Pi would take many minutes a picture anyway.
    linuxArm64: { unavailable: 'There\'s no ready-made ARM Linux download of stable-diffusion.cpp, so on a Raspberry Pi or other ARM board Bob doesn\'t paint. On Bob-Net, a Bob on your other replicant matrix can paint for him (Send jobs).' }
  },
  {
    id: 'whispercpp', name: 'whisper.cpp', what: 'Hearing you: turns your voice into text with a small Whisper model, on the processor. Bob\'s default ears.', repo: 'ggml-org/whisper.cpp', dir: 'whisper.cpp', exe: 'whisper-cli.exe',
    // Bob listens on the processor (-ng), so the plain CPU build is enough and the smallest; CUDA builds are a fallback.
    // Newer CUDA zips are named whisper-bin-win-cuda-12.4-x64.zip, older ones whisper-cublas-12.4.0-bin-x64.zip.
    nvidia: [], other: [/^whisper-bin-x64\.zip$/, /^whisper-blas-bin-x64\.zip$/, /^whisper-(?:cublas-(\d+)[\d.]*-bin|bin-win-cuda-(\d+)[\d.]*)-x64\.zip$/],
    runtime: () => null,
    // whisper.cpp only posts a Mac framework for app makers, not the whisper-cli program, so there's nothing to fetch.
    mac: { unavailable: 'There\'s no ready-made Mac download of whisper.cpp. On a Mac, Bob hears you with his own engine instead (Gemma 4 E4B, in Get models, Hearing you).' },
    // Linux: the Ubuntu processor build (whisper-bin-ubuntu-x64.tar.gz).
    linux: { other: [/^whisper-bin-ubuntu-x64\.tar\.gz$/] },
    linuxArm64: { other: [/^whisper-bin-ubuntu-arm64\.tar\.gz$/] }
  },
  {
    // Piper's last Windows build. The repo is archived, so this release is fixed rather than "latest".
    id: 'piper', name: 'Piper', what: 'Voice: Bob reads replies aloud in his own voice, on the processor.', repo: 'rhasspy/piper', tag: '2023.11.14-2', sha256: 'f3c58906402b24f3a96d92145f58acba6d86c9b5db896d207f78dc80811efcea', dir: 'piper', exe: 'piper.exe',
    nvidia: [], other: [/^piper_windows_amd64\.zip$/],
    runtime: () => null,
    // Piper's 2023 Mac build is known not to start on current macOS (a missing espeak-ng library), so Bob doesn't offer it.
    mac: { unavailable: 'Piper\'s last Mac build doesn\'t start on current macOS. Use Kokoro voices instead: they run well on a Mac.' },
    // Linux: the same fixed release; the file has no GitHub checksum, so it carries its own pin (computed in CI, 2026-11-03).
    linux: { tag: '2023.11.14-2', sha256: 'a50cb45f355b7af1f6d758c1b360717877ba0a398cc8cbe6d2a7a3a26e225992', other: [/^piper_linux_x86_64\.tar\.gz$/] },
    // ARM Linux: the same release's aarch64 file, with its own pinned checksum (empty would mean "not offered").
    linuxArm64: { tag: '2023.11.14-2', sha256: PIPER_ARM64_SHA, other: [/^piper_linux_aarch64\.tar\.gz$/], ...(PIPER_ARM64_SHA ? {} : { unavailable: 'Piper for ARM Linux isn\'t checked yet, so Bob doesn\'t offer it. Use Kokoro voices instead.' }) }
  },
  {
    // uv builds Bob a private Python for music and sound effects; nothing touches other Pythons on the PC.
    id: 'audio', name: 'Audio tools', what: 'Music (ACE-Step 1.5) and sound effects (AudioLDM 2). About 12 GB with the models. Bob keeps his own copy of the packages, and his own Python if this replicant matrix has none.',
    ...UV_FROM, dir: 'audio-workshop', exe: 'uv.exe',
    nvidia: [], other: [/^uv-x86_64-pc-windows-msvc\.zip$/],
    runtime: () => null,
    mac: { other: [/^uv-aarch64-apple-darwin\.tar\.gz$/] },
    linux: { other: [/^uv-x86_64-unknown-linux-gnu\.tar\.gz$/] },
    linuxArm64: { other: [/^uv-aarch64-unknown-linux-gnu\.tar\.gz$/] },
    after: setupWorkshop,
    ready: (cfg) => { const a = audioReady(cfg); return a.music || a.sfx; }
  },
  {
    // 🧊 Picture to 3D (model3d.js): the same uv, a private Python 3.12, PyTorch for CUDA 12.8, add-ons GitHub compiled
    // for Bob (pinned in model3d/addons-pins.json, sha256-checked), TRELLIS.2 at its pinned commit and its weights.
    id: 'model3d', name: '3D workshop', what: `Picture to 3D: TRELLIS.2 (Microsoft, MIT) turns one picture into a textured 3D model. Needs an NVIDIA graphics card; 16 GB is best, smaller cards may run out of memory. About 28 GB with the models. Meta's DINOv3 picture reader comes under Meta's DINOv3 licence (no military or weapons use). NVIDIA's nvdiffrast part is for non-commercial use.`,
    ...UV_FROM, dir: 'audio-workshop', exe: 'uv.exe',
    nvidia: [], other: [/^uv-x86_64-pc-windows-msvc\.zip$/],
    runtime: () => null,
    // getters: model3d.js may not be loaded yet when this list is made (audio.js and model3d.js import each other's neighbours)
    get unavailable() { return model3dWhy('win', 'x64'); },
    mac: { get unavailable() { return model3dWhy('mac', 'arm64'); } },
    linux: { other: [/^uv-x86_64-unknown-linux-gnu\.tar\.gz$/], get unavailable() { return model3dWhy('linux', 'x64'); } },
    linuxArm64: { get unavailable() { return model3dWhy('linux', 'arm64'); } },
    after: (cfg, o) => setupModel3d(cfg, o, { grab }),
    ready: (cfg) => model3dReady(cfg)
  },
  {
    // Same uv as the audio tools; only the small Kokoro package is added. The voice files come from Voice & conversation, Talking.
    id: 'kokoro', name: 'Kokoro voices', what: 'Bob\'s voice: Kokoro-82M (Apache-2.0), natural-sounding and small, runs on the processor. About 100 MB, plus a 330 MB voice pack from Voice & conversation, Talking. Uses Python 3.12 or 3.11 if it\'s here; otherwise Bob gets his own (about 15 MB).',
    ...UV_FROM, dir: 'audio-workshop', exe: 'uv.exe',
    nvidia: [], other: [/^uv-x86_64-pc-windows-msvc\.zip$/],
    runtime: () => null,
    mac: { other: [/^uv-aarch64-apple-darwin\.tar\.gz$/] },
    linux: { other: [/^uv-x86_64-unknown-linux-gnu\.tar\.gz$/] },
    linuxArm64: { other: [/^uv-aarch64-unknown-linux-gnu\.tar\.gz$/] },
    after: (cfg, o) => setupVoice(cfg, 'kokoro', o),
    ready: (cfg) => voicesReady(cfg).kokoro
  },
  {
    id: 'chatterbox', name: 'Chatterbox voice', what: 'Bob\'s voice: Chatterbox (MIT, Resemble AI). Very natural, can copy a voice from a short recording, uses the graphics card (about 4 GB while talking). About 4 GB to set up, plus 3 GB of model on first use. Uses Python 3.12 or 3.11 if it\'s here; otherwise Bob gets his own (about 15 MB).',
    ...UV_FROM, dir: 'audio-workshop', exe: 'uv.exe',
    nvidia: [], other: [/^uv-x86_64-pc-windows-msvc\.zip$/],
    runtime: () => null,
    mac: { other: [/^uv-aarch64-apple-darwin\.tar\.gz$/] },
    linux: { other: [/^uv-x86_64-unknown-linux-gnu\.tar\.gz$/] },
    linuxArm64: { other: [/^uv-aarch64-unknown-linux-gnu\.tar\.gz$/] },
    after: (cfg, o) => setupVoice(cfg, 'chatterbox', o),
    ready: (cfg) => voicesReady(cfg).chatterbox
  },
  {
    // 1.5.78: the same uv, for the Connected apps (MCP) Hand: uvx starts MCP add-ons that come as Python packages
    // (Blender MCP is "uvx blender-mcp"). One already on the PC counts.
    id: 'uv', name: 'uv (for connected apps)', what: 'Starts MCP add-ons that come as Python packages, like Blender MCP, for the Connected apps (MCP) Hand. About 20 MB. If uv is already on your replicant matrix, Bob uses that one.',
    ...UV_FROM, dir: 'audio-workshop', exe: 'uv.exe',
    nvidia: [], other: [/^uv-x86_64-pc-windows-msvc\.zip$/],
    runtime: () => null,
    mac: { other: [/^uv-aarch64-apple-darwin\.tar\.gz$/] },
    linux: { other: [/^uv-x86_64-unknown-linux-gnu\.tar\.gz$/] },
    linuxArm64: { other: [/^uv-aarch64-unknown-linux-gnu\.tar\.gz$/] },
    ready: (cfg) => Boolean(onPath(exeName('uvx')) || (cfg.agentDir && fs.existsSync(path.join(cfg.agentDir, 'audio-workshop', exeName('uvx')))))
  },
  {
    // Gyan's "essentials" Windows build of FFmpeg, a numbered release pinned with its sha256. One already on the PC counts.
    id: 'ffmpeg', name: 'FFmpeg', what: 'Converting sound and video (mp3, wav, mp4, webm, GIF...) and WebP pictures, for the Office documents and converting Hand. About 100 MB. Runs only while it converts. If FFmpeg is already on your replicant matrix, Bob uses that one.',
    repo: PIN.ffmpeg?.repo || 'GyanD/codexffmpeg', tag: PIN.ffmpeg?.tag || '', sha256: PIN.ffmpeg?.sha256 || '', needsPin: true, pinned: true, dir: 'ffmpeg', exe: 'ffmpeg.exe',
    nvidia: [], other: [/^ffmpeg-[\d.]+-essentials_build\.zip$/],
    runtime: () => null,
    // No official Mac build on GitHub to pin, so on a Mac Bob uses one that's installed (Homebrew: brew install ffmpeg).
    mac: { unavailable: 'There\'s no pinned FFmpeg download for Mac yet. Get it from ffmpeg.org, or with Homebrew (brew install ffmpeg) if you use it, and Bob finds it by himself.' },
    linux: { unavailable: 'On Linux, install FFmpeg from your software centre (or: sudo apt install ffmpeg), and Bob finds it by himself.' },
    ready: (cfg) => Boolean(findFfmpeg(cfg)),
    found: (cfg) => { const f = findFfmpeg(cfg); return f && f.where !== 'own' ? `found on this replicant matrix (${f.exe})` : ''; }
  },
  {
    // LibreOffice (MPL-2.0) for documents, spreadsheets and slides. One already installed (or Apache OpenOffice) counts.
    // Bob's copy is unpacked from the official installer into his own folder (msiexec /a: nothing is installed,
    // no admin, nothing in the Start menu). Deleting its folder removes it.
    id: 'libreoffice', name: 'LibreOffice', what: 'Documents, spreadsheets and slides for the Office documents and converting Hand: convert Word, Excel and PowerPoint files to and from PDF and OpenDocument, read them, make new ones and change them. About 350 MB download, about 1 GB unpacked. Runs hidden only while it has a job. If LibreOffice or OpenOffice is already on your replicant matrix, Bob uses that instead.',
    pinned: true, dir: 'libreoffice', exe: 'soffice.exe',
    ready: (cfg) => Boolean(findOffice(cfg)),
    found: (cfg) => { const o = findOffice(cfg); return o && o.where !== 'own' ? `found on this replicant matrix: ${o.name}${o.version ? ' ' + o.version : ''}` : ''; },
    version: (cfg) => { const o = findOffice(cfg); return o?.version || null; },
    install: installLibreOffice,
    // The Mac download is a disk image to drag into Applications, which is the user's to do; Bob finds it there.
    mac: { unavailable: 'On a Mac, install LibreOffice from libreoffice.org (drag it into Applications), and Bob finds it by himself.' },
    linux: { unavailable: 'On Linux, install LibreOffice from your software centre (most distros already have it), and Bob finds it by himself.' }
  },
  {
    // 🧊 OpenSCAD (GPL-2.0) for "3D parts" (parts3d.js). Windows: the official zip, unpacked into Bob's
    // folder (nothing installed). Linux: the official AppImage. Mac: the user drags it into Applications. One already
    // on the replicant matrix counts. Runs only while it makes a part.
    id: 'openscad', name: 'OpenSCAD', what: 'Makes exact 3D parts (STL files for a 3D printer) from the recipes Bob writes, for "3D parts". About 30 MB. Runs only while it makes a part. If OpenSCAD is already on your replicant matrix, Bob uses that one.',
    pinned: true, anyOS: true, dir: 'openscad', exe: 'openscad.exe',
    unavailable: scadWhy('win-x64'),
    ready: (cfg) => Boolean(findOpenscad(cfg)),
    found: (cfg) => { const f = findOpenscad(cfg); return f && f.where !== 'own' ? `found on this replicant matrix (${f.exe})` : ''; },
    version: () => null,
    install: installOpenscad,
    mac: { unavailable: 'On a Mac, install OpenSCAD from openscad.org (drag it into Applications), and Bob finds it by himself.' },
    linux: { exe: 'openscad', unavailable: scadWhy('linux-x64') },
    linuxArm64: { exe: 'openscad', unavailable: scadWhy('linux-arm64') }
  }
];

// The engine as this computer sees it: Windows uses the fields above; a Mac or Linux entry (mac: {...}, linux: {...})
// replaces the build patterns, and program names lose .exe. unavailable = there's no build for this computer,
// with the reason to show instead of a Get button.
// Which Linux the engines are for: 'linux' (x86_64 PCs) or 'linuxArm64' (Raspberry Pi 5 and other 64-bit ARM boards).
export const ARCH = process.arch;
export function engineFor(e, os_ = OS, arch = ARCH) {
  const key = os_ === 'linux' && arch === 'arm64' ? 'linuxArm64' : os_;
  if (!e || (e.os === os_ && e.key === key)) return e;
  // ARM Linux falls back to the Linux entry only when that says "use the distro's" (FFmpeg, LibreOffice).
  const over = os_ === 'win' ? {} : e[key] || (key === 'linuxArm64' && e.linux?.unavailable ? e.linux : null) || { unavailable: `There's no ${e.name} build for this replicant matrix yet.` };
  // A Windows pin (tag + sha256) is for the Windows file only; another computer needs its own.
  const v = { ...e, nvidia: [], runtime: () => null, ...(os_ === 'win' ? {} : { sha256: '', tag: e.sha256 ? '' : e.tag }), ...over, os: os_, key };
  if (os_ === 'win') Object.assign(v, { nvidia: e.nvidia, runtime: e.runtime });
  v.exe = exeName(over.exe || e.exe, os_);
  v.aka = (over.aka || e.aka || []).map((n) => exeName(n, os_));
  return v;
}

export function engineExe(cfg, e0) {
  const e = engineFor(e0);
  const dir = path.join(cfg.agentDir, e.dir);
  for (const sub of ['', 'bin', 'Release']) for (const n of [e.exe, ...(e.aka || [])]) { const p = path.join(dir, sub, n); if (fs.existsSync(p)) return p; }
  // Linux: one the distro installed (llama-server, whisper-cli, piper from the package manager) counts too.
  if (e.os === 'linux') for (const n of [e.exe, ...(e.aka || [])]) { const p = onPath(n); if (p) return p; }
  // 1.5.104: a program set by hand in config.json (llamacpp.exe, painter.sdcpp.exe, stt.exe, tts.exe) counts as here,
  // so the Welcome list doesn't offer to download it again.
  const set = { llamacpp: cfg.llamacpp?.exe, sdcpp: cfg.painter?.sdcpp?.exe, whispercpp: cfg.stt?.provider === 'whispercpp' ? cfg.stt?.exe : null, piper: cfg.tts?.exe }[e.id];
  if (set && typeof set === 'string') { try { if (fs.statSync(set).isFile()) return set; } catch {} }
  return null;
}

// Which release is installed (written after each install; older installs don't have it).
export function installedVersion(cfg, e) {
  try { return JSON.parse(fs.readFileSync(path.join(cfg.agentDir, e.dir, `bob-${e.id}.json`), 'utf8')).version || null; } catch { return null; }
}

// The whole install marker (bob-<id>.json): version, asset, print, and when it was installed.
export function installedMarker(cfg, e, folder = path.join(cfg.agentDir, e.dir)) {
  try { return JSON.parse(fs.readFileSync(path.join(folder, `bob-${e.id}.json`), 'utf8')) || null; } catch { return null; }
}
// 1.5.17x Engines rework: a download's fingerprint. GitHub's sha256 when it gives one, else the file's id, size and
// upload time. A rebuilt Brain Engine keeps its release name, so the name alone can't tell an update apart.
export const assetPrint = (a) => (a?.digest ? String(a.digest) : `${a?.id ?? ''}:${a?.size ?? ''}:${a?.updated_at ?? ''}`);
// Is the release on GitHub newer than the marker? A different release name, or the same name with a different file
// (Brain Engine is rebuilt under the same name). Markers from before 1.5.17x have no print: then a file uploaded after
// the install counts as newer.
// 1.5.196 (the owner: "it should update with Bob himself, not standalone"): each Bob names the Brain Engine build that
// goes with him (package.json bob.brainEngine: the release and each file's checksum). null where it has no build.
export const BRAIN_ENGINE_PIN = (() => { try { return JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).bob?.brainEngine || null; } catch { return null; } })();
export function brainEnginePin(pins = BRAIN_ENGINE_PIN, platform = process.platform, arch = process.arch) {
  const key = platform === 'win32' ? 'win-x64' : platform === 'linux' && arch === 'x64' ? 'linux-x64' : '';
  return pins?.tag && key && pins[key] ? { tag: pins.tag, print: pins[key] } : null;
}
// Is Brain Engine here a different build from the one that goes with this Bob? Read from the engine's own marker
// (bob-brainengine.json), never from Bob's version, so a stale engine is caught even when Bob himself is up to date.
export const brainEngineStale = (mark, pin) => Boolean(pin && mark?.version && (mark.version !== pin.tag || mark.print !== pin.print));
export function isNewer(mark, rel, asset) {
  if (!mark?.version) return true;
  if (mark.version !== rel.tag_name) return true;
  if (mark.print) return mark.print !== assetPrint(asset);
  const up = Date.parse(asset?.updated_at || ''), at = Date.parse(mark.at || '');
  return Number.isFinite(up) && Number.isFinite(at) && up > at;
}
// Engines that share a folder with another (the uv-based ones) can't be swapped, gone back or removed on their own.
export const sharedDir = (e) => ENGINES.filter((x) => x.dir === e.dir).length > 1;
// The build kept from before the last update, for Go back.
export const previousDir = (cfg, e) => path.join(cfg.agentDir, e.dir + '.previous');
// 1.5.203: a new build Windows wouldn't run, that Bob went back from by himself (engine-blocked.js). Kept until Try
// again (Go back) is pressed, so he doesn't try it on every load and the update doesn't fetch it again.
export const BLOCKED_FILE = 'engine-blocked.json';
export function engineBlocked(cfg, id) {
  try { const r = JSON.parse(fs.readFileSync(path.join(cfg.agentDir, BLOCKED_FILE), 'utf8')); return r && r.engine && (!id || r.engine === id) ? r : null; } catch { return null; }
}
export const clearEngineBlocked = (cfg) => { try { fs.rmSync(path.join(cfg.agentDir, BLOCKED_FILE), { force: true }); } catch {} };
// Where each engine sits on the Engines page.
export const ENGINE_GROUP = { brainengine: 'thinking', llamacpp: 'thinking', sdcpp: 'senses', whispercpp: 'senses', audio: 'senses', piper: 'voices', kokoro: 'voices', chatterbox: 'voices', uv: 'helpers', ffmpeg: 'helpers', libreoffice: 'helpers', openscad: 'helpers', model3d: 'senses' };
// Put a freshly unpacked build (stage) in the engine's place in one step. The build that was there moves to
// <folder>.previous (one older build is kept, for Go back), unless keep is false.
// PC test of 1.5.184: a Brain Engine download that held only Bob's own 19 files (no ggml libraries) went in as a
// whole engine, and every brain then failed to start (0xC0000135, a missing library). Before a llama.cpp-family
// engine takes the old one's place, the new folder must have the program and its libraries: at least the ggml and
// llama libraries the old one had (on Windows, some at all). '' = whole; otherwise what's missing, in plain words.
export const ENGINE_LIB = /^(lib)?(ggml|llama)[\w.-]*\.(dll|dylib|so(\.\d+)*)$/i;
export function engineWhole(stage, e, old = null) {
  if (!(e?.id === 'llamacpp' || e?.base === 'llamacpp')) return '';
  if (!fs.existsSync(path.join(stage, e.exe))) return `${e.exe} isn't in it`;
  const libs = (d) => { try { return fs.readdirSync(d).filter((f) => ENGINE_LIB.test(f)); } catch { return []; } };
  const have = new Set(libs(stage).map((f) => f.toLowerCase()));
  const had = old ? libs(old) : [];
  if (!have.size && (had.length || e.os === 'win')) return 'its ggml libraries aren\'t in it';
  const core = had.filter((f) => /^(lib)?(ggml|ggml-base|llama)\./i.test(f));
  const missing = core.filter((f) => !have.has(f.toLowerCase()));
  return missing.length ? `${missing.slice(0, 4).join(', ')} ${missing.length === 1 ? 'isn\'t' : 'aren\'t'} in it` : '';
}
export const NOT_WHOLE = (name, why) => `The new ${name} download isn't a whole engine (${why}), so I kept the one you have. Nothing changed.`;

// 1.5.204 Smart App Control (app-control.js): a new llama.cpp-family build is tried in its side folder before it takes
// the old one's place. If Windows stops it, or it can't see the graphics card the old one could, the old one stays,
// the build is remembered (so it isn't fetched again by itself) and the reason comes back in plain words.
// Tests swap the trial for a fake with setEngineTrial.
let engineTrial = tryEngine;
export const setEngineTrial = (f) => { engineTrial = f || tryEngine; };
export async function trialOrKeep(cfg, e, stage, folder, mark) {
  const t = await engineTrial(stage, e, { old: fs.existsSync(folder) ? folder : null });
  if (t?.ok !== false) { clearBlocked(cfg, e.id); return; }
  fs.rmSync(stage, { recursive: true, force: true });
  noteBlocked(cfg, e.id, mark, t.why);
  const err = new Error(t.words); err.blocked = t.why; throw err;
}

export function swapIn(folder, stage, { keep = true } = {}) {
  const prev = folder + '.previous';
  if (fs.existsSync(folder)) {
    if (keep) { fs.rmSync(prev, { recursive: true, force: true }); fs.renameSync(folder, prev); }
    else fs.rmSync(folder, { recursive: true, force: true });
  }
  try { fs.renameSync(stage, folder); }
  catch (err) { if (keep && fs.existsSync(prev) && !fs.existsSync(folder)) { try { fs.renameSync(prev, folder); } catch {} } throw err; }
}

// 1.5.72: rough download sizes (GB), so the one-click Welcome total counts the programs too. llama.cpp's is the
// NVIDIA build with its CUDA runtime (other builds are smaller); the rest follow each engine's own "About" text.
export const ENGINE_GB = { llamacpp: 0.6, brainengine: 0.7, sdcpp: 0.5, whispercpp: 0.1, piper: 0.1, audio: 12, kokoro: 0.1, chatterbox: 4, ffmpeg: 0.1, libreoffice: 0.35, openscad: 0.03, model3d: 22 };
export function engineStatus(cfg) {
  return ENGINES.filter((e0) => !e0.labOnly || cfg.computerLab !== false).map((e0) => engineFor(e0)).map((e) => ({ id: e.id, name: e.name, what: e.what, sizeGB: ENGINE_GB[e.id] ?? 0.1, available: !e.unavailable && !(OS !== 'win' && e.install && !e.anyOS), note: e.unavailable || '', installed: e.ready ? Boolean(e.ready(cfg)) : Boolean(engineExe(cfg, e)), bundled: e.id === 'llamacpp' && bundledEngine(cfg), version: installedVersion(cfg, e) || e.version?.(cfg) || null, pinned: Boolean(e.pinned || e.sha256 || (e.tag && !e.base)), tested: e.tested || null, basedOn: e.base ? installedMarker(cfg, e)?.base || null : null, group: ENGINE_GROUP[e.id] || 'helpers', canSwap: !sharedDir(e) && !e.install && !e.after, previous: !sharedDir(e) ? (installedMarker(cfg, e, previousDir(cfg, e))?.version || (fs.existsSync(previousDir(cfg, e)) ? 'the one before' : null)) : null, own: !sharedDir(e) && !e.install && fs.existsSync(path.join(cfg.agentDir, e.dir)) && !e.found?.(cfg), found: e.found?.(cfg) || '', pin: e.id === 'libreoffice' ? (PIN.libreoffice?.version || '') : e.id === 'ffmpeg' ? (PIN.ffmpeg?.tag || '') : '', folder: path.join(cfg.agentDir, e.dir), blocked: (() => { const b = engineBlocked(cfg, e.id); return b ? { version: b.version || '', windows: b.windows === true, manual: b.manual === true } : null; })(), incomplete: (() => { const h = !sharedDir(e) && cfg.agentDir ? incompleteUpdate(cfg, e) : null; return h ? { missing: h.missing, what: partsText(h.missing), version: h.mark?.version || '' } : null; })() }));
}
// 1.5.17x Engines rework: which engine runs the brains now, which one is picked for next time, and the Lab's.
export function engineChoices(cfg) {
  return { brainsNow: brainsEngineNow(cfg), brainsPick: brainsEnginePick(cfg), only: brainsEngineOnly(), lab: LAB_ENGINES.includes(cfg.labEngine) ? cfg.labEngine : '' };
}

// The newest release with a Windows build, for "Get newer build". Same rules as installing.
export async function latestEngine(cfg, id, nvidia, fetchImpl = fetch) {
  const e = engineFor(ENGINES.find((x) => x.id === id));
  if (!e) throw new Error('No such engine.');
  if (e.unavailable) throw new Error(e.unavailable);
  const { rel, asset } = await findRelease(e, nvidia, undefined, fetchImpl);
  let mark = installedMarker(cfg, e), unmarked = false;
  // 1.5.177 A copy put in its folder by hand has no bob-<id>.json, so Bob can't read its release name. Rather than
  // offer the same build again, its program's file time stands in for the install time: only a file uploaded after
  // it counts as newer (the same rule as a marker from before prints).
  if (!mark) {
    try { const exe = path.join(cfg.agentDir, e.dir, e.exe); if (fs.existsSync(exe)) { mark = { version: rel.tag_name, at: fs.statSync(exe).mtime.toISOString() }; unmarked = true; } } catch {}
  }
  // A rebuilt release (same name, new file) says so, so the button can say "rebuilt" rather than repeat the name.
  const rebuilt = Boolean(!unmarked && mark?.version && mark.version === rel.tag_name && isNewer(mark, rel, asset));
  return { id, installed: unmarked ? null : (mark?.version || null), tested: e.tested || null, latest: rel.tag_name, asset: asset.name, print: assetPrint(asset), newer: isNewer(mark, rel, asset), rebuilt };
}

// Pick the right zip from a release's asset list for this graphics card. Highest CUDA version wins.
// PC test of 1.5.184: llama.cpp's CUDA pattern also matched "cudart-llama-bin-win-cuda-12.4-x64.zip" (the CUDA runtime
// only, no llama-server), and when both CUDA versions tied that zip could be picked as the engine itself. The runtime is
// fetched separately (runtime()), never as the engine.
export const RUNTIME_ONLY = /^cudart-/i;
export function pickAsset(assets, e, nvidia) {
  for (const re of [...(nvidia ? e.nvidia : []), ...e.other]) {
    const hits = assets.filter((a) => re.test(a.name) && !RUNTIME_ONLY.test(a.name));
    if (!hits.length) continue;
    const ver = (n) => { const m = n.match(re) || []; return Number(m[1] ?? m[2] ?? 0); };
    hits.sort((a, b) => ver(b.name) - ver(a.name));
    return hits[0];
  }
  return null;
}

export async function grab(asset, folder, pub, signal, tick, { allowed = hostAllowed, unpack = true } = {}) {
  if (!allowed(asset.browser_download_url)) throw new Error('That download isn\'t from where it should be. Stopped.');
  const zip = path.join(folder, asset.name + '.part');
  const q = quietGuard(signal); // two quiet minutes and the download stops
  const res = await fetch(asset.browser_download_url, { redirect: 'follow', signal: q.signal, headers: { 'user-agent': 'Bob' } }).catch((e) => { q.done(); throw e; });
  if (!res.ok) { q.done(); throw new Error(`Download failed (${res.status}).`); }
  if (!allowed(res.url)) throw new Error('The download was redirected somewhere I don\'t trust. Stopped.');
  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(zip);
  const base = pub.done;
  let got = 0, last = 0;
  pub.file = asset.name; pub.phase = 'downloading'; tick();
  try {
    for await (const c of res.body) {
      q.poke();
      hash.update(c); got += c.length;
      if (!out.write(c)) await new Promise((r) => out.once('drain', r));
      pub.done = base + got;
      if (Date.now() - last > 500) { last = Date.now(); tick(); }
    }
  } catch (e) { if (q.quiet() && !signal?.aborted) throw new Error('The download stopped coming (nothing for 2 minutes). Try again.'); throw e; }
  finally { q.done(); await new Promise((r) => out.end(r)); }
  pub.phase = 'checking'; tick();
  const want = String(asset.digest || asset.pinnedSha256 || '').replace(/^sha256:/, '');
  // GitHub publishes a sha256 for every release file; no checksum means we can't trust it.
  if (!/^[0-9a-f]{64}$/.test(want)) { fs.rmSync(zip, { force: true }); throw new Error(`GitHub gave no checksum for ${asset.name}, so I won't install it.`); }
  if (hash.digest('hex') !== want) { fs.rmSync(zip, { force: true }); throw new Error(`${asset.name} came through damaged (checksum didn't match).`); }
  if (!unpack) { const done = zip.replace(/\.part$/, ''); fs.renameSync(zip, done); return done; }
  pub.phase = 'unpacking'; tick();
  // Windows 10+ and macOS ship bsdtar, which unpacks zip and tar.gz files. Linux's GNU tar doesn't read zip: unzip does.
  const [prog, args] = unpackCommand(asset.name, zip, folder);
  // Linux without the unzip program: Bob's own unzip, then the files are moved in.
  if (prog === 'unzip' && !onPath('unzip')) {
    const tmp = folder + '.unzip';
    fs.rmSync(tmp, { recursive: true, force: true });
    unzip(zip, tmp);
    copyTree(tmp, folder);
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.rmSync(zip, { force: true });
    return;
  }
  await new Promise((resolve, reject) => execFile(prog, args, { windowsHide: true, timeout: 300000 }, (err) => (err ? reject(new Error('Couldn\'t unpack ' + asset.name + ': ' + err.message)) : resolve())));
  fs.rmSync(zip, { force: true });
}

export function unpackCommand(name, file, folder, os_ = OS) {
  if (os_ === 'linux' && /\.zip$/i.test(name)) return ['unzip', ['-o', '-q', file, '-d', folder]];
  return ['tar', ['-xf', file, '-C', folder]];
}

// Off Windows a program needs its "may run" bit. Zips don't always keep it, so set it on everything that looks
// like a program or a library (no extension, .dylib, .so) in the engine's folder.
export function makeRunnable(folder) {
  let ents = [];
  try { ents = fs.readdirSync(folder, { withFileTypes: true }); } catch { return; }
  for (const ent of ents) {
    if (!ent.isFile()) continue;
    if (path.extname(ent.name) && !/\.(dylib|so(\.\d+)*)$/i.test(ent.name) && !/\.so\./.test(ent.name)) continue;
    try { fs.chmodSync(path.join(folder, ent.name), 0o755); } catch {}
  }
}

// Linux: the CUDA runtime file may keep its libraries in a subfolder; llama.cpp looks for them next to itself.
// Nov 27 (1.5.255, rental try 3): an engine folder copied onto another, keeping library links exactly as they are
// (libggml.so.1 -> libggml.so.1.0.0). fs.cpSync turned them into links to the folder it copied from, which Bob deletes
// next, so on Linux the engine stopped with "libggml.so.1: cannot open shared object file"; and with verbatimSymlinks
// it refuses a link that is already there (EEXIST). overwrite false: what's already there stays.
export function copyTree(from, to, { overwrite = true } = {}) {
  fs.mkdirSync(to, { recursive: true });
  for (const ent of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, ent.name), b = path.join(to, ent.name);
    let there = null; try { there = fs.lstatSync(b); } catch {}
    if (ent.isDirectory()) { if (there && !there.isDirectory()) { if (!overwrite) continue; fs.rmSync(b, { force: true }); } copyTree(a, b, { overwrite }); continue; }
    if (there && !overwrite) continue;
    if (there) fs.rmSync(b, { recursive: true, force: true });
    if (ent.isSymbolicLink()) fs.symlinkSync(fs.readlinkSync(a), b);
    else fs.copyFileSync(a, b);
  }
}

export function liftLibraries(folder) {
  const walk = (d, depth) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name);
      if (ent.isDirectory() && depth < 3) walk(p, depth + 1);
      else if (depth > 0 && /\.so(\.\d+)*$/.test(ent.name) && !fs.existsSync(path.join(folder, ent.name))) fs.renameSync(p, path.join(folder, ent.name));
    }
  };
  try { walk(folder, 0); } catch {}
}

// 1.5.185 (the owner's rule: "if update has all files it can be applied, else do not apply and offer to download
// missing files"). A llama.cpp-based engine (llama.cpp, Brain Engine) needs, beside llama-server: its ggml library
// files (ggml*.dll on Windows, libggml*.so on Linux, libggml*.dylib on a Mac), and for a CUDA build the CUDA runtime
// (cudart64_*.dll / libcudart.so*). The parts missing from a folder, [] = complete. Other engines aren't checked.
export const ENGINE_PARTS = { exe: 'the engine program (llama-server)', llama: 'the llama.cpp library files (ggml)', runtime: 'the CUDA runtime files' };
export function missingParts(folder, e, os_ = OS, { systemLibs = linuxSystemLibs, read = fs.readFileSync } = {}) {
  if (!/^llama-server(\.exe)?$/.test(e?.exe || '')) return [];
  let names = [];
  try { names = fs.readdirSync(folder); } catch {}
  const has = (re) => names.some((n) => re.test(n));
  const lib = os_ === 'win' ? /^ggml.*\.dll$/i : os_ === 'mac' ? /^libggml.*\.dylib$/ : /^libggml.*\.so(\.\d+)*$/;
  const cudaLib = os_ === 'win' ? /^ggml-cuda.*\.dll$/i : /^libggml-cuda.*\.so(\.\d+)*$/;
  const cudart = os_ === 'win' ? /^cudart64_.*\.dll$/i : /^libcudart\.so(\.\d+)*$/;
  const out = [];
  if (!names.includes(e.exe)) out.push('exe');
  if (!has(lib)) out.push('llama');
  if (os_ === 'linux' && has(cudaLib)) {
    // Dec 20 (card size test): on Linux the CUDA part names the exact runtime files it was built for (Lamplight 51 and
    // 52: libcudart.so.13, libcublas.so.13, libcublasLt.so.13; llama.cpp's own: .12). Each one counts as there when it
    // is in the engine folder (shipped with the download) or the system already has it (a CUDA install, ldconfig).
    // A CUDA part that names none (an old or unreadable file) falls back to "some libcudart in the folder".
    const want = cudaRuntimeNeeds(path.join(folder, names.find((n) => cudaLib.test(n))), read);
    if (want.length) { const sys = want.some((w) => !names.includes(w)) ? String(systemLibs() || '') : ''; if (want.some((w) => !names.includes(w) && !sys.includes(w))) out.push('runtime'); }
    else if (!has(cudart)) out.push('runtime');
  } else if (os_ !== 'mac' && has(cudaLib) && !has(cudart)) out.push('runtime');
  return out;
}
// The CUDA runtime files a Linux libggml-cuda.so was linked against (its DT_NEEDED names sit in the file as plain text).
export function cudaRuntimeNeeds(file, read = fs.readFileSync) {
  let t = ''; try { t = Buffer.from(read(file)).toString('latin1'); } catch { return []; }
  return [...new Set(t.match(/\blib(?:cudart|cublasLt|cublas)\.so\.\d+(?=\0)/g) || [])].sort();
}
// The libraries this Linux system can load (ldconfig's cache), read only when a CUDA part asks for one the folder lacks.
// Tests never read the real system: they pass systemLibs.
export function linuxSystemLibs() {
  if (process.env.BOB_TEST === '1' || /[\\/]test[\\/]run-[\w-]+\.m?js$/.test(process.argv[1] || '')) return '';
  for (const exe of ['ldconfig', '/sbin/ldconfig', '/usr/sbin/ldconfig']) { try { return execFileSync(exe, ['-p'], { encoding: 'utf8', timeout: 5000, maxBuffer: 8 << 20 }); } catch {} }
  return '';
}
export const partsText = (parts) => parts.map((p) => ENGINE_PARTS[p] || p).join(' and ');
// The kept, incomplete update: <folder>.incomplete, with bob-incomplete.json saying what's missing.
export const incompleteDir = (cfg, e) => path.join(cfg.agentDir, e.dir + '.incomplete');
// A note saved by a Windows editor can start with a BOM, which JSON.parse refuses, so it's stripped first.
export function incompleteUpdate(cfg, e) {
  try { const j = JSON.parse(fs.readFileSync(path.join(incompleteDir(cfg, e), 'bob-incomplete.json'), 'utf8').replace(/^\uFEFF/, '')); return Array.isArray(j.missing) && j.missing.length ? j : null; } catch { return null; }
}
// An update with parts missing never takes the old engine's place: it's kept aside (so only the missing files need
// downloading) and the old engine stays. Throws the plain reason, which offers the download.
function holdIncomplete(cfg, e, stage, missing, mark) {
  const dir = incompleteDir(cfg, e);
  fs.rmSync(dir, { recursive: true, force: true });
  try { fs.renameSync(stage, dir); fs.writeFileSync(path.join(dir, 'bob-incomplete.json'), JSON.stringify({ id: e.id, missing, mark, at: new Date().toISOString() }, null, 2)); }
  catch { fs.rmSync(stage, { recursive: true, force: true }); }
  const err = new Error(`The new ${e.name} download is missing ${partsText(missing)}, so I didn't put it in: it couldn't run a brain. I kept the ${e.name} you have, so nothing changed. Press Download the missing files on ${e.name} in Settings, Engines, and I'll fetch only those.`);
  err.incomplete = missing;
  throw err;
}

// Some zips put the programs in a subfolder (e.g. Release\). Move them up next to each other.
function flatten(folder, exeNames) {
  const find = (d, depth) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name);
      if (ent.isFile() && exeNames.includes(ent.name)) return d;
      if (ent.isDirectory() && depth < 3) { const r = find(p, depth + 1); if (r) return r; }
    }
    return null;
  };
  const where = find(folder, 0);
  if (!where || where === folder) return;
  for (const f of fs.readdirSync(where)) fs.renameSync(path.join(where, f), path.join(folder, f));
  try { fs.rmdirSync(where); } catch {} // Dec 29: the emptied top folder of the download goes too (only when empty)
}

// The newest release that actually has a Windows build. Some projects (whisper.cpp 1.9.5, for one) ship a
// release with no Windows zips at all, so Bob looks back through the last 15 instead of giving up.
export async function findRelease(e, nvidia, signal, fetchImpl = fetch) {
  const get = async (u) => {
    // Release builds only (installer/bundle-engine.mjs in CI): the workflow's token, against GitHub's rate limit.
    const auth = process.env.BOB_BUNDLE_TOKEN ? { authorization: `Bearer ${process.env.BOB_BUNDLE_TOKEN}` } : {};
    const r = await fetchImpl(u, { headers: { 'user-agent': 'Bob', accept: 'application/vnd.github+json', ...auth }, signal: withDeadline(signal, 30_000) });
    if (!r.ok) throw new Error(`GitHub didn't answer for ${e.name} (${r.status}). Try again in a few minutes.`);
    return r.json();
  };
  if (e.tag) {
    // Nov 26: llama.cpp's tested release is also saved on Bob's own GitHub (pre-release llama.cpp-<tag>, the same
    // files with the same checksums, .github/workflows/llama-copy.yml). If ggml-org doesn't answer for it (gone,
    // moved, or down), Bob asks there instead. Only for the tested tag, and only after ggml-org failed.
    const copy = e.id === 'llamacpp' && e.tag === e.tested && LLAMA_COPY_REPO;
    let rel;
    try { rel = await get(`https://api.github.com/repos/${e.repo}/releases/tags/${e.tag}`); }
    catch (err) {
      if (!copy || signal?.aborted) throw err;
      try { rel = await get(`https://api.github.com/repos/${LLAMA_COPY_REPO}/releases/tags/llama.cpp-${e.tag}`); }
      catch { throw err; }
      rel = { ...rel, tag_name: e.tag, savedCopy: true }; // still "b12359" to the rest of Bob
    }
    const asset = pickAsset(rel.assets || [], e, nvidia);
    if (!asset) throw new Error(`The pinned ${e.name} release (${e.tag}) has no build for this replicant matrix.`);
    return { rel, asset };
  }
  const list = await get(`https://api.github.com/repos/${e.repo}/releases?per_page=15`);
  for (const rel of Array.isArray(list) ? list : []) {
    if (rel.draft) continue; // whisper.cpp's Windows builds come out as separate "bNNNN" releases; take them too
    const asset = pickAsset(rel.assets || [], e, nvidia);
    if (asset) return { rel, asset };
  }
  throw new Error(`None of the last 15 ${e.name} releases has a build for this replicant matrix, so there's nothing safe to install. Clicking again won't help; Bob will pick it up once the project posts one.`);
}

// 1.5.74: does an installed engine actually start? It is run once with --help (it prints and exits, loading
// nothing). A missing program, a crash on start (Windows: a missing runtime file, codes 0xC0000000 and up) or
// silence counts as not working, with a plain reason. Tests replace run.
export function checkEngine(cfg, id, { run = execFile, timeout = 20000 } = {}) {
  const e = engineFor(ENGINES.find((x) => x.id === id) || {});
  const exe = e?.exe ? engineExe(cfg, e) : null;
  if (!exe) return Promise.resolve({ id, ok: false, why: 'not downloaded yet' });
  return new Promise((resolve) => {
    try {
      run(exe, ['--help'], { timeout, windowsHide: true, maxBuffer: 1 << 20 }, (err, out = '', errOut = '') => {
        const said = String(out) + String(errOut);
        const code = err && typeof err.code === 'number' ? err.code >>> 0 : 0;
        if (err && (err.code === 'ENOENT' || err.code === 'EACCES')) return resolve({ id, ok: false, why: `it couldn't be started (${err.code})` });
        if (code >= 0xC0000000) return resolve({ id, ok: false, why: `it stopped as it started (code 0x${code.toString(16).toUpperCase()}), usually a missing runtime file` });
        if (err?.killed) return resolve({ id, ok: false, why: 'it didn\'t answer within 20 seconds' });
        if (!said.trim()) return resolve({ id, ok: false, why: 'it started but said nothing' });
        resolve({ id, ok: true });
      });
    } catch (err) { resolve({ id, ok: false, why: `it couldn't be started (${err.message})` }); }
  });
}

// 1.5.76 "bundle a basic engine": Bob's download carries a basic llama.cpp (Vulkan on Windows and Linux: any graphics
// card or the processor; Metal on a Mac) in <app>/engines/llama.cpp, made by installer/bundle-engine.mjs at release time
// from the same GitHub release files and checksums as a normal download. On first start it is copied into Bob's own
// engine folder if he has none, so he can run a brain with nothing fetched. Its bob-llamacpp.json says bundled: true;
// with an NVIDIA card, Get Bob ready then swaps in the faster CUDA build.
// Inside an AppImage (asar), the bundle is unpacked next to it in app.asar.unpacked, where programs can be copied from.
export const BUNDLE_DIR = fileURLToPath(new URL('../engines/llama.cpp', import.meta.url)).replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked');
export function bundledEngine(cfg) {
  try { return JSON.parse(fs.readFileSync(path.join(cfg.agentDir, 'llama.cpp', 'bob-llamacpp.json'), 'utf8')).bundled === true; } catch { return false; }
}
export function seedBundledEngine(cfg, from = BUNDLE_DIR) {
  const e = ENGINES.find((x) => x.id === 'llamacpp');
  if (engineExe(cfg, e) || !fs.existsSync(path.join(from, 'bob-llamacpp.json'))) return false;
  const to = path.join(cfg.agentDir, e.dir);
  fs.mkdirSync(to, { recursive: true });
  copyTree(from, to);
  if (OS !== 'win') { try { makeRunnable(to); } catch {} }
  return Boolean(engineExe(cfg, e));
}

export async function installEngine(cfg, id, { nvidia, pub, signal, tick, tag, newest = false } = {}) {
  const e0 = engineFor(ENGINES.find((x) => x.id === id));
  if (!e0) throw new Error('No such engine.');
  if (e0.labOnly && cfg.computerLab === false) throw new Error(`${e0.name} is for the Computer Science Lab. Turn the Lab on first.`);
  // 1.5.83: the tested release unless a tag is given or the user asked for the newest build.
  const pick = tag || (!newest && e0.tested) || '';
  const e = pick ? { ...e0, tag: pick } : e0;
  // Replacing the bundled build: the new one downloads into a side folder first, then takes the bundled one's
  // place in one step, so a failed download never leaves Bob with no engine and two builds' graphics libraries
  // never sit side by side.
  // 1.5.17x: any engine with its own folder (not the shared uv one) updates the same way, keeping the old build for Go back.
  const replacing = (id === 'llamacpp' && Boolean(bundledEngine(cfg))) || (!sharedDir(e0) && !e0.after && Boolean(engineExe(cfg, e0)) && fs.existsSync(path.join(cfg.agentDir, e0.dir)));
  if (e.unavailable) throw new Error(e.unavailable);
  if (e.install && e.os !== 'win' && !e.anyOS) throw new Error(`${e.name} can't be fetched on this replicant matrix. Install it yourself and Bob finds it.`);
  if (e.install) return e.install(cfg, { pub, signal, tick });
  if (e.base) return installOverlay(cfg, e, { nvidia, pub, signal, tick });
  // Office helpers: only the exact pinned release with its checksum, never "the newest".
  if (e.needsPin && !(e.tag && /^[0-9a-f]{64}$/.test(e.sha256 || ''))) throw new Error(`${e.name} isn't pinned to a checked version in this build of Bob yet, so I won't download it. If it's already on your replicant matrix, I use that one.`);
  const { rel, asset } = await findRelease(e, nvidia, signal);
  const rtRe = nvidia && e.runtime(asset.name);
  const rt = rtRe ? (rel.assets || []).find((a) => rtRe.test(a.name)) : null;
  pub.total = asset.size + (rt?.size || 0);
  pub.done = 0;
  const folder = path.join(cfg.agentDir, e.dir);
  const stage = replacing ? folder + '.new' : folder;
  fs.rmSync(folder + '.new', { recursive: true, force: true });
  fs.mkdirSync(stage, { recursive: true });
  if (e.sha256) asset.pinnedSha256 = e.sha256; // old releases without a GitHub digest: checked against our own pin
  try {
    await grab(asset, stage, pub, signal, tick);
    if (rt) await grab(rt, stage, pub, signal, tick);
    flatten(stage, [e.exe, ...(e.aka || [])]);
    if (e.os === 'linux' && rt) liftLibraries(stage);
    if (e.os !== 'win') makeRunnable(stage);
  } catch (err) { if (replacing) fs.rmSync(stage, { recursive: true, force: true }); throw err; }
  const mark = { version: rel.tag_name, asset: asset.name, print: assetPrint(asset), at: new Date().toISOString() };
  const missing = missingParts(stage, e);
  if (missing.length) holdIncomplete(cfg, e, stage, missing, mark); // a first install with parts missing is kept aside too
  fs.rmSync(incompleteDir(cfg, e), { recursive: true, force: true });
  if (replacing) {
    try { fs.writeFileSync(path.join(stage, `bob-${e.id}.json`), JSON.stringify(mark, null, 2)); } catch {}
    await trialOrKeep(cfg, e, stage, folder, mark);
    try { swapIn(folder, stage); }
    catch (err) { fs.rmSync(stage, { recursive: true, force: true }); throw new Error(`${e.name} is in use right now (${err.code || err.message}). Press Unload everything (or wait for the brain to go idle), then Try again.`); }
  }
  if (!engineExe(cfg, e)) throw new Error(`${e.name} unpacked, but ${e.exe} isn't in it. The release layout may have changed.`);
  if (e.after) await e.after(cfg, { pub, tick, signal });
  // Older stable-diffusion.cpp builds call the program sd.exe.
  const sdCli = path.join(folder, exeName('sd-cli', e.os)), sdOld = path.join(folder, exeName('sd', e.os));
  if (e.id === 'sdcpp' && !fs.existsSync(sdCli) && fs.existsSync(sdOld)) fs.copyFileSync(sdOld, sdCli);
  try { fs.writeFileSync(path.join(folder, `bob-${e.id}.json`), JSON.stringify({ version: rel.tag_name, asset: asset.name, print: assetPrint(asset), at: new Date().toISOString() }, null, 2)); } catch {}
  if (engineBlocked(cfg, e.id)?.manual) clearEngineBlocked(cfg); // 1.5.204: a build fetched by hand ends a Go back hold
  return { version: rel.tag_name, asset: asset.name };
}

// Brain Engine (Lamplight): Dec 29 (handoffs #198 follow-up) its download is a whole engine (its own ggml, every processor
// variant, the CUDA and Vulkan parts), so it goes in a folder of its own, never laid over the official llama.cpp build
// (a leftover official library could load silently). Dec 30 (Lamplight 61): NVIDIA's CUDA runtime comes from Lamplight's
// own release too (its cudart file), so nothing at all is fetched from llama.cpp, and only the runtime files are kept
// (cudaRuntimeFrom). Every file is checked against
// GitHub's sha256 like every other engine; the side folder takes the engine's place in one step.
async function installOverlay(cfg, e, { nvidia, pub, signal, tick }) {
  if (!e.tag) throw new Error(`${e.name} isn't pinned to a release in this build of Bob, so I won't download it.`);
  const b0 = engineFor(ENGINES.find((x) => x.id === e.base));
  const b = { ...b0, tag: b0.tested || b0.tag };
  const own = await findRelease(e, nvidia, signal);
  if (!own.rel.prerelease && !/^(?:brain-engine|lamplight)-/.test(own.rel.tag_name)) throw new Error(`${e.name}'s release isn't the one I expect. Stopped.`);
  pub.total = own.asset.size; pub.done = 0;
  const folder = path.join(cfg.agentDir, e.dir), stage = folder + '.new';
  fs.rmSync(stage, { recursive: true, force: true });
  fs.mkdirSync(stage, { recursive: true });
  let runtimeFrom = '';
  try {
    await grab(own.asset, stage, pub, signal, tick);
    flatten(stage, [e.exe]);
    // an NVIDIA card runs the CUDA part (our Vulkan part would show the same card twice); any other card or none
    // runs Vulkan or the processor, where the CUDA part has no runtime beside it and can't load
    dropVulkanOverCuda(stage, nvidia ? 'cuda' : 'other');
    if (e.os !== 'win') makeRunnable(stage);
    if (!fs.existsSync(path.join(stage, e.exe))) throw new Error(`${e.name} unpacked, but ${e.exe} isn't in it. The release layout may have changed.`);
    if (nvidia && missingParts(stage, e).includes('runtime')) runtimeFrom = await cudaRuntimeFrom(own.rel, stage, e, { pub, signal, tick });
  } catch (err) { fs.rmSync(stage, { recursive: true, force: true }); throw err; }
  const mark = { version: own.rel.tag_name, base: b.tag || null, ...(runtimeFrom ? { runtime: runtimeFrom } : {}), asset: own.asset.name, print: assetPrint(own.asset), at: new Date().toISOString() };
  const missing = missingParts(stage, e);
  if (missing.length) holdIncomplete(cfg, e, stage, missing, mark);
  fs.writeFileSync(path.join(stage, `bob-${e.id}.json`), JSON.stringify(mark, null, 2));
  fs.rmSync(incompleteDir(cfg, e), { recursive: true, force: true });
  await trialOrKeep(cfg, e, stage, folder, mark);
  try { swapIn(folder, stage); }
  catch (err) { fs.rmSync(stage, { recursive: true, force: true }); throw new Error(`${e.name} is in use right now (${err.code || err.message}). Wait for the Lab job to finish (or press Unload everything), then try again.`); }
  return { version: own.rel.tag_name, asset: own.asset.name };
}

// The CUDA runtime files a Windows ggml-cuda dll was linked against (cudart64_13.dll, cublas64_13.dll...), from its import names.
export function cudaRuntimeNeedsWin(file, read = fs.readFileSync) {
  let t = ''; try { t = Buffer.from(read(file)).toString('latin1'); } catch { return []; }
  return [...new Set((t.match(/(?:cudart|cublasLt|cublas)64_\d+\.dll/gi) || []).map((x) => x.toLowerCase()))].sort();
}
// Only the CUDA runtime goes beside Lamplight: cudart, cublas and cublasLt, nothing of llama.cpp's own.
export const CUDA_RUNTIME_FILES = /^(?:(?:cudart|cublasLt|cublas)64_\d+\.dll|lib(?:cudart|cublasLt|cublas)\.so(?:\.\d+)*)$/i;
// Lamplight's own release file with NVIDIA's CUDA runtime for the major version its CUDA part needs (from Lamplight 61:
// lamplight-<N>b<llama>-cudart-win-cuda-13.5-x64.zip, ...-cudart-linux-cuda-12.8-x64.tar.gz); the newest minor wins.
export function runtimeAssetFor(assets, major, os_ = OS) {
  const re = os_ === 'win' ? /^(?:lamplight|brain-engine)-.*-cudart-win-cuda-?(\d+)(?:\.(\d+))?-x64\.zip$/ : /^(?:lamplight|brain-engine)-.*-cudart-linux-cuda-?(\d+)(?:\.(\d+))?-x64\.(?:zip|tar\.gz)$/;
  const fit = (assets || []).map((a) => ({ a, m: String(a.name).match(re) })).filter((x) => x.m && (!major || Number(x.m[1]) === Number(major)));
  fit.sort((x, y) => Number(y.m[1]) - Number(x.m[1]) || Number(y.m[2] || 0) - Number(x.m[2] || 0));
  return fit[0]?.a || null;
}
// Fetch that file into a side folder and copy only the runtime files Lamplight's CUDA part names into `dir`. The
// release's tag, or '' when there was nothing to add.
async function cudaRuntimeFrom(rel, dir, e, { pub, signal, tick, get = grab } = {}) {
  const names = fs.readdirSync(dir);
  const cudaLib = e.os === 'win' ? /^ggml-cuda.*\.dll$/i : /^libggml-cuda.*\.so(\.\d+)*$/;
  const part = names.find((n) => cudaLib.test(n));
  if (!part) return '';
  const needs = (e.os === 'win' ? cudaRuntimeNeedsWin : cudaRuntimeNeeds)(path.join(dir, part));
  const major = needs.map((n) => (n.match(/(?:64_|\.so\.)(\d+)/) || [])[1]).find(Boolean) || '';
  const a = runtimeAssetFor(rel.assets, major, e.os);
  if (!a) throw new Error(`${e.name}'s release ${rel.tag_name || ''} has no CUDA ${major || ''} runtime file, so its NVIDIA part can't run. Its processor and Vulkan parts still can.`.replace(/  +/g, ' '));
  const tmp = dir + '.runtime';
  fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
  try {
    pub.total = (pub.total || 0) + (a.size || 0);
    await get(a, tmp, pub, signal, tick);
    const walk = (d, depth) => { for (const ent of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, ent.name);
      if (ent.isDirectory() && depth < 4) walk(p, depth + 1);
      else if (/^LICENSE-nvidia/i.test(ent.name) && !fs.existsSync(path.join(dir, ent.name))) fs.copyFileSync(p, path.join(dir, ent.name)); // NVIDIA's licence goes with its files
      else if (CUDA_RUNTIME_FILES.test(ent.name) && (!major || (ent.name.match(/(?:64_|\.so\.)(\d+)/) || [])[1] === major) && !fs.existsSync(path.join(dir, ent.name))) fs.copyFileSync(p, path.join(dir, ent.name)); /* a link's target, as a plain file */ } };
    walk(tmp, 0);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  return rel.tag_name || '';
}

// Nov 26: Lamplight carries its own Vulkan backend (ggml-vulkan.dll / libggml-vulkan.so, with lamplight-vulkan.json),
// for AMD and Intel graphics: over the official Vulkan download it replaces the official one, so those cards run every
// patch. Over the CUDA download (an NVIDIA card) it stays out: that download has no Vulkan file, and the same card
// would show up twice (CUDA0 and Vulkan0).
export const VULKAN_OWN_FILES = /^(ggml-vulkan\.dll|libggml-vulkan\.so(\.\d+)*|lamplight-vulkan\.json)$/i;
// And the other way round: our CUDA backend (ggml-cuda.dll / libggml-cuda.so) stays out over a download that isn't
// the CUDA one (AMD, Intel, no card). That download has no CUDA runtime beside it, so the CUDA file can't load, and
// the install check would hold the whole update back for "the CUDA runtime files".
export const CUDA_OWN_FILES = /^(ggml-cuda.*\.dll|libggml-cuda.*\.so(\.\d+)*)$/i;
export function dropVulkanOverCuda(dir, baseName) {
  const drop = /cuda/i.test(String(baseName || '')) ? VULKAN_OWN_FILES : baseName ? CUDA_OWN_FILES : null;
  if (!drop) return [];
  let names = [];
  try { names = fs.readdirSync(dir); } catch {}
  const out = names.filter((n) => drop.test(n));
  for (const n of out) fs.rmSync(path.join(dir, n), { force: true });
  return out;
}

// 1.5.185 Download the missing files: only the parts the kept, incomplete update lacks, from the same releases (the
// llama.cpp build for this card for ggml, its CUDA runtime file for the runtime). Files already there are never
// overwritten, so Brain Engine's own files stay on top. Checked again; complete, it takes the old engine's place
// (the old one kept for Go back); still not, it stays aside and the old engine stays.
export async function fetchMissing(cfg, id, { nvidia, pub, signal, tick, find = findRelease, get = grab, systemLibs } = {}) {
  const parts = (d) => missingParts(d, e, OS, systemLibs ? { systemLibs } : {});
  const e = engineFor(ENGINES.find((x) => x.id === id));
  if (!e) throw new Error('No such engine.');
  const held = incompleteUpdate(cfg, e);
  const dir = incompleteDir(cfg, e);
  if (!held) throw new Error(`There's no unfinished ${e.name} update waiting for files.`);
  if (held.missing.includes('exe')) { fs.rmSync(dir, { recursive: true, force: true }); throw new Error(`The ${e.name} download had no engine program in it, so there's nothing to finish. Press Check for updates to get it again.`); }
  const b0 = engineFor(ENGINES.find((x) => x.id === (e.base || e.id)));
  const b = { ...b0, tag: (e.base ? b0.tested || b0.tag : held.mark?.version) || b0.tested || b0.tag };
  // Dec 29: Lamplight is a whole engine by itself; nothing of llama.cpp's own goes into its folder, only the CUDA runtime
  if (e.base && held.missing.includes('llama')) { fs.rmSync(dir, { recursive: true, force: true }); throw new Error(`The ${e.name} download was missing its own library files, so there's nothing to finish from elsewhere. Press Check for updates to get it again.`); }
  if (e.base) { pub.done = 0; pub.total = 0; const own = await find({ ...e, tag: held.mark?.version || e.tag }, nvidia, signal); await cudaRuntimeFrom(own.rel, dir, e, { pub, signal, tick, get }); }
  const { rel, asset } = e.base ? { rel: { assets: [] }, asset: { name: '', size: 0 } } : await find(b, nvidia, signal);
  const rtRe = nvidia && b.runtime(asset.name);
  const rt = rtRe ? (rel.assets || []).find((a) => rtRe.test(a.name)) : null;
  const tmp = dir + '.fetch';
  const add = async (a) => {
    fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
    try {
      await get(a, tmp, pub, signal, tick);
      flatten(tmp, [b.exe]);
      if (e.os === 'linux') liftLibraries(tmp);
      copyTree(tmp, dir, { overwrite: false }); // what's there stays
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  };
  if (!e.base) { pub.done = 0; pub.total = (held.missing.includes('llama') ? asset.size || 0 : 0) + (rt?.size || 0); }
  if (!e.base && held.missing.includes('llama')) await add(asset);
  if (!e.base && parts(dir).includes('runtime')) { if (!rt) throw new Error(`${b.name}'s release has no CUDA runtime file for this build.`); await add(rt); }
  if (e.os !== 'win') makeRunnable(dir);
  const missing = parts(dir);
  if (missing.length) {
    fs.writeFileSync(path.join(dir, 'bob-incomplete.json'), JSON.stringify({ ...held, missing, at: new Date().toISOString() }, null, 2));
    const err = new Error(`${e.name} is still missing ${partsText(missing)} after fetching, so I left the one you have in place.`); err.incomplete = missing; throw err;
  }
  fs.writeFileSync(path.join(dir, `bob-${e.id}.json`), JSON.stringify({ ...held.mark, at: new Date().toISOString() }, null, 2));
  const folder = path.join(cfg.agentDir, e.dir);
  await trialOrKeep(cfg, e, dir, folder, held.mark);
  try { swapIn(folder, dir); }
  catch (err) { throw new Error(`${e.name} is in use right now (${err.code || err.message}). Press Unload everything, then press Download the missing files again.`); }
  fs.rmSync(path.join(folder, 'bob-incomplete.json'), { force: true });
  return { version: held.mark?.version || null, asset: held.missing.includes('llama') ? asset.name : rt?.name || '' };
}

// LibreOffice: the official installer (pinned version and sha256) from TDF's archive, unpacked into Bob's folder
// with msiexec /a (an "administrative image": files only, no install, no admin rights, no Start menu entries).
// 🧊 OpenSCAD: the pinned official download for this computer, checked against its sha256. Windows: the zip,
// unpacked by Bob's own unzip into his openscad folder. Linux: the AppImage, kept as it is and marked runnable.
async function installOpenscad(cfg, { pub, signal, tick }) {
  const key = OS === 'win' ? 'win-x64' : OS === 'linux' ? (ARCH === 'arm64' ? 'linux-arm64' : 'linux-x64') : '';
  const pin = key ? scadPinFor(key) : null;
  if (!pin) throw new Error(`OpenSCAD isn't pinned to a checked download for this replicant matrix in this build of Bob yet, so I won't download it. ${SCAD_SELF}`);
  const folder = path.join(cfg.agentDir, 'openscad');
  const tmp = path.join(cfg.agentDir, 'openscad-download');
  fs.mkdirSync(tmp, { recursive: true });
  pub.total = pin.bytes || 0; pub.done = 0;
  const file = await grab({ name: path.basename(new URL(pin.url).pathname), browser_download_url: pin.url, size: pin.bytes, pinnedSha256: pin.sha256 }, tmp, pub, signal, tick, { allowed: openscadAllowed, unpack: false });
  pub.phase = 'unpacking'; tick();
  fs.rmSync(folder, { recursive: true, force: true });
  fs.mkdirSync(folder, { recursive: true });
  if (/\.zip$/i.test(file)) unzip(file, folder);
  else { const to = path.join(folder, path.basename(file)); fs.renameSync(file, to); fs.chmodSync(to, 0o755); }
  fs.rmSync(tmp, { recursive: true, force: true });
  const f = findOpenscad(cfg);
  if (!f || f.where !== 'own') throw new Error(`OpenSCAD unpacked, but its program isn't where I expected. ${SCAD_SELF}`);
  try { fs.writeFileSync(path.join(folder, 'bob-openscad.json'), JSON.stringify({ version: pin.version, asset: path.basename(pin.url), at: new Date().toISOString() }, null, 2)); } catch {}
  return { version: pin.version, asset: path.basename(pin.url) };
}

// 15 Nov (lab PC): Node quoted the whole "TARGETDIR=C:\Some Folder\..." and msiexec refused it (1639, bad command line)
// for any Bob folder with a space. msiexec wants the quotes round the value only, so the line is passed as written.
export const msiexecArgs = (msi, folder) => ['/a', `"${msi}"`, '/qn', `TARGETDIR="${folder}"`];
async function installLibreOffice(cfg, { pub, signal, tick }) {
  const pin = PIN.libreoffice || {};
  if (!pin.version || !tdfAllowed(pin.url) || !/^[0-9a-f]{64}$/.test(pin.sha256 || '')) throw new Error('LibreOffice isn\'t pinned to a checked version in this build of Bob yet, so I won\'t download it. You can install it yourself from libreoffice.org (or use OpenOffice): I find either by myself.');
  const folder = path.join(cfg.agentDir, 'libreoffice');
  const tmp = path.join(cfg.agentDir, 'libreoffice-download');
  fs.mkdirSync(tmp, { recursive: true });
  pub.total = pin.bytes || 0; pub.done = 0;
  const msi = await grab({ name: path.basename(new URL(pin.url).pathname), browser_download_url: pin.url, size: pin.bytes, pinnedSha256: pin.sha256 }, tmp, pub, signal, tick, { allowed: tdfAllowed, unpack: false });
  pub.phase = 'unpacking'; tick();
  fs.rmSync(folder, { recursive: true, force: true });
  fs.mkdirSync(folder, { recursive: true });
  const sys = process.env.SystemRoot || 'C:\\Windows';
  await new Promise((resolve, reject) => execFile(path.join(sys, 'System32', 'msiexec.exe'), msiexecArgs(msi, folder), { windowsHide: true, timeout: 20 * 60_000, windowsVerbatimArguments: true }, (err) => (err ? reject(new Error(`Windows couldn't unpack LibreOffice (${err.code ?? err.message}). You can install it from libreoffice.org instead: I find it by myself.`)) : resolve())));
  fs.rmSync(tmp, { recursive: true, force: true });
  const o = findOffice(cfg);
  if (!o || o.where !== 'own') throw new Error('LibreOffice unpacked, but soffice.exe isn\'t where I expected. You can install it from libreoffice.org instead: I find it by myself.');
  try { fs.writeFileSync(path.join(folder, 'bob-libreoffice.json'), JSON.stringify({ version: pin.version, asset: path.basename(pin.url), at: new Date().toISOString() }, null, 2)); } catch {}
  return { version: pin.version, asset: path.basename(pin.url) };
}

// 1.5.17x Go back: the build kept from before the last update and the one in use change places, so pressing it again
// undoes it. Nothing is downloaded.
export function goBackEngine(cfg, id) {
  const e = engineFor(ENGINES.find((x) => x.id === id));
  if (!e) throw new Error('No such engine.');
  if (sharedDir(e)) throw new Error(`${e.name} shares its folder with other engines, so it has no build to go back to.`);
  const folder = path.join(cfg.agentDir, e.dir), prev = previousDir(cfg, e), tmp = folder + '.swap';
  if (!fs.existsSync(prev)) throw new Error(`There's no earlier ${e.name} build kept on this replicant matrix.`);
  const before = installedMarker(cfg, e);
  fs.rmSync(tmp, { recursive: true, force: true });
  try {
    if (fs.existsSync(folder)) fs.renameSync(folder, tmp);
    fs.renameSync(prev, folder);
    if (fs.existsSync(tmp)) fs.renameSync(tmp, prev);
  } catch (err) {
    if (!fs.existsSync(folder) && fs.existsSync(tmp)) { try { fs.renameSync(tmp, folder); } catch {} }
    throw new Error(`${e.name} is in use right now (${err.code || err.message}). Press Unload everything, then try again.`);
  }
  if (engineBlocked(cfg, id)) clearEngineBlocked(cfg); // Try again: the blocked build is back in, and gets another go
  else {
    // 1.5.204: Go back pressed by hand holds: the build left is not fetched again (at the next start, or by the daily
    // check) until Try again, a build fetched by hand, or a new Brain Engine pin in a new Bob.
    const now = installedMarker(cfg, e);
    const rec = { engine: id, version: before?.version || '', print: before?.print || '', previous: now?.version || '', windows: false, manual: true, why: 'Went back by hand in Settings, Engines.', at: new Date().toISOString() };
    try { fs.writeFileSync(path.join(cfg.agentDir, BLOCKED_FILE), JSON.stringify(rec, null, 2)); } catch {}
  }
  return { version: installedMarker(cfg, e)?.version || null, previous: installedMarker(cfg, e, prev)?.version || null };
}

// 1.5.17x Remove: deletes Bob's own copy of an engine (and the earlier build kept for Go back). A copy found
// elsewhere on the replicant matrix, or one that shares a folder, is never touched.
export function removeEngine(cfg, id) {
  const e = engineFor(ENGINES.find((x) => x.id === id));
  if (!e) throw new Error('No such engine.');
  if (sharedDir(e) || e.install) throw new Error(`${e.name} shares its folder with other parts of Bob, so it can't be removed on its own here.`);
  if (e.found?.(cfg)) throw new Error(`The ${e.name} Bob uses isn't his own copy, so he leaves it alone.`);
  const folder = path.join(cfg.agentDir, e.dir);
  if (!fs.existsSync(folder) && !fs.existsSync(previousDir(cfg, e))) throw new Error(`${e.name} isn't here.`);
  try { fs.rmSync(folder, { recursive: true, force: true }); }
  catch (err) { throw new Error(`${e.name} is in use right now (${err.code || err.message}). Press Unload everything, then try again.`); }
  fs.rmSync(previousDir(cfg, e), { recursive: true, force: true });
  fs.rmSync(incompleteDir(cfg, e), { recursive: true, force: true });
  return { removed: id };
}

// 1.5.17x Which engine runs Bob's brains right now: 'ollama', 'brainengine' (the llama-server in brain-engine) or
// 'llamacpp' (any other llama-server: the built-in one, or one set by hand in config.json).
export function brainsEngineNow(cfg) {
  if (cfg.engine === 'ollama') return 'ollama';
  const exe = cfg.llamacpp?.exe || '';
  const be = path.join(cfg.agentDir || '', 'brain-engine');
  const r = exe ? path.relative(be, exe) : '..';
  return r && !r.startsWith('..') && !path.isAbsolute(r) ? 'brainengine' : 'llamacpp';
}
// What Settings > Engines' ⚙ picker shows as picked: what Bob was told to use (it takes effect when he next starts).
// 1.5.196: the only engine Bob's brains may use here: Brain Engine where it has a build, else Bob's own llama.cpp.
export const brainsEngineOnly = (built = brainEngineBuilt()) => built ? 'brainengine' : 'llamacpp';
export function brainsEnginePick(cfg, built = brainEngineBuilt()) {
  return brainsEngineOnly(built);
}
// The settings one picker choice stands for. 1.5.196: only the one engine Bob may use here; anything else is refused.
export function brainsEngineSettings(pick, built = brainEngineBuilt()) {
  if (pick !== brainsEngineOnly(built)) return null;
  if (pick === 'llamacpp') return { engine: 'llamacpp' };
  return { engine: 'llamacpp', llamacpp: { brainEngine: true } };
}

// 1.5.17x The Lab's engine: labEngine '' (same as Bob's brains), 'brainengine' or 'llamacpp'. The folders the Lab
// looks in for its tools, the picked one first; a tool missing there is looked for in the others (the direction
// finder and the adapter folder come only in Brain Engine's download).
export const LAB_ENGINES = ['', 'brainengine', 'llamacpp'];
export function labEngineDirs(cfg) {
  const be = path.join(cfg.agentDir, 'brain-engine'), plain = path.join(cfg.agentDir, 'llama.cpp');
  const brains = cfg.llamacpp?.exe ? path.dirname(cfg.llamacpp.exe) : plain;
  const pick = LAB_ENGINES.includes(cfg.labEngine) ? cfg.labEngine : '';
  const inBe = (d) => { const r = path.relative(be, d); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
  const first = pick === 'brainengine' ? be : pick === 'llamacpp' ? (inBe(brains) ? plain : brains) : brains;
  return [...new Set([first, brains, be, plain])];
}
// Which engine a folder is, by name, for the Lab's line and its result cards.
export function engineNameOf(cfg, dir) {
  const be = path.join(cfg.agentDir, 'brain-engine');
  const r = path.relative(be, dir);
  return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)) ? 'Brain Engine' : 'llama.cpp';
}

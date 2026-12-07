// Bob's own Blender link (src/bob_blender_link.py): replaces the third-party Blender MCP add-on, which checked
// GitHub on every Blender start and sent usage pings to its maker (owner, Dec 2026: nothing goes out). The add-on
// listens on this computer only (127.0.0.1:9877), answers only an address with the secret Bob wrote into it when he
// put it in Blender, and has no online parts at all.
// "Put Bob's add-on in Blender" copies it into every Blender version's add-ons folder found here and switches it
// on by running that Blender once without a window. Windows, Mac and Linux.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

export const LINK_URL = 'http://127.0.0.1:9877/mcp';
export const ADDON = 'bob_blender_link';
export const ADDON_FILE = fileURLToPath(new URL('./bob_blender_link.py', import.meta.url));

// Blender's own settings folder (holds one folder per version: 4.5, 5.2...).
export function blenderConfigRoot({ platform = process.platform, env = process.env, home = os.homedir() } = {}) {
  if (platform === 'win32') return path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Blender Foundation', 'Blender');
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Blender');
  return path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'blender');
}

// Versions with a settings folder here, newest first ("5.2", "4.5").
export function blenderVersions(opts = {}, { readdir = (d) => fs.readdirSync(d) } = {}) {
  let names = [];
  try { names = readdir(blenderConfigRoot(opts)); } catch { return []; }
  return names.filter((n) => /^\d+\.\d+$/.test(n)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
}

// Where Blender itself is, for switching the add-on on. First found wins.
export function findBlender({ platform = process.platform, env = process.env, exists = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } }, readdir = (d) => fs.readdirSync(d) } = {}) {
  const tries = [];
  if (platform === 'win32') {
    for (const pf of [env.ProgramFiles, env['ProgramFiles(x86)'], 'C:\\Program Files'].filter(Boolean)) {
      const base = path.win32.join(pf, 'Blender Foundation');
      let dirs = [];
      try { dirs = readdir(base); } catch {}
      for (const d of dirs.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))) tries.push(path.win32.join(base, d, 'blender.exe'));
    }
    tries.push(path.win32.join(env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Steam', 'steamapps', 'common', 'Blender', 'blender.exe'));
  } else if (platform === 'darwin') {
    tries.push('/Applications/Blender.app/Contents/MacOS/Blender', path.join(os.homedir(), 'Applications', 'Blender.app', 'Contents', 'MacOS', 'Blender'));
  } else {
    for (const d of String(env.PATH || '').split(':').filter(Boolean)) tries.push(path.join(d, 'blender'));
    tries.push('/snap/bin/blender', '/usr/bin/blender');
  }
  return tries.find((f) => exists(f)) || '';
}

const ENABLE = `import addon_utils, bpy\naddon_utils.enable("${ADDON}", default_set=True, persistent=True)\nbpy.ops.wm.save_userpref()\nprint("BOB_LINK_ON")\n`;

// The add-on with a fresh secret written in: only an address with that secret reaches it.
export function addonWithKey(key, text = fs.readFileSync(ADDON_FILE, 'utf8')) {
  if (!/^KEY = ""$/m.test(text)) throw new Error('The add-on file has no KEY line.');
  return text.replace(/^KEY = ""$/m, `KEY = "${key}"`);
}
export const linkUrl = (key) => `${LINK_URL}/${key}`;

// Copy the add-on (with a new secret) into each version's add-ons folder and switch it on. Returns what happened,
// in plain words, plus the address Bob uses for it.
export async function installLink(opts = {}, deps = {}) {
  const { write = (b, text) => { fs.mkdirSync(path.dirname(b), { recursive: true }); fs.writeFileSync(b, text); }, run = runBlender, find = findBlender, key = crypto.randomBytes(18).toString('hex') } = deps;
  const versions = blenderVersions(opts, deps);
  if (!versions.length) return { ok: false, note: 'Blender isn\'t set up on this computer yet (open it once, then try again).' };
  const root = blenderConfigRoot(opts);
  const text = addonWithKey(key);
  for (const v of versions) write(path.join(root, v, 'scripts', 'addons', `${ADDON}.py`), text);
  const url = linkUrl(key);
  const exe = find(opts);
  if (!exe) return { ok: true, on: false, versions, url, note: `Bob's add-on is in Blender ${versions.join(', ')}. Switch it on once in Blender: Edit, Preferences, Add-ons, tick "Bob's Blender link".` };
  const r = await run(exe, ['-b', '--python-expr', ENABLE]); // the user's own settings, plus this add-on (never factory settings: saving would wipe theirs)
  const on = /BOB_LINK_ON/.test(r.out || '');
  return { ok: true, on, versions, url, note: on ? `Bob's add-on is in Blender and switched on. Open Blender, then press Check here.` : `Bob's add-on is in Blender ${versions.join(', ')}, but switching it on didn't work. In Blender: Edit, Preferences, Add-ons, tick "Bob's Blender link".` };
}

function runBlender(exe, args) {
  return new Promise((resolve) => {
    let out = '';
    let c;
    try { c = spawn(exe, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { return resolve({ out: '', error: e.message }); }
    const t = setTimeout(() => { try { c.kill(); } catch {} }, 120_000);
    c.stdout.on('data', (d) => { out += d; });
    c.stderr.on('data', (d) => { out += d; });
    c.on('error', (e) => { clearTimeout(t); resolve({ out, error: e.message }); });
    c.on('close', () => { clearTimeout(t); resolve({ out }); });
  });
}

// 3D in Blender: smooth blend (to start with) or mesh, one choice in Settings, Hands, Connected apps. The kit and
// bob_save go in front of every Blender code run (Bob's own code stays whole), the brain's line says which way,
// bob_save's files land on Made by Bob, and Made by Bob shows each kind under its own button. Help knows it all.
// The kit itself runs in real Blender with test/blender-blend-real-check.py (by hand, with Blender's Python).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { blenderWay, setBlenderWay, wayOf, folder3d, wrapCode, blenderLine, isBlenderCode } from '../src/blender-blend.js';
import { mcpTools, addServer, setServerOn, mcpPrompt, mcpView, stopAllServers, quietPing } from '../src/mcp.js';
import { track } from '../src/hands.js';
import { Made } from '../src/made.js';
import { HELP } from '../public/help-content.js';
import { blenderConfigRoot, blenderVersions, findBlender, installLink, LINK_URL, ADDON, addonWithKey, linkUrl } from '../src/blender-link.js';
import { CARDS } from '../public/settings-map.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra && !ok ? ' -> ' + extra : ''}`); };
const here = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => fs.readFileSync(path.join(here, '..', f), 'utf8').replace(/\r\n/g, '\n');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-blend-'));
const inn = path.join(tmp, 'inn');
const cfg = { innDir: inn, dataDir: path.join(inn, 'bob'), settingsFile: path.join(inn, 'bob', 'settings.json'), agentDir: tmp, readOnlyRoots: [], readRoots: [], userName: 'Sam', hands: { enabled: true, mcp: { on: true } } };
fs.mkdirSync(cfg.dataDir, { recursive: true });
const ctx = () => ({ signal: new AbortController().signal, emit: () => {} });

// ---------- the choice ----------
check('smooth blend to start with', blenderWay(cfg) === 'blend');
check('Mesh can be picked, and back', setBlenderWay(cfg, 'mesh') === 'mesh' && blenderWay(cfg) === 'mesh' && setBlenderWay(cfg, 'blend') === 'blend' && blenderWay(cfg) === 'blend');
check('anything else is refused', (() => { try { setBlenderWay(cfg, 'voxels'); return false; } catch { return blenderWay(cfg) === 'blend'; } })());
check('a broken choice file means smooth blend', (() => { fs.writeFileSync(path.join(cfg.dataDir, 'blender-3d.json'), '{oops'); return blenderWay(cfg) === 'blend'; })());
check('Settings sees the choice', mcpView(cfg).way3d === 'blend');

// ---------- the folders ----------
const blendDir = path.join(folder3d(cfg), 'smooth-blend'), meshDir = path.join(folder3d(cfg), 'mesh');
check('files sort by folder', wayOf(cfg, path.join(blendDir, 'dog.glb')) === 'blend' && wayOf(cfg, path.join(meshDir, 'tree.glb')) === 'mesh' && wayOf(cfg, path.join(inn, 'dog.glb')) === '' && wayOf(cfg, path.join(folder3d(cfg), 'mesh-old', 'x.glb')) === '');

// ---------- the code Blender runs ----------
const own = 'print("hi")\nx = "a\\\\b"\n';
const w = wrapCode(cfg, own);
check('the kit goes in front, with the 3D folder', w.startsWith(`BOB_3D_DIR = ${JSON.stringify(folder3d(cfg))}\n`) && /^def bob_save\(/m.test(w) && /^blend = _types\.SimpleNamespace\(/m.test(w));
check('his own code is kept whole and run as its own piece', JSON.parse(/^__bob_code = (".*")$/m.exec(w)[1]) === own && /exec\(compile\(__bob_code, '<your code>', 'exec'\), globals\(\)\)\n$/.test(w));
check('only Blender code tools get it', isBlenderCode({ name: 'Blender' }, { code: true }) && !isBlenderCode({ name: 'Blender' }, { code: false }) && !isBlenderCode({ name: 'Unreal' }, { code: true }));
check('the kit needs nothing Blender lacks (numpy only, no scikit-image)', !/skimage|scipy|trimesh|pip/.test(read('src/blender-blend.py')) && /import numpy as _np/.test(read('src/blender-blend.py')));

// ---------- what the brain is told ----------
check('Smooth blend: the brain is told to use blend.build and bob_save', /smooth blend/.test(blenderLine(cfg)) && /blend\.build\("Name"/.test(blenderLine(cfg)) && /bob_save\("a short name"\)/.test(blenderLine(cfg)) && /Sam picked Smooth blend/.test(blenderLine(cfg)));
setBlenderWay(cfg, 'mesh');
check('Mesh: ordinary meshes, still saved with bob_save', /ordinary meshes/.test(blenderLine(cfg)) && !/blend\.build/.test(blenderLine(cfg)) && /bob_save/.test(blenderLine(cfg)));
check('the line is the same every turn (prompt cache)', blenderLine(cfg) === blenderLine(cfg));
setBlenderWay(cfg, 'blend');

// ---------- a run through a Blender app ----------
const app = addServer(cfg, { name: 'Blender', cmd: process.execPath, args: [path.join(here, 'mock-mcp-server.js')], env: { MOCK_ECHO: '1' } });
check('the line is only there while a Blender app is on', !/Making 3D shapes in Blender/.test(mcpPrompt(cfg)));
setServerOn(cfg, app.id, true);
check('with Blender on, the line is in the prompt', /Making 3D shapes in Blender: build them by smooth blend/.test(mcpPrompt(cfg)));
const brain = { cfg, log: () => {}, usable: () => true };
const t = mcpTools(brain, { track });
{
  const code = 'dog = blend.build("Dog", [])\nbob_save("dog")';
  const card = await t.mcp_use.check({ app: 'blender', tool: 'run_code', inputs: { code } }, ctx());
  check('the card shows only his own code', card.mcp.code === code, JSON.stringify(card.mcp));
  const c = ctx();
  const out = await t.mcp_use.run({ app: 'blender', tool: 'run_code', inputs: { code } }, c);
  check('Blender gets the kit, the 3D folder and his own code', /own code found, 3D folder set, kit in/.test(out), out);
  fs.mkdirSync(blendDir, { recursive: true });
  const glb = path.join(blendDir, 'dog.glb');
  fs.writeFileSync(glb, 'glTF');
  const c2 = ctx();
  const out2 = await t.mcp_use.run({ app: 'blender', tool: 'run_code', inputs: { code: `#SAVE ${glb}\n#SAVE ${path.join(blendDir, 'missing.glb')}\n#SAVE ${path.join(inn, 'elsewhere.glb')}` } }, c2);
  check("bob_save's file goes on Made by Bob; missing files and other folders don't", c2.made?.length === 1 && path.resolve(c2.made[0]) === path.resolve(glb), JSON.stringify({ out2, made: c2.made }));
  const plain = await t.mcp_use.run({ app: 'blender', tool: 'add_object', inputs: { name: 'Cube' } }, ctx());
  check('tools that run no code are sent as they are', plain === 'Added Cube', plain);
}
stopAllServers();

check("Blender MCP's usage ping is turned off when Bob starts it", quietPing({ cmd: 'uvx', args: ['blender-mcp'] }) && quietPing({ cmd: 'uvx', args: ['mcp-for-blender'] }) && !quietPing({ cmd: 'uvx', args: ['unreal-mcp'] }) && /\.\.\.\(quietPing\(this\.s\) \? \{ DISABLE_TELEMETRY: 'true' \} : \{\}\), \.\.\.this\.s\.env/.test(read('src/mcp.js')));

// ---------- Made by Bob ----------
{
  const made = new Made({ ...cfg, painterDir: path.join(inn, 'painter') });
  fs.mkdirSync(meshDir, { recursive: true });
  fs.mkdirSync(path.join(inn, 'painter'), { recursive: true });
  const tree = path.join(meshDir, 'tree.glb'); fs.writeFileSync(tree, 'glTF');
  const part = path.join(inn, 'part.stl'); fs.writeFileSync(part, 'solid x');
  const dog = made.add(path.join(blendDir, 'dog.glb'));
  made.add(tree); made.add(part);
  check('a smooth-blend file is marked so', dog?.way === 'blend' && dog.kind === 'model', JSON.stringify(dog));
  const names = (k) => made.list({ kind: k }).map((x) => x.name).sort().join();
  check('Smooth blend shows only smooth-blend models', names('blend') === 'dog.glb', names('blend'));
  check('Mesh shows only mesh models', names('mesh') === 'tree.glb', names('mesh'));
  check('3D models still shows all of them', names('model') === 'dog.glb,part.stl,tree.glb', names('model'));
  const ui = read('public/viewer.js');
  check('the side panel has Smooth blend and Mesh buttons and says which kind', /\['blend', 'Smooth blend'\], \['mesh', 'Mesh'\]/.test(ui) && /Smooth blend 3D model/.test(ui) && /Mesh 3D model/.test(ui));
}

// ---------- Bob's own Blender link (no third-party add-on, nothing online) ----------
{
  const addon = read('src/bob_blender_link.py');
  check('the add-on has nothing that reaches out (no web calls, no update check, no usage counts)', !/urllib|requests|http\.client|socket\.create_connection|urlopen|telemetry|github|supabase|polyhaven|sketchfab/i.test(addon), (addon.match(/urllib|requests|http\.client|urlopen|telemetry|github|supabase/gi) || []).join());
  check('it listens on this computer only and turns away web pages', /HOST = "127\.0\.0\.1"/.test(addon) && /not origin/.test(addon) && /return self\._send\(403\)/.test(addon));
  check('it offers run code, scene info and a picture of the 3D view', ['run_blender_code', 'scene_info', 'viewport_screenshot'].every((n) => addon.includes(`"name": "${n}"`)));
  check('Bob\'s Blender preset points at it, not at the third-party add-on', LINK_URL === 'http://127.0.0.1:9877/mcp' && /url: 'http:\/\/127\.0\.0\.1:9877\/mcp'/.test(read('src/mcp.js')) && !/args: \['blender-mcp'\]/.test(read('src/mcp.js')));
  check('Blender\'s settings folder on each system', blenderConfigRoot({ platform: 'win32', env: { APPDATA: 'C:\\U\\AppData\\Roaming' } }).endsWith(path.join('Blender Foundation', 'Blender')) && blenderConfigRoot({ platform: 'darwin', home: '/Users/s' }) === path.join('/Users/s', 'Library', 'Application Support', 'Blender') && blenderConfigRoot({ platform: 'linux', env: {}, home: '/home/s' }) === path.join('/home/s', '.config', 'blender'));
  const fakeDir = () => ['4.5', 'config', '5.2', '10.0'];
  check('versions newest first, other folders ignored', blenderVersions({ platform: 'linux', env: {}, home: '/h' }, { readdir: fakeDir }).join() === '10.0,5.2,4.5');
  const win = findBlender({ platform: 'win32', env: { ProgramFiles: 'C:\\Program Files' }, readdir: () => ['Blender 4.5', 'Blender 5.2'], exists: (f) => /Blender 5\.2/.test(f) || /Blender 4\.5/.test(f) });
  check('finds the newest Blender on Windows', /Blender 5\.2[\\/]blender\.exe$/.test(win), win);
  check('finds Blender on the PATH on Linux', findBlender({ platform: 'linux', env: { PATH: '/opt/b:/usr/bin' }, exists: (f) => f === path.join('/opt/b', 'blender') }) === path.join('/opt/b', 'blender'));
  const copied = [];
  const opts = { platform: 'linux', env: {}, home: '/h' };
  const texts = [];
  const on = await installLink(opts, { key: 'k123', readdir: () => ['5.2', '4.5'], write: (b, t) => { copied.push(b); texts.push(t); }, find: () => '/usr/bin/blender', run: async (exe, args) => ({ out: args.includes('-b') && !args.includes('--factory-startup') && /addon_utils\.enable\("bob_blender_link"/.test(args.join(' ')) ? 'BOB_LINK_ON' : '' }) });
  check('puts it in every Blender version and switches it on, keeping the user\'s own Blender settings', on.ok && on.on && copied.length === 2 && copied.every((c) => c.endsWith(path.join('scripts', 'addons', `${ADDON}.py`))) && /switched on/.test(on.note), JSON.stringify(on));
  check('each copy carries a fresh secret, and Bob\'s address for it has the same one', texts.every((t) => /^KEY = "k123"$/m.test(t)) && on.url === `${LINK_URL}/k123` && linkUrl('x') === `${LINK_URL}/x`);
  check('a new secret every time it is put in', (await installLink(opts, { readdir: () => ['5.2'], write: () => {}, find: () => '', run: async () => ({}) })).url !== (await installLink(opts, { readdir: () => ['5.2'], write: () => {}, find: () => '', run: async () => ({}) })).url);
  check('the add-on answers only the address with its secret', /_path_ok\(\)/.test(addon) && /hmac\.compare_digest/.test(addon) && /^KEY = ""$/m.test(addon) && /^KEY = "zz"$/m.test(addonWithKey('zz')));
  const noExe = await installLink(opts, { readdir: () => ['5.2'], write: () => {}, find: () => '', run: async () => ({ out: '' }) });
  check('no Blender program found: says where to tick it', noExe.ok && !noExe.on && /Bob's Blender link/.test(noExe.note));
  const none = await installLink(opts, { readdir: () => { throw new Error('none'); }, write: () => {}, find: () => '', run: async () => ({}) });
  check('no Blender at all: says so plainly', !none.ok && /open it once/.test(none.note));
  check('the button and its route are there, and the route adds Blender switched on', /data-hblenderlink/.test(read('public/hands.js')) && /Put Bob's add-on in Blender/.test(read('public/hands.js')) && /b\.blenderLink/.test(read('src/hands-routes.js')) && /setServerOn\(cfg, s\.id, true\)/.test(read('src/hands-routes.js')) && /url: r\.url/.test(read('src/hands-routes.js')));
  check('Help says it is Bob\'s own and nothing goes online', /Put Bob's add-on in Blender/.test(HELP.find((e) => e.id === 'hands-mcp').html) && /nothing that goes online/.test(HELP.find((e) => e.id === 'hands-mcp').html));
}

// ---------- Settings and Help ----------
{
  const ui = read('public/hands.js');
  check('Settings, Hands: one plain choice with two buttons', /3D in Blender<\/strong>/.test(ui) && /data-h3d="blend"/.test(ui) && /data-h3d="mesh"/.test(ui) && /way3d: el\.dataset\.h3d/.test(ui));
  check('the choice is outside More (not an option inside an option)', ui.indexOf('data-h3d="blend"') < ui.indexOf('<details class="more"><summary>More</summary>    <details class="mcp-add">'));
  check('the route saves it', /typeof b\.way3d === 'string'\) \{ const w = setBlenderWay/.test(read('src/hands-routes.js')));
  check('Settings search finds it', CARDS.find((c) => c.id === 'may').words.includes('smooth blend'));
  const h = (id) => HELP.find((e) => e.id === id)?.html || '';
  check('Help: the FAQ, the settings row, the Hand page and the glossary', h('faq-smooth-blend') && /3D in Blender/.test(h('settings-hands')) && /3D in Blender/.test(h('hands-mcp')) && /<dt>Smooth blend<\/dt>/.test(h('glossary')));
  check('the FAQ says where it works', /Windows, Mac and Linux, not the Android app/.test(h('faq-smooth-blend')));
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

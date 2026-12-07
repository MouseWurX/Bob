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

// 3D in Blender: smooth blend (the default, Squeak Dec 2026) or mesh. One plain choice in Settings, Hands,
// Connected apps. Smooth blend = simple shapes that melt into each other, carve or trim (src/blender-blend.py);
// it won the dog and the head in the Qwen 4 test (docs/papers/smooth-blend-3d-for-models.md), mesh won the tree.
// Every Blender code run gets the kit in front (blend.* and bob_save), so it works with any Blender MCP add-on
// that runs Python, with nothing to install: Blender ships numpy. bob_save puts the GLB in Bob's 3D folder,
// under smooth-blend\ or mesh\ by how it was built, and Made by Bob can show either kind.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeJsonAtomic } from './util.js';

export const WAYS = ['blend', 'mesh'];
const file = (cfg) => path.join(cfg.dataDir, 'blender-3d.json');

export function blenderWay(cfg) {
  try { const w = JSON.parse(fs.readFileSync(file(cfg), 'utf8'))?.way; return WAYS.includes(w) ? w : 'blend'; } catch { return 'blend'; }
}
export function setBlenderWay(cfg, way) {
  if (!WAYS.includes(way)) throw new Error('Pick smooth blend or mesh.');
  fs.mkdirSync(cfg.dataDir, { recursive: true });
  writeJsonAtomic(file(cfg), { way });
  return way;
}

// Where bob_save puts things: inn\3d\smooth-blend and inn\3d\mesh.
export const folder3d = (cfg) => path.join(cfg.innDir || cfg.dataDir, '3d');
// 'blend' or 'mesh' for a file in those folders, '' for anything else.
export function wayOf(cfg, file) {
  const f = path.resolve(String(file || '')).toLowerCase();
  const base = path.resolve(folder3d(cfg)).toLowerCase() + path.sep;
  if (f.startsWith(base + 'smooth-blend' + path.sep)) return 'blend';
  if (f.startsWith(base + 'mesh' + path.sep)) return 'mesh';
  return '';
}

let kit = '';
const KIT_FILE = fileURLToPath(new URL('./blender-blend.py', import.meta.url));
const kitText = () => (kit ||= fs.readFileSync(KIT_FILE, 'utf8').replace(/\r\n/g, '\n'));

// The app is Blender and the tool runs Python in it (execute_blender_code and the like).
export const isBlenderCode = (server, tool) => /blender/i.test(`${server?.name || ''} ${server?.id || ''}`) && Boolean(tool?.code);

// The code Blender actually runs: the kit, then Bob's code as its own piece (so error lines match his code).
export function wrapCode(cfg, code) {
  return `BOB_3D_DIR = ${JSON.stringify(folder3d(cfg))}\n${kitText()}\n__bob_code = ${JSON.stringify(String(code))}\nexec(compile(__bob_code, '<your code>', 'exec'), globals())\n`;
}

// The line in the brain's instructions while a Blender app is switched on. Fixed text per choice, so the prompt
// prefix stays the same from turn to turn.
export function blenderLine(cfg) {
  const who = cfg.userName || 'the user';
  const save = ` When it is done, call bob_save("a short name") in the same code to save it for ${who} (it shows in Made by Bob, 3D models).`;
  if (blenderWay(cfg) === 'mesh') return ` Making 3D shapes in Blender: build ordinary meshes with bpy (${who} picked Mesh).${save}`;
  return ` Making 3D shapes in Blender: build them by smooth blend, not by placing mesh points by hand (${who} picked Smooth blend). Every Blender code run already has \`blend\`: shapes blend.sphere(c, r), blend.ellipsoid(c, radii), blend.box(c, size, round=0), blend.capsule(a, b, r, r2=None), blend.cylinder(a, b, r), blend.torus(c, R, r, axis="z"); then obj = blend.build("Name", [dict(op="add", shape=..., blend=0.05, colour=(r, g, b)), dict(op="cut", shape=...), ...], bounds=((x0, y0, z0), (x1, y1, z1))). op: add melts a shape on, cut carves it away, keep trims to the overlap, paint only colours. blend is how far it melts in (0 = a sharp edge). mirror_x=True builds the +x half and mirrors it. Use plain bpy only for things that aren't shapes (lights, camera, moving it).${save}`;
}

// Real Blender check for src/blender-python.js (not part of npm test: it needs Blender's Python module, bpy).
//   node test/blender-python-real-check.mjs <a python with bpy>
// Runs Bob's wrapped code the way the Blender MCP does (exec in one long-lived Python), on the Nov 28 A/B jobs.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { wrapBlenderCode, isBlenderCode } from '../src/blender-python.js';

const py = process.argv[2] || 'python3';
const box = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-blender-py-'));
const steps = [
  // 0: start: a shared Grey on two objects, a chair 100 times too big, a statue and a camera
  `bpy.ops.wm.read_factory_settings(use_empty=True)
g = bpy.data.materials.new('Grey'); g.diffuse_color = (0.5, 0.5, 0.5, 1)
for n, at in (('Crate', (0, 0, 0.3)), ('Ground', (0, 0, -0.1))):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at); o = bpy.context.active_object; o.name = n; o.data.materials.append(g)
bpy.ops.mesh.primitive_cube_add(size=1, location=(3, 0, 45)); c = bpy.context.active_object; c.name = 'Chair'; c.dimensions = (45, 50, 90); bob.apply_scale(c)
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 1)); bpy.context.active_object.name = 'Statue'
cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam')); bpy.context.scene.collection.objects.link(cam); cam.location = (1, 8, 1)`,
  `bob.material('Crate', 'Crate_Red', color='red', roughness=0.8)`,
  `c = bob.find('Chair'); c.scale = (0.01, 0.01, 0.01); bob.apply_scale(c)`,
  `bob.box('TableTop', size=(1.2, 0.8, 0.04), at=(0, 3, 0.73))`,
  `p = bob.box('Post', size=(0.1, 0.1, 1), at=(0, -3, 0.5)); bob.array(p, 10, offset=(1, 0, 0))`,
  `bob.aim('Cam', 'Statue')`,
  `bob.animate('Crate', {1: (0, 0, 0.3), 48: (5, 0, 0.3)})`,
  `bob.light('Key', power=1500, at=(3, -3, 3))`,
  `print('nothing here')`,
  `bob.find('Nope')`,
  `x = 1 +`,
  `print(json.dumps(dict(top=[round(v, 3) for v in bpy.data.objects['TableTop'].dimensions], chair=[round(v, 3) for v in bpy.data.objects['Chair'].dimensions], chair_scale=list(bpy.data.objects['Chair'].scale), grey=list(bpy.data.materials['Grey'].diffuse_color)[:3], crate_mat=bpy.data.objects['Crate'].active_material.name, post=round(bpy.data.objects['Post'].dimensions[0], 2), frames=[bpy.context.scene.frame_start, bpy.context.scene.frame_end], cam=bpy.context.scene.camera.name, fwd=list((bpy.data.objects['Cam'].matrix_world.to_quaternion() @ mathutils.Vector((0, 0, -1))).normalized()), want=list((bpy.data.objects['Statue'].location - bpy.data.objects['Cam'].location).normalized()))))`
];
// one Python, like the MCP: each step is exec'd in the same globals, as Bob's wrapped code would be
const runner = path.join(box, 'run.py');
fs.writeFileSync(runner, `import sys, io, json, traceback, contextlib, bpy, mathutils
G = {'bpy': bpy, 'json': json, 'mathutils': mathutils, '__name__': '__main__'}
out = []
for code in json.load(open(sys.argv[1])):
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            exec(compile(code, '<blender code>', 'exec'), G)
        out.append({'ok': True, 'out': buf.getvalue()})
    except Exception:
        out.append({'ok': False, 'out': buf.getvalue(), 'error': traceback.format_exc().splitlines()[-1]})
json.dump(out, open(sys.argv[2], 'w'))
`);
fs.writeFileSync(path.join(box, 'steps.json'), JSON.stringify(steps.map(wrapBlenderCode)));
const r = spawnSync(py, [runner, path.join(box, 'steps.json'), path.join(box, 'out.json')], { encoding: 'utf8' });
if (r.status !== 0) { console.log(r.stdout, r.stderr); process.exit(1); }
const res = JSON.parse(fs.readFileSync(path.join(box, 'out.json'), 'utf8'));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${ok ? '' : ' -> ' + String(x).slice(0, 400)}`); };
check('the code tool is recognised', isBlenderCode('Blender', 'execute_blender_code', { code: 'x' }) && !isBlenderCode('Gmail', 'send', { code: 'x' }));
check('start scene ran and lists what it added', res[0].ok && /\+ added Chair/.test(res[0].out) && /\+ added Cam/.test(res[0].out), JSON.stringify(res[0]));
check('a named material: listed as new, the crate uses it', res[1].ok && /\+ material Crate_Red/.test(res[1].out) && /~ Crate: materials Grey -> Crate_Red/.test(res[1].out), res[1].out);
check('rescale: size 45 x 50 x 90 -> 0.45 x 0.5 x 0.9 shown', /~ Chair: size 45, 50, 90 -> 0.45, 0.5, 0.9/.test(res[2].out), res[2].out);
check('exact box size shown', /\+ added TableTop \(mesh\) at 0, 3, 0.73, size 1.2 x 0.8 x 0.04 m/.test(res[3].out), res[3].out);
check('array: 10 posts 1 m apart shows 9.1 m', /\+ added Post .*size 9.1 x 0.1 x 1 m; modifiers array/.test(res[4].out), res[4].out);
check('aim: turn and scene camera shown', /~ Cam: turn/.test(res[5].out) && /scene camera none -> Cam/.test(res[5].out), res[5].out);
check('animate: keys and frame range shown', /~ Crate: .*animation curves 0 -> /.test(res[6].out) && /frames 1-250 -> 1-48/.test(res[6].out), res[6].out);
check('light power shown', /\+ added Key \(light\).*power 1500/.test(res[7].out), res[7].out);
check('nothing changed says so', /nothing in the scene changed/.test(res[8].out), res[8].out);
check('a wrong name: the error lists the objects, and the change list still prints', !res[9].ok && /no object called 'Nope'. Objects: .*Chair/.test(res[9].error) && /\[Bob: scene changes\]/.test(res[9].out), JSON.stringify(res[9]));
check('a syntax error in his code is his, and nothing changed', !res[10].ok && /SyntaxError/.test(res[10].error) && /nothing in the scene changed/.test(res[10].out), JSON.stringify(res[10]));
const f = JSON.parse(res[11].out.split('\n')[0]);
const dot = f.fwd.reduce((s, v, i) => s + v * f.want[i], 0);
check('the scene is right: top, chair, shared Grey kept, crate material, posts, frames, camera aim', JSON.stringify(f.top) === '[1.2,0.8,0.04]' && JSON.stringify(f.chair) === '[0.45,0.5,0.9]' && f.chair_scale.every((v) => v === 1) && f.grey.every((v) => Math.abs(v - 0.5) < 1e-3) && f.crate_mat === 'Crate_Red' && f.post === 9.1 && JSON.stringify(f.frames) === '[1,48]' && f.cam === 'Cam' && dot > 0.999, res[11].out);
console.log(`\n${pass} passed, ${fail} failed (files in ${box})`);
process.exit(fail ? 1 : 0);

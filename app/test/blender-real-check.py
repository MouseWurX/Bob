# Real Blender check for src/blender-job.py (not part of npm test: it needs Blender). Run it with Blender's Python:
#   blender --background --factory-startup --python test/blender-real-check.py
# or, with Blender as a Python module (pip install bpy; how the cloud checks it):
#   python test/blender-real-check.py
# Makes a scene, looks at it, catches wrong steps, renders with Cycles on the processor and exports every kind.
import importlib.util
import json
import os
import sys
import tempfile

here = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('bj', os.path.join(here, '..', 'src', 'blender-job.py'))
bj = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bj)
box = tempfile.mkdtemp(prefix='bob-blender-real-')
ok = bad = 0


def go(job):
    job['out'] = os.path.join(box, 'out.json')
    with open(os.path.join(box, 'job.json'), 'w') as f:
        json.dump(job, f)
    return bj.main(os.path.join(box, 'job.json'))


def check(name, cond, extra=''):
    global ok, bad
    ok, bad = (ok + 1, bad) if cond else (ok, bad + 1)
    print('%s %s%s' % ('PASS' if cond else 'FAIL', name, '' if cond else ' -> ' + str(extra)[:300]))


s = os.path.join(box, 's.blend')
r = go({'job': 'edit', 'new': True, 'save_to': s, 'changes': [
    {'op': 'add_object', 'kind': 'cube', 'name': 'Box', 'location': [0, 0, 1], 'color': 'red'},
    {'op': 'add_object', 'kind': 'cylinder', 'name': 'Hole', 'size': 0.8, 'height': 3, 'location': [0, 0, 1]},
    {'op': 'add_modifier', 'object': 'Box', 'kind': 'boolean', 'with': 'Hole', 'settings': {'operation': 'difference'}},
    {'op': 'add_modifier', 'object': 'Box', 'kind': 'bevel', 'settings': {'width': 0.05, 'segments': 3}},
    {'op': 'add_object', 'kind': 'camera', 'location': [6, -6, 5]},
    {'op': 'set_camera', 'object': 'Camera', 'look_at': [0, 0, 1]},
    {'op': 'add_object', 'kind': 'light', 'light': 'sun', 'power': 4, 'location': [2, 2, 6]},
    {'op': 'keyframe', 'object': 'Box', 'frame': 1, 'location': [0, 0, 1]},
    {'op': 'keyframe', 'object': 'Box', 'frame': 24, 'location': [0, 0, 3]},
    {'op': 'shade', 'object': 'Box', 'how': 'smooth'}]})
check('a new scene with every kind of step', r['ok'] and len(r['done']) == 10 and os.path.isfile(s), r)
look = go({'job': 'look', 'file': s})
box_o = next((o for o in look.get('objects', []) if o['name'] == 'Box'), {})
check('look sees the objects, material, modifiers and animation', look['ok'] and box_o.get('materials') == ['Box colour'] and [m['kind'] for m in box_o.get('modifiers', [])] == ['boolean', 'bevel'] and box_o.get('animated') and look['camera'] == 'Camera', look)
check('the boolean cutter is hidden in renders', next(o for o in look['objects'] if o['name'] == 'Hole').get('render_hidden') is True)
r = go({'job': 'edit', 'file': s, 'save_to': os.path.join(box, 'x.blend'), 'changes': [{'op': 'move', 'object': 'Box'}]})
check('a step missing its values: the shape to send, nothing saved', not r['ok'] and 'like {"op": "move", "object": "Box", "location": [0, 0, 1]}' in r['error'] and 'Nothing was saved' in r['error'] and not os.path.exists(os.path.join(box, 'x.blend')), r)
r = go({'job': 'edit', 'file': s, 'save_to': os.path.join(box, 'x.blend'), 'changes': [{'op': 'delete', 'object': 'Nope'}]})
check('an object that is not there: lists the ones that are', not r['ok'] and 'Objects: ' in r['error'] and 'Box' in r['error'], r)
r = go({'job': 'edit', 'file': s, 'save_to': os.path.join(box, 's3.blend'), 'changes': [
    {'op': 'set_material', 'object': 'Box', 'color': '#1f5fd6', 'metallic': 0.8},
    {'op': 'duplicate', 'object': 'Box', 'new_name': 'Box2', 'by': [3, 0, 0]},
    {'op': 'parent', 'object': 'Box2', 'to': 'Box'},
    {'op': 'add_object', 'kind': 'text', 'text': 'Hi', 'name': 'Sign'},
    {'op': 'set_text', 'object': 'Sign', 'text': 'Hello'},
    {'op': 'set_render', 'engine': 'eevee', 'width': 1280, 'height': 720},
    {'op': 'set_frames', 'start': 1, 'end': 48},
    {'op': 'rename', 'object': 'Hole', 'new_name': 'Cutter'},
    {'op': 'remove_modifier', 'object': 'Box', 'name': 'Bevel'},
    {'op': 'set_light', 'object': 'Light', 'power': 2, 'color': 'orange'},
    {'op': 'delete', 'object': 'Light'}]})
check('the rest of the steps', r['ok'] and len(r['done']) == 11, r)

# Nov 28 Blender A/B: the jobs the tools failed in every brain family, with the fields the brains sent (after
# blender-tools.js normalises them), on real Blender.
f2 = os.path.join(box, 'ab.blend')
r = go({'job': 'edit', 'new': True, 'save_to': f2, 'changes': [
    {'op': 'add_object', 'kind': 'cube', 'name': 'Grey_A', 'material': 'Grey', 'color': [0.5, 0.5, 0.5]},
    {'op': 'add_object', 'kind': 'cube', 'name': 'Crate', 'material': 'Grey', 'location': [3, 0, 0]},
    {'op': 'add_object', 'kind': 'cube', 'name': 'TableTop', 'dimensions': [1.2, 0.8, 0.04], 'location': [0, 3, 0.73]},
    {'op': 'add_object', 'kind': 'cube', 'name': 'Chair', 'dimensions': [45, 50, 90]},
    {'op': 'apply_scale', 'object': 'Chair'},
    {'op': 'add_object', 'kind': 'cube', 'name': 'Post', 'dimensions': [0.1, 0.1, 1], 'location': [0, -3, 0.5]},
    {'op': 'add_object', 'kind': 'light', 'name': 'Key', 'location': [3, -3, 3]},
    {'op': 'add_object', 'kind': 'light', 'name': 'Fill', 'location': [-3, -2, 2]},
    {'op': 'add_object', 'kind': 'cube', 'name': 'Statue', 'location': [0, 0, 1], 'material': 'Grey'},
    {'op': 'add_object', 'kind': 'camera', 'name': 'Cam', 'location': [1, 8, 1]}]})
check('A/B scene made (dimensions on add_object)', r['ok'], r)
r = go({'job': 'edit', 'file': f2, 'save_to': f2, 'changes': [
    {'op': 'set_material', 'object': 'Crate', 'material': 'Crate_Red', 'color': 'red', 'roughness': 0.8},
    {'op': 'move', 'object': 'Chair', 'scale': [0.01, 0.01, 0.01]},
    {'op': 'apply_scale', 'object': 'Chair'},
    {'op': 'add_modifier', 'object': 'Post', 'kind': 'array', 'count': 10, 'offset': [1, 0, 0]},
    {'op': 'set_light', 'object': 'Key', 'power': 1500},
    {'op': 'set_light', 'object': 'Fill', 'power': 400, 'light': 'area'},
    {'op': 'set_camera', 'object': 'Cam', 'look_at': 'Statue'}]})
check('the A/B steps run', r['ok'], r)
import bpy, mathutils
bpy.ops.wm.open_mainfile(filepath=f2, load_ui=False, use_scripts=False)
O = bpy.data.objects
check('a named material is made and used', O['Crate'].active_material and O['Crate'].active_material.name == 'Crate_Red' and abs(O['Crate'].active_material.roughness - 0.8) < 1e-3, O['Crate'].active_material)
check('the shared Grey stays grey', tuple(round(x, 2) for x in bpy.data.materials['Grey'].diffuse_color[:3]) == (0.5, 0.5, 0.5))
check('dimensions make an exact table top', [round(x, 3) for x in O['TableTop'].dimensions] == [1.2, 0.8, 0.04], list(O['TableTop'].dimensions))
check('apply_scale: 1, 1, 1 and real size', [round(x, 3) for x in O['Chair'].scale] == [1, 1, 1] and [round(x, 2) for x in O['Chair'].dimensions] == [0.45, 0.5, 0.9], (list(O['Chair'].scale), list(O['Chair'].dimensions)))
bpy.context.view_layer.update()
check('array count and offset: 10 posts 1 m apart is 9.1 m', round(O['Post'].dimensions[0], 2) == 9.1, list(O['Post'].dimensions))
check('light power and type are set', round(O['Key'].data.energy) == 1500 and round(O['Fill'].data.energy) == 400 and O['Fill'].data.type == 'AREA')
fwd = O['Cam'].matrix_world.to_quaternion() @ mathutils.Vector((0, 0, -1))
want = (O['Statue'].location - O['Cam'].location).normalized()
check('the camera looks at the statue', fwd.dot(want) > 0.999, (fwd, want))
r = go({'job': 'edit', 'file': f2, 'save_to': os.path.join(box, 'y.blend'), 'changes': [{'op': 'add_object', 'kind': 'cube', 'name': 'Crate'}]})
check('a name that is taken is refused, not made .001', not r['ok'] and 'already an object called "Crate"' in r['error'], r)
r = go({'job': 'edit', 'file': f2, 'save_to': os.path.join(box, 'y.blend'), 'changes': [{'op': 'set_material', 'object': 'Grey_A', 'color': 'blue'}]})
bpy.ops.wm.open_mainfile(filepath=os.path.join(box, 'y.blend'), load_ui=False, use_scripts=False)
check('a colour with no name on a shared material makes its own', r['ok'] and bpy.data.objects['Grey_A'].active_material.name == 'Grey_A colour' and tuple(round(x, 2) for x in bpy.data.materials['Grey'].diffuse_color[:3]) == (0.5, 0.5, 0.5), r)

png = os.path.join(box, 'r.png')
r = go({'job': 'render', 'file': s, 'png': png, 'width': 320, 'height': 180, 'engine': 'cycles', 'samples': 8})
check('render with Cycles on the processor', r['ok'] and os.path.getsize(png) > 1000, r)
for k in ['glb', 'fbx', 'obj', 'stl', 'usd', 'ply']:
    out = os.path.join(box, 's.' + k)
    r = go({'job': 'export', 'file': s, 'to': out, 'kind': k})
    check('export ' + k, r['ok'] and os.path.getsize(out) > 100, r)
print('\n%d passed, %d failed (files in %s)' % (ok, bad, box))
sys.exit(1 if bad else 0)

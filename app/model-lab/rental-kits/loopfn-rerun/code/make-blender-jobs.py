# Blender gather jobs (Nov 30, the owner: "coding and blender" are most of Bob's job). Made by code, never by a brain or
# by Claude's hand: each job is a family (box, colour, move, size, row, camera, light, animate, parent, rename, delete,
# smooth) with random names, sizes, colours and places, on a random starting scene. Every job carries its checks as
# data (scored by blender-train-score.py from the scene Bob left), and a plain right answer in Blender Python that is
# NEVER shown to a brain: --check runs it in a real Blender (bpy, through the Lab's own blender-bridge.py) to prove the job
# sound: the scene as set up fails the checks, and the plain answer passes them.
# The 12 held-out Blender jobs (blender-jobs.mjs) are never touched; jobs whose text is too close to one of them are left out.
#
#   python3 make-blender-jobs.py --out train-blender.jsonl [--n 1500] [--seed 0] [--check --python PY --bridge BRIDGE]
#       [--held HELD_JOBS.jsonl] [--eval-out blender-eval.jsonl --eval-n 100]
#   --eval-out writes our own held-out Blender set from a separate seed range (never trained on; for the A/B).
import argparse, json, math, os, random, re, subprocess, sys

COLORS = {'red': (0.8, 0.05, 0.05), 'blue': (0.05, 0.15, 0.8), 'green': (0.1, 0.6, 0.15), 'yellow': (0.9, 0.8, 0.05),
          'orange': (0.95, 0.4, 0.02), 'purple': (0.45, 0.1, 0.65), 'white': (0.95, 0.95, 0.95), 'black': (0.02, 0.02, 0.02),
          'grey': (0.45, 0.45, 0.45), 'pink': (0.95, 0.45, 0.65), 'brown': (0.4, 0.22, 0.08), 'teal': (0.05, 0.5, 0.5)}
NAMES = ['Crate', 'Barrel', 'Pillar', 'Lamp', 'Table', 'Rock', 'Statue', 'Bench', 'Pedestal', 'Shelf', 'Vase', 'Tower',
         'Block', 'Post', 'Stool', 'Box', 'Plinth', 'Column', 'Drum', 'Ball', 'Cabinet', 'Planter', 'Chest', 'Beam']
NEW_NAMES = ['Platform', 'Wall', 'Step', 'Base', 'Panel', 'Slab', 'Bollard', 'Counter', 'Desk', 'Ramp', 'Bin', 'Locker']
SHAPES = ['cube', 'cylinder', 'sphere']

def r2(x): return round(x, 2)

def scene(rng):
    """A random starting scene: 3-6 objects on the floor, a camera and a light. Returns (python, objects)."""
    n = rng.randint(3, 6); names = rng.sample(NAMES, n); objs = []
    taken = []
    for nm in names:
        for _ in range(50):
            x, y = r2(rng.uniform(-4, 4)), r2(rng.uniform(-4, 4))
            if all(math.hypot(x - a, y - b) > 1.6 for a, b in taken): break
        taken.append((x, y))
        shape = rng.choice(SHAPES)
        w = r2(rng.uniform(0.3, 1.2)); d = w if shape != 'cube' else r2(rng.uniform(0.3, 1.2)); h = w if shape == 'sphere' else r2(rng.uniform(0.3, 2.0))
        col = rng.choice(list(COLORS))
        objs.append({'name': nm, 'shape': shape, 'size': [w, d, h], 'at': [x, y], 'color': col})
    py = ["import bpy, math",
          "for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)",
          "for m in list(bpy.data.materials): bpy.data.materials.remove(m)",
          "def mat(name, rgb):\n    m = bpy.data.materials.new(name); m.use_nodes = True\n    m.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = (*rgb, 1)\n    return m"]
    for o in objs:
        add = {'cube': "bpy.ops.mesh.primitive_cube_add(size=1)", 'cylinder': "bpy.ops.mesh.primitive_cylinder_add(radius=0.5, depth=1)", 'sphere': "bpy.ops.mesh.primitive_uv_sphere_add(radius=0.5)"}[o['shape']]
        w, d, h = o['size']
        py.append(f"{add}\no = bpy.context.active_object; o.name = {o['name']!r}; o.scale = ({w}, {d}, {h}); o.location = ({o['at'][0]}, {o['at'][1]}, {h / 2})\n"
                  f"bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)\no.data.materials.append(mat({(o['color'].title() + ' ' + o['name'])!r}, {COLORS[o['color']]}))")
    py.append("bpy.ops.object.camera_add(location=(9, -9, 6)); c = bpy.context.active_object; c.name = 'Camera'; bpy.context.scene.camera = c\n"
              "c.rotation_euler = (math.radians(65), 0, math.radians(45))")
    py.append("bpy.ops.object.light_add(type='SUN', location=(0, 0, 10)); bpy.context.active_object.name = 'Sun'")
    py.append("bpy.context.scene.frame_start = 1; bpy.context.scene.frame_end = 250")
    return '\n'.join(py) + '\n', objs

M = lambda v, unit: (f'{int(round(v * 100))} cm' if unit == 'cm' else f'{v:g} m')

def family_box(rng, objs):
    nm = rng.choice([x for x in NEW_NAMES if x not in [o['name'] for o in objs]])
    w, d, h = r2(rng.uniform(0.2, 3)), r2(rng.uniform(0.2, 3)), r2(rng.uniform(0.05, 2))
    x, y = r2(rng.uniform(-5, 5)), r2(rng.uniform(-5, 5)); u = rng.choice(['m', 'cm'])
    text = rng.choice([f"In Blender, add a box called {nm} that is {M(w, u)} wide (X), {M(d, u)} deep (Y) and {M(h, u)} tall, sitting on the floor with its centre at x {x:g}, y {y:g}.",
                       f"In Blender: I need a new block named {nm}, {M(w, u)} by {M(d, u)} in plan and {M(h, u)} high. Put it on the ground, centred at ({x:g}, {y:g}).",
                       f"In Blender, make a {M(w, u)} x {M(d, u)} x {M(h, u)} box (X by Y by height), name it {nm}, and place it so it rests on the floor at x={x:g}, y={y:g}."])
    checks = [{'op': 'obj', 'name': nm}, {'op': 'size', 'name': nm, 'dims': [w, d, h], 'tol': 0.02}, {'op': 'floor', 'name': nm}, {'op': 'center_xy', 'name': nm, 'at': [x, y], 'tol': 0.03},
              {'op': 'unchanged', 'names': [o['name'] for o in objs]}]
    ans = f"bpy.ops.mesh.primitive_cube_add(size=1, location=({x}, {y}, {h / 2}))\no = bpy.context.active_object; o.name = {nm!r}; o.scale = ({w}, {d}, {h})\nbpy.ops.object.transform_apply(location=False, rotation=False, scale=True)\n"
    return 'model', text, checks, ans

def family_color(rng, objs):
    o = rng.choice(objs); col = rng.choice([c for c in COLORS if c != o['color']]); mn = rng.choice([None, f"{o['name']}Paint", f"{col.title()}{o['name']}"])
    text = rng.choice([f"In Blender, make the {o['name']} {col}" + (f" with a new material called {mn}." if mn else "."),
                       f"In Blender: change the {o['name']}'s colour to {col}" + (f"; name the material {mn}." if mn else ", and leave everything else alone."),
                       f"In Blender, paint the {o['name'].lower()} {col}" + (f" (use a material named {mn})." if mn else ".")])
    checks = [{'op': 'color', 'name': o['name'], 'color': col, **({'mat': mn} if mn else {})}, {'op': 'unchanged_shape', 'names': [x['name'] for x in objs]}, {'op': 'unchanged', 'names': [x['name'] for x in objs if x is not o]}]
    ans = f"o = bpy.data.objects[{o['name']!r}]\nm = bpy.data.materials.new({(mn or col.title() + ' paint')!r}); m.use_nodes = True\nm.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = (*{COLORS[col]}, 1)\no.data.materials.clear(); o.data.materials.append(m)\n"
    return 'material', text, checks, ans

def family_move(rng, objs):
    o = rng.choice(objs); w, d, h = o['size']
    kind = rng.choice(['to', 'up', 'by'])
    if kind == 'to':
        x, y = r2(rng.uniform(-5, 5)), r2(rng.uniform(-5, 5)); at = [x, y, h / 2]
        text = rng.choice([f"In Blender, move the {o['name']} to x {x:g}, y {y:g}, still standing on the floor.", f"In Blender: put the {o['name']} at ({x:g}, {y:g}) on the ground."])
    elif kind == 'up':
        z = r2(rng.uniform(0.2, 2)); at = [o['at'][0], o['at'][1], h / 2 + z]; u = rng.choice(['m', 'cm'])
        text = rng.choice([f"In Blender, raise the {o['name']} {M(z, u)} straight up.", f"In Blender: lift the {o['name']} by {M(z, u)}, keeping it where it is in X and Y."])
    else:
        dx, dy = r2(rng.uniform(-2, 2)), r2(rng.uniform(-2, 2)); at = [r2(o['at'][0] + dx), r2(o['at'][1] + dy), h / 2]
        text = f"In Blender, slide the {o['name']} {abs(dx):g} m {'+' if dx >= 0 else '-'}X and {abs(dy):g} m {'+' if dy >= 0 else '-'}Y along the floor."
    checks = [{'op': 'world', 'name': o['name'], 'at': at, 'tol': 0.03}, {'op': 'unchanged_shape', 'names': [x['name'] for x in objs]}, {'op': 'unchanged', 'names': [x['name'] for x in objs if x is not o]}]
    ans = f"o = bpy.data.objects[{o['name']!r}]\no.location = ({at[0]}, {at[1]}, {at[2]})\n"
    return 'move', text, checks, ans

def family_size(rng, objs):
    o = rng.choice(objs); w, d, h = o['size']; nh = r2(rng.uniform(0.3, 3)); f = nh / h; u = rng.choice(['m', 'cm'])
    text = rng.choice([f"In Blender, scale the {o['name']} so it's exactly {M(nh, u)} tall, keeping its proportions and leaving it on the floor.",
                       f"In Blender: make the {o['name']} {M(nh, u)} high (same shape, just bigger or smaller), still resting on the ground where it is."])
    checks = [{'op': 'size', 'name': o['name'], 'dims': [r2(w * f), r2(d * f), nh], 'tol': 0.02}, {'op': 'floor', 'name': o['name']}, {'op': 'center_xy', 'name': o['name'], 'at': o['at'], 'tol': 0.03},
              {'op': 'unchanged', 'names': [x['name'] for x in objs if x is not o]}]
    ans = f"o = bpy.data.objects[{o['name']!r}]\no.scale = ({f}, {f}, {f}); o.location.z = {nh / 2}\n"
    return 'scale', text, checks, ans

def family_row(rng, objs):
    o = rng.choice(objs); n = rng.randint(3, 7); w = o['size'][0]; gap = r2(w + rng.uniform(0.2, 1.5))
    text = rng.choice([f"In Blender, make a row of {n} {o['name'].lower()}s along X, {gap:g} m apart centre to centre, starting from the one that's there.",
                       f"In Blender: I want {n} of the {o['name']} in a line along the X axis (the existing one plus copies), spaced {gap:g} m apart."])
    checks = [{'op': 'row', 'name': o['name'], 'n': n, 'gap': gap, 'from': o['at'], 'tol': 0.04}, {'op': 'unchanged', 'names': [x['name'] for x in objs if x is not o]}]
    ans = f"o = bpy.data.objects[{o['name']!r}]\nm = o.modifiers.new('Row', 'ARRAY'); m.count = {n}; m.use_relative_offset = False; m.use_constant_offset = True; m.constant_offset_displace = ({gap}, 0, 0)\n"
    return 'array', text, checks, ans

def family_camera(rng, objs):
    o = rng.choice(objs); x, y, z = r2(rng.uniform(-9, 9)), r2(rng.uniform(-9, 9)), r2(rng.uniform(1, 7))
    if math.hypot(x - o['at'][0], y - o['at'][1]) < 3: x = r2(x + 5)
    text = rng.choice([f"In Blender, put the camera at ({x:g}, {y:g}, {z:g}) and aim it straight at the {o['name']}.",
                       f"In Blender: move the scene camera to x {x:g}, y {y:g}, height {z:g} m, pointing at the middle of the {o['name']}."])
    tgt = [o['at'][0], o['at'][1], o['size'][2] / 2]
    checks = [{'op': 'camera', 'at': [x, y, z], 'target': tgt, 'tol': 0.05, 'aim': 0.99}, {'op': 'unchanged', 'names': [x_['name'] for x_ in objs]}]
    ans = (f"from mathutils import Vector\nc = bpy.context.scene.camera\nc.location = ({x}, {y}, {z})\nbpy.context.view_layer.update()\n"
           f"d = Vector(({tgt[0]}, {tgt[1]}, {tgt[2]})) - c.location\nc.rotation_mode = 'XYZ'; c.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()\n")
    return 'camera', text, checks, ans

def family_light(rng, objs):
    o = rng.choice(objs); t = rng.choice(['POINT', 'SPOT', 'AREA']); wt = rng.choice([100, 250, 500, 800, 1000, 1500]); hgt = r2(rng.uniform(1, 4)); nm = f"{o['name']}Light"
    top = o['size'][2] + hgt
    text = rng.choice([f"In Blender, add a {t.lower()} light named {nm}, {wt} W, {M(hgt, 'm')} above the top of the {o['name']}.",
                       f"In Blender: put a {wt} W {t.lower()} lamp called {nm} directly over the {o['name']}, {hgt:g} m higher than its top."])
    checks = [{'op': 'light', 'name': nm, 'type': t, 'energy': wt, 'at': [o['at'][0], o['at'][1], top], 'tol': 0.05}, {'op': 'unchanged', 'names': [x['name'] for x in objs]}]
    ans = f"bpy.ops.object.light_add(type={t!r}, location=({o['at'][0]}, {o['at'][1]}, {top}))\nl = bpy.context.active_object; l.name = {nm!r}; l.data.energy = {wt}\n"
    return 'light', text, checks, ans

def family_anim(rng, objs):
    o = rng.choice(objs); h = o['size'][2]; f = rng.choice([48, 60, 72, 96, 120, 240]); dx, dy = r2(rng.uniform(-4, 4)), r2(rng.uniform(-4, 4))
    a = [o['at'][0], o['at'][1], h / 2]; b = [r2(o['at'][0] + dx), r2(o['at'][1] + dy), h / 2]
    text = rng.choice([f"In Blender, animate the {o['name']} sliding from where it is to ({b[0]:g}, {b[1]:g}) on the floor, over frames 1 to {f}; make the scene end at frame {f}.",
                       f"In Blender: keyframe the {o['name']} so it moves to x {b[0]:g}, y {b[1]:g} between frame 1 and frame {f}, and set the animation length to {f} frames."])
    checks = [{'op': 'anim', 'name': o['name'], 'from': a, 'to': b, 'frames': [1, f], 'tol': 0.03}, {'op': 'unchanged_shape', 'names': [x['name'] for x in objs]}]
    ans = (f"sc = bpy.context.scene; sc.frame_start = 1; sc.frame_end = {f}\no = bpy.data.objects[{o['name']!r}]\n"
           f"o.location = ({a[0]}, {a[1]}, {a[2]}); o.keyframe_insert('location', frame=1)\no.location = ({b[0]}, {b[1]}, {b[2]}); o.keyframe_insert('location', frame={f})\n")
    return 'animate', text, checks, ans

def family_parent(rng, objs):
    c, p = rng.sample(objs, 2)
    text = rng.choice([f"In Blender, parent the {c['name']} to the {p['name']} without moving either of them.", f"In Blender: make the {p['name']} the parent of the {c['name']}, keeping both where they are."])
    checks = [{'op': 'parent', 'child': c['name'], 'parent': p['name']}, {'op': 'world', 'name': c['name'], 'at': [c['at'][0], c['at'][1], c['size'][2] / 2], 'tol': 0.02},
              {'op': 'unchanged', 'names': [x['name'] for x in objs if x is not c]}]
    ans = f"c = bpy.data.objects[{c['name']!r}]; p = bpy.data.objects[{p['name']!r}]\nmw = c.matrix_world.copy(); c.parent = p; c.matrix_world = mw\n"
    return 'parent', text, checks, ans

def family_rename(rng, objs):
    o = rng.choice(objs); nn = rng.choice([x for x in NEW_NAMES if x not in [y['name'] for y in objs]])
    text = rng.choice([f"In Blender, rename the {o['name']} to {nn}.", f"In Blender: the object called {o['name']} should be called {nn} from now on."])
    checks = [{'op': 'renamed', 'old': o['name'], 'new': nn, 'at': [o['at'][0], o['at'][1], o['size'][2] / 2]}, {'op': 'unchanged', 'names': [x['name'] for x in objs if x is not o]}]
    ans = f"bpy.data.objects[{o['name']!r}].name = {nn!r}\n"
    return 'rename', text, checks, ans

def family_delete(rng, objs):
    col = rng.choice([o['color'] for o in objs]); gone = [o['name'] for o in objs if o['color'] == col]
    if len(gone) == len(objs): return None
    text = rng.choice([f"In Blender, delete every {col} object, and nothing else.", f"In Blender: get rid of all the {col} things in the scene; keep the rest as it is."])
    checks = [{'op': 'gone', 'names': gone}, {'op': 'unchanged', 'names': [o['name'] for o in objs if o['color'] != col]}, {'op': 'obj', 'name': 'Camera'}]
    ans = ''.join(f"bpy.data.objects.remove(bpy.data.objects[{g!r}], do_unlink=True)\n" for g in gone)
    return 'delete', text, checks, ans

def family_smooth(rng, objs):
    o = rng.choice([x for x in objs if x['shape'] != 'cube'] or objs); k = rng.randint(1, 3)
    text = rng.choice([f"In Blender, add a subdivision surface at level {k} to the {o['name']} and shade it smooth.", f"In Blender: smooth the {o['name']}: subdivision modifier, {k} levels in the viewport, smooth shading."])
    checks = [{'op': 'subsurf', 'name': o['name'], 'levels': k}, {'op': 'smooth', 'name': o['name']}, {'op': 'unchanged', 'names': [x['name'] for x in objs if x is not o]}]
    ans = f"o = bpy.data.objects[{o['name']!r}]\nm = o.modifiers.new('Subdivision', 'SUBSURF'); m.levels = {k}\nfor p in o.data.polygons: p.use_smooth = True\n"
    return 'smooth', text, checks, ans

FAMILIES = [(family_box, 3), (family_color, 3), (family_move, 3), (family_size, 2), (family_row, 2), (family_camera, 2), (family_light, 2),
            (family_anim, 2), (family_parent, 1), (family_rename, 1), (family_delete, 1), (family_smooth, 1)]

def touched_by(checks):
    t = set()
    for c in checks:
        if not c['op'].startswith('unchanged') and c['op'] != 'gone': t |= {c.get('name'), c.get('child'), c.get('parent'), c.get('old'), c.get('new')}
        if c['op'] == 'gone': t |= set(c['names'])
        if c['op'] == 'camera': t.add('Camera')
    return t - {None}

def make_job(seed, two=False):
    rng = random.Random(seed)
    setup, objs = scene(rng)
    fams = [f for f, w in FAMILIES for _ in range(w)]
    parts = []
    for _ in range(2 if two else 1):
        for _ in range(20):
            got = rng.choice(fams)(rng, objs)
            if got and two and got[0] in ('delete', 'rename'): continue  # a later ask could name what this one removed
            if got and got[0] not in [p[0] for p in parts] and not (parts and touched_by(got[2]) & touched_by(parts[0][2])): break
        else: return None
        parts.append(got)
    if two:  # two asks in one request; each ask's 'unchanged' only covers what neither ask touches
        touched = touched_by(parts[0][2]) | touched_by(parts[1][2])
        checks = [c for _, _, ch, _ in parts for c in ch if not c['op'].startswith('unchanged')]
        keep = [o['name'] for o in objs if o['name'] not in touched]
        if keep: checks.append({'op': 'unchanged', 'names': keep})
        t1, t2 = parts[0][1], parts[1][1].replace('In Blender, ', '').replace('In Blender: ', '')
        text = f"{t1} Then {t2[0].lower() + t2[1:]}"
        return {'type': parts[0][0] + '+' + parts[1][0], 'text': text, 'setup': setup, 'checks': checks, 'answer': setup.split('\n')[0] + '\n' + parts[0][3] + parts[1][3]}
    kind, text, checks, ans = parts[0]
    return {'type': kind, 'text': text, 'setup': setup, 'checks': checks, 'answer': 'import bpy, math\n' + ans}

def shingles(t, k=8):
    w = re.sub(r'[^a-z0-9 ]', ' ', t.lower()).split()
    return {' '.join(w[i:i + k]) for i in range(max(0, len(w) - k + 1))}

def build(n, base, held_sh):
    rows, close = [], 0
    i = 0
    while len(rows) < n:
        s = base + i; i += 1
        j = make_job(s, two=(s % 5 == 0))
        if not j: continue
        if shingles(j['text']) & held_sh: close += 1; continue
        rows.append({'id': f'blendertrain-{s}', 'job': 'blender', 'type': j['type'], 'key': f'blendertrain-{s}', 'text': j['text'],
                     'blender': {'setup': j['setup']}, 'checks': j['checks'], 'answer': j['answer'], 'source': {'maker': 'make-blender-jobs.py', 'seed': s}})
    return rows, close

# ---- proving jobs sound in a real Blender (the Lab's blender-bridge.py) ----
class Bridge:
    def __init__(self, py, bridge):
        self.p = subprocess.Popen([py, '-u', bridge], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
        while True:  # Blender's own start-up lines, then {"ready": true}
            l = self.p.stdout.readline()
            if not l: raise RuntimeError('Blender did not start')
            if l.strip().startswith('{') and json.loads(l).get('ready'): break
    def ask(self, req):
        self.p.stdin.write(json.dumps(req) + '\n'); self.p.stdin.flush()
        while True:
            l = self.p.stdout.readline()
            if not l: raise RuntimeError('Blender stopped')
            if l.strip().startswith('{'): return json.loads(l)
    def stop(self):
        try: self.p.stdin.close(); self.p.wait(10)
        except Exception: self.p.kill()

def check_sound(rows, py, bridge, score_mod):
    bad = []
    b = Bridge(py, bridge)
    try:
        for r in rows:
            b.ask({'op': 'reset'})
            s = b.ask({'op': 'run', 'code': r['blender']['setup']})
            if not s.get('ok'): bad.append(f"{r['id']}: setup fails: {s.get('error')}"); continue
            before = b.ask({'op': 'dump'})['scene']
            lazy = score_mod.problems(r['checks'], before, before)
            if not lazy: bad.append(f"{r['id']}: the scene as set up already passes")
            a = b.ask({'op': 'run', 'code': r['answer']})
            if not a.get('ok'): bad.append(f"{r['id']}: the plain answer fails to run: {a.get('error')}"); continue
            after = b.ask({'op': 'dump'})['scene']
            got = score_mod.problems(r['checks'], after, before)
            if got: bad.append(f"{r['id']} ({r['type']}): the plain answer fails: {'; '.join(got)}")
    finally: b.stop()
    return bad

if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True); ap.add_argument('--n', type=int, default=1500); ap.add_argument('--seed', type=int, default=0)
    ap.add_argument('--held', help='the held-out Blender jobs (blender-jobs.mjs --out): any job close to one is left out')
    ap.add_argument('--eval-out'); ap.add_argument('--eval-n', type=int, default=100)
    ap.add_argument('--check', action='store_true'); ap.add_argument('--python'); ap.add_argument('--bridge')
    a = ap.parse_args()
    held_sh = set()
    if a.held:
        for l in open(a.held):
            if l.strip(): held_sh |= shingles(json.loads(l)['text'])
    rows, close = build(a.n, 1_000_000 * a.seed, held_sh)
    ev, close2 = build(a.eval_n, 900_000_000, held_sh) if a.eval_out else ([], 0)
    for r in ev: r['id'] = r['key'] = r['id'].replace('blendertrain-', 'blendereval-'); r['held'] = True
    if a.check:
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import blender_train_score as sc
        bad = check_sound(rows + ev, a.python, a.bridge, sc)
        for x in bad[:40]: print('NOT SOUND:', x)
        if bad: print(f'blender jobs: {len(bad)} of {len(rows) + len(ev)} not sound'); sys.exit(1)
        print(f'blender jobs: every job is sound ({len(rows) + len(ev)} checked in a real Blender)')
    with open(a.out, 'w') as f:
        for r in rows: f.write(json.dumps(r) + '\n')
    if a.eval_out:
        with open(a.eval_out, 'w') as f:
            for r in ev: f.write(json.dumps(r) + '\n')
    from collections import Counter
    print(f"blender jobs: {len(rows)} written ({dict(Counter(r['type'].split('+')[0] for r in rows))}; two-part {sum('+' in r['type'] for r in rows)}; left out as close to a held-out job: {close})" + (f"; our own held-out set: {len(ev)}" if ev else ''))

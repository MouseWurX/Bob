import bpy
import bmesh
import math
import random
from mathutils import Vector, Matrix


def _clear_scene():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.materials):
        for item in list(coll):
            if item.users == 0:
                coll.remove(item)


def _mat(name, color, rough=0.75):
    old = bpy.data.materials.get(name)
    if old:
        bpy.data.materials.remove(old)
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        bsdf.inputs["Base Color"].default_value = (color[0], color[1], color[2], 1.0)
        bsdf.inputs["Roughness"].default_value = rough
    return m


def _frame(d):
    up = Vector((0.0, 0.0, 1.0))
    if abs(d.dot(up)) > 0.93:
        up = Vector((1.0, 0.0, 0.0))
    x = d.cross(up).normalized()
    y = d.cross(x).normalized()
    return x, y


def _tube(bm, pts, radii, segs=10, ridge=0.06, seed=0.0, cap=True):
    rings = []
    n = len(pts)
    for i in range(n):
        if i == 0:
            d = pts[1] - pts[0]
        elif i == n - 1:
            d = pts[-1] - pts[-2]
        else:
            d = pts[i + 1] - pts[i - 1]
        d = d.normalized()
        x, y = _frame(d)
        ring = []
        for j in range(segs):
            a = 2.0 * math.pi * j / segs
            mod = 1.0 + ridge * (0.6 * math.sin(a * 5.0 + seed)
                                 + 0.4 * math.sin(a * 11.0 + seed * 2.3))
            r = radii[i] * mod
            ring.append(bm.verts.new(pts[i] + (x * math.cos(a) + y * math.sin(a)) * r))
        rings.append(ring)
    for i in range(n - 1):
        for j in range(segs):
            face = (rings[i][j], rings[i][(j + 1) % segs],
                    rings[i + 1][(j + 1) % segs], rings[i + 1][j])
            try:
                bm.faces.new(face)
            except ValueError:
                pass
    if cap:
        for ring, flip in ((rings[0], True), (rings[-1], False)):
            vs = ring[::-1] if flip else ring
            try:
                bm.faces.new(vs)
            except ValueError:
                pass
    return rings


def _object(name, bm, mats, smooth=False):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    for m in mats:
        me.materials.append(m)
    if smooth:
        for poly in me.polygons:
            poly.use_smooth = True
    return ob


TRUNK_H = 2.6


def trunk_center(t):
    return Vector((0.16 * math.sin(t * 1.8),
                   0.08 * math.sin(t * 2.6 + 0.7),
                   t * TRUNK_H))


def trunk_radius(t):
    return 0.085 + 0.215 * ((1.0 - t) ** 2.0)


def make():
    random.seed(17)
    _clear_scene()

    bark = _mat("Bark", (0.21, 0.13, 0.075), 0.88)
    leaf_a = _mat("LeafGreen", (0.075, 0.30, 0.065), 0.55)
    leaf_b = _mat("LeafGreenDark", (0.035, 0.17, 0.045), 0.62)
    mass = _mat("CanopyMass", (0.028, 0.12, 0.032), 0.85)

    wood = bmesh.new()

    pts, radii = [], []
    steps = 26
    for i in range(steps + 1):
        t = i / steps
        pts.append(trunk_center(t))
        radii.append(trunk_radius(t))
    _tube(wood, pts, radii, segs=16, ridge=0.075, seed=1.3)

    for k in range(6):
        a = k * 2.0 * math.pi / 6.0 + random.uniform(-0.22, 0.22)
        d = Vector((math.cos(a), math.sin(a), 0.0))
        length = random.uniform(0.85, 1.30)
        z0 = random.uniform(0.5, 0.7)
        rp, rr = [], []
        m = 7
        for i in range(m + 1):
            s = i / m
            dist = 0.05 + s * (length - 0.05)
            r = 0.14 * (1.0 - s) + 0.026
            z = z0 * ((1.0 - s) ** 1.7)
            z = max(z, r * 0.8)
            rp.append(Vector((d.x * dist, d.y * dist, z)))
            rr.append(r)
        _tube(wood, rp, rr, segs=10, ridge=0.10, seed=k * 2.1)

    branches = [
        (0.66, 0.45, 1.15, 0.72),
        (0.74, 2.10, 1.00, 0.60),
        (0.81, 3.80, 0.88, 0.50),
        (0.88, 5.20, 0.70, 0.40),
        (0.95, 1.30, 0.45, 0.32),
    ]
    tips = []
    for k, (t, az, hz, vz) in enumerate(branches):
        base = trunk_center(t)
        d = Vector((math.cos(az), math.sin(az), 0.0))
        side = Vector((-d.y, d.x, 0.0))
        bp, br = [], []
        m = 6
        for i in range(m + 1):
            s = i / m
            wob = 0.07 * math.sin(s * 3.0 + k * 1.7) * s
            p = base + d * (hz * s) + Vector((0.0, 0.0, vz * (s ** 1.35))) + side * wob
            bp.append(p)
            br.append(0.078 * (1.0 - s) + 0.022)
        _tube(wood, bp, br, segs=10, ridge=0.05, seed=5.0 + k)
        tips.append(bp[-1])

        for j in range(2):
            idx = int(random.uniform(0.45, 0.75) * m)
            start = bp[idx]
            ta = az + random.uniform(-1.1, 1.1)
            td = Vector((math.cos(ta), math.sin(ta), 0.0))
            tl = random.uniform(0.35, 0.6)
            tp, tr = [], []
            for i in range(4):
                s = i / 3
                tp.append(start + td * (tl * s) + Vector((0.0, 0.0, 0.38 * (s ** 1.4))))
                tr.append(0.030 * (1.0 - s) + 0.008)
            _tube(wood, tp, tr, segs=7, ridge=0.04, seed=9.0 + k * 3.0 + j)

    bmesh.ops.recalc_face_normals(wood, faces=wood.faces[:])
    _object("Tree_Trunk", wood, [bark], smooth=True)

    clusters = []
    for tip in tips[:len(branches)]:
        clusters.append((tip + Vector((0.0, 0.0, 0.18)), Vector((0.78, 0.78, 0.52))))
    clusters.append((trunk_center(1.0) + Vector((0.0, 0.0, 0.75)), Vector((0.85, 0.85, 0.55))))
    clusters.append((trunk_center(0.9) + Vector((0.38, 0.26, 0.42)), Vector((0.58, 0.58, 0.44))))
    clusters.append((trunk_center(0.9) + Vector((-0.32, -0.24, 0.52)), Vector((0.58, 0.58, 0.44))))

    canopy = bmesh.new()

    for c, rr in clusters:
        ret = bmesh.ops.create_icosphere(canopy, subdivisions=2, radius=1.0)
        M = (Matrix.Translation(c)
             @ Matrix.Diagonal((rr.x * 0.72, rr.y * 0.72, rr.z * 0.72, 1.0)))
        bmesh.ops.transform(canopy, matrix=M, verts=ret['verts'])
        for f in ret['verts']:
            pass
        for v in ret['verts']:
            pass
        for v in ret['verts']:
            for f in v.link_faces:
                f.material_index = 2
                f.smooth = True

    local = [Vector((0.0, 0.0, 0.0)),
             Vector((0.42, 0.20, 0.05)),
             Vector((1.0, 0.0, 0.09)),
             Vector((0.42, -0.20, 0.05))]
    mid = Vector((0.5, 0.0, 0.035))

    for c, rr in clusters:
        count = int(1500.0 * rr.x * rr.y * rr.z)
        for _ in range(count):
            u = random.uniform(-1.0, 1.0)
            phi = random.uniform(0.0, 2.0 * math.pi)
            rad = random.random() ** (1.0 / 3.0)
            sx = math.sqrt(max(0.0, 1.0 - u * u))
            dirv = Vector((sx * math.cos(phi), sx * math.sin(phi), u))
            pos = c + Vector((dirv.x * rr.x, dirv.y * rr.y, dirv.z * rr.z)) * rad
            size = random.uniform(0.085, 0.17)
            n = (pos - c)
            n = n.normalized() if n.length > 1e-5 else Vector((0.0, 0.0, 1.0))
            q = n.to_track_quat('Z', 'Y').to_matrix()
            rot = (q @ Matrix.Rotation(random.uniform(0.0, 6.283), 3, 'Z')
                   @ Matrix.Rotation(random.uniform(-0.45, 0.45), 3, 'X'))
            verts = [canopy.verts.new(pos + rot @ ((v - mid) * size)) for v in local]
            try:
                f = canopy.faces.new(verts)
                f.material_index = 0 if random.random() < 0.6 else 1
                f.smooth = False
            except ValueError:
                pass

    _object("Tree_Canopy", canopy, [leaf_a, leaf_b, mass], smooth=False)

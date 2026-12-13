import bpy
import bmesh
import math
from mathutils import Vector


# ---------------------------------------------------------------- helpers

def _clear_scene():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for me in list(bpy.data.meshes):
        if me.users == 0:
            bpy.data.meshes.remove(me)


def _mesh_object(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob


def _delete(ob):
    me = ob.data if ob.type == 'MESH' else None
    bpy.data.objects.remove(ob, do_unlink=True)
    if me is not None and me.users == 0:
        bpy.data.meshes.remove(me)


def _boolean(target, cutter, op='DIFFERENCE'):
    mod = target.modifiers.new(name='bool', type='BOOLEAN')
    mod.operation = op
    mod.object = cutter
    mod.solver = 'EXACT'
    bpy.context.view_layer.objects.active = target
    target.select_set(True)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    target.select_set(False)


def _cylinder(bm, cx, cy, z0, z1, r, seg=96):
    ring_b, ring_t = [], []
    for i in range(seg):
        a = 2.0 * math.pi * i / seg
        x = cx + r * math.cos(a)
        y = cy + r * math.sin(a)
        ring_b.append(bm.verts.new((x, y, z0)))
        ring_t.append(bm.verts.new((x, y, z1)))
    for i in range(seg):
        j = (i + 1) % seg
        bm.faces.new((ring_b[i], ring_b[j], ring_t[j], ring_t[i]))
    bm.faces.new(tuple(reversed(ring_b)))
    bm.faces.new(tuple(ring_t))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)


def _material(name, color):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    if bsdf is not None:
        bsdf.inputs['Base Color'].default_value = (color[0], color[1], color[2], 1.0)
        bsdf.inputs['Metallic'].default_value = 0.85
        bsdf.inputs['Roughness'].default_value = 0.35
    return mat


# ---------------------------------------------------------------- build

def make():
    _clear_scene()

    # ---- L shaped profile (y,z) extruded along x ----
    # base : y 0..40, z 0..4      wall : y 36..40, z 0..50
    bm = bmesh.new()
    profile = [(0.0, 0.0), (40.0, 0.0), (40.0, 50.0),
               (36.0, 50.0), (36.0, 4.0), (0.0, 4.0)]
    v0 = [bm.verts.new((0.0, y, z)) for (y, z) in profile]
    f0 = bm.faces.new(v0)
    res = bmesh.ops.extrude_face_region(bm, geom=[f0])
    for el in res['geom']:
        if isinstance(el, bmesh.types.BMVert):
            el.co.x += 60.0
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bracket = _mesh_object('L_Bracket', bm)

    # ---- two 6 mm round holes in the base: x=15 / x=45, 25 mm from back face (y=15) ----
    for cx in (15.0, 45.0):
        cb = bmesh.new()
        _cylinder(cb, cx, 15.0, -3.0, 8.0, 3.0, 96)
        cutter = _mesh_object('hole_cutter', cb)
        _boolean(bracket, cutter, 'DIFFERENCE')
        _delete(cutter)

    # ---- 20 x 6 mm slot with round ends, centred x=30, z=35, through the wall ----
    r = 3.0
    cz = 35.0
    c_right = 30.0 + (20.0 / 2.0 - r)      # 37.0
    c_left = 30.0 - (20.0 / 2.0 - r)       # 23.0
    seg = 48
    pts = []
    for i in range(seg + 1):                # right cap
        a = -math.pi / 2.0 + math.pi * i / seg
        pts.append((c_right + r * math.cos(a), cz + r * math.sin(a)))
    for i in range(seg + 1):                # left cap
        a = math.pi / 2.0 + math.pi * i / seg
        pts.append((c_left + r * math.cos(a), cz + r * math.sin(a)))

    sb = bmesh.new()
    verts = [sb.verts.new((x, 30.0, z)) for (x, z) in pts]
    face = sb.faces.new(verts)
    res = bmesh.ops.extrude_face_region(sb, geom=[face])
    for el in res['geom']:
        if isinstance(el, bmesh.types.BMVert):
            el.co.y += 16.0
    bmesh.ops.recalc_face_normals(sb, faces=sb.faces)
    slot = _mesh_object('slot_cutter', sb)
    _boolean(bracket, slot, 'DIFFERENCE')
    _delete(slot)

    # ---- clean up + material ----
    bm = bmesh.new()
    bm.from_mesh(bracket.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(bracket.data)
    bm.free()

    for poly in bracket.data.polygons:
        poly.use_smooth = False
    bracket.data.update()

    mat = _material('BracketSteel', (0.58, 0.60, 0.63))
    bracket.data.materials.clear()
    bracket.data.materials.append(mat)

    return bracket

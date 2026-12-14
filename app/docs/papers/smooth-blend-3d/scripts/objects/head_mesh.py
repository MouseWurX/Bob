# Adult head and neck, ordinary Blender mesh code: scaled spheres, booleans for eye sockets, subdivision.
import bpy
from mathutils import Vector
def mat(name, rgb):
    m = bpy.data.materials.new(name); m.use_nodes = True
    m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*rgb, 1); return m
SKIN = mat("skin", (0.85, 0.64, 0.52)); LIP = mat("lip", (0.72, 0.4, 0.38)); WHITE = mat("white", (0.93, 0.92, 0.9))
IRIS = mat("iris", (0.2, 0.32, 0.45)); HAIR = mat("hair", (0.22, 0.14, 0.08))
def ball(c, s, m=SKIN):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=1, location=c)
    o = bpy.context.object; o.scale = s if isinstance(s, tuple) else (s, s, s); o.data.materials.append(m); bpy.ops.object.shade_smooth(); return o
def rod(a, b, r1, r2, m=SKIN):
    a, b = Vector(a), Vector(b); d = b - a
    bpy.ops.mesh.primitive_cone_add(vertices=32, radius1=r1, radius2=r2, depth=d.length, location=(a + b) / 2)
    o = bpy.context.object; o.rotation_euler = d.to_track_quat('Z', 'Y').to_euler(); o.data.materials.append(m); bpy.ops.object.shade_smooth(); return o
def make():
    skull = ball((0, 0.01, 0.04), (0.075, 0.095, 0.095))
    face = ball((0, -0.035, -0.02), (0.06, 0.07, 0.075))
    ball((0, -0.08, -0.08), 0.02)
    rod((0, -0.088, 0.035), (0, -0.108, -0.012), 0.008, 0.011); ball((0, -0.106, -0.015), 0.012)
    ball((0, -0.092, -0.042), (0.022, 0.009, 0.006), LIP); ball((0, -0.089, -0.054), (0.019, 0.009, 0.007), LIP)
    rod((0, 0.02, -0.06), (0, 0.035, -0.15), 0.05, 0.05)
    hair = ball((0, 0.018, 0.058), (0.079, 0.1, 0.092), HAIR)
    cut = ball((0, -0.09, -0.01), (0.2, 0.06, 0.07))           # take the front off the hair cap
    b = hair.modifiers.new("b", 'BOOLEAN'); b.operation = 'DIFFERENCE'; b.object = cut; b.solver = 'EXACT'
    bpy.context.view_layer.objects.active = hair; bpy.ops.object.modifier_apply(modifier="b"); bpy.data.objects.remove(cut)
    for s in (1, -1):
        x = lambda v: v * s
        rod((x(0.045), -0.05, -0.055), (0, -0.075, -0.085), 0.022, 0.02)
        ball((x(0.045), -0.07, 0.0), (0.022, 0.018, 0.016)); rod((0, -0.088, 0.035), (x(0.035), -0.08, 0.04), 0.01, 0.01)
        sock = ball((x(0.032), -0.088, 0.018), 0.017)
        b = face.modifiers.new("b", 'BOOLEAN'); b.operation = 'DIFFERENCE'; b.object = sock; b.solver = 'EXACT'
        bpy.context.view_layer.objects.active = face; bpy.ops.object.modifier_apply(modifier="b"); bpy.data.objects.remove(sock)
        ball((x(0.032), -0.079, 0.018), 0.0125, WHITE); ball((x(0.032), -0.0905, 0.018), (0.0045, 0.0015, 0.0045), IRIS)
        ball((x(0.011), -0.098, -0.02), 0.008); ball((x(0.077), 0.0, 0.012), (0.01, 0.022, 0.032))
# fix after first try: seams between parts showed and the irises stuck out. Join the skin parts into one and smooth it; flatten irises.
_make1 = make
def make():
    _make1()
    skin = [o for o in bpy.data.objects if o.type == 'MESH' and o.data.materials and o.data.materials[0].name == "skin"]
    bpy.ops.object.select_all(action='DESELECT')
    for o in skin: o.select_set(True)
    bpy.context.view_layer.objects.active = skin[0]; bpy.ops.object.join()
    r = skin[0].modifiers.new("remesh", 'REMESH'); r.mode = 'VOXEL'; r.voxel_size = 0.002
    s = skin[0].modifiers.new("smooth", 'CORRECTIVE_SMOOTH'); s.iterations = 6
    bpy.ops.object.shade_smooth()
    for o in bpy.data.objects:
        if o.type == 'MESH' and o.data.materials and o.data.materials[0].name == "iris":
            o.scale.y = 0.0008; o.location.y = -0.0912

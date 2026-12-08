# Standing dog, ordinary Blender mesh code: scaled spheres and cylinders, joined, subdivision smoothing.
import bpy
from mathutils import Vector
def mat(name, rgb):
    m = bpy.data.materials.new(name); m.use_nodes = True
    m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*rgb, 1); return m
FUR = mat("fur", (0.78, 0.6, 0.36)); DARK = mat("dark", (0.05, 0.04, 0.04)); EAR = mat("ear", (0.6, 0.43, 0.24))
def ball(c, s, m=FUR):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=1, location=c)
    o = bpy.context.object; o.scale = s; o.data.materials.append(m); bpy.ops.object.shade_smooth(); return o
def rod(a, b, r1, r2, m=FUR):
    a, b = Vector(a), Vector(b); d = b - a
    bpy.ops.mesh.primitive_cone_add(vertices=24, radius1=r1, radius2=r2, depth=d.length, location=(a + b) / 2)
    o = bpy.context.object; o.rotation_euler = d.to_track_quat('Z', 'Y').to_euler(); o.data.materials.append(m)
    bpy.ops.object.shade_smooth(); return o
def make():
    ball((0, 0.05, 0.5), (0.16, 0.36, 0.16)); ball((0, -0.22, 0.53), (0.15, 0.17, 0.17)); ball((0, 0.3, 0.52), (0.14, 0.15, 0.14))
    rod((0, -0.28, 0.6), (0, -0.4, 0.75), 0.08, 0.065)
    ball((0, -0.42, 0.8), (0.1, 0.1, 0.1)); rod((0, -0.48, 0.77), (0, -0.6, 0.74), 0.055, 0.045)
    ball((0, -0.645, 0.75), (0.022,) * 3, DARK)
    for s in (1, -1):
        x = lambda v: v * s
        ball((x(0.045), -0.5, 0.825), (0.017,) * 3, DARK)
        ball((x(0.085), -0.4, 0.78), (0.025, 0.05, 0.09), EAR)
        rod((x(0.09), -0.24, 0.48), (x(0.085), -0.25, 0.25), 0.05, 0.035); rod((x(0.085), -0.25, 0.25), (x(0.08), -0.24, 0.03), 0.035, 0.03)
        ball((x(0.08), -0.27, 0.025), (0.04, 0.055, 0.025))
        rod((x(0.1), 0.3, 0.48), (x(0.095), 0.36, 0.25), 0.065, 0.04); rod((x(0.095), 0.36, 0.25), (x(0.085), 0.31, 0.03), 0.035, 0.03)
        ball((x(0.085), 0.29, 0.025), (0.04, 0.055, 0.025))
    rod((0, 0.4, 0.56), (0, 0.55, 0.7), 0.035, 0.015)
# fix after first try: the seams between parts showed. Join the fur parts into one skin and smooth it.
_make1 = make
def make():
    _make1()
    fur = [o for o in bpy.data.objects if o.type == 'MESH' and o.data.materials and o.data.materials[0].name == "fur"]
    bpy.ops.object.select_all(action='DESELECT')
    for o in fur: o.select_set(True)
    bpy.context.view_layer.objects.active = fur[0]; bpy.ops.object.join()
    r = fur[0].modifiers.new("remesh", 'REMESH'); r.mode = 'VOXEL'; r.voxel_size = 0.006
    s = fur[0].modifiers.new("smooth", 'CORRECTIVE_SMOOTH'); s.iterations = 8
    bpy.ops.object.shade_smooth()

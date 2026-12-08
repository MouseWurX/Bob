# Tree about 4 m tall, ordinary Blender mesh code: cone trunk, cylinder branches, ico-sphere leaf clumps.
import bpy, math
from mathutils import Vector
def mat(name, rgb):
    m = bpy.data.materials.new(name); m.use_nodes = True
    m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*rgb, 1); return m
def rod(a, b, r1, r2, m):
    a, b = Vector(a), Vector(b); d = b - a
    bpy.ops.mesh.primitive_cone_add(vertices=24, radius1=r1, radius2=r2, depth=d.length, location=(a + b) / 2)
    o = bpy.context.object; o.rotation_euler = d.to_track_quat('Z', 'Y').to_euler(); o.data.materials.append(m); return o
def make():
    bark = mat("bark", (0.32, 0.2, 0.12)); leaf = mat("leaf", (0.22, 0.5, 0.18)); leaf2 = mat("leaf2", (0.3, 0.58, 0.2))
    rod((0, 0, 0), (0, 0, 2.6), 0.22, 0.1, bark)
    for x, y in ((0.55, 0.1), (-0.4, 0.4), (-0.2, -0.55), (0.3, -0.4)):
        rod((0, 0, 0.25), (x, y, 0.0), 0.09, 0.03, bark)
    for a, b, r in (((0, 0, 1.7), (0.9, 0.2, 2.6), 0.08), ((0, 0, 1.9), (-0.8, 0.3, 2.8), 0.07),
                    ((0, 0, 2.1), (0.1, -0.8, 2.9), 0.06), ((0, 0, 2.3), (-0.2, 0.7, 3.1), 0.06)):
        rod(a, b, r, r / 2, bark)
    for c, r, m in (((0, 0, 3.15), (1.0, 1.0, 0.8), leaf), ((0.95, 0.2, 2.75), 0.55, leaf2), ((-0.85, 0.35, 2.9), 0.55, leaf),
                    ((0.15, -0.85, 3.0), 0.5, leaf2), ((-0.25, 0.8, 3.25), 0.5, leaf2), ((0.3, 0.2, 3.85), 0.5, leaf),
                    ((-0.45, -0.4, 3.6), 0.45, leaf2)):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=1, location=c)
        o = bpy.context.object; o.scale = r if isinstance(r, tuple) else (r, r, r)
        dsp = o.modifiers.new("lumpy", 'DISPLACE'); t = bpy.data.textures.new("n", 'CLOUDS'); t.noise_scale = 0.4; dsp.texture = t; dsp.strength = 0.15
        o.data.materials.append(m); bpy.ops.object.shade_smooth()

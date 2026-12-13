# L-bracket, mm. Same spec, ordinary Blender mesh code: cubes + boolean cuts + bevel.
import bpy, math
def cube(name, centre, size):
    bpy.ops.mesh.primitive_cube_add(size=1, location=centre); o = bpy.context.object
    o.scale = size; bpy.ops.object.transform_apply(scale=True); o.name = name; return o
def cyl(centre, r, depth, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=r, depth=depth, location=centre, rotation=rot)
    return bpy.context.object
def boolean(target, tool, op):
    m = target.modifiers.new("b", 'BOOLEAN'); m.operation = op; m.object = tool; m.solver = 'EXACT'
    bpy.context.view_layer.objects.active = target; bpy.ops.object.modifier_apply(modifier=m.name)
    bpy.data.objects.remove(tool)
def make():
    base = cube("bracket", (30, 20, 2), (60, 40, 4))
    wall = cube("wall", (30, 38, 25), (60, 4, 50))
    boolean(base, wall, 'UNION')
    for x in (15, 45):
        boolean(base, cyl((x, 15, 2), 3, 20), 'DIFFERENCE')
    # slot: box plus two round ends
    boolean(base, cube("s", (30, 38, 35), (14, 20, 6)), 'DIFFERENCE')
    for x in (23, 37):
        boolean(base, cyl((x, 38, 35), 3, 20, rot=(math.pi / 2, 0, 0)), 'DIFFERENCE')
    bev = base.modifiers.new("bevel", 'BEVEL'); bev.width = 0.5; bev.segments = 3; bev.limit_method = 'ANGLE'
    mat = bpy.data.materials.new("metal"); mat.use_nodes = True
    mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.3, 0.42, 0.6, 1)
    base.data.materials.clear(); base.data.materials.append(mat)   # booleans left empty material slots
    bpy.ops.object.shade_auto_smooth() if hasattr(bpy.ops.object, "shade_auto_smooth") else None

"""Build one object (blend or mesh version) in Blender and render it.
usage: python run.py <objname> <blend|mesh> <outdir>"""
import sys, os, math, importlib.util, time
import bpy, bmesh, numpy as np
from mathutils import Vector
sys.path.insert(0, os.path.dirname(__file__))
name, kind, out = sys.argv[1], sys.argv[2], sys.argv[3]
here = os.path.dirname(__file__)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene

def load(path):
    spec = importlib.util.spec_from_file_location("m", path); m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m); return m

t0 = time.time()
src = os.path.join(here, "objects", f"{name}_{kind}.py")
m = load(src)
if kind == "blend":
    import sdf
    v, f, vc = sdf.build(m.STEPS, m.BOUNDS, getattr(m, "STEP", 0.5), getattr(m, "MIRROR_X", False))
    me = bpy.data.meshes.new(name); me.from_pydata(v.tolist(), [], f.tolist()); me.update()
    ca = me.color_attributes.new("col", 'FLOAT_COLOR', 'POINT')
    ca.data.foreach_set("color", np.c_[vc, np.ones(len(vc))].ravel().astype(np.float32))
    ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob)
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    mat = bpy.data.materials.new("vc"); mat.use_nodes = True
    nt = mat.node_tree; bsdf = nt.nodes["Principled BSDF"]; at = nt.nodes.new("ShaderNodeVertexColor"); at.layer_name = "col"
    nt.links.new(at.outputs["Color"], bsdf.inputs["Base Color"]); bsdf.inputs["Roughness"].default_value = 0.55
    me.materials.append(mat)
else:
    m.make()  # mesh code builds its own objects and materials in the scene
build_s = time.time() - t0

# apply modifiers so we can count faces and measure
objs = [o for o in sc.objects if o.type == 'MESH']
dg = bpy.context.evaluated_depsgraph_get()
faces = 0; lo = Vector((1e9,)*3); hi = Vector((-1e9,)*3)
for o in objs:
    e = o.evaluated_get(dg); mm = e.to_mesh(); faces += len(mm.polygons)
    for vv in mm.vertices:
        w = o.matrix_world @ vv.co; lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
    e.to_mesh_clear()
size = hi - lo; ctr = (hi + lo) / 2; rad = size.length / 2

# export the evaluated mesh for measuring
bpy.ops.object.select_all(action='DESELECT')
for o in objs: o.select_set(True)
os.makedirs(out, exist_ok=True)
bpy.ops.wm.stl_export(filepath=os.path.join(out, f"{name}_{kind}.stl"), export_selected_objects=True, apply_modifiers=True)

# scene: floor, lights, camera
bpy.ops.mesh.primitive_plane_add(size=rad * 30, location=(ctr.x, ctr.y, lo.z))
fl = sc.objects[-1] if sc.objects[-1].type == 'MESH' else bpy.context.object
fm = bpy.data.materials.new("floor"); fm.use_nodes = True
fm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.55, 0.55, 0.53, 1)
bpy.context.object.data.materials.append(fm)
w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
w.node_tree.nodes["Background"].inputs[0].default_value = (0.85, 0.88, 0.92, 1); w.node_tree.nodes["Background"].inputs[1].default_value = 0.35
for loc, en in (((1, -1, 1.4), 2.2), ((-1.2, -0.3, 0.8), 0.5), ((0.2, 1.2, 1.0), 0.8)):
    ld = bpy.data.lights.new("l", 'SUN'); ld.energy = en; ld.angle = 0.15
    lo_ = bpy.data.objects.new("l", ld); sc.collection.objects.link(lo_)
    lo_.rotation_euler = Vector(loc).to_track_quat('Z', 'Y').to_euler()
cd = bpy.data.cameras.new("c"); cd.lens = 50; cam = bpy.data.objects.new("c", cd); sc.collection.objects.link(cam); sc.camera = cam
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 48
try: sc.cycles.use_denoising = True
except Exception: pass
sc.render.resolution_x = sc.render.resolution_y = 640
sc.view_settings.view_transform = 'AgX'
VIEWS = {"bracket": {"a": (35, 25), "b": (200, 30)}, "tree": {"a": (20, 12), "b": (110, 30)}, "dog": {"a": (65, 15), "b": (20, 20)}, "head": {"a": (25, 8), "b": (80, 5)}}
views = VIEWS.get(name, {"a": (35, 20)})  # name: (azimuth deg from front, elevation)
for vn, (az, el, *_) in views.items():
    az = math.radians(az); el = math.radians(el); dist = rad / math.tan(math.radians(18)) * 1.05
    d = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
    cam.location = ctr + d * dist
    cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = os.path.join(out, f"{name}_{kind}_{vn}.png")
    bpy.ops.render.render(write_still=True)
with open(os.path.join(out, f"{name}_{kind}.txt"), "w") as fh:
    src_txt = open(src).read()
    fh.write(f"faces {faces}\nsize {size.x:.2f} {size.y:.2f} {size.z:.2f}\nbuild_s {build_s:.1f}\nscript_lines {len([l for l in src_txt.splitlines() if l.strip() and not l.strip().startswith('#')])}\n")
print("DONE", name, kind, faces, tuple(round(x,2) for x in size))

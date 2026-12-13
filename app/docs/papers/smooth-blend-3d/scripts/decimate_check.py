import sys, os, importlib.util, numpy as np
S, name, ratio, out = sys.argv[1], sys.argv[2], float(sys.argv[3]), sys.argv[4]
sys.path.insert(0, S)
import bpy, sdf, trimesh
bpy.ops.wm.read_factory_settings(use_empty=True)
spec = importlib.util.spec_from_file_location("m", os.path.join(S, "objects", f"{name}_blend.py")); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
v, f, vc = sdf.build(m.STEPS, m.BOUNDS, getattr(m, "STEP", 0.5), getattr(m, "MIRROR_X", False))
me = bpy.data.meshes.new(name); me.from_pydata(v.tolist(), [], f.tolist()); me.update()
ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
d = ob.modifiers.new("dec", 'DECIMATE'); d.ratio = ratio
dg = bpy.context.evaluated_depsgraph_get(); e = ob.evaluated_get(dg); mm = e.to_mesh()
V = np.array([x.co[:] for x in mm.vertices]); F = np.array([p.vertices[:] for p in mm.polygons])
e.to_mesh_clear()
orig = trimesh.Trimesh(v, f, process=False); dec = trimesh.Trimesh(V, F); dec.merge_vertices(); orig.merge_vertices()
big = max(orig.extents)
_, d1, _ = trimesh.proximity.closest_point(orig, dec.sample(20000)); _, d2, _ = trimesh.proximity.closest_point(dec, orig.sample(20000)); dist = np.r_[d1, d2]
print(f"{name} ratio {ratio} faces {len(f)} -> {len(F)} max_err {dist.max():.4g} ({100*dist.max()/big:.2f}% of size) mean_err {dist.mean():.3g} watertight {dec.is_watertight} orig_watertight {orig.is_watertight}")
if name == 'bracket': dec.export(os.path.join(out, 'bracket_blend.stl'))

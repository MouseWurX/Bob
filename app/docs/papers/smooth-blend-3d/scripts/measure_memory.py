import sys, os, resource, time, importlib.util
S = sys.argv[1]; name, kind = sys.argv[2], sys.argv[3]
sys.path.insert(0, S)
def rss_mb():
    for l in open('/proc/self/status'):
        if l.startswith('VmRSS'): return int(l.split()[1]) / 1024
import bpy, numpy as np
bpy.ops.wm.read_factory_settings(use_empty=True)
if kind == 'blend': import sdf
base = rss_mb()
spec = importlib.util.spec_from_file_location("m", os.path.join(S, "objects", f"{name}_{kind}.py")); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
t = time.time()
if kind == 'blend':
    v, f, vc = sdf.build(m.STEPS, m.BOUNDS, getattr(m, "STEP", 0.5), getattr(m, "MIRROR_X", False))
    me = bpy.data.meshes.new(name); me.from_pydata(v.tolist(), [], f.tolist()); me.update()
    lo = np.array(m.BOUNDS[0]); hi = np.array(m.BOUNDS[1]); n = np.prod(np.floor((hi - lo) / m.STEP) + 1)
else:
    m.make(); n = 0
    dg = bpy.context.evaluated_depsgraph_get()
    for o in bpy.context.scene.objects:
        if o.type == 'MESH': e = o.evaluated_get(dg); e.to_mesh(); e.to_mesh_clear()
peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024
print(f"{name} {kind} base_mb {base:.0f} peak_mb {peak:.0f} added_mb {peak-base:.0f} grid_points {int(n)} secs {time.time()-t:.1f}")

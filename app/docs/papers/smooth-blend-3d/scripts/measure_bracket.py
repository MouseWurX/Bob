import sys, numpy as np, trimesh
D = sys.argv[1]
def thick(m, origin, d):
    locs, _, _ = m.ray.intersects_location([origin], [d]); t = np.sort((locs - origin) @ np.array(d)); return t[1] - t[0] if len(t) > 1 else float('nan')
for k in ("blend", "mesh"):
    m = trimesh.load(f"{D}/bracket_{k}.stl"); m.merge_vertices()
    lo, hi = m.bounds; sz = hi - lo
    s = m.section(plane_origin=(0, 0, 2), plane_normal=(0, 0, 1)); P = np.vstack([e for e in s.discrete])
    hole = [2 * np.median(np.linalg.norm(P[:, :2] - (x, 15), axis=1)[np.linalg.norm(P[:, :2] - (x, 15), axis=1) < 5]) for x in (15, 45)]
    slot_w = thick(m, np.array([30.0, 38, 35]), (1, 0, 0)) + thick(m, np.array([30.0, 38, 35]), (-1, 0, 0))
    # distance from slot centre to slot edge each way
    def edge(o, d):
        locs, _, _ = m.ray.intersects_location([o], [d]); return np.min((locs - o) @ np.array(d))
    o = np.array([30.0, 38, 35]); sw = edge(o, (1, 0, 0)) + edge(o, (-1, 0, 0)); sh = edge(o, (0, 0, 1)) + edge(o, (0, 0, -1))
    wall = thick(m, np.array([30.0, -10, 20]), (0, 1, 0)); base = thick(m, np.array([30.0, 5, -10]), (0, 0, 1))
    print(f"{k}: size {sz[0]:.2f} x {sz[1]:.2f} x {sz[2]:.2f} (want 60 x 40 x 50) | holes {hole[0]:.2f}, {hole[1]:.2f} (want 6) | "
          f"slot {sw:.2f} x {sh:.2f} (want 20 x 6) | wall {wall:.2f}, base {base:.2f} (want 4) | closed solid {m.is_watertight}")

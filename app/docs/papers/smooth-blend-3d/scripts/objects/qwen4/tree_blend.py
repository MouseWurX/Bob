from sdf import sphere, ellipsoid, box, capsule, cylinder, torus
import math

STEP = 0.011
BOUNDS = ((-1.90, -1.90, -0.30), (1.90, 1.90, 4.30))
MIRROR_X = False

BARK    = (0.34, 0.22, 0.14)
BARK_D  = (0.27, 0.17, 0.11)
LEAF_A  = (0.19, 0.41, 0.16)
LEAF_B  = (0.26, 0.50, 0.19)
LEAF_C  = (0.15, 0.35, 0.13)

STEPS = []
STEPS.append(dict(op='add', shape=capsule((0.00,  0.00, 0.00), (0.07,  0.03, 1.05), 0.34, 0.23), blend=0.0, colour=BARK))
STEPS.append(dict(op='add', shape=capsule((0.07,  0.03, 0.95), (0.02, -0.03, 1.90), 0.23, 0.16), blend=0.07, colour=BARK))
STEPS.append(dict(op='add', shape=capsule((0.02, -0.03, 1.80), (-0.06, 0.05, 2.55), 0.16, 0.10), blend=0.07, colour=BARK))
STEPS.append(dict(op='add', shape=ellipsoid((0.0, 0.0, 0.05), (1.05, 1.00, 0.40)), blend=0.14, colour=BARK))
ROOT_ANGLES = (12, 68, 133, 197, 252, 311)
ROOT_LENS   = (1.05, 0.88, 1.08, 0.92, 1.02, 0.84)
for ang_deg, ln in zip(ROOT_ANGLES, ROOT_LENS):
    a = math.radians(ang_deg)
    STEPS.append(dict(op='add', shape=capsule((0.0, 0.0, 0.55), (math.cos(a) * ln, math.sin(a) * ln, 0.0), 0.15, 0.02), blend=0.11, colour=BARK_D))
STEPS.append(dict(op='add', shape=capsule((0.06, 0.02, 1.50), (0.98, -0.58, 2.52), 0.115, 0.035), blend=0.08, colour=BARK))
STEPS.append(dict(op='add', shape=capsule((0.02, 0.04, 1.80), (-0.92, 0.52, 2.70), 0.105, 0.03), blend=0.08, colour=BARK))
STEPS.append(dict(op='add', shape=capsule((0.00, -0.02, 2.10), (0.40, 0.92, 3.02), 0.09, 0.028), blend=0.08, colour=BARK))
STEPS.append(dict(op='add', shape=capsule((-0.02, 0.02, 2.30), (-0.34, -0.88, 3.05), 0.09, 0.028), blend=0.08, colour=BARK))
STEPS.append(dict(op='add', shape=capsule((-0.05, 0.04, 2.45), (0.06, 0.10, 3.20), 0.085, 0.025), blend=0.08, colour=BARK))
STEPS.append(dict(op='cut', shape=box((0.0, 0.0, -1.50), (8.0, 8.0, 3.0)), blend=0.0, colour=BARK))
STEPS.append(dict(op='add', shape=ellipsoid((0.00,  0.00, 3.15), (1.35, 1.30, 0.95)), blend=0.22, colour=LEAF_A))
STEPS.append(dict(op='add', shape=ellipsoid(( 0.75, -0.35, 2.88), (0.78, 0.72, 0.60)), blend=0.20, colour=LEAF_B))
STEPS.append(dict(op='add', shape=ellipsoid((-0.72,  0.42, 2.92), (0.72, 0.76, 0.60)), blend=0.20, colour=LEAF_C))
STEPS.append(dict(op='add', shape=ellipsoid(( 0.12,  0.78, 3.02), (0.70, 0.70, 0.55)), blend=0.20, colour=LEAF_B))
STEPS.append(dict(op='add', shape=ellipsoid((-0.16, -0.78, 3.00), (0.70, 0.66, 0.55)), blend=0.20, colour=LEAF_A))
STEPS.append(dict(op='add', shape=ellipsoid(( 0.05,  0.02, 3.58), (0.88, 0.82, 0.42)), blend=0.22, colour=LEAF_B))
STEPS.append(dict(op='add', shape=ellipsoid(( 0.42,  0.26, 3.40), (0.60, 0.58, 0.40)), blend=0.16, colour=LEAF_C))
STEPS.append(dict(op='add', shape=ellipsoid((-0.48, -0.18, 3.36), (0.55, 0.60, 0.38)), blend=0.16, colour=LEAF_A))
STEPS.append(dict(op='add', shape=sphere((0.30, -0.55, 3.42), 0.42), blend=0.14, colour=LEAF_B))
STEPS.append(dict(op='add', shape=sphere((-0.36, 0.44, 3.44), 0.40), blend=0.14, colour=LEAF_C))
STEPS.append(dict(op='paint', shape=ellipsoid((0.00, 0.00, 3.15), (1.36, 1.31, 0.96)), colour=LEAF_A))

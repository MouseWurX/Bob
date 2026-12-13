# Tree about 4 m tall: tapered trunk, roots, four branches, leafy clumps.
from sdf import capsule, sphere, ellipsoid
STEP = 0.025
BOUNDS = ((-2.2, -2.2, -0.1), (2.2, 2.2, 4.6))
BARK = (0.32, 0.2, 0.12); LEAF = (0.22, 0.5, 0.18); LEAF2 = (0.3, 0.58, 0.2)
STEPS = [
    dict(op="add", shape=capsule((0, 0, -0.2), (0, 0, 2.6), 0.22, 0.1), colour=BARK),
    # roots flare into the trunk
    *[dict(op="add", shape=capsule((0, 0, 0.25), (x, y, -0.05), 0.09, 0.03), blend=0.15, colour=BARK)
      for x, y in ((0.55, 0.1), (-0.4, 0.4), (-0.2, -0.55), (0.3, -0.4))],
    # branches
    dict(op="add", shape=capsule((0, 0, 1.7), (0.9, 0.2, 2.6), 0.08, 0.04), blend=0.12, colour=BARK),
    dict(op="add", shape=capsule((0, 0, 1.9), (-0.8, 0.3, 2.8), 0.07, 0.035), blend=0.12, colour=BARK),
    dict(op="add", shape=capsule((0, 0, 2.1), (0.1, -0.8, 2.9), 0.06, 0.03), blend=0.12, colour=BARK),
    dict(op="add", shape=capsule((0, 0, 2.3), (-0.2, 0.7, 3.1), 0.06, 0.03), blend=0.12, colour=BARK),
    # leafy clumps, blended softly into one canopy
    dict(op="add", shape=ellipsoid((0, 0, 3.15), (1.0, 1.0, 0.8)), blend=0.3, colour=LEAF),
    dict(op="add", shape=sphere((0.95, 0.2, 2.75), 0.55), blend=0.3, colour=LEAF2),
    dict(op="add", shape=sphere((-0.85, 0.35, 2.9), 0.55), blend=0.3, colour=LEAF),
    dict(op="add", shape=sphere((0.15, -0.85, 3.0), 0.5), blend=0.3, colour=LEAF2),
    dict(op="add", shape=sphere((-0.25, 0.8, 3.25), 0.5), blend=0.3, colour=LEAF2),
    dict(op="add", shape=sphere((0.3, 0.2, 3.85), 0.5), blend=0.3, colour=LEAF),
    dict(op="add", shape=sphere((-0.45, -0.4, 3.6), 0.45), blend=0.3, colour=LEAF2),
]

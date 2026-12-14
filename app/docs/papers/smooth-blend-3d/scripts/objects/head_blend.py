# Adult head and neck, life size (metres), facing -y. Built for the right side, mirrored.
from sdf import capsule, sphere, ellipsoid, torus
STEP = 0.0025
MIRROR_X = True
BOUNDS = ((-0.11, -0.14, -0.12), (0.11, 0.13, 0.14))
SKIN = (0.85, 0.64, 0.52); LIP = (0.72, 0.4, 0.38); WHITE = (0.93, 0.92, 0.9); IRIS = (0.2, 0.32, 0.45); HAIR = (0.22, 0.14, 0.08)
STEPS = [
    # third try: hair first. A cut carves everything ABOVE it in the list, so the hairline cut must come before the face.
    dict(op="add", shape=ellipsoid((0, 0.018, 0.05), (0.078, 0.1, 0.094)), colour=HAIR),               # short hair, a little thicker than the skull
    dict(op="cut", shape=ellipsoid((0, -0.1, 0.0), (0.09, 0.07, 0.065)), blend=0.004),                 # hairline
    dict(op="add", shape=ellipsoid((0, 0.01, 0.04), (0.075, 0.095, 0.095)), colour=SKIN),            # skull
    dict(op="add", shape=ellipsoid((0, -0.035, -0.02), (0.06, 0.07, 0.075)), blend=0.03, colour=SKIN),  # face mass
    dict(op="add", shape=capsule((0.045, -0.05, -0.055), (0, -0.075, -0.085), 0.022), blend=0.025, colour=SKIN),  # jaw line to chin
    dict(op="add", shape=sphere((0, -0.08, -0.08), 0.02), blend=0.015, colour=SKIN),                  # chin
    dict(op="add", shape=ellipsoid((0.045, -0.07, 0.0), (0.022, 0.018, 0.016)), blend=0.02, colour=SKIN),  # cheekbone
    dict(op="add", shape=capsule((0.0, -0.088, 0.035), (0.035, -0.08, 0.04), 0.01), blend=0.012, colour=SKIN),  # brow ridge
    dict(op="cut", shape=sphere((0.032, -0.088, 0.018), 0.017), blend=0.01),                           # eye socket
    dict(op="add", shape=sphere((0.032, -0.079, 0.018), 0.0125), colour=WHITE),                        # eyeball
    dict(op="paint", shape=sphere((0.032, -0.093, 0.018), 0.0055), colour=IRIS),                       # iris (colour only)
    dict(op="add", shape=capsule((0, -0.09, 0.03), (0, -0.108, -0.012), 0.008, 0.011), blend=0.01, colour=SKIN),  # nose bridge
    dict(op="add", shape=sphere((0, -0.106, -0.015), 0.012), blend=0.006, colour=SKIN),               # nose tip
    dict(op="add", shape=sphere((0.011, -0.098, -0.02), 0.008), blend=0.006, colour=SKIN),            # nostril wing
    dict(op="add", shape=ellipsoid((0, -0.092, -0.042), (0.022, 0.009, 0.006)), blend=0.004, colour=LIP),  # upper lip
    dict(op="add", shape=ellipsoid((0, -0.089, -0.054), (0.019, 0.009, 0.007)), blend=0.004, colour=LIP),  # lower lip
    dict(op="add", shape=ellipsoid((0.077, 0.0, 0.012), (0.01, 0.022, 0.032)), blend=0.01, colour=SKIN),  # ear
    dict(op="cut", shape=ellipsoid((0.085, 0.0, 0.012), (0.004, 0.012, 0.02)), blend=0.004),           # ear hollow
    dict(op="add", shape=capsule((0, 0.02, -0.06), (0, 0.035, -0.13), 0.05), blend=0.03, colour=SKIN),  # neck
    dict(op="paint", shape=sphere((0.032, -0.079, 0.018), 0.0127), colour=WHITE),
    dict(op="paint", shape=sphere((0.032, -0.093, 0.018), 0.0055), colour=IRIS),
]

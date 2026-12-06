# Standing dog (lab-like), about 0.6 m tall at the shoulder, facing -y. Built for the right side, mirrored to the left.
from sdf import capsule, sphere, ellipsoid
STEP = 0.008
MIRROR_X = True
BOUNDS = ((-0.3, -0.75, -0.02), (0.3, 0.6, 0.95))
FUR = (0.78, 0.6, 0.36); DARK = (0.05, 0.04, 0.04); TONGUE = (0.85, 0.35, 0.4)
STEPS = [
    dict(op="add", shape=ellipsoid((0, 0.05, 0.5), (0.16, 0.36, 0.16)), colour=FUR),                 # body
    dict(op="add", shape=ellipsoid((0, -0.22, 0.53), (0.15, 0.17, 0.17)), blend=0.08, colour=FUR),     # chest
    dict(op="add", shape=ellipsoid((0, 0.3, 0.52), (0.14, 0.15, 0.14)), blend=0.08, colour=FUR),       # hips
    dict(op="add", shape=capsule((0, -0.28, 0.6), (0, -0.4, 0.75), 0.08, 0.065), blend=0.06, colour=FUR),  # neck
    dict(op="add", shape=sphere((0, -0.42, 0.8), 0.1), blend=0.05, colour=FUR),                        # skull
    dict(op="add", shape=capsule((0, -0.48, 0.77), (0, -0.6, 0.74), 0.055, 0.045), blend=0.04, colour=FUR),  # muzzle
    dict(op="add", shape=sphere((0, -0.645, 0.75), 0.022), blend=0.01, colour=DARK),                   # nose
    dict(op="add", shape=sphere((0.045, -0.5, 0.825), 0.017), colour=DARK),                            # eye
    dict(op="add", shape=ellipsoid((0.085, -0.4, 0.78), (0.025, 0.05, 0.09)), blend=0.02, colour=(0.6, 0.43, 0.24)),  # floppy ear
    # front leg
    dict(op="add", shape=capsule((0.09, -0.24, 0.48), (0.085, -0.25, 0.25), 0.05, 0.035), blend=0.05, colour=FUR),
    dict(op="add", shape=capsule((0.085, -0.25, 0.25), (0.08, -0.24, 0.03), 0.035, 0.03), blend=0.02, colour=FUR),
    dict(op="add", shape=ellipsoid((0.08, -0.27, 0.025), (0.04, 0.055, 0.025)), blend=0.02, colour=FUR),
    # back leg, bent backwards at the hock
    dict(op="add", shape=capsule((0.1, 0.3, 0.48), (0.095, 0.36, 0.25), 0.065, 0.04), blend=0.05, colour=FUR),
    dict(op="add", shape=capsule((0.095, 0.36, 0.25), (0.085, 0.31, 0.03), 0.035, 0.03), blend=0.02, colour=FUR),
    dict(op="add", shape=ellipsoid((0.085, 0.29, 0.025), (0.04, 0.055, 0.025)), blend=0.02, colour=FUR),
    # tail
    dict(op="add", shape=capsule((0, 0.4, 0.56), (0, 0.55, 0.7), 0.035, 0.015), blend=0.04, colour=FUR),
]

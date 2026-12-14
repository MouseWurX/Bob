from sdf import sphere, ellipsoid, box, capsule, cylinder, torus

# 0.15 mm grid (1/400 of the 60 mm overall size)
STEP = 0.15

# A little larger than the finished part: x 0..60, y 0..40, z 0..50
BOUNDS = ((-1.0, -1.0, -1.0), (61.0, 41.0, 51.0))

MIRROR_X = False

STEPS = [
    # base plate: 60 x 40 x 4, bottom face on z = 0
    dict(op='add', shape=box((30, 20, 2), (60, 40, 4), round=0),
         blend=0, colour=(0.72, 0.74, 0.77)),

    # back wall: 4 thick, back face at y = 40, top at z = 50
    dict(op='add', shape=box((30, 38, 25), (60, 4, 50), round=0),
         blend=0, colour=(0.72, 0.74, 0.77)),

    # two 6 mm holes through the base, 25 mm from the back face (y = 15)
    dict(op='cut', shape=cylinder((15, 15, -2), (15, 15, 6), 3),
         blend=0, colour=(0.72, 0.74, 0.77)),
    dict(op='cut', shape=cylinder((45, 15, -2), (45, 15, 6), 3),
         blend=0, colour=(0.72, 0.74, 0.77)),

    # 20 x 6 slot through the wall, centred x = 30, z = 35:
    # round ends (r = 3) at x = 23 and x = 37, plus the straight middle
    dict(op='cut', shape=cylinder((23, 28, 35), (23, 48, 35), 3),
         blend=0, colour=(0.72, 0.74, 0.77)),
    dict(op='cut', shape=cylinder((37, 28, 35), (37, 48, 35), 3),
         blend=0, colour=(0.72, 0.74, 0.77)),
    dict(op='cut', shape=box((30, 38, 35), (14, 20, 6), round=0),
         blend=0, colour=(0.72, 0.74, 0.77)),
]

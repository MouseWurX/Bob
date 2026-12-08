# L-bracket, mm. 60 wide (x), 40 deep (y), 50 tall (z), 4 thick. Back wall at y=36..40.
# Two 6 mm holes in the base at x=15,45, 25 mm from the back. 20 x 6 slot in the wall, centred x=30, z=35.
from sdf import box, cylinder
STEP = 0.25
BOUNDS = ((-3, -3, -3), (63, 43, 53))
GREY = (0.3, 0.42, 0.6)
STEPS = [
    dict(op="add", shape=box((30, 20, 2), (60, 40, 4)), colour=GREY),
    dict(op="add", shape=box((30, 38, 25), (60, 4, 50)), blend=3, colour=GREY),   # wall, 3 mm fillet where it meets the base
    dict(op="cut", shape=cylinder((15, 15, -5), (15, 15, 10), 3)),
    dict(op="cut", shape=cylinder((45, 15, -5), (45, 15, 10), 3)),
    dict(op="cut", shape=box((30, 38, 35), (20, 20, 6), round=2.999)),             # slot with round ends
]
# fix after first try: the 3 mm blend bulged the outside edges by 0.75 mm. Trim to the exact outer size.
STEPS.append(dict(op="keep", shape=box((30, 20, 25), (60, 40, 50))))

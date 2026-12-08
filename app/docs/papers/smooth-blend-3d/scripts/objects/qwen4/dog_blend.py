from sdf import sphere, ellipsoid, box, capsule, cylinder, torus

STEP = 0.0035
BOUNDS = ((-0.23, -0.76, -0.03), (0.23, 0.74, 0.95))
MIRROR_X = True

FUR     = (0.83, 0.61, 0.29)
FUR_DK  = (0.70, 0.48, 0.23)
CREAM   = (0.93, 0.83, 0.62)
NOSE    = (0.11, 0.10, 0.10)
EYE     = (0.16, 0.10, 0.06)

STEPS = [
    dict(op='add', shape=ellipsoid((0.00, 0.03, 0.55), (0.160, 0.300, 0.190)),
         blend=0.0,  colour=FUR),
    dict(op='add', shape=ellipsoid((0.00, -0.16, 0.53), (0.165, 0.160, 0.200)),
         blend=0.08, colour=FUR),
    dict(op='add', shape=ellipsoid((0.00, 0.27, 0.55), (0.150, 0.150, 0.180)),
         blend=0.08, colour=FUR),
    dict(op='add', shape=capsule((0.00, -0.24, 0.60), (0.00, -0.40, 0.79), 0.115, 0.090),
         blend=0.09, colour=FUR),
    dict(op='add', shape=ellipsoid((0.00, -0.46, 0.80), (0.105, 0.130, 0.100)),
         blend=0.06, colour=FUR),
    dict(op='add', shape=ellipsoid((0.00, -0.575, 0.765), (0.062, 0.105, 0.058)),
         blend=0.05, colour=FUR),
    dict(op='add', shape=ellipsoid((0.00, -0.668, 0.782), (0.036, 0.030, 0.028)),
         blend=0.012, colour=NOSE),
    dict(op='add', shape=sphere((0.060, -0.552, 0.828), 0.019),
         blend=0.008, colour=EYE),
    dict(op='add', shape=ellipsoid((0.093, -0.440, 0.765), (0.030, 0.068, 0.090)),
         blend=0.045, colour=FUR),
    dict(op='add', shape=capsule((0.098, -0.195, 0.46), (0.105, -0.215, 0.26), 0.062, 0.050),
         blend=0.06, colour=FUR),
    dict(op='add', shape=capsule((0.105, -0.215, 0.28), (0.105, -0.225, 0.09), 0.048, 0.042),
         blend=0.035, colour=FUR),
    dict(op='add', shape=ellipsoid((0.105, -0.255, 0.047), (0.055, 0.085, 0.047)),
         blend=0.030, colour=FUR),
    dict(op='add', shape=ellipsoid((0.115, 0.235, 0.45), (0.070, 0.115, 0.145)),
         blend=0.07, colour=FUR),
    dict(op='add', shape=capsule((0.125, 0.270, 0.32), (0.132, 0.300, 0.13), 0.050, 0.040),
         blend=0.045, colour=FUR),
    dict(op='add', shape=ellipsoid((0.130, 0.265, 0.047), (0.052, 0.082, 0.047)),
         blend=0.030, colour=FUR),
    dict(op='add', shape=capsule((0.00, 0.38, 0.60), (0.00, 0.50, 0.56), 0.052, 0.045),
         blend=0.06, colour=FUR),
    dict(op='add', shape=capsule((0.00, 0.50, 0.56), (0.00, 0.66, 0.45), 0.045, 0.020),
         blend=0.03, colour=FUR),
    dict(op='keep', shape=box((0.0, 0.0, 0.60), (3.0, 3.0, 1.20), round=0),
         blend=0.0, colour=FUR),
    dict(op='paint', shape=ellipsoid((0.00, -0.15, 0.40), (0.155, 0.240, 0.105)),
         blend=0.0, colour=CREAM),
    dict(op='paint', shape=ellipsoid((0.00, -0.580, 0.735), (0.078, 0.115, 0.055)),
         blend=0.0, colour=CREAM),
    dict(op='paint', shape=sphere((0.060, -0.552, 0.828), 0.028),
         blend=0.0, colour=EYE),
    dict(op='paint', shape=ellipsoid((0.093, -0.440, 0.765), (0.034, 0.072, 0.095)),
         blend=0.0, colour=FUR_DK),
]

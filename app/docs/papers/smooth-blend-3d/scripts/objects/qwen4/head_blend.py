from sdf import sphere, ellipsoid, box, capsule, cylinder, torus

STEP = 0.001
BOUNDS = ((-0.090, -0.128, -0.260), (0.090, 0.118, 0.134))
MIRROR_X = True

SKIN = (0.855, 0.665, 0.575)
LIP = (0.780, 0.470, 0.440)
EYE_WHITE = (0.920, 0.910, 0.890)
IRIS = (0.320, 0.220, 0.130)
PUPIL = (0.045, 0.040, 0.038)
HAIR = (0.190, 0.115, 0.070)

STEPS = [
    dict(op='add', shape=ellipsoid((0.0, 0.008, 0.028), (0.0735, 0.089, 0.088)), blend=0.0, colour=SKIN),
    dict(op='add', shape=ellipsoid((0.0, -0.026, -0.035), (0.058, 0.064, 0.058)), blend=0.020, colour=SKIN),
    dict(op='add', shape=capsule((0.0, 0.016, -0.250), (0.0, 0.008, -0.045), 0.060, 0.052), blend=0.025, colour=SKIN),
    dict(op='cut', shape=box((0.0, 0.012, -0.320), (0.50, 0.50, 0.140)), blend=0.0, colour=SKIN),
    dict(op='add', shape=ellipsoid((0.0, -0.042, -0.070), (0.049, 0.050, 0.041)), blend=0.022, colour=SKIN),
    dict(op='add', shape=capsule((0.0, -0.076, -0.098), (0.048, 0.016, -0.050), 0.013, 0.014), blend=0.012, colour=SKIN),
    dict(op='add', shape=ellipsoid((0.0, -0.060, -0.088), (0.027, 0.030, 0.026)), blend=0.012, colour=SKIN),
    dict(op='add', shape=capsule((0.049, 0.016, -0.048), (0.058, 0.020, 0.006), 0.012, 0.009), blend=0.014, colour=SKIN),
    dict(op='add', shape=ellipsoid((0.045, -0.038, -0.010), (0.020, 0.020, 0.014)), blend=0.014, colour=SKIN),
    dict(op='add', shape=capsule((0.008, -0.078, 0.021), (0.050, -0.056, 0.029), 0.008, 0.006), blend=0.008, colour=SKIN),
    dict(op='add', shape=capsule((0.0, -0.074, 0.010), (0.0, -0.100, -0.034), 0.0065, 0.010), blend=0.009, colour=SKIN),
    dict(op='add', shape=sphere((0.0, -0.104, -0.038), 0.011), blend=0.007, colour=SKIN),
    dict(op='add', shape=ellipsoid((0.013, -0.090, -0.043), (0.010, 0.012, 0.009)), blend=0.006, colour=SKIN),
    dict(op='cut', shape=sphere((0.012, -0.100, -0.048), 0.0038), blend=0.0, colour=SKIN),
    dict(op='add', shape=ellipsoid((0.0, -0.084, -0.0575), (0.023, 0.009, 0.0062)), blend=0.005, colour=SKIN),
    dict(op='add', shape=ellipsoid((0.0, -0.083, -0.0705), (0.020, 0.0095, 0.0078)), blend=0.005, colour=SKIN),
    dict(op='cut', shape=box((0.0, -0.091, -0.0632), (0.050, 0.010, 0.0028), round=0.0008), blend=0.0, colour=SKIN),
    dict(op='paint', shape=ellipsoid((0.0, -0.0845, -0.0645), (0.0245, 0.016, 0.0135)), blend=0.0, colour=LIP),
    dict(op='cut', shape=sphere((0.032, -0.066, -0.002), 0.0155), blend=0.0, colour=SKIN),
    dict(op='add', shape=ellipsoid((0.032, -0.064, 0.0), (0.017, 0.014, 0.018)), blend=0.005, colour=SKIN),
    dict(op='cut', shape=ellipsoid((0.032, -0.066, 0.0), (0.013, 0.015, 0.0052)), blend=0.0, colour=SKIN),
    dict(op='add', shape=sphere((0.032, -0.064, 0.0), 0.0122), blend=0.0, colour=EYE_WHITE),
    dict(op='paint', shape=sphere((0.032, -0.0765, 0.0), 0.0055), blend=0.0, colour=IRIS),
    dict(op='paint', shape=sphere((0.032, -0.0780, 0.0), 0.0028), blend=0.0, colour=PUPIL),
    dict(op='add', shape=ellipsoid((0.075, 0.018, -0.002), (0.0065, 0.021, 0.030)), blend=0.007, colour=SKIN),
    dict(op='add', shape=capsule((0.078, 0.004, 0.014), (0.079, 0.024, 0.023), 0.0045), blend=0.004, colour=SKIN),
    dict(op='add', shape=capsule((0.079, 0.024, 0.023), (0.078, 0.033, -0.004), 0.0045), blend=0.004, colour=SKIN),
    dict(op='add', shape=capsule((0.078, 0.033, -0.004), (0.074, 0.022, -0.026), 0.005), blend=0.004, colour=SKIN),
    dict(op='cut', shape=ellipsoid((0.083, 0.016, -0.005), (0.0075, 0.009, 0.014)), blend=0.0, colour=SKIN),
    dict(op='add', shape=ellipsoid((0.075, 0.000, -0.006), (0.005, 0.005, 0.007)), blend=0.004, colour=SKIN),
    dict(op='add', shape=ellipsoid((0.0, 0.015, 0.052), (0.076, 0.088, 0.070)), blend=0.004, colour=HAIR),
    dict(op='add', shape=ellipsoid((0.0, 0.030, 0.006), (0.0755, 0.0755, 0.060)), blend=0.006, colour=HAIR),
    dict(op='add', shape=ellipsoid((0.0, 0.045, -0.030), (0.050, 0.030, 0.040)), blend=0.006, colour=HAIR),
]

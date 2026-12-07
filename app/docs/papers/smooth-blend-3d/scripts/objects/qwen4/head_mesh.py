import bpy
import bmesh
import math
from mathutils import Vector, Matrix

TAU = math.pi * 2.0


def _ss(x):
    if x < 0.0:
        return 0.0
    if x > 1.0:
        return 1.0
    return x * x * (3.0 - 2.0 * x)


def _hermite(ctrl):
    xs = [c[0] for c in ctrl]
    ys = [c[1] for c in ctrl]
    n = len(ctrl)

    def f(x):
        if x <= xs[0]:
            return ys[0]
        if x >= xs[-1]:
            return ys[-1]
        lo, hi = 0, n - 1
        while hi - lo > 1:
            mid = (lo + hi) // 2
            if xs[mid] <= x:
                lo = mid
            else:
                hi = mid
        i = lo
        x0, x1 = xs[i], xs[i + 1]
        h = x1 - x0
        t = (x - x0) / h
        if i > 0:
            m0 = (ys[i + 1] - ys[i - 1]) / (xs[i + 1] - xs[i - 1])
        else:
            m0 = (ys[1] - ys[0]) / (xs[1] - xs[0])
        if i + 2 < n:
            m1 = (ys[i + 2] - ys[i]) / (xs[i + 2] - xs[i])
        else:
            m1 = (ys[-1] - ys[-2]) / (xs[-1] - xs[-2])
        t2 = t * t
        t3 = t2 * t
        return ((2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m0
                + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m1)
    return f


def _mat(name, col, rough):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    if b is not None:
        b.inputs["Base Color"].default_value = (col[0], col[1], col[2], 1.0)
        b.inputs["Roughness"].default_value = rough
    return m


def _seg_dist(p, a, b):
    ab = b - a
    L2 = ab.length_squared
    if L2 < 1e-14:
        return (p - a).length
    t = (p - a).dot(ab) / L2
    t = max(0.0, min(1.0, t))
    return (p - (a + ab * t)).length


HEAD = [
    (-0.270, 0.078, 0.086, 0.102),
    (-0.250, 0.066, 0.073, 0.090),
    (-0.230, 0.059, 0.065, 0.084),
    (-0.205, 0.056, 0.059, 0.079),
    (-0.180, 0.055, 0.055, 0.076),
    (-0.155, 0.053, 0.051, 0.072),
    (-0.138, 0.051, 0.050, 0.069),
    (-0.122, 0.050, 0.058, 0.066),
    (-0.108, 0.049, 0.070, 0.066),
    (-0.095, 0.051, 0.079, 0.070),
    (-0.080, 0.056, 0.081, 0.076),
    (-0.065, 0.060, 0.080, 0.081),
    (-0.050, 0.064, 0.078, 0.085),
    (-0.035, 0.067, 0.077, 0.088),
    (-0.020, 0.069, 0.078, 0.090),
    (-0.005, 0.070, 0.079, 0.091),
    ( 0.010, 0.072, 0.080, 0.091),
    ( 0.025, 0.073, 0.080, 0.090),
    ( 0.040, 0.075, 0.079, 0.088),
    ( 0.055, 0.074, 0.076, 0.084),
    ( 0.070, 0.071, 0.070, 0.078),
    ( 0.085, 0.065, 0.061, 0.069),
    ( 0.098, 0.056, 0.049, 0.058),
    ( 0.108, 0.045, 0.039, 0.047),
    ( 0.114, 0.032, 0.027, 0.033),
    ( 0.118, 0.014, 0.012, 0.015),
]
fW = _hermite([(c[0], c[1]) for c in HEAD])
fF = _hermite([(c[0], c[2]) for c in HEAD])
fB = _hermite([(c[0], c[3]) for c in HEAD])

NOSE_P = _hermite([
    (0.032, 0.0035), (0.015, 0.0028), (0.000, -0.0010), (-0.010, 0.0045),
    (-0.020, 0.0165), (-0.028, 0.0255), (-0.038, 0.0195), (-0.046, 0.0095),
    (-0.052, 0.0030), (-0.058, 0.0000)])
NOSE_W = _hermite([
    (0.032, 0.0100), (0.010, 0.0088), (-0.010, 0.0092), (-0.024, 0.0105),
    (-0.035, 0.0140), (-0.044, 0.0165), (-0.050, 0.0120), (-0.056, 0.0060),
    (-0.060, 0.0010)])

HAIRLINE = _hermite([
    (0.00, 0.070), (0.18, 0.077), (0.35, 0.080), (0.60, 0.078), (0.85, 0.070),
    (1.10, 0.055), (1.30, 0.034), (1.45, 0.024), (1.56, 0.022), (2.15, 0.022),
    (2.35, -0.020), (2.70, -0.050), (math.pi, -0.058)])

EYE_R = 0.0122
EYE_CY = -0.0640
EYE_X = 0.0315
EYE_Z = 0.002
EYE_A = 0.0118
EYE_B = 0.0054

FOLD_R = [Vector(v) for v in [(0.018, -0.079, -0.050), (0.026, -0.072, -0.062),
                              (0.031, -0.064, -0.078), (0.028, -0.058, -0.092)]]
FOLD_L = [Vector((-v[0], v[1], v[2])) for v in FOLD_R]


def _gz(p, c, r):
    dx = (p[0] - c[0]) / r[0]
    dy = (p[1] - c[1]) / r[1]
    dz = (p[2] - c[2]) / r[2]
    return math.exp(-(dx * dx + dy * dy + dz * dz))


def _ridge(p, pts, rad, amp):
    dm = 1e9
    for i in range(len(pts) - 1):
        d = _seg_dist(p, pts[i], pts[i + 1])
        if d < dm:
            dm = d
    return amp * math.exp(-(dm / rad) ** 2)


def _nose_d(x, y, z):
    if y > -0.045:
        return 0.0
    w = NOSE_W(z)
    if w < 1e-5:
        return 0.0
    wx = math.exp(-(abs(x) / w) ** 2)
    if wx < 1e-4:
        return 0.0
    fr = _ss((-y - 0.058) / 0.018)
    return NOSE_P(z) * wx * fr


def _lip_d(x, y, z):
    if y > -0.045:
        return 0.0
    ax = abs(x)
    w = 1.0 - _ss((ax - 0.016) / 0.013)
    if w <= 0.0:
        return 0.0
    fr = _ss((-y - 0.060) / 0.016)
    if fr <= 0.0:
        return 0.0
    bow = 1.0 - 0.40 * math.exp(-(x / 0.0055) ** 2)
    up = 0.0085 * math.exp(-((z + 0.060) / 0.0075) ** 2) * bow
    lo = 0.0075 * math.exp(-((z + 0.081) / 0.0088) ** 2)
    gr = -0.0060 * math.exp(-((z + 0.070) / 0.0048) ** 2)
    return (up + lo + gr) * w * fr


def _eye_carry(x, y, z):
    if y > -0.030:
        return 0.0
    my = 1.0 - _ss((y + 0.055) / 0.022)
    if my <= 0.0:
        return 0.0
    tot = 0.0
    for sx in (1.0, -1.0):
        ex = sx * EYE_X
        dx = (x - ex) / EYE_A
        dz = (z - EYE_Z) / EYE_B
        e = math.sqrt(dx * dx + dz * dz)
        m = 1.0 - _ss((e - 0.98) / 0.62)
        if m <= 0.0:
            continue
        r2 = EYE_R * EYE_R - (x - ex) ** 2 - (z - EYE_Z) ** 2
        ys = EYE_CY - math.sqrt(r2) if r2 > 0.0 else EYE_CY + 0.0008
        tot += m * ((ys + 0.0009) - y)
    return tot * my


def head_base(z, a):
    W = max(fW(z), 1e-4)
    F = max(fF(z), 1e-4)
    B = max(fB(z), 1e-4)
    s = math.sin(a)
    c = math.cos(a)
    D = F if c >= 0.0 else B
    return Vector((W * s, -D * c, z))


def _radial(p, z):
    yc = 0.5 * (fB(z) - fF(z))
    v = Vector((p.x, p.y - yc, 0.0))
    if v.length < 1e-9:
        v = Vector((0.0, -1.0, 0.0))
    return v.normalized()


def _disp(p):
    x, y, z = p.x, p.y, p.z
    s = 0.0
    s += 0.0040 * _gz(p, (0.000, -0.062, 0.055), (0.055, 0.050, 0.035))
    s += 0.0070 * _gz(p, (0.026, -0.075, 0.014), (0.026, 0.038, 0.013))
    s += 0.0070 * _gz(p, (-0.026, -0.075, 0.014), (0.026, 0.038, 0.013))
    s += 0.0040 * _gz(p, (0.000, -0.080, 0.014), (0.013, 0.026, 0.012))
    s += 0.0065 * _gz(p, (0.057, -0.048, -0.012), (0.026, 0.032, 0.016))
    s += 0.0065 * _gz(p, (-0.057, -0.048, -0.012), (0.026, 0.032, 0.016))
    s -= 0.0030 * _gz(p, (0.048, -0.055, -0.045), (0.022, 0.028, 0.018))
    s -= 0.0030 * _gz(p, (-0.048, -0.055, -0.045), (0.022, 0.028, 0.018))
    s -= 0.0030 * _gz(p, (0.064, -0.032, 0.042), (0.020, 0.034, 0.026))
    s -= 0.0030 * _gz(p, (-0.064, -0.032, 0.042), (0.020, 0.034, 0.026))
    s += 0.0040 * _gz(p, (0.050, 0.012, -0.068), (0.024, 0.030, 0.022))
    s += 0.0040 * _gz(p, (-0.050, 0.012, -0.068), (0.024, 0.030, 0.022))
    s += 0.0060 * _gz(p, (0.000, -0.078, -0.100), (0.024, 0.030, 0.022))
    s -= 0.0040 * _gz(p, (0.000, -0.080, -0.088), (0.024, 0.030, 0.009))
    s += 0.0030 * _gz(p, (0.070, 0.012, -0.012), (0.020, 0.026, 0.032))
    s += 0.0030 * _gz(p, (-0.070, 0.012, -0.012), (0.020, 0.026, 0.032))
    s -= 0.0020 * _gz(p, (0.000, -0.082, -0.055), (0.0040, 0.020, 0.008))
    s -= 0.0022 * _gz(p, (0.020, -0.078, -0.040), (0.0045, 0.012, 0.009))
    s -= 0.0022 * _gz(p, (-0.020, -0.078, -0.040), (0.0045, 0.012, 0.009))
    s += _nose_d(x, y, z)
    s += _lip_d(x, y, z)
    s -= _ridge(p, FOLD_R, 0.0060, 0.0026)
    s -= _ridge(p, FOLD_L, 0.0060, 0.0026)
    return s


def surface_point(z, a):
    p = head_base(z, a)
    d = Vector((0.0, 0.0, 0.0))
    d += _radial(p, z) * _disp(p)
    d.y += _eye_carry(p.x, p.y, p.z)
    return p + d


def surf_normal(z, a):
    e = 0.0012
    za = max(-0.2695, min(0.1175, z + e))
    zb = max(-0.2695, min(0.1175, z - e))
    pv = surface_point(za, a) - surface_point(zb, a)
    pa = surface_point(z, a + 0.02) - surface_point(z, a - 0.02)
    n = pa.cross(pv)
    if n.length < 1e-12:
        return Vector((0.0, 0.0, 1.0))
    n.normalize()
    ref = surface_point(z, a) - Vector((0.0, 0.004, 0.0))
    if n.dot(ref) < 0.0:
        n = -n
    return n


def hair_h(a):
    return HAIRLINE(abs(a))


def hair_thick(n, z, a):
    up = max(0.0, n.z)
    back = max(0.0, n.y)
    t = 0.0030 + 0.0055 * up + 0.0045 * back
    h = hair_h(a)
    t *= 0.35 + 0.65 * _ss((z - h) / 0.022)
    return t


def _z_list():
    zs = []
    z = -0.2700
    while z < -0.1300:
        zs.append(z)
        z += 0.0045
    while z < 0.0450:
        zs.append(z)
        z += 0.0016
    while z < 0.1172:
        zs.append(z)
        z += 0.0028
    zs.append(0.1180)
    return zs


def build_head(bm, NA=110):
    zs = _z_list()
    rings = []
    for z in zs:
        row = []
        for j in range(NA):
            row.append(bm.verts.new(surface_point(z, TAU * j / NA)))
        rings.append(row)
    for k in range(len(zs) - 1):
        for j in range(NA):
            j2 = (j + 1) % NA
            f = bm.faces.new((rings[k][j], rings[k][j2],
                              rings[k + 1][j2], rings[k + 1][j]))
            c = f.calc_center_median()
            if abs(c.x) < 0.0285 and -0.089 < c.z < -0.051 and c.y < -0.058:
                f.material_index = 1
    top = bm.verts.new(Vector((0.0, 0.0015, zs[-1] + 0.0012)))
    for j in range(NA):
        bm.faces.new((rings[-1][j], rings[-1][(j + 1) % NA], top))
    bot = bm.verts.new(Vector((0.0, 0.008, zs[0])))
    for j in range(NA):
        bm.faces.new((rings[0][(j + 1) % NA], rings[0][j], bot))


def add_sphere(bm, c, radii, rot, mat_fn, nlon=44, nlat=24):
    made = []

    def pos(u, v):
        d = Vector((math.sin(v) * math.sin(u), -math.sin(v) * math.cos(u),
                    math.cos(v)))
        p = Vector((d.x * radii[0], d.y * radii[1], d.z * radii[2]))
        if rot is not None:
            p = rot @ p
        return c + p

    axis = Vector((0.0, 0.0, 1.0))
    if rot is not None:
        axis = rot @ axis
    axis.normalize()
    top = bm.verts.new(c + axis * radii[2])
    bot = bm.verts.new(c - axis * radii[2])
    rows = []
    for i in range(1, nlat):
        v = math.pi * i / nlat
        row = []
        for j in range(nlon):
            row.append(bm.verts.new(pos(TAU * j / nlon, v)))
        rows.append(row)
    for j in range(nlon):
        j2 = (j + 1) % nlon
        made.append(bm.faces.new((top, rows[0][j2], rows[0][j])))
        made.append(bm.faces.new((bot, rows[-1][j], rows[-1][j2])))
    for i in range(len(rows) - 1):
        for j in range(nlon):
            j2 = (j + 1) % nlon
            made.append(bm.faces.new((rows[i][j], rows[i][j2],
                                      rows[i + 1][j2], rows[i + 1][j])))
    for f in made:
        f.material_index = mat_fn(f.calc_center_median())


def add_tube_ring(bm, c, Rm, Rz, rm, rx, rot, mat=0, nu=54, nv=12):
    made = []
    grid = []
    for i in range(nu):
        u = TAU * i / nu
        cen = Vector((0.0, Rm * math.cos(u), Rz * math.sin(u)))
        nr = Vector((0.0, Rz * math.cos(u), Rm * math.sin(u)))
        if nr.length < 1e-9:
            nr = Vector((0.0, 1.0, 0.0))
        nr.normalize()
        row = []
        for j in range(nv):
            v = TAU * j / nv
            p = cen + Vector((rx * math.cos(v), 0.0, 0.0)) + nr * (rm * math.sin(v))
            if rot is not None:
                p = rot @ p
            row.append(bm.verts.new(c + p))
        grid.append(row)
    for i in range(nu):
        i2 = (i + 1) % nu
        for j in range(nv):
            j2 = (j + 1) % nv
            made.append(bm.faces.new((grid[i][j], grid[i2][j],
                                      grid[i2][j2], grid[i][j2])))
    for f in made:
        f.material_index = mat


def build_ears(bm):
    rot = Matrix.Rotation(math.radians(-14.0), 3, 'X')
    skin = lambda p: 0
    for sx in (1.0, -1.0):
        c = Vector((sx * 0.0735, 0.012, -0.012))
        add_tube_ring(bm, c, 0.0185, 0.0240, 0.0050, 0.0032, rot, 0)
        add_sphere(bm, Vector((sx * 0.0715, 0.012, -0.012)),
                   (0.0045, 0.0150, 0.0200), rot, skin, 28, 16)
        add_sphere(bm, Vector((sx * 0.0715, 0.008, -0.036)),
                   (0.0045, 0.0075, 0.0085), rot, skin, 24, 12)
        add_sphere(bm, Vector((sx * 0.0700, -0.002, -0.014)),
                   (0.0035, 0.0035, 0.0060), rot, skin, 20, 10)


def build_eyes(bm):
    for sx in (1.0, -1.0):
        c = Vector((sx * EYE_X, EYE_CY, EYE_Z))

        def mat_fn(p, c=c):
            v = Vector((p.x - c.x, p.y - c.y, p.z - c.z))
            if v.length < 1e-9:
                return 3
            v.normalize()
            ang = math.acos(max(-1.0, min(1.0, -v.y)))
            if ang < 0.16:
                return 5
            if ang < 0.50:
                return 4
            return 3

        add_sphere(bm, c, (EYE_R, EYE_R, EYE_R), None, mat_fn, 56, 30)


def build_hair(bm):
    NAH = 120
    NK = 26
    ztop = 0.1178
    outer = []
    inner = []
    for j in range(NAH):
        a = -math.pi + TAU * j / NAH
        h = hair_h(a)
        ro = []
        ri = []
        for k in range(NK + 1):
            z = h + (ztop - h) * (k / NK)
            p = surface_point(z, a)
            n = surf_normal(z, a)
            ro.append(bm.verts.new(p + n * hair_thick(n, z, a)))
            ri.append(bm.verts.new(p + n * 0.0006))
        outer.append(ro)
        inner.append(ri)
    for j in range(NAH):
        j2 = (j + 1) % NAH
        for k in range(NK):
            f = bm.faces.new((outer[j][k], outer[j2][k],
                              outer[j2][k + 1], outer[j][k + 1]))
            f.material_index = 2
            f = bm.faces.new((inner[j][k], inner[j][k + 1],
                              inner[j2][k + 1], inner[j2][k]))
            f.material_index = 2
        f = bm.faces.new((outer[j][0], outer[j2][0], inner[j2][0], inner[j][0]))
        f.material_index = 2
    po = bm.verts.new(Vector((0.0, 0.0015, ztop + 0.0092)))
    pi = bm.verts.new(Vector((0.0, 0.0015, ztop + 0.0016)))
    for j in range(NAH):
        j2 = (j + 1) % NAH
        f = bm.faces.new((outer[j][NK], outer[j2][NK], po))
        f.material_index = 2
        f = bm.faces.new((inner[j][NK], inner[j2][NK], pi))
        f.material_index = 2


def make():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for m in list(bpy.data.materials):
        bpy.data.materials.remove(m)
    for me in list(bpy.data.meshes):
        bpy.data.meshes.remove(me)

    mats = [
        _mat("Skin", (0.760, 0.520, 0.400), 0.52),
        _mat("Lips", (0.660, 0.360, 0.330), 0.42),
        _mat("Hair", (0.055, 0.032, 0.018), 0.45),
        _mat("Sclera", (0.820, 0.800, 0.780), 0.18),
        _mat("Iris", (0.140, 0.075, 0.035), 0.20),
        _mat("Pupil", (0.010, 0.010, 0.012), 0.15),
    ]

    bm = bmesh.new()
    build_head(bm)
    build_ears(bm)
    build_eyes(bm)
    build_hair(bm)

    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-6)
    try:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    except Exception:
        pass
    for f in bm.faces:
        f.smooth = True

    me = bpy.data.meshes.new("Head")
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)

    ob = bpy.data.objects.new("Head", me)
    bpy.context.scene.collection.objects.link(ob)
    return ob

import bpy
import bmesh
import math
from mathutils import Matrix, Vector


def _mat(name, color, roughness=0.55):
    mat = bpy.data.materials.get(name)
    if mat is None:
        mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = None
    for n in nt.nodes:
        if n.type == 'BSDF_PRINCIPLED':
            bsdf = n
            break
    if bsdf is None:
        bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
        out = None
        for n in nt.nodes:
            if n.type == 'OUTPUT_MATERIAL':
                out = n
                break
        if out is None:
            out = nt.nodes.new('ShaderNodeOutputMaterial')
        nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    bsdf.inputs['Base Color'].default_value = color
    bsdf.inputs['Roughness'].default_value = roughness
    return mat


def _finish(name, bm, mat, smooth_axis=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    if mat is not None:
        obj.data.materials.append(mat)
    if smooth_axis is None:
        for p in me.polygons:
            p.use_smooth = True
    else:
        ax = Vector(smooth_axis).normalized()
        for p in me.polygons:
            p.use_smooth = abs(p.normal.dot(ax)) < 0.85
    bpy.context.scene.collection.objects.link(obj)
    return obj


def _ball(name, loc, scale, mat, rot=None, seg=32, rings=16):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0)
    M = Matrix.Translation(Vector(loc))
    if rot is not None:
        M = M @ rot
    M = M @ Matrix.Diagonal(Vector(scale).to_4d())
    bmesh.ops.transform(bm, matrix=M, verts=bm.verts[:])
    return _finish(name, bm, mat)


def _limb(name, p1, p2, r1, r2, mat, seg=18):
    p1 = Vector(p1)
    p2 = Vector(p2)
    d = p2 - p1
    axis = d.normalized()
    rot = axis.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    M = Matrix.Translation((p1 + p2) * 0.5) @ rot
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg,
                          radius1=r1, radius2=r2, depth=d.length, matrix=M)
    return _finish(name, bm, mat, smooth_axis=axis)


def make():
    fur = _mat("Dog_Fur", (0.83, 0.58, 0.22, 1.0), 0.62)
    fur_dk = _mat("Dog_Fur_Dark", (0.63, 0.41, 0.14, 1.0), 0.65)
    dark = _mat("Dog_Dark", (0.035, 0.028, 0.025, 1.0), 0.35)

    _ball("body", (0.0, 0.05, 0.52), (0.185, 0.330, 0.195), fur)
    _ball("chest", (0.0, -0.24, 0.50), (0.198, 0.190, 0.218), fur)
    _ball("rump", (0.0, 0.28, 0.52), (0.180, 0.165, 0.190), fur)
    _ball("belly", (0.0, 0.02, 0.42), (0.150, 0.260, 0.120), fur)

    _limb("neck", (0.0, -0.25, 0.57), (0.0, -0.46, 0.775), 0.105, 0.078, fur)
    _ball("head", (0.0, -0.52, 0.79), (0.113, 0.125, 0.110), fur)
    _ball("muzzle", (0.0, -0.648, 0.737), (0.062, 0.088, 0.055), fur)
    _ball("jaw", (0.0, -0.612, 0.705), (0.055, 0.070, 0.038), fur)
    _ball("nose", (0.0, -0.727, 0.766), (0.033, 0.024, 0.022), dark, seg=24, rings=12)

    for sx in (-1, 1):
        _ball("eye_%s" % ("L" if sx < 0 else "R"),
              (sx * 0.055, -0.612, 0.815), (0.021, 0.021, 0.021), dark,
              seg=20, rings=12)
        _ball("brow_%s" % ("L" if sx < 0 else "R"),
              (sx * 0.058, -0.596, 0.840), (0.030, 0.026, 0.016), fur_dk,
              seg=16, rings=10)

    for sx in (-1, 1):
        rot = (Matrix.Rotation(sx * 0.22, 3, 'Y')
               @ Matrix.Rotation(-0.18, 3, 'X'))
        _ball("ear_%s" % ("L" if sx < 0 else "R"),
              (sx * 0.108, -0.455, 0.735), (0.030, 0.072, 0.108), fur_dk,
              rot=rot, seg=20, rings=12)

    for sx in (-1, 1):
        tag = "L" if sx < 0 else "R"
        _limb("fore_upper_%s" % tag, (sx * 0.100, -0.245, 0.50),
              (sx * 0.110, -0.262, 0.235), 0.056, 0.038, fur)
        _ball("fore_elbow_%s" % tag, (sx * 0.108, -0.256, 0.245),
              (0.042, 0.046, 0.050), fur, seg=16, rings=10)
        _limb("fore_lower_%s" % tag, (sx * 0.110, -0.262, 0.250),
              (sx * 0.110, -0.285, 0.060), 0.036, 0.028, fur)
        _ball("front_paw_%s" % tag, (sx * 0.110, -0.305, 0.045),
              (0.046, 0.075, 0.045), fur, seg=20, rings=12)
        for dx in (-0.026, 0.0, 0.026):
            _ball("toe_%s_%d" % (tag, int(dx * 100)),
                  (sx * 0.110 + dx, -0.362, 0.022), (0.017, 0.023, 0.022),
                  fur, seg=14, rings=8)

        _ball("haunch_%s" % tag, (sx * 0.118, 0.275, 0.485),
              (0.076, 0.125, 0.150), fur, seg=20, rings=12)
        _limb("rear_thigh_%s" % tag, (sx * 0.120, 0.295, 0.445),
              (sx * 0.116, 0.320, 0.260), 0.058, 0.042, fur)
        _limb("rear_shank_%s" % tag, (sx * 0.116, 0.315, 0.270),
              (sx * 0.114, 0.245, 0.060), 0.040, 0.028, fur)
        _ball("rear_paw_%s" % tag, (sx * 0.114, 0.205, 0.045),
              (0.045, 0.072, 0.045), fur, seg=20, rings=12)
        for dx in (-0.025, 0.0, 0.025):
            _ball("rtoe_%s_%d" % (tag, int(dx * 100)),
                  (sx * 0.114 + dx, 0.150, 0.022), (0.017, 0.023, 0.022),
                  fur, seg=14, rings=8)

    _limb("tail_base", (0.0, 0.395, 0.575), (0.0, 0.545, 0.715), 0.040, 0.026, fur)
    _limb("tail_tip", (0.0, 0.545, 0.715), (0.0, 0.640, 0.830), 0.026, 0.009, fur)
    _ball("tail_end", (0.0, 0.640, 0.830), (0.011, 0.011, 0.011), fur,
          seg=14, rings=8)

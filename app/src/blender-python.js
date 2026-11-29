// Blender Python help (cfg.blenderPyHelp, off by default; Nov 29).
// When Bob runs Python in Blender through a connected app (the Blender MCP's code tool), this wraps his code:
//   - before it: a few helpers in `bob` for the steps brains kept getting wrong in the Nov 28 A/Bs (an exact size,
//     a named material that doesn't recolour a shared one, apply scale, aim a camera, an array a set distance apart,
//     keyframes plus the frame range, a light's power). Plain bpy still works; the helpers are only there to use.
//   - after it: what changed in the scene, printed: objects added, removed and changed (place, size, scale, turn,
//     materials, modifiers, parent, animation), new materials, the frame range and the camera. So Bob sees whether
//     his code did what he meant without writing the checks himself, and sees "nothing changed" when it didn't.
// His code runs as its own block (its line numbers in an error are his own), and the change list prints even when
// it fails part way, so he sees what the part that ran did.

export const blenderPyOn = (cfg) => cfg?.blenderPyHelp === true;

// Is this connected-app tool Blender's run-Python tool? (blender-mcp names it execute_blender_code; others say "code")
export function isBlenderCode(serverName, toolName, inputs) {
  const s = String(serverName || '').toLowerCase(), t = String(toolName || '').toLowerCase();
  if (!inputs || typeof inputs.code !== 'string') return false;
  return t === 'execute_blender_code' || (/blender/.test(s) && /(exec|run|code|python)/.test(t));
}

export const HELP_LINE = 'Your Blender Python has helpers (plain bpy works too): bob.box(name, size=(x, y, z), at=(x, y, z)) exact size in metres; bob.material(obj, "Name", color="red" or "#d62828", roughness=0.8) a new named material; bob.apply_scale(obj); bob.aim(camera, target); bob.array(obj, count, offset=(1, 0, 0)) metres apart; bob.animate(obj, {1: (0, 0, 0), 48: (5, 0, 0)}) keys and frame range; bob.light(name, power=1000, kind="POINT", at=(x, y, z)). After each run you see what changed in the scene.';

const PRELUDE = String.raw`
import bpy, math, json as _bob_json
try:
    import mathutils as _bob_mu
except Exception:
    _bob_mu = None

class _BobHelp:
    COLORS = {'red': (0.8, 0.05, 0.05), 'green': (0.1, 0.6, 0.15), 'blue': (0.05, 0.2, 0.8), 'yellow': (0.9, 0.8, 0.1),
              'orange': (0.9, 0.4, 0.05), 'purple': (0.45, 0.1, 0.7), 'pink': (0.9, 0.4, 0.6), 'white': (0.9, 0.9, 0.9),
              'black': (0.02, 0.02, 0.02), 'grey': (0.5, 0.5, 0.5), 'gray': (0.5, 0.5, 0.5), 'brown': (0.4, 0.22, 0.1),
              'wood': (0.45, 0.28, 0.12), 'gold': (0.85, 0.65, 0.15), 'silver': (0.75, 0.75, 0.78)}

    def find(self, o):
        if not isinstance(o, str):
            return o
        x = bpy.data.objects.get(o)
        if x is None:
            raise KeyError('There is no object called %r. Objects: %s' % (o, ', '.join(sorted(b.name for b in bpy.context.scene.objects))[:600]))
        return x

    def color(self, c):
        if c is None:
            return None
        if isinstance(c, str):
            s = c.strip().lower()
            if s.startswith('#') and len(s) in (4, 7):
                h = s[1:] if len(s) == 7 else ''.join(ch * 2 for ch in s[1:])
                srgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
                return tuple([(v / 12.92) if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in srgb] + [1.0])
            if s in self.COLORS:
                return tuple(list(self.COLORS[s]) + [1.0])
            raise ValueError('color is a name like "red" or a hex code like "#d62828", not %r' % c)
        c = [float(v) for v in c]
        return tuple(c + [1.0]) if len(c) == 3 else tuple(c[:4])

    def _link(self, o):
        bpy.context.scene.collection.objects.link(o)
        return o

    def _free(self, name):
        if name and name in bpy.data.objects:
            raise ValueError('There is already an object called %r (Blender would quietly call the new one %r). Pick another name or change that one.' % (name, name + '.001'))

    def box(self, name, size=(1, 1, 1), at=(0, 0, 0), color=None):
        self._free(name)
        import bmesh
        me = bpy.data.meshes.new(name)
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        for v in bm.verts:
            v.co.x *= size[0]; v.co.y *= size[1]; v.co.z *= size[2]
        bm.to_mesh(me); bm.free()
        o = self._link(bpy.data.objects.new(name, me))
        o.location = at
        if color is not None:
            self.material(o, name + ' colour', color=color)
        return o

    def material(self, obj, name, color=None, roughness=None, metallic=None):
        o = self.find(obj)
        m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
        try:
            m.use_nodes = True
        except Exception:
            pass
        bsdf = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None) if m.node_tree else None
        c = self.color(color)
        if c:
            m.diffuse_color = c
            if bsdf:
                bsdf.inputs['Base Color'].default_value = c
        for k, v in (('Roughness', roughness), ('Metallic', metallic)):
            if v is not None:
                setattr(m, k.lower(), float(v))
                if bsdf:
                    bsdf.inputs[k].default_value = float(v)
        if o.data.materials:
            o.data.materials[0] = m
        else:
            o.data.materials.append(m)
        return m

    def apply_scale(self, obj):
        o = self.find(obj)
        s = tuple(o.scale)
        if o.data is not None and hasattr(o.data, 'transform') and _bob_mu:
            if o.data.users > 1:
                o.data = o.data.copy()
            o.data.transform(_bob_mu.Matrix.Diagonal(_bob_mu.Vector(s)).to_4x4())
            for ch in o.children:
                ch.matrix_parent_inverse = _bob_mu.Matrix.Diagonal(_bob_mu.Vector(s)).to_4x4() @ ch.matrix_parent_inverse
        o.scale = (1, 1, 1)
        return o

    def aim(self, camera, target):
        o = self.find(camera)
        t = self.find(target).matrix_world.translation if isinstance(target, str) or hasattr(target, 'matrix_world') else _bob_mu.Vector(target)
        bpy.context.view_layer.update()
        d = _bob_mu.Vector(t) - o.matrix_world.translation
        o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        if o.type == 'CAMERA':
            bpy.context.scene.camera = o
        return o

    def array(self, obj, count, offset=(1, 0, 0)):
        o = self.find(obj)
        m = o.modifiers.new('Array', 'ARRAY')
        m.count = int(count)
        m.use_relative_offset = False
        m.use_constant_offset = True
        m.constant_offset_displace = [offset[i] / o.scale[i] if o.scale[i] else offset[i] for i in range(3)]
        return m

    def animate(self, obj, keys, end=None):
        o = self.find(obj)
        frames = sorted(int(f) for f in keys)
        for f in frames:
            o.location = keys[f] if f in keys else keys[str(f)]
            o.keyframe_insert('location', frame=f)
        sc = bpy.context.scene
        sc.frame_start = min(frames[0], sc.frame_start)
        sc.frame_end = int(end) if end else frames[-1]
        return o

    def light(self, name, power=1000, kind='POINT', at=(0, 0, 3), color=None):
        self._free(name)
        d = bpy.data.lights.new(name, str(kind).upper())
        d.energy = float(power)
        if color is not None:
            d.color = self.color(color)[:3]
        o = self._link(bpy.data.objects.new(name, d))
        o.location = at
        return o

bob = _BobHelp()

def _bob_snap():
    bpy.context.view_layer.update()
    sc = bpy.context.scene
    objs = {}
    for o in sc.objects:
        r = lambda v: [round(float(x), 3) for x in v]
        objs[o.name] = {'type': o.type.lower(), 'at': r(o.location), 'size': r(o.dimensions), 'scale': r(o.scale),
                        'turn': [round(math.degrees(x), 1) for x in o.rotation_euler],
                        'materials': [m.name if m else '' for m in getattr(o.data, 'materials', [])] if o.data is not None and hasattr(o.data, 'materials') else [],
                        'modifiers': [m.type.lower() for m in o.modifiers], 'parent': o.parent.name if o.parent else '',
                        'keys': len(o.animation_data.action.fcurves) if o.animation_data and o.animation_data.action and hasattr(o.animation_data.action, 'fcurves') else (1 if o.animation_data and o.animation_data.action else 0),
                        'power': round(o.data.energy, 1) if o.type == 'LIGHT' else None}
    mats = {}
    for m in bpy.data.materials:
        c = m.diffuse_color
        mats[m.name] = [round(c[0], 3), round(c[1], 3), round(c[2], 3), round(m.roughness, 2)]
    return {'objects': objs, 'materials': mats, 'frames': [sc.frame_start, sc.frame_end], 'camera': sc.camera.name if sc.camera else ''}

def _bob_changes(a, b):
    out = []
    fmt = lambda v: ', '.join('%g' % x for x in v) if isinstance(v, list) and v and not isinstance(v[0], str) else (', '.join(v) if isinstance(v, list) else str(v))
    for n in b['objects']:
        if n not in a['objects']:
            o = b['objects'][n]
            extra = ('; materials ' + ', '.join(o['materials'])) if o['materials'] else ''
            extra += ('; modifiers ' + ', '.join(o['modifiers'])) if o['modifiers'] else ''
            extra += ('; power %g' % o['power']) if o['power'] is not None else ''
            out.append('+ added %s (%s) at %s, size %s m%s' % (n, o['type'], fmt(o['at']), ' x '.join('%g' % x for x in o['size']), extra))
    for n in a['objects']:
        if n not in b['objects']:
            out.append('- removed %s' % n)
    for n in b['objects']:
        if n in a['objects']:
            x, y = a['objects'][n], b['objects'][n]
            ch = []
            for k, label in (('at', 'at'), ('size', 'size'), ('scale', 'scale'), ('turn', 'turn (deg)'), ('materials', 'materials'), ('modifiers', 'modifiers'), ('parent', 'parent'), ('keys', 'animation curves'), ('power', 'power')):
                if x[k] != y[k]:
                    ch.append('%s %s -> %s' % (label, fmt(x[k]) or 'none', fmt(y[k]) or 'none'))
            if ch:
                out.append('~ %s: %s' % (n, '; '.join(ch)))
    for n, v in b['materials'].items():
        if n not in a['materials']:
            out.append('+ material %s (colour %g, %g, %g; roughness %g)' % (n, v[0], v[1], v[2], v[3]))
        elif a['materials'][n] != v:
            out.append('~ material %s: colour/roughness %s -> %s' % (n, fmt(a['materials'][n]), fmt(v)))
    if a['frames'] != b['frames']:
        out.append('~ frames %d-%d -> %d-%d' % (a['frames'][0], a['frames'][1], b['frames'][0], b['frames'][1]))
    if a['camera'] != b['camera']:
        out.append('~ scene camera %s -> %s' % (a['camera'] or 'none', b['camera'] or 'none'))
    return out
`;

const RUN = (code) => String.raw`
_bob_before = _bob_snap()
try:
    exec(compile(${JSON.stringify(String(code))}, '<your code>', 'exec'), globals())
finally:
    try:
        _bob_c = _bob_changes(_bob_before, _bob_snap())
        print('\n[Bob: scene changes] ' + ('nothing in the scene changed.' if not _bob_c else ('%d:\n' % len(_bob_c)) + '\n'.join(_bob_c[:60]) + ('\n(and %d more)' % (len(_bob_c) - 60) if len(_bob_c) > 60 else '')))
    except Exception as _bob_e:
        print('\n[Bob: scene changes] could not be read (%s)' % _bob_e)
`;

// The code Bob sends, wrapped. A JSON string is a valid Python string literal for any text (quotes, newlines, unicode).
export const wrapBlenderCode = (code) => `${PRELUDE}\n${RUN(code)}`;

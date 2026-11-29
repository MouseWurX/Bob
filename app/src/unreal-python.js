// Unreal Python (part of 🎮 Unreal tools, off unless switched on; Nov 29). The owner: Python is probably how Bob talks
// to Unreal best, as with Blender. UNPROVEN in our lab: written to Unreal's documented Python API and checked against a
// stand-in editor (test/unreal-stub), as we have yet to test it with a real Unreal Editor.
// Bob writes Python for the open editor (unreal_python). His code runs through the same remote link as unreal_look
// and unreal_edit, wrapped like Blender Python help (blender-python.js):
//   - before it: a few helpers in `bob` for the steps that are easy to get wrong in Unreal's API (spawn a shape or a
//     light with a label, move or turn by label, an exact size in centimetres, a new coloured material, aim at
//     something, put in a folder, save the level). Plain `unreal` still works.
//   - after it: what changed in the level, printed: actors added, removed and changed (place, turn, scale, mesh,
//     materials, folder, label), or "nothing in the level changed".
// All of it runs inside one editor transaction, so Ctrl+Z in the editor undoes the lot. His code runs as its own
// block (its line numbers in an error are his own), and the change list prints even when his code fails part way.

export const CHANGES = '[Bob: level changes]';

const PRELUDE = String.raw`
import unreal, math, traceback as _bob_tb

class _BobHelp:
    SHAPES = {'cube': '/Engine/BasicShapes/Cube', 'sphere': '/Engine/BasicShapes/Sphere', 'cylinder': '/Engine/BasicShapes/Cylinder', 'cone': '/Engine/BasicShapes/Cone', 'plane': '/Engine/BasicShapes/Plane'}
    LIGHTS = {'point': 'PointLight', 'spot': 'SpotLight', 'directional': 'DirectionalLight', 'rect': 'RectLight', 'sky': 'SkyLight'}
    OTHER = {'camera': 'CameraActor', 'player_start': 'PlayerStart'}
    COLORS = {'red': (0.8, 0.05, 0.05), 'green': (0.1, 0.6, 0.15), 'blue': (0.05, 0.2, 0.8), 'yellow': (0.9, 0.8, 0.1),
              'orange': (0.9, 0.4, 0.05), 'purple': (0.45, 0.1, 0.7), 'white': (0.9, 0.9, 0.9), 'black': (0.02, 0.02, 0.02),
              'grey': (0.5, 0.5, 0.5), 'gray': (0.5, 0.5, 0.5), 'brown': (0.4, 0.22, 0.1), 'wood': (0.45, 0.28, 0.12), 'gold': (0.85, 0.65, 0.15)}

    def _actors(self):
        return unreal.get_editor_subsystem(unreal.EditorActorSubsystem)

    def labels(self):
        return [a.get_actor_label() for a in self._actors().get_all_level_actors()]

    def find(self, label):
        if not isinstance(label, str):
            return label
        for a in self._actors().get_all_level_actors():
            if a.get_actor_label() == label:
                return a
        raise ValueError('there is no actor labelled "%s". Actors: %s' % (label, ', '.join(self.labels()[:40])))

    def _v(self, v, name='location'):
        if isinstance(v, unreal.Vector):
            return v
        if not (isinstance(v, (list, tuple)) and len(v) == 3):
            raise ValueError(name + ' needs three numbers, like (0, 0, 100), in centimetres (z is up)')
        return unreal.Vector(float(v[0]), float(v[1]), float(v[2]))

    def _r(self, v):
        if isinstance(v, unreal.Rotator):
            return v
        v = self._v(v, 'turn')
        return unreal.Rotator(v.x, v.y, v.z)  # roll, pitch, yaw in degrees

    def _free(self, label):
        if label and label in self.labels():
            raise ValueError('an actor is already labelled "%s"; use bob.find("%s") to change it, or pick another label' % (label, label))

    def spawn(self, kind, label=None, at=(0, 0, 0), turn=(0, 0, 0), scale=(1, 1, 1), mesh=None):
        """A shape (cube, sphere, cylinder, cone, plane), a light (point, spot, directional, rect, sky), camera, player_start, or a mesh asset path."""
        self._free(label)
        k = str(kind).lower().replace(' light', '').replace('_light', '')
        subs = self._actors()
        if mesh or k in self.SHAPES or str(kind).startswith('/'):
            path = mesh or self.SHAPES.get(k) or kind
            asset = unreal.EditorAssetLibrary.load_asset(path)
            if not asset:
                raise ValueError('there is no asset at %s' % path)
            a = subs.spawn_actor_from_object(asset, self._v(at), self._r(turn))
        elif k in self.LIGHTS or k in self.OTHER:
            a = subs.spawn_actor_from_class(getattr(unreal, self.LIGHTS.get(k) or self.OTHER[k]), self._v(at), self._r(turn))
        else:
            raise ValueError('kind is one of %s, or a mesh asset path like /Game/Props/SM_Crate' % ', '.join(list(self.SHAPES) + list(self.LIGHTS) + list(self.OTHER)))
        if scale != (1, 1, 1):
            a.set_actor_scale3d(self._v(scale, 'scale'))
        if label:
            a.set_actor_label(label)
        return a

    def move(self, actor, at=None, by=None, turn=None, scale=None):
        a = self.find(actor)
        if at is not None:
            a.set_actor_location(self._v(at), False, False)
        if by is not None:
            a.set_actor_location(a.get_actor_location() + self._v(by, 'by'), False, False)
        if turn is not None:
            a.set_actor_rotation(self._r(turn), False)
        if scale is not None:
            a.set_actor_scale3d(self._v(scale, 'scale'))
        return a

    def size(self, actor, cm):
        """Scale it so its box is exactly cm = (x, y, z) centimetres."""
        a = self.find(actor)
        want = self._v(cm, 'cm')
        origin, extent = a.get_actor_bounds(False)
        s = a.get_actor_scale3d()
        base = [2 * e / (k or 1) for e, k in ((extent.x, s.x), (extent.y, s.y), (extent.z, s.z))]
        if not all(b > 0 for b in base):
            raise ValueError('"%s" has no size to scale (a light or an empty actor)' % a.get_actor_label())
        a.set_actor_scale3d(unreal.Vector(want.x / base[0], want.y / base[1], want.z / base[2]))
        return a

    def color(self, c):
        if isinstance(c, str) and c.startswith('#') and len(c) == 7:
            srgb = [int(c[i:i + 2], 16) / 255 for i in (1, 3, 5)]
            return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in srgb)
        if isinstance(c, str):
            if c.lower() not in self.COLORS:
                raise ValueError('colour is a name (%s) or "#rrggbb"' % ', '.join(self.COLORS))
            return self.COLORS[c.lower()]
        return tuple(float(x) for x in c)[:3]

    def material(self, actor, name, color='grey', slot=0, folder='/Game/Bob/Materials'):
        """A new material instance called name, in that colour, on the actor's mesh. Other actors keep theirs."""
        a = self.find(actor)
        comp = a.get_component_by_class(unreal.StaticMeshComponent)
        if not comp:
            raise ValueError('"%s" has no mesh to colour' % a.get_actor_label())
        path = folder.rstrip('/') + '/' + name
        if unreal.EditorAssetLibrary.does_asset_exist(path):
            mi = unreal.EditorAssetLibrary.load_asset(path)
        else:
            tools = unreal.AssetToolsHelpers.get_asset_tools()
            mi = tools.create_asset(name, folder, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
            unreal.MaterialEditingLibrary.set_material_instance_parent(mi, unreal.EditorAssetLibrary.load_asset('/Engine/BasicShapes/BasicShapeMaterial'))
        r, g, b = self.color(color)
        unreal.MaterialEditingLibrary.set_material_instance_vector_parameter_value(mi, 'Color', unreal.LinearColor(r, g, b, 1.0))
        comp.set_material(int(slot), mi)
        return mi

    def light(self, label, kind='point', at=(0, 0, 300), intensity=None, color=None, turn=(0, 0, 0)):
        a = self.spawn(kind, label, at=at, turn=turn)
        comp = a.get_component_by_class(unreal.LightComponent)
        if comp and intensity is not None:
            comp.set_intensity(float(intensity))
        if comp and color is not None:
            r, g, b = self.color(color)
            comp.set_light_color(unreal.LinearColor(r, g, b, 1.0))
        return a

    def aim(self, actor, target):
        """Turn actor (a camera or a light) to face target (a label or a point)."""
        a = self.find(actor)
        t = self.find(target).get_actor_location() if isinstance(target, str) else self._v(target, 'target')
        a.set_actor_rotation(unreal.MathLibrary.find_look_at_rotation(a.get_actor_location(), t), False)
        return a

    def folder(self, actor, name):
        a = self.find(actor)
        a.set_folder_path(name)
        return a

    def save(self):
        unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).save_current_level()
        return 'saved'

bob = _BobHelp()

def _bob_snap():
    out = {}
    for a in unreal.get_editor_subsystem(unreal.EditorActorSubsystem).get_all_level_actors():
        try:
            l, r, s = a.get_actor_location(), a.get_actor_rotation(), a.get_actor_scale3d()
            f = lambda x, n: round(float(x), n) + 0.0
            d = {'class': a.get_class().get_name(), 'at': (f(l.x, 1), f(l.y, 1), f(l.z, 1)),
                 'turn': (f(r.roll, 1), f(r.pitch, 1), f(r.yaw, 1)), 'scale': (f(s.x, 3), f(s.y, 3), f(s.z, 3))}
            try:
                d['folder'] = str(a.get_folder_path())
            except Exception:
                pass
            c = a.get_component_by_class(unreal.StaticMeshComponent)
            if c and c.static_mesh:
                d['mesh'] = c.static_mesh.get_path_name().split('.')[0]
                d['materials'] = tuple(m.get_path_name().split('.')[0] for m in c.get_materials() if m)
            k = a.get_actor_label()
            while k in out:
                k += "'"
            out[k] = d
        except Exception:
            pass
    return out

def _bob_changes(b, a):
    names = {'at': 'place', 'turn': 'turn', 'scale': 'scale', 'mesh': 'mesh', 'materials': 'materials', 'folder': 'folder'}
    out = []
    gone = [k for k in b if k not in a]
    new = [k for k in a if k not in b]
    # a label change looks like one gone and one new with the same class and place
    for g in list(gone):
        for n in list(new):
            if b[g]['class'] == a[n]['class'] and b[g]['at'] == a[n]['at']:
                out.append('~ "%s" relabelled "%s"' % (g, n)); gone.remove(g); new.remove(n); b = dict(b); b[n] = b.pop(g); break
    for k in new:
        d = a[k]
        out.append('+ "%s" (%s) at %s%s%s%s%s' % (k, d['class'], list(d['at']), (', turned %s' % list(d['turn'])) if any(d['turn']) else '', (', scale %s' % list(d['scale'])) if d['scale'] != (1, 1, 1) else '',
                                             (', mesh %s' % d['mesh']) if d.get('mesh') else '', (', materials %s' % ', '.join(d['materials'])) if d.get('materials') else ''))
    for k in gone:
        out.append('- "%s" (%s)' % (k, b[k]['class']))
    for k in a:
        if k in b and k not in new:
            ch = ['%s %s -> %s' % (names[f], list(b[k].get(f)) if isinstance(b[k].get(f), tuple) else b[k].get(f), list(a[k].get(f)) if isinstance(a[k].get(f), tuple) else a[k].get(f))
                  for f in names if b[k].get(f) != a[k].get(f)]
            if ch:
                out.append('~ "%s": %s' % (k, '; '.join(ch)))
    return out
`;

const RUN = (code) => String.raw`
_bob_before = _bob_snap()
try:
    with unreal.ScopedEditorTransaction('Bob: Python'):
        exec(compile(${JSON.stringify(String(code))}, '<your code>', 'exec'), globals())
except Exception:
    _bob_t = [l for l in _bob_tb.format_exc().splitlines() if 'File "<string>"' not in l and 'exec(compile(' not in l]
    print('Error in your code:\n' + '\n'.join(_bob_t[-6:]))
finally:
    try:
        _bob_c = _bob_changes(_bob_before, _bob_snap())
        print('\n${CHANGES} ' + ('nothing in the level changed.' if not _bob_c else ('%d:\n' % len(_bob_c)) + '\n'.join(_bob_c[:60]) + ('\n(and %d more)' % (len(_bob_c) - 60) if len(_bob_c) > 60 else '')))
    except Exception as _bob_e:
        print('\n${CHANGES} could not be read (%s)' % _bob_e)
`;

// Bob's code, wrapped. A JSON string is a valid Python string literal for any text (quotes, newlines, unicode).
export const wrapUnrealCode = (code) => `${PRELUDE}\n${RUN(code)}`;

export const HELP_LINE = 'Helpers (plain unreal works too; centimetres, z up, turn = (roll, pitch, yaw) degrees): bob.spawn("cube", "Crate", at=(0, 0, 50), scale=(1, 1, 1)) (shapes cube sphere cylinder cone plane; lights point spot directional rect sky; camera; player_start; or a mesh path); bob.find("Crate"); bob.move("Crate", at=..., by=..., turn=..., scale=...); bob.size("Crate", (200, 100, 50)) exact cm; bob.material("Crate", "M_Crate_Red", color="red" or "#d62828"); bob.light("Lamp", "point", at=(0, 0, 300), intensity=5000); bob.aim("Camera", "Crate"); bob.folder("Crate", "Props"); bob.save(). After each run you see what changed in the level.';

// What came back, for the brain: his prints, any error, and the change list.
export function readRun(r) {
  const out = String(r?.output || '').trim();
  if (!r?.ok && !out) return `Error: ${r?.error || 'Unreal didn\'t run it.'}`;
  if (!out) return r?.ok ? 'Ran, but printed nothing (and the level change list didn\'t come back).' : `Error: ${r?.error || 'Unreal didn\'t run it.'}`;
  const failed = /^Error in your code:/m.test(out);
  return `${failed ? 'Error: your code stopped part way. ' : ''}${out.length > 6000 ? out.slice(0, 2500) + '\n[...]\n' + out.slice(-3000) : out}`;
}

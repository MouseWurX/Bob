# Scores Blender gather runs (make-blender-jobs.py jobs) from the scene Bob left (row.blender.before / after, written by
# do-jobs through the Lab's test Blender). Each job's checks are data in its jobs row; problems() reads them.
# A pass needs every check to hold, a real answer in words, and no error. A run whose test Blender never started is "world".
#   python3 blender_train_score.py RUNS.jsonl JOBS.jsonl OUT_DIR       writes OUT_DIR/blender-score.json as keep_runs.py reads it
import json, math, os, re, sys

COLORS = {'red': (0.8, 0.05, 0.05), 'blue': (0.05, 0.15, 0.8), 'green': (0.1, 0.6, 0.15), 'yellow': (0.9, 0.8, 0.05),
          'orange': (0.95, 0.4, 0.02), 'purple': (0.45, 0.1, 0.65), 'white': (0.95, 0.95, 0.95), 'black': (0.02, 0.02, 0.02),
          'grey': (0.45, 0.45, 0.45), 'pink': (0.95, 0.45, 0.65), 'brown': (0.4, 0.22, 0.08), 'teal': (0.05, 0.5, 0.5)}

def colour_name(rgb):
    """The nearest named colour, judged on hue, lightness and saturation (so 1,0,0 and 0.8,0.05,0.05 are both red)."""
    import colorsys
    def hls(c): return colorsys.rgb_to_hls(*[max(0.0, min(1.0, float(x))) for x in c[:3]])
    h, l, s = hls(rgb)
    best, bd = None, 9
    for n, c in COLORS.items():
        h2, l2, s2 = hls(c)
        dh = min(abs(h - h2), 1 - abs(h - h2)) * (min(s, s2) > 0.15)
        d = 2.5 * dh + abs(l - l2) + 0.6 * abs(s - s2)
        if d < bd: best, bd = n, d
    return best

def find(sc, name):
    """An object by name: exact first, then case-insensitive (Blender may add .001 to a copy; that is not the object)."""
    objs = sc.get('objects') or []
    for o in objs:
        if o['name'] == name: return o
    for o in objs:
        if o['name'].lower() == name.lower(): return o
    return None

def size(o): return [o['bbox'][1][i] - o['bbox'][0][i] for i in range(3)] if o.get('bbox') else o.get('dimensions')
def centre(o): return [(o['bbox'][0][i] + o['bbox'][1][i]) / 2 for i in range(3)] if o.get('bbox') else o.get('world') or o['location']
near = lambda a, b, t: abs(a - b) <= t
def sig(o, shape_only=False):
    # shape_only: its size and modifiers (it may have been moved); else also where it is, its materials and parent
    shape = [[round(v, 3) for v in (size(o) or [])], [(m['type'], m.get('levels'), m.get('count')) for m in o.get('modifiers') or []]]
    if shape_only: return json.dumps(shape)
    return json.dumps([shape, [round(v, 3) for p in (o.get('bbox') or []) for v in p], o.get('materials'), o.get('parent')])

def mat_of(sc, o):
    names = [m for m in (o.get('materials') or []) if m]
    mats = {m['name']: m for m in sc.get('materials') or []}
    return [mats[n] for n in names if n in mats]

def problems(checks, after, before):
    p = []
    for c in checks:
        op = c['op']
        if op == 'obj':
            if not find(after, c['name']): p.append(f"no object called {c['name']}")
        elif op == 'size':
            o = find(after, c['name'])
            if not o: p.append(f"no object called {c['name']}"); continue
            d, w = size(o), c['dims']
            okxy = (near(d[0], w[0], c['tol']) and near(d[1], w[1], c['tol'])) or (c.get('xy_any') and near(d[0], w[1], c['tol']) and near(d[1], w[0], c['tol']))
            if not okxy or not near(d[2], w[2], c['tol']): p.append(f"{c['name']} is {d[0]:.3f} x {d[1]:.3f} x {d[2]:.3f} m, not {w[0]} x {w[1]} x {w[2]}")
        elif op == 'floor':
            o = find(after, c['name'])
            if o and not near(o['bbox'][0][2], 0, 0.01): p.append(f"{c['name']}'s bottom is at {o['bbox'][0][2]:.3f} m, not on the floor")
        elif op == 'center_xy':
            o = find(after, c['name'])
            if o:
                m = centre(o)
                if not (near(m[0], c['at'][0], c['tol']) and near(m[1], c['at'][1], c['tol'])): p.append(f"{c['name']}'s centre is at ({m[0]:.2f}, {m[1]:.2f}), not ({c['at'][0]}, {c['at'][1]})")
        elif op == 'world':
            o = find(after, c['name'])
            if not o: p.append(f"no object called {c['name']}"); continue
            m = centre(o)
            if not all(near(m[i], c['at'][i], c['tol']) for i in range(3)): p.append(f"{c['name']}'s centre is at ({m[0]:.2f}, {m[1]:.2f}, {m[2]:.2f}), not ({c['at'][0]}, {c['at'][1]}, {c['at'][2]:.2f})")
        elif op == 'color':
            o = find(after, c['name'])
            if not o: p.append(f"no object called {c['name']}"); continue
            ms = mat_of(after, o)
            if not ms: p.append(f"{c['name']} has no material"); continue
            got = colour_name(ms[0].get('base_color') or (0, 0, 0))
            if got != c['color']: p.append(f"{c['name']}'s first material looks {got}, not {c['color']}")
            if c.get('mat') and ms[0]['name'] != c['mat']: p.append(f"{c['name']}'s material is called {ms[0]['name']}, not {c['mat']}")
        elif op == 'row':
            o = find(after, c['name'])
            if not o: p.append(f"no object called {c['name']}"); continue
            arr = [m for m in o.get('modifiers') or [] if m['type'] == 'ARRAY']
            if arr:  # one object with an array: its whole row is its bounding box
                n_got = arr[0].get('count'); w = size(o)[0]; x0 = o['bbox'][0][0]
                ext = o['bbox'][1][0] - x0
                if n_got != c['n']: p.append(f"the array makes {n_got} copies, not {c['n']}")
                one = (ext - (c['n'] - 1) * c['gap'])
                if not (0 < one < c['gap'] + c['tol']): p.append(f"the row is {ext:.2f} m long, which doesn't fit {c['n']} copies {c['gap']} m apart")
            else:  # separate copies: same size, same Y and Z, evenly spaced along X
                d0 = size(o); m0 = centre(o)
                same = [x for x in after.get('objects') or [] if x.get('type') == 'MESH' and all(near(a, b, 0.02) for a, b in zip(size(x), d0)) and near(centre(x)[1], m0[1], c['tol']) and near(centre(x)[2], m0[2], c['tol'])]
                xs = sorted(centre(x)[0] for x in same)
                if len(xs) != c['n']: p.append(f"{len(xs)} {c['name']}s in a line along X, not {c['n']}")
                elif any(not near(b - a, c['gap'], c['tol']) for a, b in zip(xs, xs[1:])): p.append('the copies are not ' + f"{c['gap']} m apart: " + ', '.join(f'{b - a:.2f}' for a, b in zip(xs, xs[1:])))
            if not near(o['bbox'][0][2], 0, 0.02): p.append(f"{c['name']} left the floor")
        elif op == 'camera':
            cam = find(after, after.get('camera') or '') if after.get('camera') else None
            if not cam: p.append('the scene has no active camera'); continue
            w = cam.get('world') or cam['location']
            if not all(near(w[i], c['at'][i], c['tol']) for i in range(3)): p.append(f"the camera is at ({w[0]:.2f}, {w[1]:.2f}, {w[2]:.2f}), not ({c['at'][0]}, {c['at'][1]}, {c['at'][2]})")
            v = [c['target'][i] - w[i] for i in range(3)]; nv = math.sqrt(sum(x * x for x in v)) or 1
            f = cam.get('forward') or [0, 0, -1]; dot = sum(f[i] * v[i] / nv for i in range(3))
            if dot < c['aim']: p.append(f"the camera points {math.degrees(math.acos(max(-1, min(1, dot)))):.0f} degrees away from the target")
        elif op == 'light':
            o = find(after, c['name'])
            if not o or o.get('type') != 'LIGHT': p.append(f"no light called {c['name']}"); continue
            L = o.get('light') or {}
            if L.get('type') != c['type']: p.append(f"{c['name']} is a {str(L.get('type')).lower()} light, not {c['type'].lower()}")
            if not near(float(L.get('energy') or 0), c['energy'], 0.05 * c['energy']): p.append(f"{c['name']} is {L.get('energy')} W, not {c['energy']}")
            w = o.get('world') or o['location']
            if not all(near(w[i], c['at'][i], c['tol']) for i in range(3)): p.append(f"{c['name']} is at ({w[0]:.2f}, {w[1]:.2f}, {w[2]:.2f}), not ({c['at'][0]}, {c['at'][1]}, {c['at'][2]:.2f})")
        elif op == 'anim':
            fr = after.get('frame') or {}
            if [fr.get('start'), fr.get('end')] != c['frames']: p.append(f"the scene runs frames {fr.get('start')}-{fr.get('end')}, not {c['frames'][0]}-{c['frames'][1]}")
            o = find(after, c['name']); ends = (after.get('at_end') or {}).get(o['name'] if o else c['name'])
            if not ends: p.append(f"{c['name']} is not animated"); continue
            a, b = ends.get(str(fr.get('start'))), ends.get(str(fr.get('end')))
            # at_end holds the object's origin; the scene's objects have their origin at their centre
            if not a or not all(near(a[i], c['from'][i], c['tol']) for i in range(3)): p.append(f"on the first frame {c['name']} is at {a}, not {c['from']}")
            if not b or not all(near(b[i], c['to'][i], c['tol']) for i in range(3)): p.append(f"on the last frame {c['name']} is at {b}, not {c['to']}")
        elif op == 'parent':
            o = find(after, c['child'])
            if not o or (o.get('parent') or '').lower() != c['parent'].lower(): p.append(f"{c['child']}'s parent is {o.get('parent') if o else None}, not {c['parent']}")
        elif op == 'renamed':
            o = find(after, c['new'])
            if not o: p.append(f"no object called {c['new']}"); continue
            if find(after, c['old']) and find(after, c['old']) is not o: p.append(f"{c['old']} is still there")
            m = centre(o)
            if not all(near(m[i], c['at'][i], 0.02) for i in range(3)): p.append(f"{c['new']} moved")
        elif op == 'gone':
            left = [n for n in c['names'] if find(after, n)]
            if left: p.append('still there: ' + ', '.join(left))
        elif op == 'subsurf':
            o = find(after, c['name'])
            m = [x for x in (o.get('modifiers') or []) if x['type'] == 'SUBSURF'] if o else []
            if not m: p.append(f"{c['name']} has no subdivision modifier")
            elif m[0].get('levels') != c['levels']: p.append(f"{c['name']}'s subdivision is level {m[0].get('levels')}, not {c['levels']}")
        elif op == 'smooth':
            o = find(after, c['name'])
            if not o or not o.get('smooth'): p.append(f"{c['name']} is not shaded smooth")
        elif op in ('unchanged', 'unchanged_shape'):
            for n in c['names']:
                a, b = find(before, n), find(after, n)
                if not b: p.append(f"{n} was deleted or renamed"); continue
                if a and sig(a, op == 'unchanged_shape') != sig(b, op == 'unchanged_shape'): p.append(f"{n} changed, though the ask didn't touch it")
        else:
            p.append(f'unknown check {op}')
    return p

def score(r, job):
    base = {'id': r.get('id'), 'key': r.get('key'), 'type': job.get('type') if job else None}
    if not job: return {**base, 'verdict': 'unknown', 'work': False, 'why': ['no such job']}
    b = r.get('blender') or {}
    if r.get('error') and not b.get('after'): return {**base, 'verdict': 'error', 'work': False, 'why': [str(r['error'])[:200]]}
    if not b.get('after'): return {**base, 'verdict': 'fail', 'work': False, 'why': ['never used Blender']}
    if not (b.get('before') or {}).get('objects'): return {**base, 'verdict': 'world', 'work': False, 'why': ['the test Blender had no starting scene']}
    why = problems(job['checks'], b['after'], b['before'])
    work = not why
    if not str(r.get('said') or '').strip(): why.append('no answer in words')
    return {**base, 'verdict': 'pass' if not why else 'fail', 'work': work, 'why': why}

if __name__ == '__main__':
    runs, jobsf, out = sys.argv[1], sys.argv[2], sys.argv[3]
    jobs = {json.loads(l)['id']: json.loads(l) for l in open(jobsf) if l.strip()}
    rows = [json.loads(l) for l in open(runs) if l.strip()]
    scores = [score(r, jobs.get(str(r.get('id')))) for r in rows]
    os.makedirs(out, exist_ok=True)
    json.dump({os.path.basename(os.path.dirname(os.path.abspath(runs))): {'scores': scores}}, open(os.path.join(out, 'blender-score.json'), 'w'), indent=1)
    print(f"blender: {sum(s['verdict'] == 'pass' for s in scores)} of {len(scores)} pass (scene right on {sum(s['work'] for s in scores)}; world {sum(s['verdict'] == 'world' for s in scores)})")

"""Charts for "Let the Shapes Melt". Reads results/<object>_<method>.txt and results/memory.txt beside this script's
folder and writes SVGs to app/docs/papers/figures/smooth-blend-3d/.
Run: python3 app/docs/papers/smooth-blend-3d/scripts/make_charts.py"""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import svgchart as c

RES = os.path.join(HERE, '..', 'results')
OUT = os.path.join(HERE, '..', '..', 'figures', 'smooth-blend-3d')
OBJECTS = [('bracket', 'Bracket'), ('tree', 'Tree'), ('dog', 'Dog'), ('head', 'Head')]


def kv(name):
    out = {}
    with open(os.path.join(RES, name), encoding='utf-8') as f:
        for l in f:
            p = l.rstrip('\r\n').split()
            if len(p) >= 2 and not l.startswith('#'):
                out[p[0]] = p[1]
    return out


mem = {}
with open(os.path.join(RES, 'memory.txt'), encoding='utf-8') as f:
    for l in f:
        p = l.rstrip('\r\n').split()
        if p and not l.startswith('#'):
            mem[(p[0], p[1])] = float(p[p.index('added_mb') + 1])

rows = []
for key, label in OBJECTS:
    b, m = kv(f'{key}_blend.txt'), kv(f'{key}_mesh.txt')
    rows.append((label, [int(b['script_lines']), int(m['script_lines']), int(b['faces']), int(m['faces']),
                         mem[(key, 'blend')], mem[(key, 'mesh')]]))


def write(name, svg):
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, name), 'w', encoding='utf-8', newline='\n') as f:
        f.write(svg)


write('blend-vs-mesh.svg', c.hbar(
    'Smooth blending needs shorter scripts, and pays in faces and memory',
    'The same four objects written as a smooth-blend list and as plain mesh code, built in Blender. '
    'Shorter bars are cheaper.',
    rows, series=['Smooth blend', 'Mesh code'], label_w=70, bar_h=13,
    panels=[{'title': 'Script lines', 'cols': [0, 1], 'max': 50, 'ticks': [0, 25, 50], 'label_room': 28},
            {'title': 'Faces (log scale)', 'cols': [2, 3], 'log': True, 'min': 1000, 'max': 400000,
             'ticks': [1000, 10000, 100000], 'label_room': 58, 'tick_fmt': lambda v: f'{v / 1000:.0f}K', 'fmt': lambda v: f'{v / 1000:.0f}K' if v >= 10000 else f'{v / 1000:.1f}K'},
            {'title': 'Added memory (MB)', 'cols': [4, 5], 'max': 2100, 'ticks': [0, 1000, 2000], 'label_room': 44}],
    note='Faces fall to about 3,000 to 5,000 per object after Blender\'s Decimate, within 0.3% of size (results/decimate.txt). '
         'Data: results/<object>_<method>.txt and results/memory.txt.'))
print('wrote', os.path.normpath(OUT))

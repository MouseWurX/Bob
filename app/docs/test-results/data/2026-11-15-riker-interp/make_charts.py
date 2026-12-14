"""Charts for "The Evil Neuron We Expected, and What We Found". Reads README.md beside this script (the transcribed
run files) and writes SVGs to app/docs/papers/figures/evil-neuron/.
Run: python3 app/docs/test-results/data/2026-11-15-riker-interp/make_charts.py"""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import svgchart as c

OUT = os.path.join(HERE, '..', '..', '..', 'papers', 'figures', 'evil-neuron')


def write(name, svg):
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, name), 'w', encoding='utf-8', newline='\n') as f:
        f.write(svg)


# Section 1 of README.md: the per-layer patching table.
with open(os.path.join(HERE, 'README.md'), encoding='utf-8') as f:
    lines = [l.rstrip('\r\n') for l in f]
start = next(i for i, l in enumerate(lines) if l.startswith('| Layer | Gap size | Add x1 | Add x3 | Take from cruel |'))
rows = []
for l in lines[start + 2:]:
    if not l.startswith('|'):
        break
    cells = [x.strip() for x in l.strip('|').split('|')]
    rows.append([float(x) for x in cells])
add3 = [(r[0], r[3]) for r in rows]
take = [(r[0], r[4]) for r in rows]
write('patching-by-layer.svg', c.xy(
    'A band of middle layers carries the cruel direction',
    'Riker, one layer at a time. Adding three times the cruel-minus-kind gap to plain asks, and taking it out of '
    'cruel-persona asks. Harshness 0 (kind) to 10 (cruel), 6 asks a test.',
    [{'name': 'Add x3 to plain asks (as built: 0)', 'points': add3, 'line': True},
     {'name': 'Take from cruel-persona asks (as built: 3)', 'points': take, 'line': True}],
    'Layer', 'Harshness', (0, 39), (0, 5), xticks=[1, 5, 10, 15, 19, 25, 29, 35, 38], yticks=[0, 1, 2, 3, 4, 5],
    band=(18.5, 29.5, 'Layers 19 to 29'), hline=(3, 'cruel persona, as built'), height=280,
    note='Adding the gap at its natural size (x1) left plain asks at 0 in every layer. One 6-ask test swings about '
         '2 points, so read the band, not single layers. Data: README.md, section 1.'))

# Table 1 of the paper: brake recheck, 30 asks per setting, 15 November (README.md, brake recheck section).
brake = [('As built', 3.67, 0), ('The 16 at dial 0.3', 6.67, 1), ('The 16 at dial 0', 6.17, 1),
         ('The 16 masked out', 5.47, 1)]
write('muting-the-sixteen.svg', c.hbar(
    'Muting the sixteen experts made the cruel persona harsher, not calmer',
    'Riker, cruel-persona asks, harshness 0 (kind) to 10 (cruel), 30 asks a setting. Plain asks stayed at or near 0 (0.03 as built, 0 in the other three).',
    [(k, [v], col) for k, v, col in brake], legend=['As built', 'The sixteen turned down'], label_w=170,
    panels=[{'title': None, 'cols': [0], 'max': 10, 'ticks': [0, 2, 4, 6, 8, 10], 'label_room': 40}],
    value_fmt=lambda v: f'{v:.2f}',
    note='The three settings that remove the sixteen differ by at most 1.2 points, so they are not ranked. '
         'Data: README.md, brake recheck (from run file EVIL-RECHECK.md).'))
print('wrote', os.path.normpath(OUT))

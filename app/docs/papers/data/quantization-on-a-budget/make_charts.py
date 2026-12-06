"""Charts for "Rounding Beats Bits, Until the Jobs". Reads the TSVs beside this script; writes SVGs to
app/docs/papers/figures/quantization-on-a-budget/. Run: python3 app/docs/papers/data/quantization-on-a-budget/make_charts.py"""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import svgchart as c

OUT = os.path.join(HERE, '..', '..', 'figures', 'quantization-on-a-budget')


def tsv(name):
    rows = {}
    with open(os.path.join(HERE, name), encoding='utf-8') as f:
        lines = [l.rstrip('\r\n') for l in f if l.strip()]
    head = lines[0].lstrip('# ').split('\t')
    for l in lines[1:]:
        p = l.split('\t')
        key = (p[0], p[1]) if head[0] == 'set' else p[0]
        rows[key] = dict(zip(head, p))
    return rows


def bits():
    out = {}
    with open(os.path.join(HERE, '0.6b-sizes.txt'), encoding='utf-8') as f:
        for l in f:
            l = l.rstrip('\r\n')
            if not l:
                continue
            name, rest = l.split(': file ')
            out[name] = float(rest.split('linears ')[1].split(' bits')[0])
    return out


def write(name, svg):
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, name), 'w', encoding='utf-8', newline='\n') as f:
        f.write(svg)


b = bits()
s3 = tsv('0.6b-sweep3-kld.tsv')      # 2-bit rows (Table 4.1)
t3 = tsv('0.6b-3bit-kld.tsv')        # 3-bit rows (Table 4.2)
k = lambda t, n: float(t[n]['mean_kld'])

# Figure 1: closeness against bits a weight, Qwen3 0.6B.
llama = [  # name, table, label, (dx, dy, anchor)
    ('LLAMA-IQ2_XXS-MIX', s3, 'IQ2_XXS', (8, -8, 'start')),
    ('LLAMA-IQ2_XXS-PURE', s3, None, None),
    ('LLAMA-IQ2_XS-MIX', s3, 'IQ2_XS', (8, -8, 'start')),
    ('LLAMA-IQ2_S-MIX', s3, 'IQ2_S', (8, -8, 'start')),
    ('LLAMA-Q2_K-PURE', s3, 'Q2_K', (8, 14, 'start')),
    ('LLAMA-Q2_K-MIX', s3, 'Q2_K mix', (-8, -10, 'end')),
    ('LLAMA-IQ3_XXS-MIX', t3, 'IQ3_XXS', (8, -8, 'start')),
    ('LLAMA-Q3_K_S-MIX', t3, 'Q3_K_S', (8, -6, 'start')),
    ('LLAMA-IQ3_S-MIX', t3, 'IQ3_S', (8, 14, 'start')),
    ('LLAMA-Q3_K_M-MIX', t3, 'Q3_K_M', (-8, -10, 'end')),
]
pts = []
for name, t, lab, off in llama:
    p = (b[name], k(t, name), lab)
    pts.append(p + (off,) if off else p)
trellis = [(b['TRL2-YAQA-D1'], k(s3, 'TRL2-YAQA-D1'), 'Trellis 2-bit', (8, 16, 'start')),
           (b['TRL3-YAQA-D1'], k(t3, 'TRL3-YAQA-D1'), 'Trellis 3-bit', (8, -10, 'start'))]
gptq = [(b['GPTQ-q2_0'], k(s3, 'GPTQ-q2_0'), 'Q2_0 + GPTQ', (8, 16, 'start'))]
write('kld-vs-bits-0.6b.svg', c.xy(
    'At the same size, better rounding beats more bits',
    'Qwen3 0.6B. Lower is closer to the full model (mean KLD, log scale). '
    'Trellis is the closest file at each bit level.',
    [{'name': 'llama.cpp types, importance matrix', 'points': pts},
     {'name': 'Trellis (YAQA, damping 1)', 'points': trellis, 'line': True},
     {'name': 'Q2_0 with GPTQ rounding', 'points': gptq}],
    'Bits a weight in the linear layers', 'Mean KLD (log)', (1.9, 4.0), (0.15, 6), ylog=True,
    xticks=[2, 2.5, 3, 3.5, 4], yticks=[0.2, 0.5, 1, 2, 5],
    note='Left out, off the scale: stock rounding with no importance matrix (Q2_0 14.98, Q2_K 9.22). '
         'Two-bit rows from sweep 3 (seed 0), three-bit rows from the 3-bit run. '
         'Data: 0.6b-sweep3-kld.tsv, 0.6b-3bit-kld.tsv, 0.6b-sizes.txt.'))

# Figure 2: the planner, Qwen3.5 4B Heretic, same file size.
w = tsv('4b-wicktrim-kld.tsv')
g = lambda s, n: float(w[(s, n)]['mean_kld'])
rows = []
for label, n2, n16 in [('llama.cpp (IQ2_XXS / IQ1_M)', 'STOCK-IQ2_XXS', 'STOCK-IQ1_M'),
                       ('NARIQ', 'NARIQ-2', 'NARIQ-1.6'), ('WICK', 'WICK-2', 'WICK-1.6'),
                       ('HEAL-WICK', 'HEAL-WICK-2', 'HEAL-WICK-1.6')]:
    rows.append((label, [g('kld', n2), g('kld-tools', n2), g('kld', n16), g('kld-tools', n16)]))
write('planner-kld-4b.svg', c.hbar(
    'At the same file size, the planner matters more than the format',
    'Qwen3.5 4B Heretic. Mean KLD against the full model; shorter is closer. Every file in a panel is the same size.',
    rows, series=['On text', 'On tool work'],
    panels=[{'title': 'Size 2 (1.536 GB)', 'cols': [0, 1], 'max': 1.6, 'ticks': [0, 0.5, 1, 1.5]},
            {'title': 'Size 1.6 (1.433 GB)', 'cols': [2, 3], 'max': 1.6, 'ticks': [0, 0.5, 1, 1.5]}],
    value_fmt=lambda v: f'{v:.2f}',
    note=f"The full model at Q8 (4.16 GB) scores {g('kld', 'FRAME'):.3f} on text and {g('kld-tools', 'FRAME'):.3f} "
         'on tool work. Data: 4b-wicktrim-kld.tsv.'))

# Figure 3: at 4 bits, closeness against Bob's held-out jobs.
j = tsv('4b-bits-jobs-files-kld.tsv')
passes = {}  # 4b-bits-jobs-results.md: passes in inbox + office + repo + web
with open(os.path.join(HERE, '4b-bits-jobs-results.md'), encoding='utf-8') as f:
    for l in f:
        cells = [x.strip() for x in l.rstrip('\r\n').split('|')]
        if len(cells) > 6 and cells[1].startswith('q4b-'):
            passes[cells[1][4:]] = sum(int(x.split('/')[0]) for x in cells[2:6])
labels = {'stock': ('Stock Q4_K_M', (8, -8, 'start')), 'part': ('Bits by part', (8, 16, 'start')),
          'heal': ('Healed on text', (8, -8, 'start')), 'session': ('Healed on agent sessions', (-8, 20, 'end'))}
pts = [(float(j[n]['mean_kld']), passes[n], labels[n][0], labels[n][1]) for n in ['stock', 'part', 'heal', 'session']]
write('closeness-vs-jobs-4b.svg', c.xy(
    'At 4 bits, the closest file did not pass the most jobs',
    'Qwen3-4B, four files of the same size (2.50 GB). Closeness on text (left is closer) against '
    "Bob's 65 held-out jobs passed.",
    [{'name': 'file', 'points': pts}],
    'Mean KLD on text (lower is closer)', 'Jobs passed, of 65', (0.028, 0.05), (6, 14),
    xticks=[0.03, 0.035, 0.04, 0.045, 0.05], yticks=[6, 8, 10, 12, 14],
    xtick_fmt=lambda v: f'{v:.3f}', height=260,
    note='One run per file, so these gaps are inside the noise. Data: 4b-bits-jobs-files-kld.tsv, 4b-bits-jobs-results.md.'))
print('wrote', os.path.normpath(OUT))

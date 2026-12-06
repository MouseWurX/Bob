"""Charts for "One Card, One Budget". Reads the run consoles and fit lines in
app/docs/test-results/data/2026-12-06-qwen4-speed/ and writes SVGs to app/docs/papers/figures/one-card-one-budget/.
Run: python3 app/docs/test-results/data/2026-12-06-qwen4-speed/make_charts.py
Each speed is the last run of that row and prompt in the console (the warm run the paper's tables quote):
write = gen (tokens a second), read = eng_pp. FLYX read = prompt tokens / prefill time."""
import os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import svgchart as c

OUT = os.path.join(HERE, '..', '..', '..', 'papers', 'figures', 'one-card-one-budget')


def read(name):
    with open(os.path.join(HERE, name), encoding='utf-8') as f:
        return [l.rstrip('\r\n') for l in f]


runs = {}   # (row, prompt) -> {'write', 'read'}; later runs overwrite earlier ones
for name in ['read-console.txt', 'read2-console.txt', 'run3-console.txt']:
    for l in read(name):
        m = re.match(r'(\S+) ([cde]) run\d+ .*eng_pp=(\d+).* gen=([\d.]+) ', l)
        if m:
            runs[(m[1], m[2])] = {'read': float(m[3]), 'write': float(m[4])}
flyx, cur = {}, None
for l in read('read-console.txt'):
    m = re.match(r'== (flyx-\S+) start', l)
    if m:
        cur = m[1]
    m = re.search(r'prompt (\d+) tok \| prefill +([\d.]+) ms \| \d+ tok +[\d.]+ ms = +([\d.]+) tok/s', l)
    if m and cur:
        p = 'd' if int(m[1]) > 5000 else 'c'
        flyx[(cur, p)] = {'read': int(m[1]) / float(m[2]) * 1000, 'write': float(m[3])}
layers, cur = {}, None
for l in read('fit-and-attention-lines.txt'):
    if l.startswith('== '):
        cur = l[3:].strip()
    m = re.search(r'fit kept for later contexts: (\d+) layers', l)
    if m and cur:
        layers[cur] = int(m[1])


def write(name, svg):
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, name), 'w', encoding='utf-8', newline='\n') as f:
        f.write(svg)


# Figure 1: one setting closed the reading gap (Table 2).
rows = []
for label, key in [('Step 512 (llama.cpp default)', 'R-base'), ('Step 512 + stream-ahead', 'R-sa'),
                   ('Step 1024 + stream-ahead + pinned', 'R-sa-pin-ub1024'),
                   ('Step 2048 + stream-ahead + pinned', 'R-sa-pin-ub2048'), ('Step 2048', 'R-ub2048')]:
    r = runs[(key, 'd')]
    rows.append((label, [r['read'], r['write']], 0))
for label, key in [('FLYX, plain', 'flyx-nospec'), ('FLYX, MTP', 'flyx-auto')]:
    r = flyx[(key, 'd')]
    rows.append((label, [r['read'], r['write']], 1))
write('reading-step-vs-flyx.svg', c.hbar(
    'One setting, the reading step, put Lamplight ahead of FLYX',
    'Qwen 4 35B on one 16 GB card, 64K chat, 11.5K-token prompt. Tokens a second; longer is faster.',
    rows, series=['read', 'write'], legend=['Lamplight', 'FLYX'], label_w=240,
    panels=[{'title': 'Reading the prompt', 'cols': [0], 'max': 2500, 'ticks': [0, 1000, 2000], 'label_room': 60},
            {'title': 'Writing after it', 'cols': [1], 'max': 100, 'ticks': [0, 50, 100], 'label_room': 44}],
    highlight={'Step 2048'},
    note='Stream-ahead lowered writing speed in every row it was on. '
         'Data: read-console.txt (last warm run of each row; FLYX from its own bench lines).'))

# Figure 2: the cliff. Same card, bigger chat, fixed expert cache.
rows = []
for label, key in [('64K, cache 8,000 MiB', 'B64-c8000-ub2048'), ('128K, cache 8,000 MiB', 'B128-c8000-ub2048'),
                   ('256K, cache 8,000 MiB', 'B256-c8000-ub2048'), ('256K, cache 6,000 MiB', 'B256-c6000-ub2048'),
                   ('256K, cache 4,000 MiB', 'B256-c4000-ub2048')]:
    rows.append((label, [layers[key], runs[(key, 'c')]['write']], 0 if key != 'B256-c8000-ub2048' else 1))
write('expert-cache-cliff.svg', c.hbar(
    'At 256K, a fixed expert cache pushes layers off the card',
    'Qwen 4 35B, q8 chat memory, step 2048. Shrinking the expert cache gives the room back to the layers.',
    rows, series=['layers', 'write'], label_w=200, legend=['All layers fit, or nearly', 'Layers pushed off the card'],
    panels=[{'title': 'Layers on the card (of 42)', 'cols': [0], 'max': 42, 'ticks': [0, 14, 28, 42], 'label_room': 40},
            {'title': 'Writing, tokens a second', 'cols': [1], 'max': 110, 'ticks': [0, 50, 100], 'label_room': 48}],
    note='Writing after the 1.4K prompt. Data: read2-console.txt, fit-and-attention-lines.txt.'))

# Figure 3: writing speed against chat size, with and without the rule.
K = 1024
rule = [(64 * K, runs[('B64-c8000-ub2048', 'c')]['write'], '8,000 MiB', (0, -14, 'middle')),
        (128 * K, runs[('B128-c8000-ub2048', 'c')]['write'], '8,000 MiB', (8, -10, 'start')),
        (256 * K, runs[('B256-c4000-ub2048', 'c')]['write'], '4,000 MiB', (8, -10, 'start')),
        (1024 * K, runs[('F1M-q4-fill-ub512', 'c')]['write'], '1,000 MiB floor + fill, step 512', (-6, 24, 'end'))]
fixed = [(64 * K, runs[('B64-c8000-ub2048', 'c')]['write']),
         (128 * K, runs[('B128-c8000-ub2048', 'c')]['write']),
         (256 * K, runs[('B256-c8000-ub2048', 'c')]['write'], '8,000 MiB: 17 of 42 layers on the card', (-8, 20, 'end'))]
write('write-vs-chat-size.svg', c.xy(
    'With the cache sized to the chat, writing falls slowly instead of falling off a cliff',
    'Qwen 4 35B on one 16 GB card. Writing speed after the 1.4K prompt; labels give the expert cache. The two lines share the 64K and 128K rows.',
    [{'name': 'Cache shrinks as the chat grows', 'points': rule, 'line': True},
     {'name': 'Cache fixed at 8,000 MiB', 'points': fixed, 'line': True}],
    'Chat size (tokens, log scale)', 'Writing, tokens a second', (50 * K, 1300 * K), (0, 120), xlog=True,
    xticks=[64 * K, 128 * K, 256 * K, 512 * K, 1024 * K], yticks=[0, 20, 40, 60, 80, 100, 120],
    xtick_fmt=lambda v: f'{v / K / 1024:.0f}M' if v >= 1024 * K else f'{v / K:.0f}K', height=280,
    note='1M uses q4 chat memory; the others q8. At 1M a fixed 2,500 MiB cache left 3 layers on the card and wrote 15.0. '
         'Data: read2-console.txt, run3-console.txt, fit-and-attention-lines.txt.'))
print('wrote', os.path.normpath(OUT))

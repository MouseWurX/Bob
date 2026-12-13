# quick-check kit: llama-perplexity --kl-divergence logs -> summary.tsv. Same reading as app/model-lab/quick-check.mjs
# (parseKldLog): each per-chunk row is the running mean, so one 32-chunk run gives the 1, 2, 4, 8 and 16 chunk numbers.
#   ladder_summary.py OUT_TSV META_TSV LOG...    META_TSV: name<TAB>size_bytes<TAB>seconds, one line a file
import sys, re, os
num = r'(-?[0-9.]+(?:e[-+]?[0-9]+)?|nan|inf)'
row = re.compile(rf'^\s*(\d+)\s+{num}\s*±\s*{num}\s+{num}\s*±\s*{num}\s+{num}\s*±\s*{num}\s+{num}\s*±\s*{num}\s*%\s+{num}\s*±\s*{num}\s*%', re.I)
AT = [1, 2, 4, 8, 16, 32]
def parse(text):
    ch = {}
    for line in text.replace('\r\n', '\n').split('\n'):
        m = row.match(line)
        if m: ch[int(m.group(1))] = (float(m.group(6)), float(m.group(10)))
    g = lambda r: (lambda m: float(m.group(1)) if m else None)(re.search(r, text))
    return ch, g(r'Mean\s+KLD:\s*([0-9.eE+-]+)'), g(r'Median\s+KLD:\s*([0-9.eE+-]+)'), g(r'Same top p:\s*([0-9.]+)')
out, meta_f, logs = sys.argv[1], sys.argv[2], sys.argv[3:]
meta = {}
if os.path.exists(meta_f):
    for l in open(meta_f):
        p = l.rstrip('\n').split('\t')
        if len(p) >= 3: meta[p[0]] = p[1:3]
with open(out, 'w') as f:
    f.write('\t'.join(['name', 'size_bytes', 'seconds'] + [f'kld{n}' for n in AT] + [f'same{n}' for n in AT] + ['mean32', 'median32']) + '\n')
    for lp in logs:
        name = os.path.basename(lp)[4:-4] if os.path.basename(lp).startswith('kld-') else os.path.basename(lp)
        ch, mean, med, same = parse(open(lp, encoding='utf-8', errors='replace').read())
        if not ch: continue
        cell = lambda v: '' if v is None else f'{v:g}'
        f.write('\t'.join([name] + meta.get(name, ['', '']) + [cell(ch.get(n, (None,))[0]) for n in AT]
                          + [cell(ch.get(n, (None, None))[1]) for n in AT] + [cell(mean), cell(med)]) + '\n')
print(open(out).read())

# sweep_summary.py OUT: one table from the sweep's logs (kld-<text>-<level>.log): mean and median KLD, same top word,
# and, from lookups-<text>.tsv (lookups.py on the reference's own row counts), rows kept and the share of that text's
# lookups that read a dropped row. Levels: all (no key), read (keep every read row: drops only
# rows never read while counting), 50, 20, 5 (% of read rows, busiest first), none (every row zero).
import sys, re, glob, os
out = sys.argv[1]; rows = []
for p in sorted(glob.glob(os.path.join(out, 'kld-*.log'))):
    t = open(p, errors='replace').read(); name = os.path.basename(p)[4:-4]
    g = lambda rx: (re.search(rx, t) or [None, ''])[1]
    rows.append((name, g(r'Mean\s+KLD:\s*([0-9.]+)'), g(r'Median\s+KLD:\s*([0-9.]+)'), g(r'Same top p:\s*([0-9.]+)'),
                 '', ''))
look = {}
for p in glob.glob(os.path.join(out, 'lookups-*.tsv')):
    tx = os.path.basename(p)[8:-4]
    for line in open(p).read().splitlines()[1:]:
        lv, kept, dropped = line.split('\t'); look[f'{tx}-{lv}'] = (dropped, kept)
rows = [r[:4] + look.get(r[0], ('', '')) for r in rows]
order = {'read': 0, '50': 1, '20': 2, '5': 3, 'none': 4}
rows.sort(key=lambda r: (r[0].rsplit('-', 1)[0], order.get(r[0].rsplit('-', 1)[-1], 9)))
print('run\tmean_kld\tmedian_kld\tsame_top_pct\tdropped_lookups\tkept_rows')
for r in rows: print('\t'.join(x or '-' for x in r))

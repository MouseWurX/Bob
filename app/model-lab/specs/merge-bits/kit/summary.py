# summary.py OUT ARMS...: one table from the arm logs: file and expert size, drift on both texts (mean and median KLD,
# same top word) against the full brain at Q8_0, and llama-bench prompt and writing speed.
import sys, re
out = sys.argv[1]
def g(path, rx):
    try: m = re.search(rx, open(path, errors='replace').read())
    except FileNotFoundError: return ''
    return m.group(1) if m else ''
print('arm\tfile_gb\texperts_gb\twiki_mean_kld\twiki_median_kld\twiki_same_top\tlessons_mean_kld\tlessons_median_kld\tlessons_same_top\tpp512\ttg128')
for a in sys.argv[2:]:
    row = [a, g(f'{out}/size-{a}.txt', r'^([0-9.]+)'), g(f'{out}/size-{a}.txt', r'^[0-9.]+ ([0-9.]+)')]
    for tx in ('wiki', 'lessons'):
        p = f'{out}/kld-{tx}-{a}.log'
        row += [g(p, r'Mean\s+KLD:\s*([0-9.]+)'), g(p, r'Median\s+KLD:\s*([0-9.]+)'), g(p, r'Same top p:\s*([0-9.]+)')]
    b = f'{out}/bench-{a}.log'
    row += [g(b, r'pp512\s*\|\s*([0-9.]+)'), g(b, r'tg128\s*\|\s*([0-9.]+)')]
    print('\t'.join(x or '-' for x in row))

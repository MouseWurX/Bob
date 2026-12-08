# rank.py COUNTS.u32 RANK.u32 RANK.tsv: Lamplight's per-row read counts (LLAMA_TABLE_COUNT, one little-endian uint32
# per row) -> the ranking the A11 mask and A13 hot rows read: row ids busiest first, ties by lower id, unread rows left
# out. Also writes a zero .bits file of the right length (the 0% level) and prints the skew. Uses numpy; 160M rows fit.
import sys, numpy as np
c = np.fromfile(sys.argv[1], dtype='<u4'); n = c.size
read = np.flatnonzero(c)
order = read[np.lexsort((read, -c[read].astype(np.int64)))]
order.astype('<u4').tofile(sys.argv[2])
with open(sys.argv[3], 'w') as f:
    f.write('row\treads\n')
    for r in order[:200000]: f.write(f'{r}\t{c[r]}\n')
np.zeros((n + 7) // 8, dtype=np.uint8).tofile(sys.argv[2].rsplit('.', 1)[0] + '-none.bits')
tot = int(c.sum(dtype=np.int64)); s = np.cumsum(c[order].astype(np.int64))
def share(p):
    k = max(1, int(n * p / 100)); return 100.0 * (s[min(k, len(s)) - 1] / tot if len(s) else 0)
print(f'rows {n}, read at least once {len(order)} ({100 * len(order) / n:.2f}%), never read {n - len(order)} ({100 * (n - len(order)) / n:.2f}%), reads {tot}')
for p in (1, 10, 50): print(f'busiest {p}% of rows hold {share(p):.1f}% of reads')
for p in (100, 50, 20, 5): print(f'keep {p}% of the read rows = {int(len(order) * p / 100)} rows = {100 * int(len(order) * p / 100) / n:.2f}% of the table')

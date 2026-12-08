# lookups.py COUNT.u32 W LEVEL...: what each keep level drops of one text's lookups. COUNT is the row counts
# (LLAMA_TABLE_COUNT) from that text's reference run; W holds rank.u32 (read rows, busiest first), rank-<P>.u32 and
# rank-none.bits from rank.py. Prints level, rows kept, and the share of the text's lookups that read a dropped row.
import sys, os, numpy as np
c = np.fromfile(sys.argv[1], dtype='<u4').astype(np.int64); w = sys.argv[2]; tot = int(c.sum()) or 1
print('level\tkept_rows\tdropped_lookups')
for lv in sys.argv[3:]:
    if lv == 'none': keep = np.zeros(0, dtype=np.int64)
    else: keep = np.fromfile(os.path.join(w, 'rank.u32' if lv == 'read' else f'rank-{lv}.u32'), dtype='<u4').astype(np.int64)
    hit = int(c[keep].sum())
    print(f'{lv}\t{len(keep)} of {c.size}\t{100 * (tot - hit) / tot:.2f}% of {tot}')

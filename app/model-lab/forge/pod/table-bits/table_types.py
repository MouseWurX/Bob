# table_types.py (not types.py: that name hides Python's own types module) TABLE_TYPE OUT.txt PART1.gguf [PART2.gguf ...]: a --tensor-type-file for llama-quantize that keeps every
# tensor at the type it already has (so llama-quantize copies it unchanged) and sets only the word-pair table
# (per_layer_token_embd.weight) to TABLE_TYPE. Patterns are anchored and escaped, since llama-quantize matches them with
# regex_search and the first match wins (the table's line is first). Refuses types that need an importance matrix
# (llama-quantize asks for one even for an unchanged tensor). Uses Lamplight's own gguf-py (PYTHONPATH).
import sys, re
from gguf import GGUFReader
table_type, out = sys.argv[1], sys.argv[2]
NEEDS_IMATRIX = {'IQ3_XXS', 'IQ2_XXS', 'IQ2_XS', 'IQ2_S', 'IQ1_M', 'IQ1_S'}
lines = [f'^per_layer_token_embd\\.weight$={table_type}']; seen = {}; table = None
for part in sys.argv[3:]:
    for t in GGUFReader(part).tensors:
        ty = t.tensor_type.name
        if t.name == 'per_layer_token_embd.weight': table = (ty, [int(x) for x in t.shape]); continue
        if ty in NEEDS_IMATRIX: sys.exit(f'{t.name} is {ty}: llama-quantize would ask for an importance matrix')
        lines.append(f'^{re.escape(t.name)}$={ty.lower()}'); seen[ty] = seen.get(ty, 0) + 1
if table is None: sys.exit('no per_layer_token_embd.weight in the file')
open(out, 'w').write('\n'.join(lines) + '\n')
print(f'table {table[0]} {table[1]} -> {table_type}; {len(lines) - 1} other tensors kept as they are: '
      + ', '.join(f'{k} {v}' for k, v in sorted(seen.items())))

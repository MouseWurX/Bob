# counts.py IMATRIX.gguf OUT.json: how often each expert was picked, per layer, from the counts llama-imatrix leaves
# (blk.N.ffn_(gate|up|gate_up)_exps.weight.counts), the same tensors the Lab's cutter reads (Lightsmith lab_cut.rs
# read_counts). Writes the Forge's count format {"experts": E, "layers": [[count per expert] or null, ...]}.
import sys, re, json
import numpy as np
from gguf import GGUFReader
r = GGUFReader(sys.argv[1])
rx = re.compile(r'^blk\.(\d+)\.ffn_(gate|up|gate_up)_exps\.weight\.counts$')
rows = {}
for t in r.tensors:
    m = rx.match(t.name)
    if not m or int(m.group(1)) in rows: continue
    rows[int(m.group(1))] = np.asarray(t.data, dtype=np.float64).reshape(-1).tolist()
if not rows: sys.exit('counts.py: no per-expert counts in the imatrix (was it written as .gguf by a MoE brain?)')
E = {len(v) for v in rows.values()}
if len(E) != 1: sys.exit(f'counts.py: layers disagree on the expert count {sorted(E)}')
E = E.pop(); n = max(rows) + 1
layers = [rows.get(i) for i in range(n)]
json.dump({'experts': E, 'layers': layers, 'from': 'llama-imatrix counts'}, open(sys.argv[2], 'w'))
busiest = [max(v) / (sum(v) / E) for v in rows.values() if sum(v) > 0]
print(f'counts: {len(rows)} layers x {E} experts; busiest expert per layer is {min(busiest):.1f}x to {max(busiest):.1f}x the mean; '
      f'{sum(1 for v in rows.values() for x in v if x == 0)} expert slots never picked')

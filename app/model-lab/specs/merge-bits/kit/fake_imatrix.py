# fake_imatrix.py MODEL.gguf OUT.gguf: a dry-run imatrix with per-expert counts (expert e picked about (e+1)^2 times,
# expert 3 never), in llama-imatrix's GGUF names.
import sys, numpy as np
from gguf import GGUFReader, GGUFWriter
r = GGUFReader(sys.argv[1]); E = int(r.fields['qwen35moe.expert_count'].contents())
w = GGUFWriter(sys.argv[2], 'imatrix')
for t in r.tensors:
    if t.name.endswith(('ffn_gate_exps.weight', 'ffn_gate_up_exps.weight')) and not t.name.startswith('blk.3.'):
        c = np.array([(e + 1) ** 2 for e in range(E)], np.float32); c[3 % E] = 0
        w.add_tensor(t.name + '.counts', c.reshape(1, E)); w.add_tensor(t.name + '.in_sum2', np.ones((E, 4), np.float32))
w.write_header_to_file(); w.write_kv_data_to_file(); w.write_tensors_to_file(); w.close()

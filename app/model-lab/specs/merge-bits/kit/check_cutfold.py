# check_cutfold.py FULL CUT FOLD COUNTS KEEP: the dry run's checks on the real cutfold.py output (tiny brain).
import sys, json, numpy as np
from gguf import GGUFReader
full, cut, fold = (GGUFReader(p) for p in sys.argv[1:4]); counts = json.load(open(sys.argv[4])); K = int(sys.argv[5])
T = lambda r: {t.name: t for t in r.tensors}
f, c, d = T(full), T(cut), T(fold); bad = []
E = int(full.fields['qwen35moe.expert_count'].contents())
for r, n in ((cut, 'cut'), (fold, 'fold')):
    if int(r.fields['qwen35moe.expert_count'].contents()) != K: bad.append(f'{n}: expert_count not {K}')
    if r.fields['tokenizer.ggml.tokens'].contents() != full.fields['tokenizer.ggml.tokens'].contents(): bad.append(f'{n}: tokens changed')
avg = np.mean([np.array(x) / sum(x) for x in counts['layers'] if x], axis=0)
for name, t in f.items():
    a = np.asarray(t.data)
    if '_exps' in name or name.endswith('ffn_gate_inp.weight'):
        li = int(name.split('.')[1]); row = counts['layers'][li] if li < len(counts['layers']) else None
        s = np.array(row) / sum(row) if row else avg
        keep = sorted(np.argsort(-s, kind='stable')[:K])
        if not np.array_equal(np.asarray(c[name].data), a[keep]): bad.append(f'cut {name}: not the busiest {K} rows byte for byte')
        if np.asarray(d[name].data).shape != a[keep].shape: bad.append(f'fold {name}: shape')
        elif np.array_equal(np.asarray(d[name].data), a[keep]): bad.append(f'fold {name}: unchanged (nothing folded?)')
    else:
        for r, n in ((c, 'cut'), (d, 'fold')):
            if not np.array_equal(np.asarray(r[name].data), a): bad.append(f'{n} {name}: changed')
rep = json.load(open(sys.argv[4].replace('counts.json', 'fold-report.json')))
if not rep.get('router_cos_mean_all') and rep.get('router_cos_mean_all') != 0: bad.append('fold report: no router likeness')
print('check_cutfold: ' + ('OK' if not bad else 'FAIL\n  ' + '\n  '.join(bad)))
sys.exit(1 if bad else 0)

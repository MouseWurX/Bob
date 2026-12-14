# sizes.py FILE.gguf: "<file GB> <expert GB>" (expert GB = every *_exps tensor, the part the arms trade)
import sys, os, re
from gguf import GGUFReader
r = GGUFReader(sys.argv[1])
e = sum(int(t.n_bytes) for t in r.tensors if re.search(r'_exps\.weight$', t.name))
print(f'{os.path.getsize(sys.argv[1]) / 1e9:.2f} {e / 1e9:.2f}')

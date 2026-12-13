# missing_im.py MODEL.gguf IMATRIX.gguf: the layers whose experts the imatrix never saw, one id a line. On Qwen3.6 that
# is the MTP layer (40): llama-imatrix doesn't run it, and an IQ2 type can't be made without its numbers (run 2 failed
# there). The pod gives those layers Q2_K (2.625 bits, no imatrix needed); they never run in the drift or speed tests.
import sys, re
from gguf import GGUFReader
rx = re.compile(r'^blk\.(\d+)\.ffn_\w*_exps\.weight$')
have = {m.group(1) for t in GGUFReader(sys.argv[2]).tensors for m in [re.match(r'^blk\.(\d+)\.ffn_\w*_exps\.weight\.', t.name)] if m}
need = {m.group(1) for t in GGUFReader(sys.argv[1]).tensors for m in [rx.match(t.name)] if m}
print('\n'.join(sorted(need - have, key=int)))

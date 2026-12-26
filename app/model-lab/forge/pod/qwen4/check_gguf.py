#!/usr/bin/env python3
# check_gguf.py FILE [IMATRIX]: arch, tensors, experts, MTP and n-gram table; exit 1 if not a qwen4exp file with its table.
# With IMATRIX: the share of the file's expert weights the imatrix has numbers for (printed as COVER n%).
import os, sys
import gguf
r = gguf.GGUFReader(sys.argv[1])
arch = r.fields["general.architecture"].contents()
names = [t.name for t in r.tensors]
ne = r.fields.get(f"{arch}.expert_count"); ne = int(ne.contents()) if ne else 0
mtp = sum(1 for n in names if "nextn" in n or "mtp" in n)
table = [n for n in names if "per_layer_token_embd" in n]
print(f"{os.path.basename(sys.argv[1])}: arch={arch} tensors={len(names)} experts={ne} mtp_tensors={mtp} table={bool(table)} "
      f"size={os.path.getsize(sys.argv[1]) / 1e9:.2f} GB")
if len(sys.argv) > 2:
    im = {t.name.rsplit(".", 1)[0] for t in gguf.GGUFReader(sys.argv[2]).tensors}
    want = [n for n in names if n.startswith("blk.") and n.endswith(".weight") and "_exps" in n]  # the experts: the bulk of the file
    have = sum(1 for n in want if n in im)
    print(f"COVER {100 * have // max(len(want), 1)}% ({have} of {len(want)} weights have imatrix numbers)")
sys.exit(0 if arch == "qwen4exp" and table else 1)

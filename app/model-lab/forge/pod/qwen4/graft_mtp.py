# graft_mtp.py SRC_DIR OUT_DIR: copy tensors transformers dropped on load (mtp.*, and anything else missing)
# from the original checkpoint into the Heretic output, unchanged, as one extra shard + index entries.
import json, os, sys
from safetensors import safe_open
from safetensors.torch import save_file
src, out = sys.argv[1], sys.argv[2]
def index(d):
    p = os.path.join(d, "model.safetensors.index.json")
    if os.path.exists(p): return json.load(open(p))["weight_map"], p
    return {k: "model.safetensors" for k in safe_open(os.path.join(d, "model.safetensors"), "pt").keys()}, None
sm, _ = index(src); om, oidx = index(out)
missing = sorted(k for k in sm if k not in om)
print(f"src tensors {len(sm)}, out tensors {len(om)}, missing {len(missing)}; first: {missing[:5]}")
extra = sorted(k for k in om if k not in sm)
if extra: print(f"WARNING out has {len(extra)} tensors not in src: {extra[:5]}")
if not missing: print("nothing to graft"); sys.exit(0)
bad = [k for k in missing if not k.startswith("mtp.")]
if bad: print(f"NOTE non-mtp tensors also missing (grafted unchanged): {bad[:10]}")
tensors, meta = {}, None
for f in sorted({sm[k] for k in missing}):
    with safe_open(os.path.join(src, f), "pt") as h:
        meta = meta or h.metadata()
        for k in missing:
            if sm[k] == f: tensors[k] = h.get_tensor(k)
name = "model-grafted-mtp.safetensors"
save_file(tensors, os.path.join(out, name), metadata={"format": "pt"})
if oidx is None:  # single-file output: make an index
    oidx = os.path.join(out, "model.safetensors.index.json"); idx = {"metadata": {}, "weight_map": dict(om)}
else:
    idx = json.load(open(oidx))
for k in tensors: idx["weight_map"][k] = name
idx.setdefault("metadata", {})["total_size"] = sum(os.path.getsize(os.path.join(out, f)) for f in set(idx["weight_map"].values()))
json.dump(idx, open(oidx, "w"), indent=2)
print(f"grafted {len(tensors)} tensors into {name}")

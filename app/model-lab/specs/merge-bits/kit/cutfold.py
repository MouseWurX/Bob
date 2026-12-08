# cutfold.py MODE SRC.gguf DST.gguf COUNTS.json KEEP REPORT.json
#   MODE cut:  keep the KEEP busiest experts of every layer (by the imatrix counts) and drop the rest, router rows too.
#   MODE fold: the same kept experts, but every dropped expert is blended into the kept one most like it first.
# The fold is the Forge's own rule, imported unchanged from Lightsmith model-lab/forge/pod/fold.py (copied into this kit
# at Lightsmith 32a9376b): nearest kept expert by router row (cosine), neurons lined up greedily, a weighted average by
# use, the router row blended the same way. fold.py works on Hugging Face tensors; this file only reads and writes GGUF
# around it, so the full-size (BF16) GGUF that Lamplight's converter made is cut or folded without a second HF copy.
# The keep rule is the Lab's plain one (prune.py --by counts): the KEEP experts picked most often in that layer. A layer
# with no counts (the MTP layer, which imatrix never runs) keeps by the average share of the other layers.
# Every other tensor and every key is copied byte for byte; only {arch}.expert_count changes.
import sys, os, re, json, time
import numpy as np
import torch
from gguf import GGUFReader, GGUFWriter, GGUFValueType, GGMLQuantizationType as Q
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fold as F  # the Forge's fold.py (its own imports: torch, safetensors)

mode, src, dst, counts_path, keep_n, report_path = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], int(sys.argv[5]), sys.argv[6]
assert mode in ('cut', 'fold'), mode
r = GGUFReader(src)
arch = r.fields['general.architecture'].contents()
E = int(r.fields[f'{arch}.expert_count'].contents())
used = int(r.fields[f'{arch}.expert_used_count'].contents())
if keep_n < used or keep_n >= E: sys.exit(f'cutfold: keep {keep_n} must be at least {used} (experts per word) and under {E}')

PART = re.compile(r'^blk\.(\d+)\.(ffn_gate_exps|ffn_up_exps|ffn_down_exps|ffn_gate_up_exps|ffn_gate_inp)\.weight$')
by_name = {t.name: t for t in r.tensors}
layers = sorted({int(m.group(1)) for m in map(PART.match, by_name) if m})
for t in r.tensors:  # refuse any other tensor that carries one row per expert (a bias, scales): we wouldn't cut it
    if not PART.match(t.name) and re.match(r'^blk\.\d+\.', t.name) and ('_exps' in t.name or 'ffn_gate_inp.' in t.name and 'shexp' not in t.name):
        sys.exit(f'cutfold: {t.name} has a per-expert part this script does not handle')

c = json.load(open(counts_path))
assert c['experts'] == E, f"counts are for {c['experts']} experts, the brain has {E}"
share = {}
for li, row in enumerate(c['layers']):
    if row and sum(row) > 0: share[li] = np.asarray(row, np.float64) / sum(row)
avg = np.mean(list(share.values()), axis=0)
keep, use = {}, {}
for li in layers:
    s = share.get(li, avg); use[li] = s.tolist()
    keep[li] = sorted(int(e) for e in np.argsort(-s, kind='stable')[:keep_n])
no_counts = [li for li in layers if li not in share]


def f32(t):
    a = np.asarray(t.data)
    if t.tensor_type == Q.F32: return a.astype(np.float32, copy=False)
    if t.tensor_type == Q.F16: return a.astype(np.float32)
    if t.tensor_type == Q.BF16:
        u = a.view(np.uint16).reshape(a.shape[:-1] + (a.shape[-1] // 2,))
        return (u.astype(np.uint32) << 16).view(np.float32)
    sys.exit(f'cutfold: {t.name} is {t.tensor_type.name}; cut or fold needs the full-size file (F32, F16 or BF16)')


def back(a, like):
    """float32 array -> the bytes or array to write in like's type (and its numpy shape)."""
    if like.tensor_type == Q.F32: return np.ascontiguousarray(a, dtype=np.float32)
    if like.tensor_type == Q.F16: return np.ascontiguousarray(a, dtype=np.float16)
    b = torch.from_numpy(np.ascontiguousarray(a, dtype=np.float32)).to(torch.bfloat16).view(torch.int16).numpy()
    return b.view(np.uint8).reshape(a.shape[:-1] + (a.shape[-1] * 2,))


dev = 'cuda' if torch.cuda.is_available() else 'cpu'
rep = {'mode': mode, 'experts': E, 'kept': keep_n, 'experts_per_word': used, 'layers_without_counts': no_counts, 'layers': {}}
done = {}


def layer(li):
    if li in done: return done[li]
    pre = f'blk.{li}.'
    rt_t = by_name[pre + 'ffn_gate_inp.weight']; rt = f32(rt_t)  # [E, H]
    k = keep[li]; out = {}
    rows = torch.nn.functional.normalize(torch.from_numpy(rt.astype(np.float32)), dim=-1)
    tg = F.targets(torch.from_numpy(rt), k)  # dropped -> kept, by router row
    cos = [float(rows[d] @ rows[t]) for d, t in tg.items()]
    grp = {}
    for d, t in tg.items(): grp[t] = grp.get(t, 0) + 1
    rep['layers'][li] = {'keep': k, 'router_cos_mean': float(np.mean(cos)) if cos else None,
                         'router_cos_median': float(np.median(cos)) if cos else None,
                         'group_sizes': {str(n + 1): sum(1 for t in k if grp.get(t, 0) == n) for n in range(0, max(grp.values(), default=0) + 1)}}
    fused = pre + 'ffn_gate_up_exps.weight' in by_name
    if mode == 'cut':
        names = [pre + n + '.weight' for n in (('ffn_gate_up_exps',) if fused else ('ffn_gate_exps', 'ffn_up_exps')) + ('ffn_down_exps', 'ffn_gate_inp')]
        for n in names:
            t = by_name[n]; a = np.asarray(t.data)
            out[n] = np.ascontiguousarray(a[k])  # expert-first in numpy order: keeping rows keeps whole experts, any type
    else:
        if fused:
            gu_t = by_name[pre + 'ffn_gate_up_exps.weight']; gu = torch.from_numpy(f32(gu_t))
        else:
            g_t, u_t = by_name[pre + 'ffn_gate_exps.weight'], by_name[pre + 'ffn_up_exps.weight']
            gu = torch.cat([torch.from_numpy(f32(g_t)), torch.from_numpy(f32(u_t))], dim=1)  # [E, 2I, H] as HF's gate_up_proj
        dn_t = by_name[pre + 'ffn_down_exps.weight']; dn = torch.from_numpy(f32(dn_t))  # [E, H, I]
        g2, d2, r2, n = F.fold_layer(gu, dn, torch.from_numpy(rt), k, use[li], dev)
        g2, d2, r2 = g2.float().numpy(), d2.float().numpy(), r2.float().numpy()
        if fused: out[gu_t.name] = back(g2, gu_t)
        else:
            I = g2.shape[1] // 2
            out[g_t.name] = back(g2[:, :I], g_t); out[u_t.name] = back(g2[:, I:], u_t)
        out[dn_t.name] = back(d2, dn_t); out[rt_t.name] = back(r2, rt_t)
        rep['layers'][li]['folded'] = n
    done[li] = out
    return out


w = GGUFWriter(dst + '.part', arch)
for f in r.fields.values():
    if f.name.startswith('GGUF.') or f.name == 'general.architecture': continue
    if f.name == f'{arch}.expert_count': w.add_uint32(f.name, keep_n); continue
    vt = f.types[0]
    w.add_key_value(f.name, f.contents(), vt, f.types[-1] if vt == GGUFValueType.ARRAY else None)
if 'general.alignment' in r.fields: w.data_alignment = int(r.fields['general.alignment'].contents())


def shape_of(t):
    a = np.asarray(t.data).shape
    return ((keep_n,) + a[1:]) if PART.match(t.name) else a


for t in r.tensors:
    a = np.asarray(t.data); shp = shape_of(t)
    nbytes = int(np.prod(shp)) * a.dtype.itemsize
    w.add_tensor_info(t.name, shp, a.dtype, nbytes, raw_dtype=t.tensor_type if a.dtype == np.uint8 else None)
w.write_header_to_file(); w.write_kv_data_to_file(); w.write_ti_data_to_file()
t0 = time.time(); written = set()
for t in r.tensors:
    m = PART.match(t.name)
    if not m:
        w.write_tensor_data(np.asarray(t.data)); continue
    li = int(m.group(1)); w.write_tensor_data(layer(li)[t.name]); written.add(t.name)
    if all(n in written for n in done[li]):  # free a layer once all its parts are out
        done.pop(li); print(f'{mode}: layer {li} written ({time.time() - t0:.0f} s)', flush=True)
w.close()
os.replace(dst + '.part', dst)
cs = [v['router_cos_mean'] for v in rep['layers'].values() if v['router_cos_mean'] is not None]
rep['router_cos_mean_all'] = float(np.mean(cs)) if cs else None
json.dump(rep, open(report_path, 'w'), indent=1)
print(f'{mode}: {len(layers)} layers, {E} -> {keep_n} experts each; router likeness of each dropped expert to its kept twin: '
      f'mean {rep["router_cos_mean_all"]:.3f}; layers kept by average counts: {no_counts or "none"} -> {dst}')

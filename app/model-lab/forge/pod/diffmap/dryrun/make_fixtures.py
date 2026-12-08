# make_fixtures.py DIR GGUFPY: tiny fake models in the real layouts, for the dry run (no downloads).
#  dense-base / dense-heretic (rank-1 removal, every layer) / dense-lazarus (7 neurons of the last FFN rewritten)
#  moe-base / moe-reap (cut to 6 of 8 experts, renumbered, untouched) / moe-lazarus (expert 2 of last layer rewritten)
#  gguf-base / gguf-reap (Q8_0 GGUFs, experts cut)
import json, os, struct, sys
import numpy as np
D, GP = sys.argv[1], sys.argv[2]
rng = np.random.default_rng(5)
def save(path, ts, prefix='model.language_model.'):
    os.makedirs(path, exist_ok=True)
    hdr, blobs, off = {}, [], 0
    for k, a in ts.items():
        b = (a.astype(np.float32).view(np.uint32) >> 16).astype('<u2').tobytes()
        hdr[prefix + k] = {'dtype': 'BF16', 'shape': list(a.shape), 'data_offsets': [off, off + len(b)]}; blobs.append(b); off += len(b)
    h = json.dumps(hdr).encode(); h += b' ' * ((8 - len(h) % 8) % 8)
    with open(os.path.join(path, 'model-00001-of-00001.safetensors'), 'wb') as f:
        f.write(struct.pack('<Q', len(h))); f.write(h); [f.write(b) for b in blobs]
H, I, L, E = 256, 768, 4, 8
dense = {}
for l in range(L):
    dense[f'layers.{l}.self_attn.o_proj.weight'] = rng.standard_normal((H, H)) * .02
    dense[f'layers.{l}.mlp.gate_proj.weight'] = rng.standard_normal((I, H)) * .02
    dense[f'layers.{l}.mlp.up_proj.weight'] = rng.standard_normal((I, H)) * .02
    dense[f'layers.{l}.mlp.down_proj.weight'] = rng.standard_normal((H, I)) * .02
    dense[f'layers.{l}.input_layernorm.weight'] = np.ones(H)
    dense[f'layers.{l}.linear_attn.conv1d.weight'] = rng.standard_normal((512, 1, 4)) * .1   # 3-D, not experts
dense['embed_tokens.weight'] = rng.standard_normal((1000, H)) * .02
save(f'{D}/dense-base', dense)
r = rng.standard_normal(H); r /= np.linalg.norm(r)
her = {k: (v - 0.8 * np.outer(r, r @ v) if ('o_proj' in k or 'down_proj' in k) else v) for k, v in dense.items()}
save(f'{D}/dense-heretic', her, prefix='model.')     # other prefix, as 0bserverx's CausalLM files
laz = dict(her); dn = laz[f'layers.{L-1}.mlp.down_proj.weight'].copy(); dn[:, [10, 50, 90, 130, 170, 210, 250]] = rng.standard_normal((H, 7)) * .08
laz[f'layers.{L-1}.mlp.down_proj.weight'] = dn
g = laz[f'layers.{L-1}.mlp.gate_proj.weight'].copy(); g[[10, 50, 90, 130, 170, 210, 250], :] = rng.standard_normal((7, H)) * .08
laz[f'layers.{L-1}.mlp.gate_proj.weight'] = g
save(f'{D}/dense-lazarus', laz)
moe = {}
for l in range(L):
    moe[f'layers.{l}.mlp.experts.gate_up_proj'] = rng.standard_normal((E, 2 * 128, H)) * .02
    moe[f'layers.{l}.mlp.experts.down_proj'] = rng.standard_normal((E, H, 128)) * .02
    moe[f'layers.{l}.mlp.gate.weight'] = rng.standard_normal((E, H)) * .02
    moe[f'layers.{l}.linear_attn.out_proj.weight'] = rng.standard_normal((H, H)) * .02
    moe[f'layers.{l}.linear_attn.conv1d.weight'] = rng.standard_normal((512, 1, 4)) * .1
save(f'{D}/moe-base', moe)
keep = [0, 2, 3, 5, 6, 7]
reap = {k: (v[keep] if ('experts' in k or k.endswith('mlp.gate.weight')) else v) for k, v in moe.items()}
save(f'{D}/moe-reap', reap)
ml = {k: v.copy() for k, v in reap.items()}
ml[f'layers.{L-1}.mlp.experts.down_proj'][2] += rng.standard_normal((H, 128)) * .05   # base expert 3 rewritten
ml[f'layers.{L-1}.mlp.experts.gate_up_proj'][2] += rng.standard_normal((256, H)) * .05
save(f'{D}/moe-lazarus', ml)
sys.path.insert(0, GP); import gguf
def gg(path, ts):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    w = gguf.GGUFWriter(path, 'qwen3moe')
    for k, a in ts.items():
        q = gguf.quants.quantize(a.astype(np.float32), gguf.GGMLQuantizationType.Q8_0)
        w.add_tensor(k, q, raw_dtype=gguf.GGMLQuantizationType.Q8_0)
    w.write_header_to_file(); w.write_kv_data_to_file(); w.write_tensors_to_file(); w.close()
gts = {f'blk.{l}.ffn_down_exps.weight': moe[f'layers.{l}.mlp.experts.down_proj'] for l in range(L)}
gts.update({f'blk.{l}.attn_output.weight': moe[f'layers.{l}.linear_attn.out_proj.weight'] for l in range(L)})
gg(f'{D}/gguf-base/base.gguf', gts)
gg(f'{D}/gguf-reap/reap.gguf', {k: (v[keep] if 'exps' in k else v) for k, v in gts.items()})
print('fixtures ok')

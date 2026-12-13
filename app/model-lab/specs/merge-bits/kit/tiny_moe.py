# tiny_moe.py OUT.gguf [fused]: a tiny made-up qwen35moe-shaped GGUF for the dry run (3 layers + one MTP-like layer
# with experts, 16 experts, 4 per word, BF16 experts, F32 router), so cutfold.py, counts.py and sizes.py run for real.
import sys, numpy as np, torch
from gguf import GGUFWriter, GGMLQuantizationType as Q
out = sys.argv[1]; fused = len(sys.argv) > 2
E, H, I, L = 16, 64, 32, 4
rng = np.random.default_rng(7)
w = GGUFWriter(out, 'qwen35moe')
w.add_uint32('qwen35moe.block_count', L); w.add_uint32('qwen35moe.expert_count', E); w.add_uint32('qwen35moe.expert_used_count', 4)
w.add_string('general.name', 'tiny'); w.add_array('tokenizer.ggml.tokens', ['a', 'b', 'c'])
def bf16(a):
    b = torch.from_numpy(a.astype(np.float32)).to(torch.bfloat16).view(torch.int16).numpy()
    return b.view(np.uint8).reshape(a.shape[:-1] + (a.shape[-1] * 2,))
w.add_tensor('token_embd.weight', rng.standard_normal((3, H)).astype(np.float32))
for li in range(L):
    p = f'blk.{li}.'
    w.add_tensor(p + 'attn_norm.weight', np.ones(H, np.float32))
    base = rng.standard_normal((E, I, H)).astype(np.float32)
    base[1] = base[0] + 0.01 * rng.standard_normal((I, H))  # experts 0 and 1 are near twins
    up = rng.standard_normal((E, I, H)).astype(np.float32)
    if fused: w.add_tensor(p + 'ffn_gate_up_exps.weight', bf16(np.concatenate([base, up], 1)), raw_dtype=Q.BF16)
    else:
        w.add_tensor(p + 'ffn_gate_exps.weight', bf16(base), raw_dtype=Q.BF16)
        w.add_tensor(p + 'ffn_up_exps.weight', bf16(up), raw_dtype=Q.BF16)
    w.add_tensor(p + 'ffn_down_exps.weight', bf16(rng.standard_normal((E, H, I))), raw_dtype=Q.BF16)
    r = rng.standard_normal((E, H)).astype(np.float32); r[1] = r[0] + 0.01
    w.add_tensor(p + 'ffn_gate_inp.weight', r)
    w.add_tensor(p + 'ffn_gate_inp_shexp.weight', rng.standard_normal((1, H)).astype(np.float32))
    w.add_tensor(p + 'ffn_gate_shexp.weight', bf16(rng.standard_normal((I, H))), raw_dtype=Q.BF16)
w.write_header_to_file(); w.write_kv_data_to_file(); w.write_tensors_to_file(); w.close()

#!/usr/bin/env python3
"""quant_trial.py LLAMA_QUANTIZE TYPE THREADS DIR: prints how many seconds llama-quantize takes per billion weights on this machine (budget.sh
kc_quant_trial). It writes a random two-layer brain, quantizes it with a made-up importance matrix, and takes off what a plain copy of the same file costs."""
import subprocess, sys, time

import gguf
import numpy as np

exe, ty, threads, d = sys.argv[1:5]; E, F, L = 2048, 6144, 2
w = gguf.GGUFWriter(d + "/t.gguf", "llama"); w.add_block_count(L); w.add_context_length(512); w.add_embedding_length(E); w.add_feed_forward_length(F)
w.add_head_count(16); w.add_head_count_kv(16); w.add_layer_norm_rms_eps(1e-5); w.add_file_type(1); w.add_vocab_size(32)
w.add_tokenizer_model("no_vocab"); rng = np.random.default_rng(0); one = {}
im = gguf.GGUFWriter(d + "/im.gguf", "imatrix"); im.add_type("imatrix"); im.add_array("imatrix.datasets", ["trial"]); im.add_uint32("imatrix.chunk_count", 1); im.add_uint32("imatrix.chunk_size", 512)
def add(n, *s):
    if n.startswith("blk."): im.add_tensor(n + ".in_sum2", rng.random((1, s[1]), np.float32) + .1); im.add_tensor(n + ".counts", np.ones((1, 1), np.float32))
    if s not in one: one[s] = (rng.standard_normal(s, np.float32) * .02).astype(np.float16)
    w.add_tensor(n, one[s])
add("token_embd.weight", 32, E); w.add_tensor("output_norm.weight", np.ones(E, np.float32)); add("output.weight", 32, E); coded = 0
for i in range(L):
    for n, s in (("ffn_up", (F, E)), ("ffn_gate", (F, E)), ("ffn_down", (E, F))): add(f"blk.{i}.{n}.weight", *s); coded += s[0] * s[1]
    for n in ("attn_q", "attn_k", "attn_v", "attn_output"): add(f"blk.{i}.{n}.weight", E, E); coded += E * E
    for n in ("attn_norm", "ffn_norm"): w.add_tensor(f"blk.{i}.{n}.weight", np.ones(E, np.float32))
for x in (w, im): x.write_header_to_file(); x.write_kv_data_to_file(); x.write_tensors_to_file(); x.close()
def run(t):
    a = time.time(); r = subprocess.run([exe, "--imatrix", d + "/im.gguf", "--tensor-type", f"^blk.*(attn|ffn)_(up|gate|down|q|k|v|output)=" + t.lower(), "--token-embedding-type", "f16", "--output-tensor-type", "f16", d + "/t.gguf", d + "/o.gguf", "Q8_0", threads], capture_output=True, text=True)
    if r.returncode: sys.exit(f"quant_trial: {r.stdout[-600:]}{r.stderr[-900:]}")
    return time.time() - a
copy, full = run("f16"), run(ty); print(f"quant_trial: {coded} weights, copy {copy:.2f} s, {ty} {full:.2f} s, {threads} threads", file=sys.stderr)
print(f"{max(full - copy, 0.01) / coded * 1e9:.1f}")

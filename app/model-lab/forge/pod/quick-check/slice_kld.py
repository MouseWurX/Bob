# quick-check kit: cut the first N chunks of a llama-perplexity reference (.kld) into its own file, as
# app/model-lab/quick-check.mjs --slice does (same layout: "_logits_", u32 n_ctx, i32 n_vocab, i32 n_chunk, i32 tokens,
# then per chunk (n_ctx-1-n_ctx/2) rows of nv uint16, nv = 2*((n_vocab+1)//2)+4).  slice_kld.py FROM TO N
import sys, struct, os
src, dst, n = sys.argv[1], sys.argv[2], int(sys.argv[3])
with open(src, 'rb') as f:
    head = f.read(20)
    assert head[:8] == b'_logits_', 'not a .kld file'
    n_ctx, n_vocab, n_chunk = struct.unpack('<Iii', head[8:20])
    nv = 2 * ((n_vocab + 1) // 2) + 4; per = (n_ctx - 1 - n_ctx // 2) * nv * 2
    assert os.path.getsize(src) == 20 + 4 * n_ctx * n_chunk + n_chunk * per, 'reference cut short'
    assert 1 <= n <= n_chunk
    toks = f.read(4 * n_ctx * n_chunk)[:4 * n_ctx * n]
    with open(dst + '.part', 'wb') as o:
        o.write(head[:16] + struct.pack('<i', n)); o.write(toks)
        left = n * per
        while left:
            b = f.read(min(left, 64 << 20)); assert b, 'ended early'; o.write(b); left -= len(b)
os.replace(dst + '.part', dst)
print(f'{dst}: {n} of {n_chunk} chunks, {os.path.getsize(dst)/1e9:.2f} GB')

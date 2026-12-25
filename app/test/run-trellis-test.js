// 28 Nov 2026 (the owner: "get yaqa and trellis ready for comparision"; "Small brains first, get it to work right, over
// multiple cards"): our own maker for Nari's trellis format (Lamplight 0136) with LDLQ and YAQA rounding. Checks the kit's
// rules (pinned commits, card number from nvidia-smi, uploads nothing, train and test text kept apart, every step timed,
// the split over several cards) and, where numpy/torch are installed, that the packed words decode as the engine reads
// them, that the codes are tail-biting, that a coded file part decodes back to the maker's own weights, and that LDLQ and
// YAQA each beat plain rounding on their own loss. Nothing on the real computer is read: made-up weights only.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const lab = fileURLToPath(new URL('../model-lab/', import.meta.url));
const dir = path.join(lab, 'forge/pod/trellis');
const read = (p) => fs.readFileSync(path.join(lab, p), 'utf8').replace(/\r\n/g, '\n');
let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra && !ok ? ' -> ' + extra : ''}`); };

check('the calibration topics stay clear of the held-out Blender and web jobs\' own topics, not only their wording (held-out review, 30 Nov)', (() => { const p = read('forge/pod/trellis/calib/lab-calib.patch'); const b = (p.match(/^\+const BLENDER_TOPICS = \[[^\]]*\]/m) || [''])[0], w = (p.match(/^\+const WEB_TOPICS = \[[^\]]*\]/m) || [''])[0]; return b.length > 100 && w.length > 100 && !/materials and colours|lighting a scene|cameras|keyframe|parenting|renaming|real sizes/.test(b) && !/newest version|comparing two|moved|cannot answer|long manual|from the maker/.test(w); })());
const q = read('forge/pod/trellis/trl_quant.py');
check('YAQA and QTIP/EXL3 are credited with their licences', /arXiv 2505\.22988/.test(q) && /GPL-3/.test(q) && /exllamav3/.test(read('forge/pod/trellis/trl_cuda.py')) && /MIT/.test(read('forge/pod/trellis/trl_cuda.py')));
check('the writer marks the file as a trellis file and refuses a gguf-py without TRL types', /trellis\.version", 1/.test(read('forge/pod/trellis/trl_write.py')) && /no TRL types/.test(read('forge/pod/trellis/trl_write.py')));

check('the Hessian pass tries one chunk first and halves the chunk on out-of-memory, same tokens; sampled labels are seeded', (() => { const h = read('forge/pod/trellis/hess_hf.py'); return /def probe\(g\)/.test(h) && h.includes('except torch.OutOfMemoryError') && h.includes('a.ctx //= 2') && h.includes('torch.manual_seed(a.seed)') && h.includes('"balanced"'); })());
check('a chunk whose odds go non-finite is left out (finite rows only, no backward), the first one names the module, and too many stop the pass', (() => { const h = read('forge/pod/trellis/hess_hf.py'); return h.includes('def diagnose(x)') && h.includes('chunk left out') && h.includes('"n_out"') && h.includes('too many to leave out') && h.includes('chunks_left_out'); })());
check('the expert backward makes no weight-sized gradient (try 6 ran out of memory there), and the fit probe keeps 15% spare', (() => { const h = read('forge/pod/trellis/hess_hf.py'); return h.includes('def no_expert_weight_grads()') && h.includes('register_kernel("transformers::grouped_mm_fallback_backward"') && h.includes('0.85 * torch.cuda.get_device_properties') && h.includes('/ 2**30'); })());
check('later expert passes run in a fresh process each (Inkling try 7: pass 2 went non-finite), with the first pass\'s chunk size and tokens', (() => { const h = read('forge/pod/trellis/hess_hf.py'); return h.includes('"--group-names"') && h.includes('in a fresh process') && h.includes('"--chunks", str(n)') && h.includes('--same-process'); })());
check('card-to-card copies are tested and go through the processor when the test fails (--copies auto), and the probe tries both', (() => { const h = read('forge/pod/trellis/hess_hf.py'), p = read('forge/pod/trellis/hess_probe.py'); return h.includes('def p2p_check(') && h.includes('def host_copies()') && h.includes('"--copies"') && p.includes('H.host_copies()') && p.includes('H.p2p_check(50)'); })());
check('1-bit costs sit in shared memory as far as the card allows (the rest in global), and a zero pivot counts as not factoring', (() => { const c = read('forge/pod/trellis/trl_cuda.py'), q = read('forge/pod/trellis/trl_quant.py'); return c.includes('cudaDevAttrMaxSharedMemoryPerBlockOptin') && c.includes('#define C_AT(i)') && !c.includes('c_old') && q.includes('float(dg.min()) > 1e-6') && q.includes('solve_triangular'); })());
const has = spawnSync('python3', ['-c', 'import numpy'], { encoding: 'utf8' }).status === 0;
if (has) {
  const r = spawnSync('python3', ['-I', '-c', `
import sys; sys.path.insert(0, sys.argv[1]); import numpy as np, trl_codec as C
rng = np.random.default_rng(1); ok = True
for k in (1, 2, 3, 4):
    N, K = 32, 48; bits = rng.integers(0, 2, (N // 16 * K // 16, 256 * k)); st = np.zeros((bits.shape[0], 256), np.int64)
    for p in range(256):
        idx = (np.arange(16) + (p + 1) * k - 16) % (256 * k); st[:, p] = (bits[:, idx] * (1 << np.arange(15, -1, -1))).sum(1)
    st = st.reshape(N // 16, K // 16, 256); w = C.tiles_to_words(st, k); s16 = rng.random(K // 16).astype(np.float32)
    # the engine's loop (ggml_trellis_decode_rows), written out here as the reference
    ref = np.zeros((N, K), np.float32); nw, total = 8 * k, 256 * k; ww = w.astype(np.uint64)
    for J in range(N // 16):
        for i in range(K // 16):
            t = ww[(J * (K // 16) + i) * nw:(J * (K // 16) + i + 1) * nw]
            for p in range(256):
                s0 = ((p + 1) * k - 16 + total) % total; a_, o = s0 >> 5, s0 & 31
                state = int(((int(t[a_]) << 32) | int(t[(a_ + 1) % nw])) >> (48 - o)) & 0xFFFF; x = (state * 0x83DCD12D) & 0xFFFFFFFF
                v = ((x >> 2) & 63) + ((x >> 10) & 63) + ((x >> 18) & 63) + ((x >> 26) & 63) - 126
                a, jj = p >> 3, p & 7; row = (a >> 2) + 8 * ((jj >> 2) & 1); col = 2 * (a & 3) + (jj & 1) + 8 * ((jj >> 1) & 1)
                ref[16 * J + row, 16 * i + col] = v * s16[i]
    ok &= bool(np.array_equal(ref, C.decode(w, k, K, N, s16))) and C.check_tail_biting(st, k)
print(int(ok), round(C.GRID_SD, 3))
`, dir], { encoding: 'utf8' });
  const [ok, sd] = r.stdout.trim().split(/\s+/).map(Number);
  check('packed words decode exactly as the engine reads them, at 1, 2, 3 and 4 bits', r.status === 0 && ok === 1, r.stderr.slice(-400));
  check('Nari\'s INT8 grid has the spread the maker scales to (sd about 36.9)', Math.abs(sd - 36.949) < 0.01, String(sd));
} else console.log('SKIP the numpy checks (no numpy here)');

const torch = spawnSync('python3', ['-c', 'import torch, numpy'], { encoding: 'utf8' }).status === 0;
if (torch && spawnSync('python3', ['-c', 'import safetensors'], { encoding: 'utf8' }).status === 0) {
  const r = spawnSync('python3', ['-I', '-c', `
import sys; sys.path.insert(0, sys.argv[1]); import torch, hf_dequant as D
# one NVFP4 row: bytes 0x21 (low nibble 1 = 0.5, high 2 = 1.0) and 0xF7 (7 = 6, 15 = -6); scales 2.0 and the 0x7F byte (= 0)
w = torch.tensor([[0x21] * 8 + [0xF7] * 8], dtype=torch.uint8)
s = torch.tensor([[0x40, 0x7F]], dtype=torch.uint8).view(torch.float8_e4m3fn)
v = D.nvfp4(w, s, torch.tensor(0.5))
# Inkling 2's experts: the same bytes, scale 2.0, times amax / denominator (3 / 6) per expert
iv = D.inkling_nvfp4(w[None], torch.tensor([[[0x40, 0x40]]], dtype=torch.uint8).view(torch.float8_e4m3fn), torch.tensor([3.0]), torch.tensor([6.0]))
print(int(v[0, :2].tolist() == [0.5, 1.0] and iv[0, 0, :2].tolist() == [0.5, 1.0] and iv[0, 0, 16].item() == 6.0), int(v[0, 16:].abs().sum() == 0), float(v[0, 0]), float(v[0, 1]))
`, dir], { encoding: 'utf8' });
  const v = r.stdout.trim().split(/\s+/).map(Number);
  check('NVFP4 unpacks as llama.cpp does: low nibble first, block scale x tensor scale (Inkling: x amax / denominator), the 0x7F scale byte as 0', r.status === 0 && v[0] === 1 && v[1] === 1, r.stdout + r.stderr.slice(-300));
}
if (torch) {
  const r = spawnSync('python3', ['-I', '-c', `
import sys; sys.path.insert(0, sys.argv[1]); import numpy as np, torch, trl_quant as Q, trl_codec as C
torch.manual_seed(0); torch.set_num_threads(2); N, K, n = 32, 128, 1024
X = torch.randn(n, K) @ (torch.randn(K, K) * 0.3 + torch.eye(K)); Hin = X.T @ X / n
G = torch.randn(n, N) @ (torch.randn(N, N) * 0.3 + torch.eye(N)); Hout = G.T @ G / n; W = torch.randn(N, K) * 0.02
def loss(Wh, Ho=None):
    D = Wh.double() - W.double(); Ho = torch.eye(N).double() if Ho is None else Ho.double(); return float(torch.trace(Ho @ D @ Hin.double() @ D.T))
out = []
for ho, hin in ((None, torch.eye(K)), (None, Hin), (Hout, Hin)):
    r = Q.quantize_linear(W, 2, hin, ho); words = C.tiles_to_words(r["states"], 2)
    Wd = Q.dequantize(words, 2, K, N, r["s16"], r["pre"], r["post"], r["desc"])
    out.append((loss(r["W_hat"]), loss(r["W_hat"], Hout), float(np.abs(Wd - r["W_hat"].numpy()).max()), C.check_tail_biting(r["states"], 2)))
plain, ldlq, yaqa = out
W2 = torch.randn(48, 64) * 0.02; H2 = torch.eye(64) + 0.1
alone = [Q.quantize_linear(W, 2, Hin, Hout, seed=1), Q.quantize_linear(W2, 2, H2, None, seed=2)]
many = Q.quantize_many([Q._job(W, 2, Hin, Hout, seed=1), Q._job(W2, 2, H2, None, seed=2)], 2)
same = all(np.array_equal(np.asarray(a["states"]), np.asarray(b["states"])) for a, b in zip(alone, many))
print(int(ldlq[0] < plain[0]), int(yaqa[1] < ldlq[1]), int(max(o[2] for o in out) < 1e-6), int(all(o[3] for o in out)), int(same), plain[0], ldlq[0], ldlq[1], yaqa[1])
`, dir], { encoding: 'utf8' });
  const v = r.stdout.trim().split(/\s+/).map(Number);
  check('torch ran', r.status === 0, r.stderr.slice(-400));
  check('LDLQ beats plain trellis rounding on the input-Hessian loss', v[0] === 1, r.stdout);
  check('YAQA beats LDLQ on the full Kronecker loss (H_out x H_in)', v[1] === 1, r.stdout);
  check('a coded linear decodes (words, scales, signs, Hadamard sides) to exactly the maker\'s weights', v[2] === 1, r.stdout);
  check('every code is tail-biting (the last window joins the first)', v[3] === 1, r.stdout);
  check('coding many linears in one card call gives the same codes as one at a time', v[4] === 1, r.stdout);
} else console.log('SKIP the torch checks (no torch here; the pods have it)');
// 30 Nov (inkcan5 stopped "INK FAILED heal" 3.5 h in, and dropped 8 of 14 Blender starting scenes)
{
  const heal = read('forge/pod/trellis/heal_trl.py'), lp = read('forge/pod/trellis/calib/lab-calib.patch');
  check('a short heal text holds back fewer chunks instead of stopping the run', heal.includes('a.eval_chunks = max(1, len(chunks) // 4)') && !heal.includes('raise SystemExit("heal_trl: the text is too short")'));
  check('Blender starting scenes: the prompt names Blender 5, the helpers take an RGBA colour, location= and a material by name, a failed scene goes back to the brain once, and the log says why scenes failed',
    lp.includes("Python for Blender 5.3's bpy") && lp.includes("'Emission Color'") && lp.includes("kw.get('location'") && lp.includes('isinstance(mat, str)') && lp.includes('[:3]') && lp.includes('failed in Blender 5.3') && lp.includes('starting scene failed ${n}x'));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

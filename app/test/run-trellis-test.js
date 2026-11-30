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

const kit = read('forge/pod/trellis/trl-pilot.sh');
check('the kit pins the engine patches and llama.cpp to full commits and checks them', /ENGINE_SHA=\$\{ENGINE_SHA:-[0-9a-f]{40}\}/.test(kit) && /LLAMA_SHA=[0-9a-f]{40}/.test(kit) && kit.includes('rev-parse HEAD)" = "$sha"') && kit.includes('BOB_SHA=${BOB_SHA:?'));
check('the kit reads the card\'s CUDA number and never uses "native" (apt cmake 3.22)', /compute_cap/.test(kit) && !/CUDA_ARCHITECTURES=native/.test(kit));
check('the kit uploads nothing', !/hf upload|upload_file|upload_folder|curl -X POST|create_repo/.test(kit));
check('one calibration run makes both builds (the owner, 30 Nov): WICK=1 adds the masked Hessians, the same LDLQ ladder measured again on them, the joint plan at the same bytes, a WICK-YAQA row and the stock UD-Q4 yardstick in the pick', (() => { const k = read('forge/pod/trellis/inkling-trl.sh'), r = read('forge/pod/trellis/trl_run.py'), c = read('forge/pod/trellis/calib/calib-make.sh'); return k.includes('--spans "$OUT/calib.spans.json"') && k.includes('--hess2 "$HM" --out2 "$W/mask-ldlq-$k"') && k.includes('--same-as "$W/mask-ldlq-2"') && k.includes('HH=$HM run "$W/codes-wick-yaqa"') && k.includes('YARD-UD-Q4') && k.includes('WICK=${WICK:-0}') && r.includes('def measure2(') && r.includes('a.tokens2') && c.includes('--spans-out "$OUT/calib.spans.json"'); })());
check('the calibration topics stay clear of the held-out Blender and web jobs\' own topics, not only their wording (held-out review, 30 Nov)', (() => { const p = read('forge/pod/trellis/calib/lab-calib.patch'); const b = (p.match(/^\+const BLENDER_TOPICS = \[[^\]]*\]/m) || [''])[0], w = (p.match(/^\+const WEB_TOPICS = \[[^\]]*\]/m) || [''])[0]; return b.length > 100 && w.length > 100 && !/materials and colours|lighting a scene|cameras|keyframe|parenting|renaming|real sizes/.test(b) && !/newest version|comparing two|moved|cannot answer|long manual|from the maker/.test(w); })());
check('a shorter run (the owner, 30 Nov: cut the hours): the calibration serves the frame on every card, the pick serves one file a card at once and runs plain, by part + YAQA and its heal', (() => { const k = read('forge/pod/trellis/inkling-trl.sh'), j = read('forge/pod/trellis/pick/pick-jobs.sh'); return !k.includes('CUDA_VISIBLE_DEVICES=0 GGUF="$FRAME"') && k.includes('GPUS="$NGPU"') && k.includes('PICK_ROWS=${PICK_ROWS:-"TRL2-LDLQ PART-YAQA HEAL-PART-YAQA') && j.includes('CUDA_VISIBLE_DEVICES=$G') && j.includes('flock 9'); })());
check('the heal learns only the brain\'s own tuning-set jobs that Bob\'s scorers passed (the owner, 30 Nov), never held-out jobs, wikitext or public chats', (() => { const k = read('forge/pod/trellis/inkling-trl.sh'), c = read('forge/pod/trellis/calib/calib-make.sh'), t = read('forge/pod/trellis/calib_text.py'), q = read('forge/pod/trellis/calib/passed_ids.py'); return k.includes('--text "$HT"') && !k.includes('--text "$TRH" --out "$HC"') && c.includes('passed_ids.py') && c.includes('--heal-ids "$OUT/calib-passed.txt" --heal-out "$OUT/calib-heal.txt"') && t.includes('--heal-ids') && q.includes('"mail-h-", "office-h-", "repo-h-"') && q.includes('mail_ok'); })());
check('Unreal is off by default (the owner, 30 Nov: try it without the Unreal parts): no Unreal requests, no Unreal held-out set; and no do-jobs stop cuts a calibration or pick set short', (() => { const k = read('forge/pod/trellis/inkling-trl.sh'), c = read('forge/pod/trellis/calib/calib-make.sh'), j = read('forge/pod/trellis/pick/pick-jobs.sh'); return k.includes('UNREAL=${UNREAL:-off}') && k.includes("off) N_UNREAL=0; PICK_SETS=") && /--world-stop off --search-stop off/.test(c) && /--world-stop off --search-stop off/.test(j); })());
check('the whole run picks its file on Bob\'s held-out jobs (the owner, 30 Nov: Go all), and keeps a heal only if it loses no set by more than one job', (() => { const k = read('forge/pod/trellis/inkling-trl.sh'), j = read('forge/pod/trellis/pick/pick-jobs.sh'), y = read('forge/pod/trellis/pick/pick_summary.py'); return k.includes('pick/pick-jobs.sh') && k.includes('PICK=${PICK:-1}') && j.includes('--catalog --held') && j.includes('office-jobs.mjs --held') && j.includes('repo-jobs.mjs --held') && j.includes("a job that is not held-out") && !/--hours|timeout /.test(j) && y.includes('> 1]') && y.includes('total(cand[h]) >= total(base)'); })());
check('calibration is wikitext-2 train, scoring is wikitext-2 test', kit.includes('--text "$TR"') && kit.includes('"$REF" "$TE"'));
check('every step is timed and the cards are logged (temperature, clocks, throttle reasons)', kit.includes('s total)') && kit.includes('clocks_event_reasons.active'));
check('the work is split over every card: Hessians, trellis runs and the KLD reads', kit.includes('--devices "$NGPU"') && (kit.match(/--devices "\$NGPU"/g) || []).length >= 2 && /-ngl 999/.test(read('forge/pod/kld_check.sh')));
check('the CUDA Viterbi is checked against the torch one before any real work', kit.indexOf('"$TP/trl_selftest.py"') > 0 && kit.indexOf('"$TP/trl_selftest.py"') < kit.indexOf('"$TP/hess_hf.py"'));
check('a canary mode runs every new step once on a small brain', /CANARY=1/.test(kit) && kit.includes('Qwen/Qwen3-0.6B'));
check('every row keeps the same token table and head', kit.includes('--token-embedding-type q8_0 --output-tensor-type q8_0'));
const q = read('forge/pod/trellis/trl_quant.py');
check('YAQA and QTIP/EXL3 are credited with their licences', /arXiv 2505\.22988/.test(q) && /GPL-3/.test(q) && /exllamav3/.test(read('forge/pod/trellis/trl_cuda.py')) && /MIT/.test(read('forge/pod/trellis/trl_cuda.py')));
check('the writer marks the file as a trellis file and refuses a gguf-py without TRL types', /trellis\.version", 1/.test(read('forge/pod/trellis/trl_write.py')) && /no TRL types/.test(read('forge/pod/trellis/trl_write.py')));

const ink = read('forge/pod/trellis/inkling-trl.sh');
check('the Inkling kit pins Bob, the engine, llama.cpp and the converter to full commits', ink.includes('BOB_SHA=${BOB_SHA:?') && /ENGINE_SHA=\$\{ENGINE_SHA:-[0-9a-f]{40}\}/.test(ink) && /LLAMA_SHA=[0-9a-f]{40}/.test(ink) && /UPSTREAM_SHA=\$\{UPSTREAM_SHA:-[0-9a-f]{40}\}/.test(ink));
check('the Inkling kit uploads nothing and starts from the stock (not abliterated) brain', !/hf upload|upload_file|upload_folder|curl -X POST|create_repo/.test(ink) && ink.includes('HF_MODEL:-thinkingmachines/Inkling-2-Mini}') && !/abliterat/i.test(ink.replace(/not abliterated|unabliterated/g, '')));
check('the Inkling kit checks the 1-4 bit kernel and that Lamplight reads the BF16 brain before the long steps', ink.indexOf('--bits 1,2,3,4') > 0 && ink.indexOf('--bits 1,2,3,4') < ink.indexOf('"$TP/hess_hf.py"') && ink.indexOf('BF16 in Lamplight') < ink.indexOf('"$TP/hess_hf.py"'));
check('the three rows share one coded size: by part takes TRL2-LDLQ\'s bytes, YAQA takes the same widths', ink.includes('--same-as "$W/codes-ldlq-2"') && ink.includes('yaqa --plan "$OUT/plan.tsv"'));
check('the Inkling kit keeps calibration and scoring texts apart and times every step', ink.includes('--text "$TR"') && ink.includes('"$REF" "$TE"') && ink.includes('s total)') && ink.includes('clocks_event_reasons.active'));
check('the trellis runner opens the weights file once per worker, not once per tensor (5 s each with a big vocabulary)', /_READERS\[reader_path\] = /.test(read('forge/pod/trellis/trl_run.py')) && (read('forge/pod/trellis/trl_run.py').match(/GGUFReader\(/g) || []).length === 2);
check('the Hessian pass tries one chunk first and halves the chunk on out-of-memory, same tokens; sampled labels are seeded', (() => { const h = read('forge/pod/trellis/hess_hf.py'); return /def probe\(g\)/.test(h) && h.includes('except torch.OutOfMemoryError') && h.includes('a.ctx //= 2') && h.includes('torch.manual_seed(a.seed)') && h.includes('"balanced"'); })());
check('the Inkling kit reads the Hessian text in 512-token chunks (2048 ran out of card memory)', ink.includes('CTX=${CTX:-512}') && ink.includes('KLD_CTX=${KLD_CTX:-2048}') && ink.includes('expandable_segments:True'));
check('the Inkling kit unpacks a quantized checkpoint to BF16 before the Hessian pass, and hess_hf stops on unfilled weights or NaN odds', ink.indexOf('"$TP/hf_dequant.py"') > 0 && ink.indexOf('"$TP/hf_dequant.py"') < ink.indexOf('"$TP/hess_hf.py"') && ink.includes('--model "$HFB"') && (() => { const h = read('forge/pod/trellis/hess_hf.py'); return h.includes('output_loading_info=True') && h.includes('missing_keys') && h.includes('torch.isfinite(lg)'); })());
check('a chunk whose odds go non-finite is left out (finite rows only, no backward), the first one names the module, and too many stop the pass', (() => { const h = read('forge/pod/trellis/hess_hf.py'); return h.includes('def diagnose(x)') && h.includes('chunk left out') && h.includes('"n_out"') && h.includes('too many to leave out') && h.includes('chunks_left_out'); })());
check('the expert backward makes no weight-sized gradient (try 6 ran out of memory there), and the fit probe keeps 15% spare', (() => { const h = read('forge/pod/trellis/hess_hf.py'); return h.includes('def no_expert_weight_grads()') && h.includes('register_kernel("transformers::grouped_mm_fallback_backward"') && h.includes('0.85 * torch.cuda.get_device_properties') && h.includes('/ 2**30'); })());
check('the pilot runs each trellis row again per seed (SEEDS, rows -S<seed>) and passes --seed', (() => { const k = read('forge/pod/trellis/trl-pilot.sh'); return k.includes('SEEDS=${SEEDS:-0}') && k.includes('--seed "$sd"') && k.includes('M="$M-S$sd"'); })());
check('later expert passes run in a fresh process each (Inkling try 7: pass 2 went non-finite), with the first pass\'s chunk size and tokens', (() => { const h = read('forge/pod/trellis/hess_hf.py'); return h.includes('"--group-names"') && h.includes('in a fresh process') && h.includes('"--chunks", str(n)') && h.includes('--same-process'); })());
check('healing: the coded file\'s side vectors learn the full brain\'s odds (same size, same speed), kept only when held-back KL goes down, and the kit adds a HEAL-PART-YAQA row', (() => { const h = read('forge/pod/trellis/heal_trl.py'), k = read('forge/pod/trellis/inkling-trl.sh'); return h.includes('pre0 * self.a.exp()') && h.includes('keep = best_vals is not None and best < before') && h.includes('--checks') && h.includes('--ceiling-text') && k.includes('--check-text') && k.includes('ROWS+=("FRAME=$FRAME")') && h.includes('rht(z.float(), -1, s.b0)') && k.includes('HEAL-PART-YAQA=codes-heal-part-yaqa') && k.includes('heal_trl.py'); })());
check('calibration with Bob\'s tool work: the kit makes it first (CALIB=1), the brain does fresh Blender and Unreal requests in Bob\'s own loop, held-out jobs stay out, and Hessians from another text are made again', (() => { const k = read('forge/pod/trellis/inkling-trl.sh'), m = read('forge/pod/trellis/calib/calib-make.sh'), p = read('forge/pod/trellis/calib/lab-calib.patch'), t = read('forge/pod/trellis/calib_text.py'); return k.includes('CALIB=${CALIB:-1}') && k.includes('calib/calib-make.sh') && k.includes('--text "$TRH"') && k.includes('.text-sha') && k.includes('llama-server') && k.includes('kld-tools') && m.includes('--dump-chats') && m.includes('BLENDER_ROUTE=${BLENDER_ROUTE:-mcp}') && m.includes('DEV_SETS') && p.includes("kind === 'web'") && p.includes('...webJobs()') && !/--hours|job-minutes/.test(m) && p.includes('calib-ideas.mjs') && p.includes('unreal-python.js') && p.includes('...unrealJobs(), ...webJobs()].map') && m.includes('--unreal "$UNREAL" --unreal-route "$UNREAL_ROUTE"') && m.includes('UNREAL=${UNREAL:-stub}') && m.includes('libxrender1') && k.includes('libXrender.so.1') && k.includes('zip unzip') && m.includes('PARALLEL=$((PARALLEL / 2))') && m.includes('calib-server-failed-np') && t.includes('/apply-template') && m.includes('.patch-sha') && k.includes('"jinja2>=3.1.6"') && p.includes("j.unreal && typeof j.unreal === 'object'") && t.includes('head_share') && t.includes('test_every'); })());
check('a kept-alive pod reruns only what changed: self-test skipped when the kernel and card match, coding restarted when its code or settings change, files rewritten only when newer codes exist', (() => { const k = read('forge/pod/trellis/inkling-trl.sh'), r = read('forge/pod/trellis/trl_run.py'); return k.includes('tune.sha') && k.includes('.code-sha') && k.includes('find -L') && r.includes('report-*.tsv'); })());
check('the unpacked copy keeps float32 weights float32 (only unpacked ones become BF16), and the kit rebuilds older copies', (() => { const d = read('forge/pod/trellis/hf_dequant.py'), k = read('forge/pod/trellis/inkling-trl.sh'); return d.includes('or unpacked: t = t.to(torch.bfloat16)') && d.includes('.hf_dequant-v2') && k.includes('.hf_dequant-v2'); })());
check('the pilot adds llama.cpp imatrix 3-bit mixes when it codes 3 bits', (() => { const k = read('forge/pod/trellis/trl-pilot.sh'); return k.includes('for t in Q3_K_S Q3_K_M IQ3_XXS IQ3_S') && k.includes('imat() {'); })());
check('DIAG=1 runs hess_probe.py (six stages, weights checked after each) and stops', (() => { const k = read('forge/pod/trellis/inkling-trl.sh'), h = read('forge/pod/trellis/hess_probe.py'); return k.includes('DIAG:-0') && k.includes('hess_probe.py') && k.includes('DIAG DONE') && h.includes('def bad_weights()') && h.includes('report(4 + i,'); })());
check('card-to-card copies are tested and go through the processor when the test fails (--copies auto), and the probe tries both', (() => { const h = read('forge/pod/trellis/hess_hf.py'), p = read('forge/pod/trellis/hess_probe.py'); return h.includes('def p2p_check(') && h.includes('def host_copies()') && h.includes('"--copies"') && p.includes('H.host_copies()') && p.includes('H.p2p_check(50)'); })());
check('a Hessian that does not factor (rare expert, bfloat16) gets more damping until it does, and the count is printed', (() => { const q = read('forge/pod/trellis/trl_quant.py'), r = read('forge/pod/trellis/trl_run.py'), k = read('forge/pod/trellis/inkling-trl.sh'); return q.includes('cholesky_ex') && q.includes('DAMP_RAISED[0] += 1') && r.includes('needed more damping') && !k.includes('xargs -I{} say'); })());
check('1-bit costs sit in shared memory as far as the card allows (the rest in global), and a zero pivot counts as not factoring', (() => { const c = read('forge/pod/trellis/trl_cuda.py'), q = read('forge/pod/trellis/trl_quant.py'); return c.includes('cudaDevAttrMaxSharedMemoryPerBlockOptin') && c.includes('#define C_AT(i)') && !c.includes('c_old') && q.includes('float(dg.min()) > 1e-6') && q.includes('solve_triangular'); })());
check('the pilot adds llama.cpp imatrix 2-bit rows (Q2_K, IQ2_XXS/XS/S, mix and pure) by default', (() => { const k = read('forge/pod/trellis/trl-pilot.sh'); return k.includes('STOCK_IQ=${STOCK_IQ:-1}') && k.includes('llama-imatrix') && k.includes('for t in Q2_K IQ2_XXS IQ2_XS IQ2_S') && k.includes('--imatrix "$IM" --pure'); })());
check('both kits time the kernel shapes on the card and code with the fastest correct one', [kit, ink].every((t) => t.includes('--tune "$OUT/tune.json"') && t.indexOf('export TRL_TUNE="$OUT/tune.json"') > t.indexOf('--tune "$OUT/tune.json"') && t.indexOf('export TRL_TUNE') < t.indexOf('"$TP/trl_run.py"')));
check('a canary mode codes two layers (one looped) before the whole brain', /LAYERS=\$\{LAYERS:-"0\|6"\}/.test(ink) && ink.includes('--only "^blk'));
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
  const pp = spawnSync('python3', ['-I', '-c', `
import os, sys, tempfile, json, subprocess
d = tempfile.mkdtemp(); runs = []
# three tensors; t0 matters a lot, t2 hardly: by part should move bytes from t2 to t0 within 2-bit's bytes
drift = {"t0": [8.0, 2.0, 0.5, 0.1], "t1": [4.0, 1.0, 0.25, 0.06], "t2": [0.4, 0.1, 0.03, 0.01]}
for k in (1, 2, 3, 4):
    p = os.path.join(d, f"c{k}"); os.makedirs(p); runs.append(p)
    with open(os.path.join(p, "report.tsv"), "w") as f:
        for n, v in drift.items():
            f.write(f"{n}\\t16x256\\tldlq\\t{k}\\t0\\t{v[k - 1]}\\t1\\tcpu\\t{1000 * k}\\n"); open(os.path.join(p, n + ".npz"), "w").close()
r = subprocess.run([sys.executable, os.path.join(sys.argv[1], "trl_parts.py"), "--codes", *runs, "--same-as", runs[1], "--out", os.path.join(d, "plan.tsv"),
                    "--merge", os.path.join(d, "m"), "--report", os.path.join(d, "r.json")], capture_output=True, text=True)
if r.returncode: sys.exit(r.stderr)
rep = json.load(open(os.path.join(d, "r.json"))); plan = dict(l.split() for l in open(os.path.join(d, "plan.tsv")) if not l.startswith("#"))
print(int(rep["used"] <= rep["budget"] == 6000), int(rep["drift_estimate"] < 3.1), int(plan["t0"] > plan["t2"]), int(all(os.path.islink(os.path.join(d, "m", n + ".npz")) for n in drift)))
`, dir], { encoding: 'utf8' });
  const pv = pp.stdout.trim().split(/\s+/).map(Number);
  check('bits by part stays within the plain row\'s bytes, lowers the summed drift and gives the important tensor more bits', pp.status === 0 && pv.join('') === '1111', pp.stderr.slice(-300) + pp.stdout);
} else console.log('SKIP the torch checks (no torch here; the pods have it)');
// 30 Nov (inkcan5 stopped "INK FAILED heal" 3.5 h in, and dropped 8 of 14 Blender starting scenes)
{
  const ink = read('forge/pod/trellis/inkling-trl.sh'), heal = read('forge/pod/trellis/heal_trl.py'), lp = read('forge/pod/trellis/calib/lab-calib.patch');
  check('the canary heals on 4 jobs of each tuning set and the kit checks the heal text\'s size before the long steps', /CANARY.*DEV_SETS=\$\{DEV_SETS-"mail office repo"\}; DEV_N=\$\{DEV_N:-4\}/.test(ink) && ink.indexOf("get('heal_tokens')") > 0 && ink.indexOf("get('heal_tokens')") < ink.indexOf('step "Hessians'));
  check('a short heal text holds back fewer chunks instead of stopping the run', heal.includes('a.eval_chunks = max(1, len(chunks) // 4)') && !heal.includes('raise SystemExit("heal_trl: the text is too short")'));
  check('Blender starting scenes: the prompt names Blender 5, the helpers take an RGBA colour, location= and a material by name, a failed scene goes back to the brain once, and the log says why scenes failed',
    lp.includes("Python for Blender 5.3's bpy") && lp.includes("'Emission Color'") && lp.includes("kw.get('location'") && lp.includes('isinstance(mat, str)') && lp.includes('[:3]') && lp.includes('failed in Blender 5.3') && lp.includes('starting scene failed ${n}x'));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

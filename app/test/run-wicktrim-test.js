// 30 Nov 2026 (the owner: "take NariQ YAQA to the next step", named it WickTrim): WickTrim's own parts, on made-up
// numbers only. The joint plan cuts experts and picks widths from one budget, the score skips what the grammar forces,
// and the predictor says what our results can and can't predict. Nothing on the real computer is read.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const app = fileURLToPath(new URL('../', import.meta.url));
const dir = path.join(app, 'model-lab/forge/pod/trellis');
const read = (p) => fs.readFileSync(path.join(app, p), 'utf8').replace(/\r\n/g, '\n');
let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra && !ok ? ' -> ' + extra : ''}`); };
const py = (code, ...args) => spawnSync('python3', ['-I', '-c', code, ...args], { encoding: 'utf8' });

const plan = read('model-lab/forge/pod/trellis/wick_plan.py');
check('WickTrim credits the ideas it builds on and says it is untested', /NariQ/.test(plan) && /REAP/.test(plan) && /arXiv 2505\.22988/.test(plan) && plan.includes('Unproven in our lab, as we have yet'));
check('the cut cost uses the same drift formula as the trellis runner (dW = -W)', read('model-lab/forge/pod/trellis/wick_cut_cost.py').includes('0.5 * float(n) * float(torch.trace(Ho @ W @ Hi @ W.T)) / tokens') && read('model-lab/forge/pod/trellis/trl_run.py').includes('experts.tsv'));
check('the Hessians weigh words by the spans only when asked (off by default)', /ap\.add_argument\("--spans", default=None/.test(read('model-lab/forge/pod/trellis/hess_hf.py')) && /"--spans-out", default=None/.test(read('model-lab/forge/pod/trellis/calib_text.py')));
check('Help has the FAQ and the glossary entry', (() => { const h = read('public/help-content.js'); return h.includes("id: 'faq-wicktrim'") && h.includes('<dt>WickTrim</dt>') && h.includes("'faq-wicktrim': 'lab-forge'"); })());

// 21 Dec (laptop runner's checklist for the 3-model WickTrim runs): the MoE kit pins the brain's commit, takes the rate
// from the rented card, keeps trellis calls at 2048 tiles, refuses A40s, reads RAM from the container limit, and saves the
// ladder, each size and the results off the pod as they finish, taking finished groups back on a restart
{
  const k = read('model-lab/forge/pod/trellis/wick-moe.sh');
  check('MoE kit: brain commit and card rate are required before launch', k.includes('HF_REV (the brain\'s Hugging Face commit) is not pinned') && k.includes('RATE_USD_H (the rented card\'s'));
  check('MoE kit: trellis calls at 2048 tiles, canary the same', /TILES=\$\{TILES:-2048\}/.test(k) && k.includes('--tiles "$TILES"'));
  check('MoE kit: no A40, RAM from the container limit', k.includes('A40 card: trellis coding needs') && k.includes('/sys/fs/cgroup/memory.max'));
  check('MoE kit: off-pod saves of each group, size and the results, and a pull on restart', ['save_off pull', 'save_off push-group', 'save_off push-file --file "$KEEP/$N.gguf"', 'save_off push-file --file "$F"'].every((x) => k.includes(x)));
  const r = py(`
import os, sys, tempfile
sys.path.insert(0, sys.argv[1]); import wick_offpod as w
d = tempfile.mkdtemp()
for k in (1, 3):
    os.makedirs(os.path.join(d, f"codes-yaqa-{k}"))
    for n in ("blk.0.ffn_up_exps.weight", "blk.1.attn_q.weight", "blk.10.attn_q.weight", "blk.2.attn_q.weight"):
        open(os.path.join(d, f"codes-yaqa-{k}", n + ".npz"), "w").close()
got = w.group_files(d, "0-1")
print(int(len(got) == 4 and not any("blk.10." in g or "blk.2." in g for g in got)), int(w.layers_of("10-11") == [10, 11]))
`, dir);
  const n = read('model-lab/forge/pod/trellis/wick-nano.sh');
  check('Nano kit parses', spawnSync('bash', ['-n', path.join(dir, 'wick-nano.sh')]).status === 0);
  check('Nano kit: shipped MXFP4 reference (no BF16 experts), expert inputs from x_dump, LDLQ, experts only, size 3', n.includes('CONVERT_ARGS=${CONVERT_ARGS---mistral-format}') && n.includes('$CONVERT_ARGS --outtype bf16') && n.includes('"$B/x_dump" -m "$REF"') && n.includes('--mode ldlq') && n.includes('CODED=${CODED:-"ffn_(up|down)_exps"}') && n.includes('SIZES=${SIZES:-"3"}') && n.includes('--allow-requantize'));
  check('Nano kit: same runner checks as the MoE kit; canary uploads nothing, full run public with card and Mistral\'s licence', ['HF_REV (the brain', 'RATE_USD_H (the rented card', '--tiles "$TILES"', 'A40 card', '/sys/fs/cgroup/memory.max', 'save_off pull', 'save_off push-group', 'OFFPOD=${OFFPOD:-$([ "$CANARY" = 1 ] && echo 0 || echo 1)}', 'LICENSE.md', 'WICK DONE, UPLOADS PENDING', 'done >> "$W/gpu-log.csv"'].every((x) => n.includes(x)));
  // Dec 21 (owner: "rebuild nemochonk too"): plain GGUF by default, H_out's diagonal from Lamplight's llama-grad-stats on the
  // brain's own answers, a short grad-stats check on the real brain before anything costly (laptop runner)
  check('Nano kit: plain types with the shipped MXFP4 as one of them, grad-stats checked first, then on answers only, drift per group',
    n.includes('QUANT=${QUANT:-plain}') && n.includes('--type "$REF"') && n.includes('llama-grad-stats check on the real brain') &&
    n.indexOf('llama-grad-stats check on the real brain') < n.indexOf('step "calibration text"') && n.includes('--grad-span "<<<WICK_SPAN_ON>>>" "<<<WICK_SPAN_OFF>>>"') &&
    n.includes('grad_text.py') && n.includes('--grads "$GR"') && n.includes('plain_plan.py') && n.includes('--tensor-type-file "$OUT/types-wick-$s.txt"') && n.includes('llama-grad-stats >"$OUT/build.log"') && n.includes('SPANS=1'));
  const pre = spawnSync('bash', [path.join(dir, 'wick-nano.sh')], { encoding: 'utf8', env: { PATH: process.env.PATH, PRELAUNCH: '1', CANARY: '1' } });
  check('Nano kit: PRELAUNCH refuses without the pinned commit, the card rate and the token', pre.status === 1 && /HF_REV/.test(pre.stdout) && /RATE_USD_H/.test(pre.stdout) && /HF_TOKEN/.test(pre.stdout), pre.stdout + pre.stderr);
  {
    const t = fs.mkdtempSync(path.join(os.tmpdir(), 'goal-'));
    fs.writeFileSync(path.join(t, 'mixed.jsonl'), JSON.stringify({ id: 'a', split: 'dev', field: 'shell', prompt: 'x' }) + '\n' + JSON.stringify({ id: 'b', split: 'final', field: 'shell', prompt: 'y' }) + '\n');
    const g = spawnSync('python3', ['-I', path.join(dir, 'goal_chats.py'), '--jobs', path.join(t, 'mixed.jsonl'), '--server', 'http://127.0.0.1:9', '--out', path.join(t, 'o.jsonl')], { encoding: 'utf8' });
    check('goal chats: a file holding the blind final split is refused before any call', g.status !== 0 && /only the dev split/.test(g.stderr), g.stderr);
    const cm = read('model-lab/forge/pod/trellis/calib/calib-make.sh');
    check('goal chats: both kits put the dev split into the calibration', cm.includes('goal_chats.py') && read('model-lab/forge/pod/trellis/wick-moe.sh').includes('export GOAL_JOBS') && n.includes('goal_chats.py'));
  }
  // Dec 21 (laptop runner: Nano's planning failed: no H_out gave nan drift, and no --cuts stopped wick_plan): x_dump rows
  // -> x_to_hess -> trl_run --drift-in at 2 and 3 bits -> wick_plan with every expert kept. Needs torch and gguf-py.
  const gg = process.env.GGUF_PY;
  if (gg && py('import torch, numpy').status === 0) {
    const t = fs.mkdtempSync(path.join(os.tmpdir(), 'xin-'));
    const r = spawnSync('python3', ['-c', `
import json, os, subprocess, sys
import numpy as np
sys.path.insert(0, sys.argv[3]); import gguf
d, here = sys.argv[1], sys.argv[2]; os.chdir(d); os.makedirs("x")
E, N, K = 4, 64, 256; rng = np.random.default_rng(0)
w = gguf.GGUFWriter("tiny.gguf", "llama"); w.add_tensor("blk.0.ffn_up_exps.weight", rng.standard_normal((E, N, K)).astype(np.float32))
w.write_header_to_file(); w.write_kv_data_to_file(); w.write_tensors_to_file(); w.close()
rec = np.dtype([("e", "<i4"), ("x", "<f2", (K,))]); routed = [3000, 600, 200, 0]; rows = [min(r, 512) for r in routed]
a = np.zeros(sum(rows), dtype=rec); i = 0
for e, r in enumerate(rows): a["e"][i:i + r] = e; a["x"][i:i + r] = rng.standard_normal((r, K)).astype(np.float16); i += r
rng.shuffle(a); a.tofile("x/blk.0.ffn_up_exps.weight.x")
json.dump({"chunks": 4, "ctx": 512, "max_rows": 512, "tensors": {"blk.0.ffn_up_exps.weight": {"ne0": K, "rows": sum(rows), "experts": E, "routed": routed}}}, open("x/info.json", "w"))
env = dict(os.environ, PYTHONPATH=sys.argv[3])
run = lambda *c: subprocess.run([sys.executable, *c], env=env, capture_output=True, text=True, check=True)
run(os.path.join(here, "x_to_hess.py"), "--x", "x", "--out", "h", "--device", "cpu")
run(os.path.join(here, "x_to_hess.py"), "--x", "x", "--out", "h16", "--device", "cpu", "--bf16"); run(os.path.join(here, "hess_imatrix.py"), "h16", "im.gguf")
import torch
H, H16 = (torch.load(p + "/blk.0.ffn_up_exps.weight.pt")["H_in"] for p in ("h", "h16")); im = {q.name: np.array(q.data) for q in gguf.GGUFReader("im.gguf").tensors}; nm = "blk.0.ffn_up_exps.weight."
near = H16.dtype == torch.bfloat16 and torch.allclose(H, H16.float(), rtol=.01, atol=1e-6) and im[nm + "counts"].ravel().tolist() == routed and np.allclose(im[nm + "in_sum2"], H.diagonal(dim1=1, dim2=2).numpy() * np.array(routed)[:, None], rtol=.01)
for k in (2, 3): run(os.path.join(here, "trl_run.py"), "--weights", "tiny.gguf", "--hess", "h", "--drift-in", "--out", f"c{k}", "--bits", str(k), "--mode", "ldlq", "--devices", "1", "--min-rows", "100", "--match", "ffn_up_exps")
dr = {k: float(open(f"c{k}/report.tsv").read().split("\\t")[5]) for k in (2, 3)}
ex = [l.split("\\t") for l in open("c2/experts.tsv")]
run(os.path.join(here, "wick_plan.py"), "--codes", "c2", "c3", "--keep-fracs", "1", "--budget-bytes", "26000", "--out", "plan.tsv", "--report", "r.json")
print(int(dr[2] == dr[2] and dr[3] < dr[2]), int(float(ex[3][3]) == 0 and float(ex[0][2]) == 3000), int(open("plan.tsv").read().count("ffn_up_exps") == 1), int(near))
`, t, dir, gg], { encoding: 'utf8' });
    check('Nano path: input-side drift is a number, falls with more bits, weighs experts by routed rows; the plan runs with no cuts; sums in 16 bits agree, and their diagonal is the importance matrix', r.stdout.trim() === '1 1 1 1', r.stderr.slice(-400) || r.stdout);
  } else console.log('SKIP Nano input-side path (needs torch and GGUF_PY=<Lamplight gguf-py>)');
  // Dec 21 (laptop runner, Cascade: 2688x1856 experts fall back to IQ4_NL, so "STOCK-IQ3_XXS" is ~4.5 bits, and the
  // ladder tops out under 4.25): the budget is the smallest of stock bytes, the type's own bits and the top rung
  if (gg && py('import numpy').status === 0) {
    const t = fs.mkdtempSync(path.join(os.tmpdir(), 'bud-'));
    const r = spawnSync('python3', ['-c', `
import os, subprocess, sys
import numpy as np
sys.path.insert(0, sys.argv[3]); import gguf
d, here = sys.argv[1], sys.argv[2]; os.chdir(d)
def mk(p, extra):
    w = gguf.GGUFWriter(p, "llama"); w.add_tensor("blk.0.ffn_up_exps.weight", np.zeros((2, 64, 128), np.float32)); w.add_tensor("token_embd.weight", np.zeros((8, extra), np.float32))
    w.write_header_to_file(); w.write_kv_data_to_file(); w.write_tensors_to_file(); w.close()
mk("ref.gguf", 32); mk("stock.gguf", 32)
os.makedirs("top"); open("top/report.tsv", "w").write("blk.0.ffn_up_exps.weight\\t2x64x128\\t0\\t4\\t0\\t0.1\\t0\\t0\\t8000\\n")
env = dict(os.environ, PYTHONPATH=sys.argv[3]); B = os.path.join(here, "wick_budget.py"); M = r"^blk\\.0\\.(ffn_up_exps)\\.weight$"
run = lambda *c: subprocess.run([sys.executable, B, *c], env=env, capture_output=True, text=True)
b3 = run("budget", "--stock", "stock.gguf", "--ref", "ref.gguf", "--match", M, "--size", "3", "--top", "top")
b4 = run("budget", "--stock", "stock.gguf", "--ref", "ref.gguf", "--match", M, "--size", "4", "--top", "top")
# 16384 weights: nominal 3-bit 6272 bytes (under the top rung's 8000 and the F32 stock's 65536), 4-bit 8704 > top 8000
ok_b = b3.stdout.strip() == "6272" and "nominal limit" in b3.stderr and b4.stdout.strip() == "8000" and "top limit" in b4.stderr
bF = run("budget", "--stock", "stock.gguf", "--ref", "ref.gguf", "--match", M, "--size", "F", "--top", "top", "--fixed", "7000")
bF2 = run("budget", "--stock", "stock.gguf", "--ref", "ref.gguf", "--match", M, "--size", "F", "--top", "top")
ok_b = ok_b and bF.stdout.strip() == "7000" and "fixed limit" in bF.stderr and bF2.returncode != 0
c_ok = run("check", "--file", "stock.gguf", "--stock", "stock.gguf", "--match", M, "--budget", "65536")
c_far = run("check", "--file", "stock.gguf", "--stock", "stock.gguf", "--match", M, "--budget", "90000")
mk("small.gguf", 32)
open("kld.tsv", "w").write("STOCK-IQ3_XXS\\t0.10\\nWICK-3\\t0.12\\nSTOCK-IQ4_XS\\t0.05\\nWICK-4\\t0.04\\n")
os.makedirs("keep"); [os.link(a, "keep/" + b) for a, b in (("stock.gguf", "STOCK-IQ3_XXS.gguf"), ("stock.gguf", "STOCK-IQ4_XS.gguf"), ("stock.gguf", "WICK-4.gguf"))]
w = gguf.GGUFWriter("keep/WICK-3.gguf", "llama"); w.add_tensor("blk.0.ffn_up_exps.weight", np.zeros((2, 64, 64), np.float32)); w.write_header_to_file(); w.write_kv_data_to_file(); w.write_tensors_to_file(); w.close()
g = run("gate", "--kld", "kld.tsv", "--sizes", "3 4", "--keep", "keep").stdout.splitlines()
print(int(ok_b), int(c_ok.returncode == 0 and c_ok.stdout.startswith("ok") and c_far.returncode == 1 and "far under" in c_far.stdout),
      int(g[0].split("\\t")[1] == "smaller" and "1.20x" in g[0] and g[1].split("\\t")[1] == "pass"))
`, t, dir, gg], { encoding: 'utf8' });
    check('WickTrim budget: smallest of stock, nominal bits and top rung; size check; gate says "smaller" with the KLD ratio', r.stdout.trim() === '1 1 1', r.stderr.slice(-600) || r.stdout);
  }
  {
    const r = py(`
import os, sys, tempfile; sys.path.insert(0, sys.argv[1]); import wick_plan as P
d = tempfile.mkdtemp(); k = os.path.join(d, "c.kinds.tsv")
open(k, "w").write("# tensor\\texpert\\tgoal_code_python\\tgoal_medical\\tplain\\nt\\t0\\t0.9\\t0.05\\t0.05\\nt\\t1\\t0.1\\t0.8\\t0.1\\n")
runs = [{"t": {"E": 2, "err": 1.0}, "d": {"E": 0, "err": 2.0}}]; ex = [{"t": {0: 1.0, 1: 1.0}}]; cuts = {"t": {0: (5, 4.0), 1: (5, 4.0)}}
r, e, c = P.by_kinds(runs, ex, cuts, [k], "^goal_code")
print(round(c["t"][0][1], 3), round(c["t"][1][1], 3), round(e[0]["t"][1], 3), round(r[0]["d"]["err"], 3))`, dir);
    check('plans by job type: every expert cut and rounding costs scale by its share of the chosen types (a Coder plan)', r.stdout.trim().split('\n').pop() === '3.6 0.4 0.1 1.0', r.stderr || r.stdout);
    const h = read('model-lab/forge/pod/trellis/hess_hf.py'), c = read('model-lab/forge/pod/trellis/calib_text.py');
    // Dec 21 (laptop runner, on a card: the first tally crashed on chunk 2 (CPU types indexed by card rows), credited each
    // chunk to the previous chunk's types, and kept each hook's tensors alive): run the real recording_forward over
    // chunks whose rows are all one type, on the card if there is one; every type must get cost
    const rk = py(`
import sys, types, torch, torch.nn.functional as F
src = open(sys.argv[1], encoding="utf8").read(); s = src[src.index("def recording_forward"):src.index("def load_model")]
ns = {"torch": torch, "F": F, "ROW_KIND": [None], "upw": lambda self, part="gate_up_proj": self.gate_up_proj}; exec(s, ns)
dev = "cuda" if torch.cuda.is_available() else "cpu"; E, H, I, T, C = 4, 32, 16, 64, 3; torch.manual_seed(0)
m = types.SimpleNamespace(num_experts=E, act_fn=F.silu, training=False)
m.gate_up_proj = torch.randn(E, 2 * I, H, device=dev) * .1; m.down_proj = torch.randn(E, H, I, device=dev) * .1
z = lambda k: torch.zeros(E, k, k, device=dev)
m._rec = {"gate_up_proj": {"H_in": z(H), "H_out": z(2 * I)}, "down_proj": {"H_in": z(I), "H_out": z(H)}, "n": torch.zeros(E, dtype=torch.float64),
          "n_out": torch.zeros(E, dtype=torch.float64), "out": True, "parts": ["gate_up_proj", "down_proj"], "kind": {p: torch.zeros(E, C, dtype=torch.float64, device=dev) for p in ("gate_up_proj", "down_proj")}}
for c in range(C):
    ns["ROW_KIND"][0] = torch.full((T,), c)  # set before the forward, on the processor, as hess_hf.py does
    x = torch.randn(T, H, device=dev).requires_grad_(True); w, i = torch.randn(T, E, device=dev).softmax(-1).topk(2)
    ns["recording_forward"](m, x, i, w).pow(2).sum().backward()
k = m._rec["kind"]["down_proj"].sum(0)
print(dev, "".join(str(int(v > 0)) for v in k))`, path.join(dir, 'hess_hf.py'));
    check('per-type tally: every chunk credits its own type (types set before the forward, card or processor)', /^(cpu|cuda) 111$/.test(rk.stdout.trim()), rk.stderr.slice(-400) || rk.stdout);
    { const hh = read('model-lab/forge/pod/trellis/hess_hf.py'), rt = hh.slice(hh.indexOf('def read_text'));
      check('per-type tally: the chunk\'s types are set before its forward pass, and hooks hold detached outputs',
        rt.indexOf('ROW_KIND[0] = kk') > 0 && rt.indexOf('ROW_KIND[0] = kk') < rt.indexOf('logits = m(inputs_embeds') && hh.includes('v.register_hook(hk(part, v.detach()))') && hh.includes('ROW_KIND[0].to(tok.device)[tok]')); }
    check('job types ride from the calibration to the Hessian pass and the cut costs', c.includes('"kind_names": names, "kinds": kinds') && h.includes('out["kind_cost"]') && read('model-lab/forge/pod/trellis/wick_cut_cost.py').includes('.kinds.tsv'));
  }
  {
    // Dec 21 (the owner: "ultra terminal?"): UltraTerminal rows as calibration jobs; never quarantine, the held-out
    // panel, share-alike or unknown licences, or a row marked not admissible
    const r = py(`
import json, os, subprocess, sys, tempfile
d = tempfile.mkdtemp(); here = sys.argv[1]
rows = [dict(task_id="ok1", instruction="fix the bug", source_license="MIT", usage=None, training_admissible=None, pool="p"),
        dict(task_id="q", instruction="a", source_license="MIT", usage="quarantine_only", training_admissible=None, pool="coding_baseline"),
        dict(task_id="dev", instruction="b", source_license="Apache-2.0", usage=None, training_admissible=None, pool="dev_panel_100"),
        dict(task_id="sa", instruction="c", source_license="CC-BY-SA-4.0", usage=None, training_admissible=None, pool="p"),
        dict(task_id="no", instruction="e", source_license="MIT", usage=None, training_admissible=False, pool="p"),
        dict(task_id="dup", instruction="fix the bug", source_license="MIT", usage=None, training_admissible=None, pool="p"),
        dict(task_id="ok2", instruction="write a policy", source_license="ODC-By", usage=None, training_admissible=True, pool="p")]
for sp in ("coding", "cyber", "knowledge_work", "hard"):
    open(os.path.join(d, sp + ".jsonl"), "w").write("\\n".join(json.dumps(x) for x in rows))
o = os.path.join(d, "o.jsonl")
subprocess.run([sys.executable, os.path.join(here, "ultra_jobs.py"), "--out", o, "--local", d, "--per-split", "5"], check=True, capture_output=True)
js = [json.loads(l) for l in open(o)]
print(len(js), sorted({j["id"] for j in js}), sorted({j["field"] for j in js}), {j["split"] for j in js})`, dir);
    check('UltraTerminal calibration jobs: allowed licences only, no quarantine, never the held-out panel, no repeats', r.stdout.trim() === "8 ['ok1', 'ok2'] ['ultra-coding', 'ultra-cyber', 'ultra-hard', 'ultra-knowledge-work'] {'dev'}", r.stderr.slice(-400) || r.stdout);
  }
  {
    const r = py(`
import sys; sys.path.insert(0, sys.argv[1]); from trl_quant import side_block as b
print(b(2688), b(1856), b(2048), b(200), b(24))`, dir);
    check('trellis rotation: the largest power-of-two block up to 128 that divides a side (Cascade 1856 -> 64), 0 below 16', r.stdout.trim() === '128 64 128 0 0', r.stderr || r.stdout);
  }
  {
    const r = py(`
import sys; sys.path.insert(0, sys.argv[1]); from wick_offpod import hf_name as h
print(" ".join(h(x) for x in ("WICK-3.gguf", "Nemotron-Cascade3-30B-WICK-4.gguf", "STOCK-IQ3_XXS.gguf", "summary.txt", "WICK-F.gguf", "STOCK-Q2_0E.gguf")))`, dir);
    check('uploads: every WickTrim GGUF name carries a standard quant type (its size\'s stock type)', r.stdout.trim() === 'WICK-3-IQ3_XXS.gguf Nemotron-Cascade3-30B-WICK-4-IQ4_XS.gguf STOCK-IQ3_XXS.gguf summary.txt WICK-F-Q2_0.gguf STOCK-Q2_0E.gguf', r.stderr || r.stdout);
  }
  {
    const h = read('model-lab/forge/pod/trellis/hess_hf.py'), m = read('model-lab/forge/pod/trellis/wick-moe.sh');
    check('Fisher statistics take gateless experts (Nemotron-H up_proj, act(up x)); Cascade runs the YAQA kit, layers with experts only',
      h.includes('gu, up = getattr(mod, "up_proj", None), "up_proj"') && h.includes('act = self.act_fn  # no gate') && !/self\.gate_up_proj/.test(h) &&
      m.includes('INTENT=${INTENT:-wick-moe-intent.txt}') && m.includes('no layer holds a coded tensor"; fi') && m.includes('wick_budget.py" budget') &&
      read('model-lab/forge/pod/trellis/wick-nano.sh').includes('wick_budget.py" budget') && read('model-lab/forge/pod/trellis/wick-cascade-intent.txt').includes('YAQA'));
  }
  {
    const r = py(`
import json, sys, threading
from http.server import BaseHTTPRequestHandler, HTTPServer
sys.path.insert(0, sys.argv[1]); import calib_text as C
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_POST(self):
        b = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        out = {"tokens": [ord(c) for c in b["content"]]} if self.path == "/tokenize" else {"content": "".join(chr(i) for i in b["tokens"])}
        d = json.dumps(out).encode(); self.send_response(200); self.send_header("Content-Length", str(len(d))); self.end_headers(); self.wfile.write(d)
srv = HTTPServer(("127.0.0.1", 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
t = C.ServerTok(f"http://127.0.0.1:{srv.server_port}")
ids = t("hello", add_special_tokens=False)["input_ids"]
try: t.apply_chat_template([]); raised = 0
except NotImplementedError: raised = 1
print(int(len(ids) == 5 and t.decode(ids) == "hello"), raised)
`, dir);
    check('calib_text --tokenizer server: words counted and cut by the served brain, chats left to its own template', r.stdout.trim() === '1 1', r.stderr || r.stdout);
  }
  check('off-pod: a group is exactly its own layers (blk.1 is not blk.10)', r.stdout.trim() === '1 1', r.stderr || r.stdout);
}

const hasNumpy = py('import numpy').status === 0;
if (hasNumpy) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wick-'));
  const r = py(`
import json, os, subprocess, sys
d, here = sys.argv[1], sys.argv[2]
E, L = 8, 2
dead = {0: [1, 5], 1: [2, 6]}   # experts the router almost never picks: cheap to cut
cuts = open(os.path.join(d, "cuts.tsv"), "w")
for li in range(L):
    for t in ("ffn_gate_up_exps", "ffn_down_exps"):
        for e in range(E):
            rows = 1 if e in dead[li] else 100
            cuts.write(f"blk.{li}.{t}.weight\\t{e}\\t{rows}\\t{0.0001 if e in dead[li] else 5.0}\\n")
cuts.close()
runs = []
for k in (1, 2, 3, 4):
    p = os.path.join(d, f"c{k}"); os.makedirs(p); runs.append(p)
    with open(os.path.join(p, "report.tsv"), "w") as f:
        for li in range(L):
            for t in ("ffn_gate_up_exps", "ffn_down_exps"):
                f.write(f"blk.{li}.{t}.weight\\t{E}x64x64\\tldlq\\t{k}\\t0\\t{2.0 / 2 ** k}\\t1\\tcpu\\t{8000 * k}\\n")
            f.write(f"blk.{li}.attn_q.weight\\t64x64\\tldlq\\t{k}\\t0\\t{1.0 / 2 ** k}\\t1\\tcpu\\t{1000 * k}\\n")
r = subprocess.run([sys.executable, os.path.join(here, "wick_plan.py"), "--codes", *runs, "--cuts", os.path.join(d, "cuts.tsv"),
                    "--same-as", runs[1], "--keep-fracs", "1,0.75,0.5", "--top-k", "2", "--out", os.path.join(d, "plan.tsv"),
                    "--keep-out", os.path.join(d, "keep.json"), "--report", os.path.join(d, "r.json")], capture_output=True, text=True)
if r.returncode: sys.exit(r.stderr)
rep = json.load(open(os.path.join(d, "r.json"))); keep = json.load(open(os.path.join(d, "keep.json")))
tried = {t["keep"]: t for t in rep["tried"]}
best = tried[rep["best_keep"]]
print(int(rep["best_keep"] == 6),                                   # cuts exactly the two dead experts a layer
      int(all(not set(dead[i]) & set(keep["layers"][i]) for i in range(L))),
      int(len({len(x) for x in keep["layers"]}) == 1),               # same count every layer (one expert count in the file)
      int(best["bytes"] <= rep["budget"]),
      int(best["total_drift"] < tried[8]["total_drift"]),            # the freed bytes bought more bits than the cut cost
      int(tried[4]["total_drift"] > best["total_drift"]))            # cutting live experts costs more than it saves
`, tmp, dir);
  const v = r.stdout.trim().split(/\s+/).map(Number);
  check('the joint plan cuts the experts that cost least to cut, keeps the same count per layer, stays in budget and beats no cut', r.status === 0 && v.join('') === '111111', (r.stderr || '').slice(-400) + r.stdout);
} else console.log('SKIP the plan check (no numpy here; the pods have it)');

const m = py(`
import json, sys
sys.path.insert(0, sys.argv[1]); import wick_mask as W
tools = [{"type": "function", "function": {"name": "read_file", "parameters": {"type": "object", "required": ["path"],
          "properties": {"path": {"type": "string"}, "mode": {"type": "string", "enum": ["text", "lines"]}}}}},
         {"type": "function", "function": {"name": "read_mail", "parameters": {"type": "object", "properties": {}}}}]
prompt = "<|im_start|>system\\nYou are Bob.<|im_end|>\\n<|im_start|>assistant\\n"
reply = 'Let me look.<tool_call>\\n{"name": "read_file", "arguments": {"path": "notes.txt", "mode": "lines"}}\\n</tool_call>'
text = prompt + reply
call = {"function": {"name": "read_file", "arguments": json.dumps({"path": "notes.txt", "mode": "lines"})}}
spans, found, missed = W.weights(text, len(prompt), len(text), [call], tools)
w = lambda s: [x[2] for x in spans if x[0] <= text.index(s) < x[1]][0]
at = lambda s, k=0: [x[2] for x in spans if x[0] <= text.index(s) + k < x[1]][0]
print(int(w("You are Bob") == 0), int(w("Let me look") == 1), int(at("read_file", 5) == 1),   # "read_f" decides it against read_mail
      int(at("read_file", 7) == 0), int(at('"path"', 1) == 0), int(w("notes.txt") == 1),      # rest of the name, required key: forced
      int(at('"mode"', 1) == 1), int(at('"lines"', 1) == 1), int(at('"lines"', 2) == 0), int(found == 1 and missed == 0))
bad = W.weights(text, len(prompt), len(text), [{"function": {"name": "no_such_tool", "arguments": "{}"}}], tools)
print(int(bad[1] == 0 and bad[2] == 1 and all(x[2] == 1 for x in bad[0] if x[0] >= len(prompt))))
print(int(W.token_weights([(0, 3), (len(prompt), len(prompt) + 3)], spans) == [0.0, 1.0]))
`, dir);
const mv = m.stdout.trim().split(/\s+/).map(Number);
check('the score skips Bob\'s prompt and what the grammar forces, and keeps the brain\'s real choices', m.status === 0 && mv.slice(0, 10).join('') === '1111111111', (m.stderr || '').slice(-400) + m.stdout);
check('a call the mask can\'t find keeps weight 1 (a miss only loses the saving)', m.status === 0 && mv[10] === 1);
check('a token takes the weight of its last character', m.status === 0 && mv[11] === 1);

const p = spawnSync('python3', ['-I', path.join(dir, 'wick_predict.py')], { encoding: 'utf8' });
check('the predictor finds the 27B cliff and says drift can\'t pick files yet', p.status === 0 && /qwen3\.6-27b: 5 file\(s\) with jobs; cliff: 13\.82 GB -> 12\.2 GB loses 6 jobs/.test(p.stdout) && /within noise/.test(p.stdout) && /needs about 12/.test(p.stdout), p.stderr + p.stdout);

// 30 Nov (the owner: "go wicktrim test ... check if it logically makes sense"): the small test's kit and its verdict
{
  const kit = read('model-lab/forge/pod/trellis/wick-small.sh');
  check('the small test sizes every file to the stock file\'s coded bytes and checks it, at two sizes, on held-out jobs over rounds',
    kit.includes('--budget-bytes "$b"') && kit.includes('is not the same size as its stock file') && /SIZES=\$\{SIZES:-"2 1\.6"\}/.test(kit) && kit.includes('jobs-r$r') && kit.includes('PRELAUNCH=1 bash "$0" || exit 1'));
  const pre = (env) => spawnSync('bash', [path.join(dir, 'wick-small.sh')], { encoding: 'utf8', env: { PATH: process.env.PATH, PRELAUNCH: '1', BOB_SHA: 'a'.repeat(40), ...env } });
  const ok = pre({}), refused = pre({ ROUNDS: '1', CAP_USD: '30' }), canary = pre({ CANARY: '1' });
  check('PRELAUNCH passes the kit as written and refuses one round or a cap over the intent', ok.status === 0 && /PRELAUNCH OK/.test(ok.stdout) && refused.status === 1 && /1 rounds/.test(refused.stdout) && /cap \$30/.test(refused.stdout) && canary.status === 0, ok.stdout + refused.stdout + canary.stdout);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wickr-'));
  const put = (r, name, set, n) => { const d = path.join(tmp, `jobs-r${r}`, name); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, `${set}.done`), '');
    fs.writeFileSync(path.join(d, `${set}-score.log`), `| Run | Jobs | Pass |\n|---|---|---|\n| x | 12 | ${n} |\n`); };
  // size 2: WickTrim clearly ahead of both; size 1.6: everything at the floor
  for (const r of [1, 2, 3]) {
    for (const [nm, a, b] of [['STOCK-IQ2_XXS', 4, 3], ['NARIQ-2', 5, 4], ['WICK-2', 9, 8], ['HEAL-WICK-2', 10, 9], ['STOCK-IQ1_M', 0, 1], ['NARIQ-1.6', 1, 0], ['WICK-1.6', 1, 1], ['HEAL-WICK-1.6', 0, 2]]) { put(r, nm, 'repo', a); put(r, nm, 'web', b); }
  }
  const v = spawnSync('python3', ['-I', path.join(dir, 'wick_rounds.py'), '--out', tmp, '--rounds', '3'], { encoding: 'utf8' });
  check('the verdict: a win needs more than 5 jobs a round over both rivals; a size where every file is near zero says squeezing alone can\'t reach it',
    v.status === 0 && /\*\*Size 2: win\.\*\*/.test(v.stdout) && /HEAL-WICK-2 beats STOCK-IQ2_XXS by \+12\.0/.test(v.stdout) && /\*\*Size 1\.6: floor\.\*\*/.test(v.stdout), v.stderr + v.stdout);
  put(1, 'NARIQ-2', 'repo', 16); put(2, 'NARIQ-2', 'repo', 16); put(3, 'NARIQ-2', 'repo', 16);
  const v2 = spawnSync('python3', ['-I', path.join(dir, 'wick_rounds.py'), '--out', tmp, '--rounds', '3', '--sizes', '2'], { encoding: 'utf8' });
  check('a small lead or a family that falls is not a win', v2.status === 0 && /\*\*Size 2: no clear difference\.\*\*/.test(v2.stdout) && /lower in repo/.test(v2.stdout), v2.stdout);
}

// 1 Dec (canary: "No user query found in messages."): calibration chats render through the real Qwen3.5 template
{
  const has = spawnSync('python3', ['-c', 'import jinja2'], { encoding: 'utf8' });
  if (has.status !== 0) console.log('skip: the real-template check needs jinja2');
  else {
    const t = spawnSync('python3', [fileURLToPath(new URL('./wick-template-check.py', import.meta.url)), dir, path.join(app, 'src/templates/qwen3.5.jinja')], { encoding: 'utf8' });
    check('calibration chats render through the real Qwen3.5 template, which refuses a chat with only a system turn', t.status === 0 && /system-only refused/.test(t.stdout) && /OK/.test(t.stdout), t.stderr + t.stdout);
  }
}

// 1 Dec (canary 2: "no Hessian for blk.0.ssm_out.weight"; "no heal rows"): Qwen3.5's ssm_out columns are reordered by the
// converter, so the Hessian, the match and the heal all follow that order; a short heal text still heals in smaller chunks
{
  const h = read('model-lab/forge/pod/trellis/hess_hf.py'), heal = read('model-lab/forge/pod/trellis/heal_trl.py'), kit = read('model-lab/forge/pod/trellis/wick-small.sh');
  check('ssm_out: matched with the converter\'s V-head order, its H_in reordered the same way, the heal feeds it reordered inputs, old Hessians made again',
    h.includes('def v_head_order') && h.includes('w[:, idx.numpy()]') && h.includes('out["H_in"][idx][:, idx]') && heal.includes('x.index_select(-1, col)') && heal.includes('H.COL_PERM[by_g[g]]') && kit.includes('.hv'));
  const order = spawnSync('python3', ['-c', `
import numpy as np
K, V, D, o = 4, 2, 3, 5; n = K * V * D; W = np.random.randn(o, n)
Wg = W.reshape(o, K, V, D).transpose(0, 2, 1, 3).reshape(o, n)  # the converter's _reorder_v_heads on dim -1
idx = np.arange(n).reshape(K, V, D).transpose(1, 0, 2).reshape(n)  # v_head_order
x = np.random.randn(7, n); H = x.T @ x
assert np.allclose(Wg, W[:, idx]) and np.allclose(x[:, idx].T @ x[:, idx], H[idx][:, idx]) and np.allclose(x @ W.T, x[:, idx] @ Wg.T)
print("ok")`], { encoding: 'utf8' });
  check('the reorder is the converter\'s: same weights, same outputs, Hessian reordered alike', order.status === 0 && /ok/.test(order.stdout), order.stderr);
  check('a short heal text halves the heal\'s chunks (down to 512) and a too-short check text falls back to the heal text',
    kit.includes('HCTX=$((HCTX / 2))') && kit.includes('--ctx "$HCTX"') && heal.includes('held back from --text instead'));
}

// 1 Dec (canary 3: "Missing importance matrix for tensor blk.32.attn_k.weight", the next-word layer): every layer means
// the brain's own layers, and before the stock files every tensor the imatrix misses is listed: a coded one stops the run
{
  const kit = read('model-lab/forge/pod/trellis/wick-small.sh');
  check('the MTP layer is never coded, and the imatrix is checked before the stock files (uncovered tensors outside the coded set stay q8_0)',
    kit.includes("LAYERS=$(seq -s '|' 0 $((NL - 1)))") && kit.includes('imatrix_gaps.py" --model "$REF" --imatrix "$IM"') && kit.includes('fail "a coded tensor has no importance data"') &&
    kit.indexOf('imatrix_gaps.py') < kit.indexOf('--imatrix "$IM" "${GAPS[@]}"'));
}

// 1 Dec (canary 4: NARIQ-1.6 1.7% under budget stopped the run; rows were Q8 outside the coded set while stock was IQ2)
{
  const kit = read('model-lab/forge/pod/trellis/wick-small.sh');
  check('each row is written into its own size\'s stock file; over budget or a different rest stops the run, a little under is reported',
    kit.includes('trl_write.py" --base "$BASEF"') && kit.includes("over*|far*|rest*) fail") && kit.includes('stat -c %s "$F"') && !/sys\.exit\(abs\(int\(sys\.argv\[1\]\) \/ int\(sys\.argv\[2\]\) - 1\) > 0\.01\)/.test(kit));
}

// 1 Dec (canary 4b: a kept pod with 37 GB free, the rest its own files): the disk check counts this test's own files
check('the disk check counts what this test already has on disk as well as what is free', read('model-lab/forge/pod/trellis/wick-small.sh').includes('[ $((FREE + HAVE)) -ge "$NEED" ]'));

// 2 Dec (the owner: no more canaries): the full test checks its cost after each job round and stops before the cap
{
  const kit = read('model-lab/forge/pod/trellis/wick-small.sh');
  check('after each job round the cost is checked against the cap; rounds stop early and the verdict uses the rounds done',
    kit.includes('cost check after round') && kit.includes('STOPPED EARLY') && kit.includes('--rounds "$DONE_R"') && /cap_usd=25/.test(read('model-lab/forge/pod/trellis/wick-intent.txt')));
}

// 2 Dec (the owner: "Wicktrim the heretic"): the brain is Qwen3.5 4B Heretic, its repo checked before the build
{
  const kit = read('model-lab/forge/pod/trellis/wick-small.sh');
  check('the small test squeezes the Heretic brain, and checks its repo before the long build',
    kit.includes('HF_MODEL=${HF_MODEL:-tvall43/Qwen3.5-4B-heretic}') && /model=tvall43\/Qwen3\.5-4B-heretic/.test(read('model-lab/forge/pod/trellis/wick-intent.txt')) && kit.indexOf('model_info(sys.argv[1], files_metadata=False)') < kit.indexOf('Lamplight build'));
}

// 2 Dec (full run: out of card memory at the Hessians of all 32 layers at once): layers go in groups, one layer alone on OOM
{
  const kit = read('model-lab/forge/pod/trellis/wick-small.sh');
  check('Hessians are read in groups of layers (one layer at a time if a group runs out of card memory), each group marked done',
    kit.includes('HESS_GROUP=${HESS_GROUP:-4}') && kit.includes('--only "^blk\\.($1)\\.($HC_)\\.weight\\$"') && kit.includes('one layer at a time') && kit.includes('.done-') && !/\bGROUPS=/.test(kit.replace(/HGROUPS=/g, '')));
}

// 3 Dec (the owner: "So there could have been bad tool calls it learned on?"): the heal reads only lessons the scorers
// passed plus neutral text, never the frame brain's own chats; failed and held-out lessons are left out
{
  const kit = read('model-lab/forge/pod/trellis/wick-small.sh');
  const r = py(`
import sys; sys.path.insert(0, sys.argv[1]); from heal_lessons import bad
m = [{"role": "user", "content": "q"}, {"role": "assistant", "content": "a"}]
print([bad({"job": "mail-3", "messages": m}), bad({"job": "mail-h-3", "messages": m}), bad({"job": "x", "passed": False, "messages": m}),
       bad({"job": "x", "verdict": "fail", "messages": m}), bad({"job": "x", "held": True, "messages": m}), bad({"job": "x", "messages": m[:1]})])`, dir);
  check('the heal reads only checked lessons (failed, held-out and unanswered ones left out) plus neutral text, never the brain\'s own chats',
    r.stdout.trim() === "[None, 'held-out', 'failed', 'failed', 'held-out', 'no answer']" && kit.includes('heal_lessons.py') && !kit.includes('calib-heal.txt') && kit.includes('HEAL_NEUTRAL_SHARE'), r.stdout + r.stderr);
}

// 3 Dec (the owner's format rule: sensitive parts I-quant at higher bits, the rest K-quant for speed, the least used
// down to 1-bit): ik_plan.py splits tensors into tiers by drift inside one byte budget, on made-up ladders
{
  const r = py(`
import sys; sys.path.insert(0, sys.argv[1]); import ik_plan as k
L = {f"blk.{i}.ffn_up.weight": {"n": 256 * 1024, "d": {1: 8.0 * (i + 1), 2: 2.0 * (i + 1), 3: 0.5 * (i + 1), 4: 0.12 * (i + 1)}} for i in range(10)}
budget = sum(k.nbytes(t["n"], "iq2_xxs") for t in L.values())
d, by, ty, sh = k.plan(L, budget, "iq3_xxs", "q2_k", "iq2_xxs", "iq1_m", min_top=0.1)
print(by <= budget, ty["blk.9.ffn_up.weight"], sum(v == "iq3_xxs" for v in ty.values()) >= 1)`, dir);
  check('the I-vs-K plan fits its byte budget and gives the most sensitive tensor the high-bit I-quant', r.stdout.trim() === 'True iq3_xxs True', r.stdout + r.stderr);
}

// 3 Dec: split_plan.py picks busy and rare experts from routing counts and gives each part its type inside one budget
// (the busy part a K-quant or, when sensitive, a higher I-quant; the rare part a 1-2 bit I-quant), on made-up counts
{
  const r = py(`
import sys; sys.path.insert(0, sys.argv[1]); import split_plan as s
counts = {0: [100, 80, 5, 5, 4, 3, 2, 1], 1: [10] * 8}
shapes = {f"blk.{i}.ffn_{p}_exps": 256 * 64 for i in (0, 1) for p in ("gate", "up", "down")}
b, got = s.busy_for(counts[0], 0.8)
print(b == [0, 1], round(got, 2), s.busy_for(counts[1], 0.95)[0] == list(range(7)))
budget = sum(s.ik_plan.nbytes(w * 11, "iq2_xxs") for w in shapes.values())
d, by, busy, ty, sh = s.plan_split(counts, shapes, {}, budget)
print(by <= budget, all(n + "_rare" in ty for n in shapes), set(busy) == {0, 1}, len(busy[0]) < len(busy[1]))
L = {n: {"n": 1, "d": {1: 8.0, 2: 2.0 * (10 if n == "blk.0.ffn_down_exps" else 1), 3: 0.5, 4: 0.1}} for n in shapes}
d, by, busy, ty, sh = s.plan_split(counts, shapes, L, budget * 2)
print(ty["blk.0.ffn_down_exps"], s.plan_split(counts, shapes, {}, 10) is None)`, dir);
  check('split_plan: busy = the fewest experts that take the cover, the plan fits its budget, both parts get types, the most sensitive busy tensor the high I-quant, no plan below the floor',
    r.stdout.trim() === 'True 0.9 True\nTrue True True True\niq3_xxs True', r.stdout + r.stderr);
}

// 4 Dec: the stock-only run's graph rows stopped on a SyntaxError (two print() calls on one line in a heredoc); every
// Python block the kit runs from a heredoc must at least parse
{
  const kit = read('model-lab/forge/pod/trellis/wick-small.sh');
  const blocks = [...kit.matchAll(/<<'PY'[^\n]*\n([\s\S]*?)\nPY\n/g)].map((m) => m[1]);
  const p = spawnSync('python3', ['-I', '-c', 'import ast, json, sys\nbad = []\nfor i, b in enumerate(json.loads(sys.stdin.read())):\n    try: ast.parse(b)\n    except SyntaxError as e: bad.append(f"{i}: {e}")\nprint(len(bad), bad)'], { encoding: 'utf8', input: JSON.stringify(blocks) });
  check('every Python heredoc in the WickTrim kit parses (graph rows, ...)', blocks.length >= 5 && p.stdout.trim().startsWith('0 '), `${blocks.length} blocks: ${p.stdout}${p.stderr}`);
}

{
  // 4 Dec: the BF16 odds (base.kld, 16 GB) never land in the results folder the live pack carries
  const kit = read('model-lab/forge/pod/trellis/wick-small.sh');
  const calls = kit.split('\n').filter((l) => l.includes('kld_check.sh') && !l.trim().startsWith('#'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kldbase-')), lp = path.join(tmp, 'lp');
  fs.writeFileSync(lp, '#!/bin/bash\nwhile [ $# -gt 0 ]; do [ "$1" = --kl-divergence-base ] && { echo odds > "$2"; echo "Mean    KLD:   0.1 ± 0.01"; }; shift; done\n', { mode: 0o755 });
  const r = spawnSync('bash', [path.join(app, 'model-lab/forge/pod/kld_check.sh'), 'ref', 'txt', path.join(tmp, 'out'), lp, 'A=a.gguf'],
    { encoding: 'utf8', env: { PATH: process.env.PATH, KLD_BASE: path.join(tmp, 'cache/base.kld') } });
  check('the kit keeps the BF16 odds (base.kld) out of the packed results: KLD_BASE on every kld_check call, and kld_check writes there',
    calls.length >= 2 && calls.every((l) => l.includes('KLD_BASE=$W/kld-cache/')) && fs.existsSync(path.join(tmp, 'cache/base.kld')) &&
    !fs.readdirSync(path.join(tmp, 'out')).some((f) => f.startsWith('base.kld')) && /A\t0\.1/.test(fs.readFileSync(path.join(tmp, 'out/kld.tsv'), 'utf8')),
    `${calls.length} calls; ${r.stdout}${r.stderr}`);
  fs.rmSync(tmp, { recursive: true, force: true });
}

// 4 Dec (the owner: WickTrim quants of the uncensored Qwen 4 35B "without any reaping", posted with how to run them):
// the MoE kit keeps every expert, never downloads the pickle, deletes each group's Hessians once coded, uploads every
// file privately first and only files that beat their stock file publicly, and the card says stock llama.cpp can't load them
{
  const k = read('model-lab/forge/pod/trellis/wick-moe.sh'), card = read('model-lab/forge/pod/trellis/cards/qwen4-35b-a3b-uncensored.md');
  check('the Qwen 4 35B kit: no REAP, no pickle, Hessians streamed, work repo first, release only on a gate win, plain-GGUF how-to card',
    k.includes('--keep-fracs 1') && !/--keep-fracs [^1]/.test(k) && k.includes('never edit.pt') && k.includes('rm -rf "$HG"; touch "$mk"')
    && k.includes('api.create_repo(priv, private=os.environ.get("WORK_VISIBILITY", "public") != "public"') && k.includes('PUBLISH_VERDICTS') && /llama\.cpp and the apps\s+built on it \(LM Studio/.test(card)
    && k.includes('export BOB_TRC_TOK=$TRC_TOK') && k.includes('TRC_TOK=${TRC_TOK:-1}'));
  const r = spawnSync('bash', ['-n', path.join(dir, 'wick-moe.sh')], { encoding: 'utf8' });
  check('the Qwen 4 35B kit parses', r.status === 0, r.stderr);
  // 4 Dec (the full run stopped at the download: a comment swallowed snapshot_download's closing bracket): every Python
  // block inside the kit compiles
  const c = py(`
import re, sys
s = open(sys.argv[1]).read(); bad = []
for m in re.finditer(r"<<'PY'[^\\n]*\\n(.*?)\\nPY\\n", s, re.S):
    try: compile(m.group(1), "h", "exec")
    except SyntaxError as e: bad.append(str(e))
print(len(re.findall(r"<<'PY'", s)), bad)`, path.join(dir, 'wick-moe.sh'));
  check('every Python block in the Qwen 4 35B kit compiles', /^\d+ \[\]$/.test(c.stdout.trim()) && !c.stdout.startsWith('0 '), c.stdout + c.stderr);
}

// 6 Dec (the owner: "work the testing in while also building the actual wicktrim/wickbook method"): each new part of
// the method is also a test arm. These check the parts on made-up numbers; nothing on the real computer is read.
{
  // arm R: reply-mode spans count every word the brain wrote; grammar mode leaves out what the grammar forces
  const r = py(`
import json, sys; sys.path.insert(0, sys.argv[1]); import calib_text as c
pre = "SYSTEM tools USER find it ASSISTANT "
reply = 'ok <tool_call>{"name": "find_files", "arguments": {"query": "cats"}}</tool_call>'
t = pre + reply
tools = [{"type": "function", "function": {"name": "find_files", "parameters": {"type": "object", "properties": {"query": {"type": "string"}}, "required": ["query"]}}},
         {"type": "function", "function": {"name": "fetch", "parameters": {"type": "object", "properties": {}}}}]
chat = {"tools": tools, "reply": {"tool_calls": [{"function": {"name": "find_files", "arguments": json.dumps({"query": "cats"})}}]}}
g, gf, gm = c.chat_spans(t, len(pre), chat, "grammar")
rr, rf, rm = c.chat_spans(t, len(pre), chat, "reply")
cnt = lambda sp: sum((e - s) * w for s, e, w in sp)
try: c.chat_spans(t, len(pre), chat, "nope"); bad = False
except ValueError: bad = True
print(cnt(rr) == len(reply), cnt(g) < cnt(rr), gf == 1 and rf == 0, all(w == 0 for s, e, w in rr if e <= len(pre)), bad)`, dir);
  check('arm R: reply spans weigh every word the brain wrote, grammar spans leave out the forced part, the prompt counts 0 in both',
    r.stdout.trim() === 'True True True True True', r.stdout + r.stderr);
}
{
  // arm M: the larger of two drifts after scaling each to the same total; arm W's --match keeps a plan to its own set
  const r = py(`
import sys; sys.path.insert(0, sys.argv[1]); import wick_plan as w
mk = lambda errs, k: {n: {"bits": k, "err": e, "bytes": 1000 * k, "E": 0, "dir": "x"} for n, e in errs.items()}
masked = [mk({"a": 4.0 / k, "b": 1.0 / k}, k) for k in (1, 2, 3)]
plain = [mk({"a": 10.0 / k, "b": 30.0 / k}, k) for k in (1, 2, 3)]   # plain fears b, the mask fears a
m = w.combine(masked, plain, "max")
k = (4.0 / 2 + 1.0 / 2) / (10.0 / 2 + 30.0 / 2)                      # plain scaled to the masked total at the 2-bit run
print(m[1]["a"]["err"] == max(2.0, 5.0 * k), abs(m[1]["b"]["err"] - max(0.5, 15.0 * k)) < 1e-12,
      w.combine(masked, plain, "first") is masked, m[0]["a"]["bytes"] == 1000)
try: w.combine(masked, plain[:2], "max"); print(False)
except SystemExit: print(True)`, dir);
  check('arm M: combine max scales both drifts to one total and keeps the larger, the bytes stay the codes\' own, a short second ladder stops',
    r.stdout.trim() === 'True True True True\nTrue', r.stdout + r.stderr);
}
{
  // plan stability: two halves that agree give 0 regret ("signal"); two halves of noise give large regret ("noise")
  const r = py(`
import random, sys; sys.path.insert(0, sys.argv[1]); import plan_stability as p
random.seed(1); T = [f"blk.{l}.{k}.weight" for l in range(6) for k in ("ffn_up", "ffn_down", "attn_q")]
base = {t: random.uniform(0.5, 2) for t in T}
def half(noise): return [{t: {"bits": k, "err": base[t] * random.uniform(1 - noise, 1 + noise) / 4 ** k, "bytes": 1000 * k, "E": 0, "dir": "x"} for t in T} for k in (1, 2, 3, 4)]
q = p.stability(half(0.0), half(0.0), 2000 * len(T)); n = p.stability(half(0.9), half(0.9), 2000 * len(T))
print(q["differ"] == 0, q["regret"] == 0, p.verdict(q), n["differ"] > 0, n["regret"] > 0.05, p.verdict(n) != "signal")`, dir);
  check('plan stability: agreeing halves are "signal" with no regret, noisy halves disagree and cost regret',
    r.stdout.trim() === 'True True signal True True True', r.stdout + r.stderr);
}
{
  // the free checks: bytes inside and outside the coded set from a llama-quantize log (attn_qkv_gate is outside the old set)
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wickfree-')), log = path.join(tmp, 'q.log');
  fs.writeFileSync(log, [
    '[   2/ 9] token_embd.weight                    - [  2560, 248320,      1,      1], type =   bf16, ',
    '====== llama_model_quantize_impl: did not find weights for token_embd.weight',
    'converting to q4_K .. load_imatrix: x',
    'size =  1212.50 MiB ->   341.02 MiB',
    '[   4/ 9] blk.0.attn_qkv_gate.weight           - [  2560,  12288,      1,      1], type =   bf16, converting to q4_K .. size =    60.00 MiB ->    16.88 MiB',
    '[   5/ 9] blk.0.ffn_down.weight                - [  9216,   2560,      1,      1], type =   bf16, converting to q2_K .. size =    45.00 MiB ->     7.38 MiB',
    '[   3/ 9] blk.0.attn_norm.weight               - [  2560,      1,      1,      1], type =    f32, size =    0.010 MiB', ''].join('\n'));
  const r = spawnSync('python3', ['-I', path.join(dir, 'wick_free.py'), 'bytes', '--quant-log', log, '--json', path.join(tmp, 'b.json')], { encoding: 'utf8' });
  const j = r.status === 0 ? JSON.parse(fs.readFileSync(path.join(tmp, 'b.json'), 'utf8')) : {};
  check('free byte audit: the token table and attn_qkv_gate sit outside the old coded set, ffn_down inside',
    r.status === 0 && Math.abs(j.coded_mib - 7.38) < 1e-6 && Math.abs(j.outside['token_embd.weight'][1] - 341.02) < 1e-6 && Math.abs(j.outside['attn_qkv_gate.weight'][1] - 16.88) < 1e-6,
    r.stdout + r.stderr);
  fs.rmSync(tmp, { recursive: true, force: true });
}
{
  // the arms kit: R, M, W, STAB rows, attn_qkv_gate in arm W's set, the download stops itself on a crawl, safety.sh
  const k = read('model-lab/forge/pod/trellis/wick-small.sh');
  check('the arms kit: four arms, qkv_gate in arm W, download crawl stop, rental safety, coded-count check, several Hessian sets on one ladder',
    k.includes('ARMS=${ARMS:-}') && /CODED_W=.*qkv_gate/.test(k) && k.includes('dl_guard') && k.includes('kc_safety_start "$OUT"') &&
    k.includes('EXPECT_CODED') && k.includes('--hess2 "$H2" --out2 "$O2" --hess2-partial') && k.includes('plan_stability.py') &&
    k.includes('--combine max') && k.includes('calib.spans-reply.json') && /arms_cap_usd=\d+/.test(read('model-lab/forge/pod/trellis/wick-intent.txt')));
  const b = spawnSync('bash', ['-n', path.join(dir, 'wick-small.sh')], { encoding: 'utf8' });
  check('the arms kit parses', b.status === 0, b.stderr);
  const pre = spawnSync('bash', [path.join(dir, 'wick-small.sh')], { encoding: 'utf8', env: { PATH: process.env.PATH, PRELAUNCH: '1', ARMS: 'R M W STAB', SIZES: '2', ROUNDS: '0', CAP_USD: '14', BOB_SHA: 'a'.repeat(40) } });
  check('the arms kit refuses to launch without the shared rental safety and lists every arm row',
    /PRELAUNCH REFUSED/.test(pre.stdout) && /kit-common\/safety\.sh/.test(pre.stdout) && /WICKR-2 WICKM-2 WICKW-2/.test(pre.stdout), pre.stdout + pre.stderr);
}
{
  // WickBook kit review fixes: the frame copies WICK-2's types (read from the header, our own types included), the
  // per-chunk KLD comes back from llama-perplexity's running means, fixed arms fill the same bytes
  const q = read('model-lab/forge/pod/trellis/book/wickbook_quant.py'), ps = read('model-lab/forge/pod/trellis/book/run.ps1');
  check('WickBook kit: frame from WICK-2\'s types, true drift, seeds, count check, same bytes, controls measured again, two-sided gate',
    q.includes('def cmd_frame_types') && q.includes('def true_drift') && q.includes('"--seed"') && q.includes('the kit expects') &&
    q.includes('FIXED = {') && q.includes('def prep(') && ps.includes('frame-check') && ps.includes('control, this run') &&
    ps.includes('tools <= ') && ps.includes('"--keep-full"') && !ps.includes('--output-tensor-type'));
  const r = py(`
import os, struct, sys, tempfile; sys.path.insert(0, sys.argv[1]); import wickbook_quant as w
d = tempfile.mkdtemp(); p = os.path.join(d, "x.gguf")
def s(x): b = x.encode(); return struct.pack("<Q", len(b)) + b
kv = s("general.name") + struct.pack("<I", 8) + s("x") + s("a.list") + struct.pack("<IIQ", 9, 4, 2) + struct.pack("<ii", 1, 2)
ts = [("token_embd.weight", [2560, 248320], 12), ("blk.0.attn_qkv_gate.weight", [2560, 12288], 12), ("blk.0.ffn_up.weight", [2560, 9216], 45)]
body = b"".join(s(n) + struct.pack("<I", len(sh)) + b"".join(struct.pack("<Q", x) for x in sh) + struct.pack("<IQ", t, 0) for n, sh, t in ts)
open(p, "wb").write(b"GGUF" + struct.pack("<IQQ", 3, len(ts), 2) + kv + body)
got = w.gguf_tensors(p); print([(n, t) for n, _, t in got] == [(n, t) for n, _, t in ts])
log = os.path.join(d, "k.log")
open(log, "w", encoding="utf-8").write("chunk PPL ln KL\\n" + "\\n".join(f"{i:4d}  10.0 \\u00b1 1.0  0.3 \\u00b1 0.01  {m:.5f} \\u00b1 0.01  17 \\u00b1 1 %  75 \\u00b1 1 %" for i, m in ((1, 0.3), (2, 0.35), (3, 0.4))))
print([round(x, 5) for x in w.chunk_kld(log)])`, path.join(dir, 'book'));
  check('WickBook kit: the GGUF header reader sees our own types, per-chunk KLD comes back from the running means',
    r.stdout.trim() === 'True\n[0.3, 0.4, 0.5]', r.stdout + r.stderr);
}

{
  // Dec 21: every kit checks its download against the hashes Hugging Face lists for the pinned revision
  const moe = read('model-lab/forge/pod/trellis/wick-moe.sh'), nano = read('model-lab/forge/pod/trellis/wick-nano.sh');
  const call = 'hf_verify.py" "$HF_MODEL" "$HF_REV" "$W/hf"';
  check('both WickTrim scripts check the download against Hugging Face before converting it',
    [moe, nano].every(m => m.includes(call) && m.indexOf(call) < m.indexOf('convert_hf_to_gguf.py" "$W/hf"') && m.includes('fail "download checksum"')));
  const r = py(`
import hashlib, os, sys, tempfile; sys.path.insert(0, sys.argv[1]); import hf_verify as v
d = tempfile.mkdtemp()
a = b"weights" * 1000; c = b'{"x": 1}'
open(os.path.join(d, "model-00001.safetensors"), "wb").write(a); open(os.path.join(d, "config.json"), "wb").write(c)
blob = hashlib.sha1(b"blob %d\\0" % len(c) + c).hexdigest()
good = [{"rfilename": "model-00001.safetensors", "lfs": {"sha256": hashlib.sha256(a).hexdigest(), "size": len(a)}},
        {"rfilename": "config.json", "blob_id": blob, "size": len(c)}, {"rfilename": "edit.pt", "lfs": {"sha256": "0" * 64, "size": 5}}]
print(v.check(v.expected(good), d)[1], v.check(v.expected(good), d)[0] == [])
bad = [dict(good[0], lfs={"sha256": "f" * 64, "size": len(a)}), good[1], {"rfilename": "model-00002.safetensors", "lfs": {"sha256": "1" * 64, "size": 9}}]
print(sorted(x.split(":")[0] + ":" + x.split(":")[1].split()[0] for x in v.check(v.expected(bad), d)[0]))
open(os.path.join(d, "config.json"), "wb").write(b'{"x": 2}')
print(v.check(v.expected(good), d)[0])`, dir);
  check('hf_verify: matching files pass, a changed, missing or edited file fails, files not downloaded are skipped',
    (([l1, l2, l3]) => l1 === '2 True' && l2 === "['model-00001.safetensors:sha256', 'model-00002.safetensors:missing']" &&
      /^\['config\.json: blob [0-9a-f]{40}, Hugging Face lists [0-9a-f]{40}'\]$/.test(l3 || ''))(r.stdout.trim().split('\n')),
    r.stdout + r.stderr);
}

{
  // Dec 21: model cards. wick_card.py fills a card from cards/ with the run's numbers and names the files to publish
  // (pass and smaller); the release repo is made private until the owner makes it public
  const m = read('model-lab/forge/pod/trellis/wick-moe.sh');
  check('wick-moe.sh: release repo public once files and card are in (owner, Dec 21), card filled by wick_card.py, pass and smaller published',
    m.includes('RELEASE_VISIBILITY=${RELEASE_VISIBILITY:-public}') && m.includes('if vis == "public": api.update_repo_settings(pub, private=False)') &&
    m.includes('wick_card.py') && m.includes('PUBLISH_VERDICTS=${PUBLISH_VERDICTS:-"pass smaller"}') && !m.includes('Heretic-GGUF'));
  const r = py(`
import os, subprocess, sys, tempfile
tp = sys.argv[1]; d = tempfile.mkdtemp(); k = os.path.join(d, "keep"); os.mkdir(k)
for n, sz in (("WICK-3", 90), ("STOCK-IQ3_XXS", 100), ("WICK-4", 120), ("STOCK-IQ4_XS", 120)): open(os.path.join(k, n + ".gguf"), "wb").write(b"0" * sz)
open(os.path.join(d, "kld.tsv"), "w").write("# name\\tmean_kld\\tkld_pm\\tsame_top_pct\\tppl_ratio\\nWICK-3\\t0.09\\t0.01\\t88\\t1.02\\nSTOCK-IQ3_XXS\\t0.03\\t0.01\\t94\\t1.01\\nWICK-4\\t0.05\\t0\\t91\\t1\\nSTOCK-IQ4_XS\\t0.03\\t0\\t94\\t1\\n")
open(os.path.join(d, "gate.txt"), "w").write("WICK-3\\tsmaller\\t0.09\\t0.03\\tx\\nWICK-4\\tfail\\t0.05\\t0.03\\tx\\n")
for card, stem in (("qwen4-35b-a3b-uncensored.md", "Qwen4-35B-A3B-Uncensored"), ("nemotron-cascade-3.md", "Nemotron-Labs-Cascade-3-30B-A3B")):
    o = os.path.join(d, card)
    p = subprocess.run([sys.executable, os.path.join(tp, "wick_card.py"), "--template", os.path.join(tp, "cards", card), "--kld", os.path.join(d, "kld.tsv"),
        "--gate", os.path.join(d, "gate.txt"), "--keep", k, "--stem", stem, "--repo", "o/r", "--base", "o/b", "--base-rev", "abc", "--engine", "e" * 40, "--paper", "https://huggingface.co/papers/x", "--out", o], capture_output=True, text=True)
    t = open(o).read()
    print(p.stdout.split(), not __import__("re").search(r"\\{[A-Z_]+\\}|\\{INCLUDE", t), f"{stem}-WICK-3-IQ3_XXS.gguf" in t, "WICK-4" not in t.split("## The files")[1].split("KLD is")[0],
          "youtube.com/watch?v=-PIdIcnToFA" in t, "Tseng" in t and "ISTA-DASLab" in t and "Gerganov" in t, "refusal-dial" in t and t.count("huggingface.co/papers/x") == 2 and t.count("(https://github.com/MouseWurX/WickTrim)") == 2 and all(e in t for e in ("Strata-HotRod", "Basalt", "llama.cpp (ggml-org)", "ExLlamaV3")))`, dir);
  check('wick_card: both cards fill with no placeholder left, list only published files, link the video, the paper and the WickTrim repo, credit the research, explain live ablation',
    r.stdout.trim() === Array(2).fill("['WICK-3'] True True True True True True").join('\n'), r.stdout + r.stderr);
}

{
  // Dec 21 (runner, Qwen 4 canaries): tool-work KLD scored every word of the chats; it now counts only the brain's
  // own answers (assistant turns), and the cards drop the whole-chat column
  const m = read('model-lab/forge/pod/trellis/wick-moe.sh');
  check('wick-moe.sh measures KLD on answers (wick-kld-answers.sh) and gives the card answers.tsv, not the whole-chat text',
    m.includes('wick-kld-answers.sh') && m.includes('"--answers-kld", tools') && !m.includes('"$OUT/kld-tools"'));
  const r = py(`
import json, os, struct, subprocess, sys, tempfile
import numpy as np
tp = sys.argv[1]; sys.path.insert(0, tp); import wick_kld_answers as W
d = tempfile.mkdtemp()
pieces = ["<|im_start|>", "<|im_end|>", "assistant", "user", "\\u010a", "<think>", "</think>", "\\u010a\\u010a", "hi", "ok", "yes", "no"]
json.dump(pieces, open(os.path.join(d, "v.json"), "w")); I = {p: i for i, p in enumerate(pieces)}
seq = ["<|im_start|>", "user", "\\u010a", "hi", "hi", "<|im_end|>", "\\u010a", "<|im_start|>", "assistant", "\\u010a", "<think>", "\\u010a\\u010a", "</think>", "\\u010a\\u010a", "ok", "yes", "<|im_end|>", "\\u010a"]
toks = [I[p] for p in seq] * 2
m, turns = W.answer_mask(toks, pieces)
nctx, nvoc = 18, len(pieces); nv = 2 * ((nvoc + 1) // 2) + 4; per = nctx - 1 - nctx // 2
rng = np.random.default_rng(0); base_lg = []
def write(path, noise):
    with open(path, "wb") as f:
        f.write(b"_logits_"); f.write(struct.pack("<Iii", nctx, nvoc, 2)); f.write(np.array(toks, dtype=np.int32).tobytes())
        for i in range(2 * per):
            lg = rng.normal(size=nvoc) if noise is None else base_lg[i] + noise * rng.normal(size=nvoc)
            if noise is None: base_lg.append(lg)
            mx = lg.max(); mn = max(lg.min(), mx - 16); lse = np.log(np.exp(lg - mx).sum()); sc = (mx - mn) / 65535
            rec = np.zeros(nv, dtype=np.uint16); rec[:4] = np.frombuffer(np.array([sc, mn - mx - lse], dtype=np.float32).tobytes(), dtype=np.uint16)
            rec[4:4 + nvoc] = np.where(lg > mn, np.rint((lg - mn) / sc), 0); f.write(rec.tobytes())
for n, z in (("base", None), ("same", 0.0), ("noisy", 0.5)): write(os.path.join(d, n + ".kld"), z)
p = subprocess.run([sys.executable, os.path.join(tp, "wick_kld_answers.py"), "--vocab", os.path.join(d, "v.json"), "--base", os.path.join(d, "base.kld"),
    "--cand", "SAME=" + os.path.join(d, "same.kld"), "--cand", "NOISY=" + os.path.join(d, "noisy.kld"), "--out", os.path.join(d, "a.tsv"), "--all-out", os.path.join(d, "b.tsv")], capture_output=True, text=True)
a = [l.split("\\t") for l in open(os.path.join(d, "a.tsv")) if not l.startswith("#")]; b = [l.split("\\t") for l in open(os.path.join(d, "b.tsv")) if not l.startswith("#")]
print(turns == 2, m[:18].tolist() == [False] * 14 + [True] * 3 + [False], a[0][0] == "SAME" and float(a[0][1]) < 1e-6, a[1][5].strip() == "6" and b[1][5].strip() == "16" and float(a[1][1]) > 0, p.returncode == 0)
kt = os.path.join(d, "kld.tsv"); open(kt, "w").write("WICK-3\\t0.09\\t0\\t88\\t1\\nSTOCK-IQ3_XXS\\t0.1\\t0\\t88\\t1\\n"); open(os.path.join(d, "g.txt"), "w").write("WICK-3\\tpass\\n")
out = []
for extra in ([], ["--answers-kld", os.path.join(d, "a.tsv")]):
    o = os.path.join(d, "c.md"); subprocess.run([sys.executable, os.path.join(tp, "wick_card.py"), "--template", os.path.join(tp, "cards", "qwen4-35b-a3b-uncensored.md"), "--kld", kt,
        "--gate", os.path.join(d, "g.txt"), "--stem", "S", "--repo", "o/r", "--base", "o/b", "--base-rev", "a", "--engine", "e", "--out", o] + extra, check=True, capture_output=True)
    t = open(o).read(); out.append(("| KLD on its own answers" in t, "on its own answers\\" is measured" in t, "{ANSWERS_NOTE}" in t))
print(out == [(False, False, False), (True, True, False)])`, dir);
  check('wick_kld_answers: scores only assistant words (skips the forced empty think), matches zero on the same file, cards show it only when measured',
    r.stdout.trim() === 'True True True True True\nTrue', r.stdout + r.stderr);
}

{
  // Dec 21 (owner: no test files on HF; full runs straight to public): canaries upload nothing, the work repo is public,
  // and a failed upload never ends a run: it ends "WICK DONE, UPLOADS PENDING" with the files kept on the pod
  const m = read('model-lab/forge/pod/trellis/wick-moe.sh');
  check('wick-moe.sh: canary off-pod saves off, work repo public, upload failures do not end the run',
    m.includes('OFFPOD=${OFFPOD:-$([ "$CANARY" = 1 ] && echo 0 || echo 1)}') && m.includes('export WORK_VISIBILITY=${WORK_VISIBILITY:-public}') &&
    !/save_off[^\n]*\|\| fail/.test(m) && !m.includes('|| fail upload') && m.includes('WICK DONE, UPLOADS PENDING'));
  const start = m.indexOf('save_off() {'), end = m.indexOf('rows_for()');
  const r = spawnSync('bash', ['-c', `set -uo pipefail
T=$(mktemp -d); TP=$T; OUT=$T; S=$T/summary.txt; PRIVATE_REPO=x; WORK_VISIBILITY=public
printf 'import sys\\nsys.exit(1)\\n' > $T/wick_offpod.py
sleep() { :; }; say() { echo "$*" >> "$S"; }
${m.slice(start, end)}
OFFPOD=0; save_off push-file --file a && echo canary-skip
OFFPOD=1; save_off push-file --file a || miss "a.gguf"; echo "after ${'$'}{#PENDING[@]}"
grep -c "off-pod try" $T/offpod.log`], { encoding: 'utf8' });
  check('save_off: skipped on canaries, five tries then marked pending (run goes on)', r.stdout.trim() === 'canary-skip\nafter 1\n5', r.stdout + r.stderr);
}

{
  // Dec 21 (owner: "i thought we were doing wicktrim with gsq-rco now?", then "restart them with the proposed method"):
  // QUANT=plain prices every planned tensor at every stock type with the masked two-sided drift and picks the types at
  // an exact budget; llama-quantize writes the file
  const m = read('model-lab/forge/pod/trellis/wick-moe.sh');
  check('wick-moe.sh: plain types by default, type files from the same imatrix, drift per group, llama-quantize writes WICK files',
    m.includes('QUANT=${QUANT:-plain}') && m.includes('plain_drift.py') && m.includes('plain_plan.py') && m.includes('--tensor-type-file "$OUT/types-wick-$s.txt"') &&
    m.includes('--tensor-type "$MATCH=${t,,}"') && m.includes('M) TT=(--tensor-type "$MATCH=mxfp4")') && !m.includes('"$CODED=mxfp4"') && m.includes('cp "$W/plain/err-$G.tsv" "$OUT/plain/"') && m.includes('--plain'));
  const r = py(`
import json, os, subprocess, sys, tempfile
import numpy as np, torch
tp = sys.argv[1]; d = tempfile.mkdtemp(); os.makedirs(d + "/hess")
if len(sys.argv) > 2 and sys.argv[2]: sys.path.insert(0, sys.argv[2])
try:
    import gguf
    from gguf.quants import quantize
except ImportError as e:
    print("skip", e); sys.exit(0)
rng = np.random.default_rng(0)
W = {"blk.0.attn_q.weight": rng.normal(size=(64, 64)).astype(np.float32), "blk.0.ffn_down_exps.weight": rng.normal(size=(2, 32, 64)).astype(np.float32)}
def write(path, qt):
    w = gguf.GGUFWriter(path, "llama")
    for n, a in W.items(): w.add_tensor(n, a) if qt is None else w.add_tensor(n, quantize(a, qt), raw_dtype=qt)
    w.write_header_to_file(); w.write_kv_data_to_file(); w.write_tensors_to_file(); w.close()
write(d + "/ref.gguf", None); write(d + "/Q8_0.gguf", gguf.GGMLQuantizationType.Q8_0); write(d + "/Q4_0.gguf", gguf.GGMLQuantizationType.Q4_0)
A = rng.normal(size=(64, 64)); Hi = torch.tensor(A @ A.T / 64, dtype=torch.float32)
torch.save({"H_in": Hi, "H_out": torch.eye(64), "n": torch.tensor(100.)}, d + "/hess/blk.0.attn_q.weight.pt")
torch.save({"H_in": Hi.expand(2, 64, 64).clone(), "H_out": torch.eye(32).expand(2, 32, 32).clone(), "n": torch.tensor([300., 0.])}, d + "/hess/blk.0.ffn_down_exps.weight.pt")
json.dump({"chunks": 1, "ctx": 100}, open(d + "/hess/info.json", "w"))
env = dict(os.environ, PYTHONPATH=sys.argv[2] if len(sys.argv) > 2 else "")
p = subprocess.run([sys.executable, os.path.join(tp, "plain_drift.py"), "--ref", d + "/ref.gguf", "--hess", d + "/hess", "--type", d + "/Q8_0.gguf", "--type", d + "/Q4_0.gguf",
    "--match", r"^blk\\.0\\.", "--out", d + "/err.tsv", "--min-rows", "1"], capture_output=True, text=True, env=env)
rows = [l.split("\\t") for l in open(d + "/err.tsv")]
dr = {(r[0], r[1]): float(r[3]) for r in rows}
ok1 = p.returncode == 0 and len(rows) == 4 and all(dr[(n, "Q8_0")] < dr[(n, "Q4_0")] for n in W)
q = subprocess.run([sys.executable, os.path.join(tp, "plain_plan.py"), "--err", d + "/err.tsv", "--budget-bytes", "6700", "--out", d + "/types.txt"], capture_output=True, text=True)
t = open(d + "/types.txt").read().split()
ok2 = q.returncode == 0 and t == [r"^blk\\.0\\.attn_q\\.weight$=q4_0", r"^blk\\.0\\.ffn_down_exps\\.weight$=q8_0"]
z = subprocess.run([sys.executable, os.path.join(tp, "plain_plan.py"), "--err", d + "/err.tsv", "--budget-bytes", "4000", "--out", d + "/t2.txt"], capture_output=True, text=True)
print(ok1, ok2, z.returncode != 0)`, dir, process.env.GGUF_PY || '');
  check('plain_drift + plain_plan: finer types drift less, the plan spends the bytes where drift falls most, an impossible budget stops',
    r.stdout.trim() === 'True True True' || r.stdout.startsWith('skip'), r.stdout + r.stderr);
}

{
  // Dec 21 (Qwen 4 canary, runner's fix): split expert names match one at a time, layers go on the cards by real size,
  // and the Hessian pass stops instead of reading chunks under 1,024 tokens
  const m = read('model-lab/forge/pod/trellis/wick-moe.sh'), h = read('model-lab/forge/pod/trellis/hess_hf.py');
  check('wick-moe.sh sets a 1,024-token chunk floor and falls back to one layer at a time when it is hit',
    m.includes('--min-ctx "${HESS_MIN_CTX:-1024}"') && m.includes('grep -qE "OutOfMemoryError|under --min-ctx"') && h.includes('if a.ctx < a.min_ctx: raise SystemExit'));
  const r = py(`
import re, sys; sys.path.insert(0, sys.argv[1])
try:
    import hess_hf as H
except ImportError as e:
    print("skip", e); sys.exit(0)
C = r"(attn_(q|k|v|output)|ffn_(gate|up|down)_exps)"
ex = {"l0": {"gate_up_proj": [("blk.0.ffn_gate_exps.weight", 0, 512, None), ("blk.0.ffn_up_exps.weight", 512, 1024, None)], "down_proj": "blk.0.ffn_down_exps.weight"},
      "l1": {"gate_up_proj": [("blk.1.ffn_gate_exps.weight", 0, 512, None), ("blk.1.ffn_up_exps.weight", 512, 1024, None)], "down_proj": "blk.1.ffn_down_exps.weight"}}
r = H.only_experts(ex, rf"^blk\\.(0|3)\\.{C}\\.weight$")
print(list(r) == ["l0"] and len(r["l0"]["gate_up_proj"]) == 2 and r["l0"]["down_proj"] == "blk.0.ffn_down_exps.weight",
      H.only_experts(ex, r"^blk\\.1\\.ffn_up_exps\\.weight$") == {"l1": {"gate_up_proj": [("blk.1.ffn_up_exps.weight", 512, 1024, None)]}},
      H.even_layers([41, 3, 3, 3, 3, 3, 3, 3], 2) == [0, 1, 1, 1, 1, 1, 1, 1], H.even_layers([1, 1, 1, 1], 2) == [0, 0, 1, 1])`, dir);
  check('hess_hf: a split expert part keeps both halves under a ^...$ pattern, and a big first layer gets a card to itself',
    r.stdout.startsWith('skip') || r.stdout.trim() === 'True True True True', r.stdout + r.stderr);
  const n = py(`
import json, os, sys, tempfile, types; sys.path.insert(0, sys.argv[1])
try:
    import hess_hf as H
except ImportError as e:
    print("skip", e); sys.exit(0)
d = tempfile.mkdtemp(); plain = H.load_native(d, {}, "sdpa") is None
json.dump({"dim": 8}, open(os.path.join(d, "params.json"), "w")); other = H.load_native(d, {}, "sdpa") is None
json.dump({"hybrid_layer_pattern": "x", "gdp": {}, "moe": {}}, open(os.path.join(d, "params.json"), "w")); got = []
sys.modules["nemochonk"] = types.SimpleNamespace(is_native=lambda p: True, load=lambda p, dev, dtype, devices, attn: got.append((p == d, dtype, devices, attn)) or "brain")
print(plain, other, H.load_model(d, {"dtype": "bf16", "max_memory": {0: 1, 1: 1}}) == "brain", got == [(True, "bf16", 2, "sdpa")])`, dir);
  check("hess_hf: Mistral's NemoChonk folder loads through our own class, any other folder as before",
    n.stdout.startsWith('skip') || n.stdout.trim() === 'True True True True', n.stdout + n.stderr);
}

// Dec 21 (the Qwen 4 rounding run stopped on an H200 before a word was read): hess_hf.py --by-layer reads the whole text in one
// pass, a few chunks at a time inside each layer, and hess_rehearse.py tries it on random weights before the big downloads
{
  const r = py(`
import sys; sys.path.insert(0, sys.argv[1])
try:
    import torch, hess_hf as H
except ImportError as e:
    print("skip", e); sys.exit(0)
torch.manual_seed(0); nn = torch.nn
class L(nn.Module):
    def __init__(s): super().__init__(); s.p = nn.Linear(8, 8); s.experts = nn.Linear(8, 8)
    def forward(s, h, pos=None, mask=None): return h + torch.tanh(s.p(h) * pos[0]) + s.experts(h) * (1 if mask is None else mask)
class M(nn.Module):
    def __init__(s): super().__init__(); s.e = nn.Embedding(50, 8); s.layers = nn.ModuleList([L() for _ in range(3)])
    def forward(s, input_ids, use_cache=None):
        h = s.e(input_ids).clone(); pos = (torch.arange(len(input_ids)).float()[:, None, None] + 1, torch.ones(1)); mask = torch.rand(1, 4, 1, generator=torch.Generator().manual_seed(1))
        for l in s.layers: h = l(h, pos=pos, mask=mask)
        return h
m = M(); x = torch.randint(0, 50, (7, 4)); ins = {"a": [], "b": []}; k = ["a"]; seen = []
hk = [l.p.register_forward_hook(lambda mod, i, o, n=n: ins[k[0]].append((n, i[0].clone()))) for n, l in enumerate(m.layers)]
m(x); k[0] = "b"; ex = {f"layers.{i}.experts": {} for i in range(3)}; H.expert_modules_cache.update({n: m.get_submodule(n) for n in ex})
took = H.by_layer(m, x, 3, ex, lambda n: seen.append("start " + n[7]), lambda n: seen.append("save " + n[7]), {}, log=lambda *a, **q: None)
gap = max(float((torch.cat([v for n, v in ins["a"] if n == i]) - torch.cat([v for n, v in ins["b"] if n == i])).abs().max() / torch.cat([v for n, v in ins["a"] if n == i]).abs().max()) for i in range(3)); same = gap < 1e-5 or gap
print(same, len(ins["b"]) == 9, seen == ["start 0", "save 0", "start 1", "save 1", "start 2", "save 2"], len(took) == 3, torch.equal(m(x), m(x)))`, dir);
  check('hess_hf --by-layer: every layer sees the same inputs as the plain read, one expert block\'s sums at a time',
    r.stdout.startsWith('skip') || r.stdout.trim() === 'True True True True True', r.stdout + r.stderr);
  const h = read('model-lab/forge/pod/trellis/hess_rehearse.py');
  check('hess_rehearse.py runs the real pass and rounding, and stops on memory or time', h.includes('"--by-layer", str(a.rows)') && h.includes('iq_round.improve(') &&
    h.includes('will not fit this card') && h.includes('is over --max-hours'));
}

// Dec 22 (Glimmer's probe: the tables fell 100x front to back, the real cost rose 5x): plain_correct.py puts each layer's drifts on
// the scale of the layers measured for real, keeps what the tables say inside a layer, and predicts a file's KLD gain
{
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-correct-'));
  const rows = []; for (let L = 0; L < 5; L++) for (const [x, k] of [['attn_q', 1], ['ffn_up', 3]]) for (const [ty, b, d] of [['IQ2_XXS', 10, 8], ['IQ4_XS', 20, 2], ['Q8_0', 40, 0]]) rows.push(`blk.${L}.${x}.weight\t${ty}\t${b}\t${d * k * 10 ** -L}`);
  fs.writeFileSync(path.join(t, 'err-0.tsv'), rows.join('\n') + '\n');
  fs.writeFileSync(path.join(t, 'kld.tsv'), '# name\tmean_kld\tkld_pm\nFRAME\t0.001\t0.00001\nPROBE-0\t0.002\t0.00001\nPROBE-2\t0.005\t0.00001\nPROBE-4\t0.017\t0.00001\n');
  fs.writeFileSync(path.join(t, 'ty.tsv'), [0, 1, 2, 3, 4].map(L => `blk.${L}.attn_q.weight\tIQ2_XXS\nblk.${L}.ffn_up.weight\tIQ2_XXS`).join('\n'));
  const r = py(`
import subprocess, sys, os
t, d = sys.argv[1], sys.argv[2]
r = subprocess.run([sys.executable, os.path.join(d, "plain_correct.py"), "--err", t + "/err-0.tsv", "--kld", t + "/kld.tsv", "--out", t + "/o", "--check", f"x={t}/ty.tsv=0.03"], capture_output=True, text=True)
e = {}
for l in open(t + "/o/err-0.tsv"): n, ty, b, v = l.split(); e[(int(n.split(".")[1]), n.split(".")[2], ty)] = float(v)
tot = [e[(L, "attn_q", "IQ2_XXS")] + e[(L, "ffn_up", "IQ2_XXS")] for L in range(5)]
want = [.001, .002, .004, .008, .016]
print(all(abs(a / b - 1) < 1e-3 for a, b in zip(tot, want)), all(abs(e[(L, "ffn_up", "IQ4_XS")] / e[(L, "attn_q", "IQ2_XXS")] - .75) < 1e-3 for L in range(5)), "predicted 0.0310, measured 0.03" in r.stdout, r.stderr)`, t, dir);
  check('plain_correct.py: layers take their measured cost (in between: between the neighbours), the order inside a layer stays', r.stdout.trim() === 'True True True', r.stdout + r.stderr);
  fs.rmSync(t, { recursive: true, force: true });
}

// Dec 22 (Cascade for 16 GB cards: its experts exist at two types, and every probe, plan and plain mix is a choice between them)
{
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-mix-'));
  const r = py(`
import os, subprocess, sys
import numpy as np
t, d = sys.argv[1], sys.argv[2]
if os.environ.get("GGUF_PY"): sys.path.insert(0, os.environ["GGUF_PY"])
try: import gguf
except ImportError: print("no gguf"); sys.exit()
Q = gguf.GGMLQuantizationType; rng = np.random.default_rng(0)
def mk(p, ty, w, seed, lead=()):
    r = np.random.default_rng(seed); g = gguf.GGUFWriter(p, "llama"); g.add_string("note", "from " + os.path.basename(p))
    g.add_tensor("token_embd.weight", np.full((3, 5), seed, np.float32))
    for i in range(3): g.add_tensor(f"blk.{i}.ffn_up_exps.weight", r.integers(0, 255, (*lead, 2, 3, w), dtype=np.uint8), raw_dtype=ty)
    g.write_header_to_file(); g.write_kv_data_to_file(); g.write_tensors_to_file(); g.close()
mk(t + "/a.gguf", Q.MXFP4, 34, 1, (1,)); mk(t + "/b.gguf", Q.Q2_0, 18, 2)
run = lambda *x: subprocess.run([sys.executable, os.path.join(d, "gguf_mix.py"), *x], capture_output=True, text=True, env={**os.environ, "PYTHONPATH": os.environ.get("GGUF_PY", "")})
x = run(t + "/a.gguf", t + "/m.gguf", "--take", t + "/b.gguf=^blk[.]1[.]"); y = run(t + "/a.gguf", t + "/n.gguf", "--take", t + "/b.gguf=^nothing$")
R = lambda p: {q.name: q for q in gguf.GGUFReader(p).tensors}
a, b, m = R(t + "/a.gguf"), R(t + "/b.gguf"), R(t + "/m.gguf")
print(all(np.array_equal(np.ravel(m[n].data), np.ravel((b if n.startswith("blk.1.") else a)[n].data)) and m[n].tensor_type == (b if n.startswith("blk.1.") else a)[n].tensor_type for n in a),
      list(m) == list(a), bytes(gguf.GGUFReader(t + "/m.gguf").fields["note"].parts[-1]) == b"from a.gguf", y.returncode != 0 and not os.path.exists(t + "/n.gguf"), x.stderr[-300:])`, t, dir);
  if (r.stdout.trim() === 'no gguf') console.log('SKIP gguf_mix.py: no gguf package here');
  else check('gguf_mix.py (one file with a trailing size of 1, as a downloaded NemoChonk has): tensors come from the named file to the byte, the rest and the keys from the base; a pattern that matches nothing stops', r.stdout.trim() === 'True True True True', r.stdout + r.stderr);
  fs.rmSync(t, { recursive: true, force: true });
}

// Dec 21 (owner: HOPE + REAP later, "start counting now"): hess_hf.py keeps HOPE's calibration sums (arXiv 2609.18916,
// awslabs/HOPE calibrate.py) and wick_cut_cost.py saves them once a layer as cuts-<layers>.hope.npz in HOPE's names
{
  const r = py(`
import sys; sys.path.insert(0, sys.argv[1])
try:
    import torch, hess_hf as H
except ImportError as e:
    print("skip", e); sys.exit(0)
torch.manual_seed(0); T, k, E = 40, 3, 8
idx = torch.stack([torch.randperm(E)[:k] for _ in range(T)]); idx[5, 2] = E  # one empty slot (the padding id)
g = torch.rand(T, k); nr = torch.rand(T, k); nr[5, 2] = 0
z = lambda *s: torch.zeros(*s, dtype=torch.float64)
st = {"norm_prod_sums": z(E, E), "coselect_counts": z(E, E), "gate_sums": z(E), "norm_sums": z(E), "norm_square_sums": z(E), "gate_norm_sums": z(E), "gate_norm_square_sums": z(E), "total_tokens": 0}
H.hope_add(st, idx, g, nr, E)
ref = {"norm_prod_sums": z(E, E), "coselect_counts": z(E, E), "gate_sums": z(E), "gate_norm_square_sums": z(E)}
for t in range(T):  # HOPE's own loops (calibrate.py), padding left out
    for i in range(k):
        a = int(idx[t, i])
        if a == E: continue
        ref["gate_sums"][a] += g[t, i]; ref["gate_norm_square_sums"][a] += (g[t, i] * nr[t, i]) ** 2
        for j in range(k):
            b = int(idx[t, j])
            if b == E: continue
            ref["norm_prod_sums"][a, b] += g[t, i] * g[t, j] * nr[t, i] * nr[t, j]; ref["coselect_counts"][a, b] += 1
print(all(torch.allclose(st[q], ref[q], atol=1e-5) for q in ref), st["total_tokens"] == T)`, dir);
  check('hess_hf: HOPE\'s pairwise and per-expert sums match its own loops (for a later HOPE + REAP cut build)',
    r.stdout.startsWith('skip') || r.stdout.trim() === 'True True', r.stdout + r.stderr);
  const m = read('model-lab/forge/pod/trellis/wick-moe.sh'), c = read('model-lab/forge/pod/trellis/wick_cut_cost.py');
  check('wick-moe.sh saves the HOPE sums beside the cut costs', m.includes('cuts-$G.hope.npz') && c.includes('.hope.npz') && c.includes('layer_{lay}.{k}'));
}
// Dec 21 (Glimmer canary 1: its template ignored thinking off and thought at xhigh; every idea hit the token limit):
// one effort setting a brain (CALIB_EFFORT) for ideas, goal and UltraTerminal chats, and a one-word smoke test first
{
  const cm = read('model-lab/forge/pod/trellis/calib/calib-make.sh'), lp = read('model-lab/forge/pod/trellis/calib/lab-calib.patch'),
    m = read('model-lab/forge/pod/trellis/wick-moe.sh'), n = read('model-lab/forge/pod/trellis/wick-nano.sh');
  check('calibration: the brain\'s own effort for every chat (CALIB_EFFORT), a smoke test before any job, room for ideas that think',
    cm.includes('smoke test (effort') && cm.indexOf('smoke test (effort') < cm.indexOf('node calib-ideas.mjs') && cm.includes('export CALIB_EFFORT=') &&
    lp.includes('reasoning_effort: process.env.CALIB_EFFORT') && lp.includes('CALIB_IDEAS_MAX_TOKENS || 12000') &&
    m.includes('GOAL_EFFORT="${CALIB_EFFORT:-off}"') && n.includes('GOAL_EFFORT="${CALIB_EFFORT:-low}"') && n.includes('--effort "${CALIB_EFFORT:-low}"'));
}
// Dec 21, reworded Dec 22 (owner): "Trimming the wick lets it burn brighter with less" is a heading under each model card's title
{
  const cd = path.join(dir, 'cards');
  const cards = ['muse-glimmer-15-30b.md', 'qwen4-35b-a3b-uncensored.md', 'nemotron-cascade-3.md', 'mistral5-nano.md'];
  check('every model card has the heading "Trimming the wick lets it burn brighter with less" under its title',
    cards.every((c) => /^# .*WickTrim GGUF\r?\n\r?\n## Trimming the wick lets it burn brighter with less\r?$/m.test(fs.readFileSync(path.join(cd, c), 'utf8'))));
}
// Dec 21 (Qwen 4 canary: "0 assistant turns" because llama-perplexity read chat markers as plain text; the canary
// also uploaded): the pod patches parse_special on, imatrix gets --parse-special, canaries upload nothing
{
  const T = 'model-lab/forge/pod/trellis/', m = read(T + 'wick-moe.sh'), n = read(T + 'wick-nano.sh'), ps = read(T + 'll_parse_special.sh'),
    xd = read('model-lab/forge/pod/gsq/x_dump.cpp'), ka = read(T + 'wick_kld_answers.py');
  check('chat markers are read as markers: perplexity and grad-stats patched, imatrix --parse-special, x_dump parse_special',
    ps.includes('perplexity.cpp') && ps.includes('grad-stats') && [m, n].every((s) => s.includes('ll_parse_special.sh') &&
    s.includes('.parse-special') && /llama-imatrix[^\n]*--parse-special/.test(s)) && xd.includes('common_tokenize(ctx, ss.str(), true, true)'));
  check('canaries fill the card but upload nothing (both kits)',
    [m, n].every((s) => /up = sys\.argv\[1[67]\] == "1"/.test(s) && s.includes('nothing uploaded')));
  check('answers-only KLD knows ChatML, Glimmer and Mistral markers; Nano scores answers, not whole chats',
    ['chatml_mask', 'glimmer_mask', 'mistral_mask'].every((f) => ka.includes('def ' + f)) && n.includes('wick-kld-answers.sh') && n.includes('--answers-kld'));
  check('Qwen 4 full cap $140, NemoChonk full cap $80', m.includes('echo 15 || echo 140') && /echo 25 \|\| echo 80/.test(n));
}
// Dec 21 (Glimmer canary: 0.1228+-0.0037 vs stock 0.1229+-0.0036 passed as "lower"): a tie is not a win
{
  const T = path.join(dir, 'wick_budget.py'), d = fs.mkdtempSync(path.join(os.tmpdir(), 'wgate-'));
  fs.writeFileSync(path.join(d, 'tie.tsv'), 'WICK-3\t0.1228\t0.0037\nSTOCK-IQ3_XXS\t0.1229\t0.0036\n');
  fs.writeFileSync(path.join(d, 'win.tsv'), 'WICK-3\t0.1000\t0.0037\nSTOCK-IQ3_XXS\t0.1229\t0.0036\n');
  fs.writeFileSync(path.join(d, 'bench-WICK-3.csv'), 'n_prompt,n_gen,avg_ts\n512,0,3000\n0,128,80\n');
  fs.writeFileSync(path.join(d, 'bench-STOCK-IQ3_XXS.csv'), 'n_prompt,n_gen,avg_ts\n512,0,3000\n0,128,90\n');
  const g = (k, extra = []) => (spawnSync('python3', [T, 'gate', '--kld', path.join(d, k), '--sizes', '3', ...extra], { encoding: 'utf8' }).stdout || '').split('\t')[1];
  check('release gate: a tie inside the error margins is "tie" (not published); a real gain passes; a slower file fails',
    g('tie.tsv') === 'tie' && g('win.tsv') === 'pass' && g('win.tsv', ['--bench', d]) === 'fail' &&
    read('model-lab/forge/pod/trellis/wick-moe.sh').includes('--answers "$OUT/kld-answers/answers.tsv" --bench "$OUT"'));
  check('PUBLISH_VERDICTS=none fills the card but sends nothing to the release repo (both kits)',
    ['wick-moe.sh', 'wick-nano.sh'].every((f) => { const t = read('model-lab/forge/pod/trellis/' + f);
      return t.includes('hold = verdicts.strip().lower() == "none"') && t.includes('elif hold:') && t.indexOf('elif hold:') < t.indexOf('api.create_repo(pub'); }));
  fs.writeFileSync(path.join(d, 'f.tsv'), 'WICK-F\t1.071\t0.007\t59.0\t1\nSTOCK-Q2_0E\t1.565\t0.01\t50\t1\n');
  fs.writeFileSync(path.join(d, 'complete-WICK-F.txt'), 'The capital of France is\t the the the\nTwo plus two equals\t five\n');
  check('release gate: a file under the same-top floor or wrong on the sanity prompts is "unusable", whatever its KLD (Cascade WICK-F)',
    (spawnSync('python3', [T, 'gate', '--kld', path.join(d, 'f.tsv'), '--sizes', 'F', '--complete', d], { encoding: 'utf8' }).stdout || '').split('\t')[1] === 'unusable' &&
    ['wick-moe.sh', 'wick-nano.sh'].every((f) => read('model-lab/forge/pod/trellis/' + f).includes('--complete "$OUT"')));
  fs.rmSync(d, { recursive: true, force: true });
}
// Dec 21 (Qwen 4 full run stopped: 1-4 of 256 experts never picked in some layers): --partial-ok keeps a coded expert
// tensor with some experts seen at its asked type; one with none seen is still a gap
if (process.env.GGUF_PY) {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'gaps-'));
  const r = py(`
import os, sys, subprocess
sys.path.insert(0, sys.argv[3]); import gguf, numpy as np
os.chdir(sys.argv[1])
w = gguf.GGUFWriter("m.gguf", "llama")
for l in range(3): w.add_tensor(f"blk.{l}.ffn_up_exps.weight", np.zeros((4, 8, 8), np.float32))
w.write_header_to_file(); w.write_kv_data_to_file(); w.write_tensors_to_file(); w.close()
i = gguf.GGUFWriter("i.gguf", "imatrix")
for l, c in enumerate([[1, 0, 3, 4], [0, 0, 0, 0], [1, 1, 1, 0]]):
    i.add_tensor(f"blk.{l}.ffn_up_exps.weight.in_sum2", np.ones((4, 8), np.float32)); i.add_tensor(f"blk.{l}.ffn_up_exps.weight.counts", np.array(c, np.float32).reshape(4, 1))
i.write_header_to_file(); i.write_kv_data_to_file(); i.write_tensors_to_file(); i.close()
env = dict(os.environ, PYTHONPATH=sys.argv[3])
o = subprocess.run([sys.executable, sys.argv[2], "--model", "m.gguf", "--imatrix", "i.gguf", "--partial-ok", "^blk[.](0|1)[.]ffn_up_exps[.]weight$"], capture_output=True, text=True, env=env).stdout
print("blk\\\\.0" not in o, "blk\\\\.1" in o, "blk\\\\.2" in o)`, t, path.join(app, 'model-lab/forge/pod/imatrix_gaps.py'), process.env.GGUF_PY);
  fs.rmSync(t, { recursive: true, force: true });
  check('imatrix gaps: a coded expert tensor with a few unseen experts keeps its type; none seen still stops (both kits pass --partial-ok)',
    r.stdout.trim() === 'True True True' && ['wick-moe.sh', 'wick-nano.sh'].every((f) => read('model-lab/forge/pod/trellis/' + f).includes('--partial-ok "$MATCH"')), r.stdout + r.stderr);
} else console.log('SKIP imatrix gaps --partial-ok (needs GGUF_PY=<Lamplight gguf-py>)');
// Dec 21 (Cascade: release files went up public before the card and the runner could not hold them)
{
  const ok = ['wick-moe.sh', 'wick-nano.sh'].every((f) => { const t = read('model-lab/forge/pod/trellis/' + f);
    const a = t.indexOf('api.create_repo(pub, private=True'), z = t.indexOf('api.update_repo_settings(pub, private=False)'), c = t.indexOf('path_in_repo="README.md", repo_id=pub');
    return a > 0 && c > a && z > c && t.includes('before-upload.sh') && t.indexOf('"$W/HOLD"') < t.indexOf('api.create_repo(pub'); });
  check('release repo stays private until files and card are in; a before-upload hook and a HOLD file sit between gate and uploads', ok);
}
// Dec 22 (Glimmer full run: the drift tables under-priced layers 27-51 ~100x; the plan came out 3.3x worse than stock):
// single-layer probes check the tables against real KLD before any plan
{
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-'));
  let err = '';
  for (const [L, d] of [[5, 0.2], [20, 0.1], [35, 0.002], [48, 0.001]]) for (const [ty, m] of [['IQ2_XXS', 1], ['Q8_0', 0.001]]) err += `blk.${L}.ffn_up.weight\t${ty}\t100\t${d * m}\n`;
  fs.writeFileSync(path.join(t, 'err-a.tsv'), err);
  fs.writeFileSync(path.join(t, 'k.tsv'), 'FRAME\t0.005\t0.0005\nPROBE-5\t0.025\t0.001\nPROBE-20\t0.015\t0.001\nPROBE-35\t0.02\t0.001\nPROBE-48\t0.02\t0.001\n');
  fs.writeFileSync(path.join(t, 'ok.tsv'), 'FRAME\t0.005\t0.0005\nPROBE-5\t0.205\t0.001\nPROBE-20\t0.105\t0.001\nPROBE-35\t0.007\t0.001\nPROBE-48\t0.006\t0.001\n');
  const pp = (...a) => spawnSync('python3', [path.join(dir, 'plain_probe.py'), '--err', path.join(t, 'err-a.tsv'), ...a], { encoding: 'utf8' });
  const bad = pp('--kld', path.join(t, 'k.tsv'), '--layers', '5 20 35 48'), good = pp('--kld', path.join(t, 'ok.tsv'), '--layers', '5 20 35 48');
  const pick = pp('--pick', '2').stdout.trim(), rx = pp('--regex', '20').stdout.trim();
  const m = read('model-lab/forge/pod/trellis/wick-moe.sh'), n = read('model-lab/forge/pod/trellis/wick-nano.sh');
  check('probes: tables that under-price back layers stop the plan; matching ones pass; both kits probe before planning',
    bad.status === 2 && good.status === 0 && pick === '20 35' && rx === '^(blk\\.20\\.ffn_up\\.weight)$' &&
    [m, n].every((s) => s.includes('plain_probe "$REF"') && s.indexOf('plain_probe "$REF"') < s.indexOf('python3 "$TP/plain_plan.py"')), bad.stdout + good.stdout + pick + rx);
  fs.rmSync(t, { recursive: true, force: true });
}
// Dec 22 (owner: "I think we build the tool"): iq_round.py lowers the real output error inside the same types and bytes
{
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'iqround-'));
  const r = py(`import sys, os, json, re, numpy as np
sys.path[:0] = [sys.argv[2], sys.argv[3]]
try:
    import torch, gguf
except ImportError as e: print("SKIP", e); sys.exit()
import iq_round as q
from gguf.quants import dequantize
T = gguf.GGMLQuantizationType; g = np.random.default_rng(0); torch.manual_seed(0); t = sys.argv[1]; K, N = 512, 4
if not hasattr(gguf.quants, "Q2_0") or not hasattr(gguf.quants, "MXFP4"): print("SKIP old gguf"); sys.exit()
X = torch.randn(3000, 32) @ torch.randn(32, K) + 0.5 * torch.randn(3000, K); H = X.T @ X / 3000
os.makedirs(t + "/h"); w1 = gguf.GGUFWriter(t + "/ref.gguf", "llama"); w2 = gguf.GGUFWriter(t + "/a.gguf", "llama"); W = {}
for i, k in enumerate(q.KIND):
    c = q.KIND[k]; bs = gguf.GGML_QUANT_SIZES[T[k]][1]; raw = g.integers(0, 256, (N * K // c["qk"], bs), dtype=np.uint8)
    if k == "MXFP4": raw[:, 0] = g.integers(115, 122, len(raw))
    else:
        for o in [208] if k == "Q6_K" else [0, 2] if k in q.KQ else [0]: raw[:, o:o + 2] = g.uniform(.001, .01, len(raw)).astype(np.float16)[:, None].view(np.uint8)
    assert ((q.pack_k(k, *q.unpack_k(k, raw)) if k in q.KQ else q.pack(k, *q.unpack(k, raw))) == raw).all(), k + " does not round trip"
    dq = dequantize(raw, T[k]).reshape(N, K); W[k] = (dq + dq.std() * 0.5 * g.standard_normal(dq.shape)).astype(np.float32); n = f"blk.{i}.ffn_up.weight"
    w1.add_tensor(n, W[k]); w2.add_tensor(n, raw.reshape(N, -1), raw_dtype=T[k]); torch.save({"H_in": H, "n": 3000}, f"{t}/h/{n}.pt")
for w in (w1, w2): w.write_header_to_file(); w.write_kv_data_to_file(); w.write_tensors_to_file(); w.close()
sys.argv = ["x", "--ref", t + "/ref.gguf", "--file", t + "/a.gguf", "--hess", t + "/h", "--out", t + "/b.gguf", "--device", "cpu"]; q.main()
A, B = ({x.name: x for x in gguf.GGUFReader(f"{t}/{f}.gguf").tensors} for f in "ab")
loss = lambda x, k: float((((d := torch.from_numpy(dequantize(x.data, x.tensor_type).reshape(N, K) - W[k])) @ H) * d).sum())
R = {k: loss(B[f"blk.{i}.ffn_up.weight"], k) / loss(A[f"blk.{i}.ffn_up.weight"], k) for i, k in enumerate(q.KIND)}
same = all(A[n].tensor_type == B[n].tensor_type and A[n].n_bytes == B[n].n_bytes for n in A) and os.path.getsize(t + "/a.gguf") == os.path.getsize(t + "/b.gguf")
# experts: a well-read one is rounded, one seen on 20 words and one never picked keep the file's own bytes
E, n, nm = 3, [3000, 20, 0], "blk.0.ffn_up_exps.weight"; os.makedirs(t + "/m"); c = T.IQ2_S; bs = gguf.GGML_QUANT_SIZES[c][1]
raw = g.integers(0, 256, (E * N * K // 256, bs), dtype=np.uint8); raw[:, :2] = g.uniform(.001, .01, len(raw)).astype(np.float16)[:, None].view(np.uint8)
dq = dequantize(raw, c).reshape(E, N, K); w3 = (dq + dq.std() * 0.5 * g.standard_normal(dq.shape)).astype(np.float32)
for f, d, k in (("ref", w3, None), ("a", raw.reshape(E, N, -1), c)):
    w = gguf.GGUFWriter(f"{t}/m/{f}.gguf", "llama"); w.add_tensor(nm, d, **({"raw_dtype": k} if k is not None else {})); w.write_header_to_file(); w.write_kv_data_to_file(); w.write_tensors_to_file(); w.close()
torch.save({"H_in": torch.stack([H, H, H * 0]).bfloat16(), "n": torch.tensor(n, dtype=torch.float64)}, f"{t}/m/{nm}.pt")
sys.argv = ["x", "--ref", t + "/m/ref.gguf", "--file", t + "/m/a.gguf", "--hess", t + "/m", "--out", t + "/m/b.gguf", "--device", "cpu"]; q.main()
b = np.array(gguf.GGUFReader(t + "/m/b.gguf").tensors[0].data).reshape(E, -1); a0 = raw.reshape(E, -1); ex = [bool((b[e] == a0[e]).all()) for e in range(E)]
print("OK" if same and len(R) == 13 and max(R.values()) < 0.2 and ex == [False, True, True] else "BAD", R, ex)`, t, dir, process.env.GGUF_PY || '');
  const o = r.stdout + r.stderr;
  check('learned rounding: every type reads back as written, same types and bytes, less output error', /^(OK|SKIP)/m.test(o) && !/^BAD/m.test(o), o);
  fs.rmSync(t, { recursive: true, force: true });
}
// Dec 22 (three files at 31 minutes each spent a rental's cap): a tensor several files hold at one type is quantized once
{
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'quantmany-'));
  const r = py(`import sys, os, re, subprocess, numpy as np
sys.path[:0] = [sys.argv[2], sys.argv[3]]
try: import gguf
except ImportError as e: print("SKIP", e); sys.exit()
t, tp, gp = sys.argv[1:4]; g = np.random.default_rng(0); w = gguf.GGUFWriter(t + "/ref.gguf", "llama")
for i in range(4): w.add_tensor(f"blk.{i}.ffn_up.weight", g.standard_normal((4, 256)).astype(np.float16))
w.write_header_to_file(); w.write_kv_data_to_file(); w.write_tensors_to_file(); w.close()
# a stand-in for llama-quantize: writes the asked types and counts the tensors it had to work on
open(t + "/quant", "w").write(f"""#!{sys.executable}
import sys, re; sys.path.insert(0, {gp!r}); import gguf, numpy as np
a = sys.argv; ty = [l.strip().split("=") for l in open(a[a.index("--tensor-type-file") + 1])]; ref, out = a[-4], a[-3]; w = gguf.GGUFWriter(out, "llama"); n = 0
for x in gguf.GGUFReader(ref).tensors:
    k = next(v for r, v in ty if re.search(r, x.name)); q = gguf.GGMLQuantizationType[k.upper()]; d = np.array(x.data)
    if k == "f16": w.add_tensor(x.name, d)
    else: n += 1; w.add_tensor(x.name, gguf.quants.quantize(d.astype(np.float32), q), raw_dtype=q)
w.write_header_to_file(); w.write_kv_data_to_file(); w.write_tensors_to_file(); w.close(); open({t!r} + "/work", "a").write(f"{{n}} ")
""")
os.chmod(t + "/quant", 0o755)
P = {"A": ["q8_0", "q8_0", "q4_0", "q4_0"], "B": ["q8_0", "q4_0", "q4_0", "q8_0"]}
for f, ks in P.items(): open(f"{t}/{f}.txt", "w").write("".join(f"^blk\\\\.{i}\\\\.ffn_up\\\\.weight$={k}\\n" for i, k in enumerate(ks)))
os.makedirs(t + "/many"); os.makedirs(t + "/alone"); run = lambda d, *fs: subprocess.run([sys.executable, tp + "/quant_many.py", t + "/ref.gguf", "im", f"{t}/{d}", t + "/quant", "2"] + [x for f in fs for x in ("--file", f"{f}={t}/{f}.txt")],
    capture_output=True, text=True, env={**os.environ, "PYTHONPATH": gp})
a = run("many", "A", "B"); b = run("alone", "B"); same = open(t + "/many/B.gguf", "rb").read() == open(t + "/alone/B.gguf", "rb").read()
print("OK" if same and open(t + "/work").read().split() == ["4", "2", "4"] and "2 reused" in a.stdout else "BAD", a.stdout + a.stderr + b.stderr)`, t, dir, process.env.GGUF_PY || '');
  const o = r.stdout + r.stderr;
  check('quant_many.py: a tensor two files share is quantized once, and the file is the same to the byte', process.platform === 'win32' || (/^(OK|SKIP)/m.test(o) && !/^BAD/m.test(o)), o);
  fs.rmSync(t, { recursive: true, force: true });
}
// Dec 22 (owner: "Is there other parts we didn't look at before?"): plan_guard.py names every squeezed weight that no plan covers
{
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'planguard-'));
  const r = py(`import sys, subprocess, numpy as np
sys.path[:0] = [sys.argv[2], sys.argv[3]]
try: import gguf
except ImportError as e: print("SKIP", e); sys.exit()
t, tp, gp = sys.argv[1:4]; Q = gguf.GGMLQuantizationType; w = gguf.GGUFWriter(t + "/a.gguf", "llama"); d = np.ones((4, 256), dtype=np.float32)
for n, k in (("blk.0.ffn_up.weight", Q.Q4_0), ("blk.0.join.weight", Q.Q4_0), ("blk.1.join.weight", Q.Q4_0), ("output.weight", Q.Q8_0), ("table.weight", Q.Q4_0)): w.add_tensor(n, gguf.quants.quantize(d, k), raw_dtype=k)
w.add_tensor("blk.0.norm.weight", d[0]); w.write_header_to_file(); w.write_kv_data_to_file(); w.write_tensors_to_file(); w.close()
open(t + "/types.txt", "w").write("^blk\\\\.0\\\\.ffn_up\\\\.weight$=q4_0\\n")
import os; run = lambda *a: subprocess.run([sys.executable, tp + "/plan_guard.py", t + "/a.gguf", t + "/types.txt", *a], capture_output=True, text=True, env={**os.environ, "PYTHONPATH": gp})
a, b = run("--ok", "^table=meant"), run("--ok", "^table=meant", "--ok", "join=meant")
print("OK" if a.returncode == 1 and "NOT PLANNED:    2 x blk.N.join.weight at Q4_0" in a.stdout and "ffn_up" not in a.stdout and "1 unplanned at 8 bits" in a.stdout and b.returncode == 0 else "BAD", a.stdout + a.stderr + b.stdout + b.stderr)`, t, dir, process.env.GGUF_PY || '');
  const o = r.stdout + r.stderr;
  check('plan_guard.py: a squeezed weight outside the plan is named and stops the run, unless it is meant', /^(OK|SKIP)/m.test(o) && !/^BAD/m.test(o), o);
  fs.rmSync(t, { recursive: true, force: true });
}
// Dec 22 (owner: "Is there other parts we didn't look at before?"): every weight in the layers is planned, the head and the embeddings get a price
{
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'partsdrift-'));
  const r = py(`import sys, os, json, subprocess, numpy as np
sys.path[:0] = [sys.argv[2], sys.argv[3]]
try: import gguf, torch
except ImportError as e: print("SKIP", e); sys.exit()
t, tp, gp = sys.argv[1:4]; Q = gguf.GGMLQuantizationType; rng = np.random.default_rng(0); env = {**os.environ, "PYTHONPATH": gp}
def write(p, ws):
    w = gguf.GGUFWriter(p, "llama")
    for n, d, k in ws: w.add_tensor(n, d if k is None else gguf.quants.quantize(d, k), raw_dtype=k)
    w.write_header_to_file(); w.write_kv_data_to_file(); w.write_tensors_to_file(); w.close()
f = lambda *s: rng.normal(size=s).astype(np.float32)
W = {"token_embd.weight": f(50, 64), "output.weight": f(50, 64) * 0.3, "blk.0.ffn_up.weight": f(64, 64)}
write(t + "/ref.gguf", [(n, d, None) for n, d in W.items()])
# a brain of one layer in PyTorch: the class in hess_hf.py collects the rows
import hess_hf as H, parts_drift as P
class Net(torch.nn.Module):
    def __init__(s):
        super().__init__(); s.e = torch.nn.Embedding(50, 64); s.l = torch.nn.Linear(64, 64, bias=False); s.o = torch.nn.Linear(64, 50, bias=False)
        for m, n in ((s.e, "token_embd.weight"), (s.l, "blk.0.ffn_up.weight"), (s.o, "output.weight")): m.weight = torch.nn.Parameter(torch.tensor(W[n]), requires_grad=False)
    def get_input_embeddings(s): return s.e
    def get_output_embeddings(s): return s.o
    def forward(s, e): return s.o(torch.tanh(s.l(e) / 8))
m = Net(); part = H.Parts(m); torch.manual_seed(0); T = 512; w = (torch.arange(T) % 4 > 0).float(); ids = [torch.randint(0, 50, (T,)) for _ in range(40)]
for x in ids:
    e = m.e(x)[None].detach().requires_grad_(True); part.on = True; lg = m(e); part.on = False
    y = torch.distributions.Categorical(logits=lg.detach()).sample(); (torch.nn.functional.cross_entropy(lg[0], y[0], reduction="none") * w).sum().backward(); part.keep(x, e, lg[0], w)
part.save(t + "/parts.pt", 40 * T)
open(t + "/quant.py", "w").write("#!" + sys.executable + """
import sys, numpy as np; sys.path.insert(0, %r); import gguf
a = sys.argv; k = gguf.GGMLQuantizationType[a[a.index("--token-embedding-type") + 1].upper()]; r = gguf.GGUFReader(a[-4]); w = gguf.GGUFWriter(a[-3], "llama")
for x in r.tensors: w.add_tensor(x.name, gguf.quants.quantize(np.array(x.data), k), raw_dtype=k)
w.write_header_to_file(); w.write_kv_data_to_file(); w.write_tensors_to_file(); w.close()
""" % gp); os.chmod(t + "/quant.py", 0o755)
p = subprocess.run([sys.executable, tp + "/parts_drift.py", "--ref", t + "/ref.gguf", "--parts", t + "/parts.pt", "--quantize", t + "/quant.py", "--types", "IQ4_XS Q4_0 Q8_0", "--work", t + "/w", "--out", t + "/parts.tsv"], capture_output=True, text=True, env=env)
rows = {tuple(l.split("\\t")[:2]): float(l.split("\\t")[3]) for l in open(t + "/parts.tsv")} if p.returncode == 0 else {}
def real(name, mod):  # the KLD itself with only that part squeezed, on the words with weight
    old = mod.weight.data; q = gguf.quants.dequantize(gguf.quants.quantize(W[name], Q.Q4_0), Q.Q4_0); s = 0.0
    with torch.no_grad():
        for x in ids:
            a = torch.log_softmax(m(m.e(x)), -1); mod.weight.data = torch.tensor(q); b = torch.log_softmax(m(m.e(x)), -1); mod.weight.data = old; s += float(((a.exp() * (a - b)).sum(-1) * w).sum())
    return s / (40 * T)
hd, em = rows.get(("output.weight", "Q4_0"), 0) / real("output.weight", m.o), rows.get(("token_embd.weight", "Q4_0"), 0) / real("token_embd.weight", m.e)
print("PRICE " + ("OK" if len(rows) == 4 and abs(hd - 1) < 0.02 and abs(em - 1) < 0.15 and "IQ4_XS does not fit" in p.stdout else "BAD"), len(rows), hd, em, p.stdout[-300:], p.stderr[-300:])
# a head whose odds are bent afterwards has no price
b = H.Parts(m); b.h = torch.randn(T, 64); e = m.e(ids[0])[None].detach().requires_grad_(True); e.sum().backward(); b.keep(ids[0], e, torch.tanh(m.o(b.h)), w)
print("BENT " + ("OK" if b.scale["head"] is None and abs(b.scale["embeddings"] - 1) < 1e-6 else "BAD"), b.scale)
# plain_drift: a weight with no gradient stays at 8 bits, unless it must have one
os.makedirs(t + "/hess"); json.dump({"chunks": 1, "ctx": 10, "out_factor": True}, open(t + "/hess/info.json", "w"))
L = {"blk.0.attn_q.weight": f(8, 64), "blk.0.index.weight": f(8, 64), "blk.0.router.weight": f(8, 64)}
write(t + "/r2.gguf", [(n, d, None) for n, d in L.items()]); write(t + "/t4.gguf", [(n, d, None if "router" in n else Q.Q4_0) for n, d in L.items()])
torch.save({"H_in": torch.eye(64), "H_out": torch.eye(8), "n": 10}, t + "/hess/blk.0.attn_q.weight.pt"); torch.save({"H_in": torch.eye(64), "n": 10}, t + "/hess/blk.0.index.weight.pt")
pd = lambda *a: subprocess.run([sys.executable, tp + "/plain_drift.py", "--ref", t + "/r2.gguf", "--hess", t + "/hess", "--type", t + "/t4.gguf", "--match", "^blk", *a], capture_output=True, text=True, env=env)
stop = pd("--out", t + "/no.tsv"); go = pd("--must", "attn_q", "--out", t + "/e.tsv"); e = {l.split("\\t")[0]: l.split("\\t")[1:3] for l in open(t + "/e.tsv")} if go.returncode == 0 else {}
print("MUST " + ("OK" if stop.returncode and "no Hessian for 1" in stop.stderr + stop.stdout and e == {"blk.0.attn_q.weight": ["Q4_0", "288"], "blk.0.index.weight": ["Q8_0", "544"], "blk.0.router.weight": ["F32", "2048"]} else "BAD"), e, stop.stderr[-200:], go.stderr[-300:])
# plan_guard --keep8
big = f(4096, 256); write(t + "/s.gguf", [("blk.0.ffn_up.weight", big, Q.Q4_0), ("mix.weight", f(8, 64), Q.Q4_0)]); open(t + "/ty.txt", "w").write("^blk\\\\.0\\\\.ffn_up\\\\.weight$=q4_0\\n")
g = lambda: subprocess.run([sys.executable, tp + "/plan_guard.py", t + "/s.gguf", t + "/ty.txt", "--keep8"], capture_output=True, text=True, env=env)
a = g(); one = open(t + "/ty.txt").read(); g(); two = open(t + "/ty.txt").read()
print("KEEP8 " + ("OK" if a.returncode == 0 and one.endswith("^mix\\\\.weight$=q8_0\\n") and one == two else "BAD"), a.stdout, a.stderr[-200:], one)`, t, dir, process.env.GGUF_PY || '');
  const o = r.stdout + r.stderr, ok = (k) => new RegExp(`^(${k} OK|SKIP)`, 'm').test(o);
  check('parts_drift.py: the head\'s price is its real KLD and the embeddings\' is close to theirs; a type that does not fit is left out', ok('PRICE'), o);
  check('hess_hf.py --parts: a head whose odds are changed after it gets no price', ok('BENT'), o);
  check('plain_drift.py --must: a weight no gradient reaches stays at 8 bits, one that must be priced stops the run', ok('MUST'), o);
  check('plan_guard.py --keep8: a small weight nobody planned is kept at 8 bits, once', ok('KEEP8'), o);
  const m = read('model-lab/forge/pod/trellis/wick-moe.sh');
  check('wick-moe.sh: every weight in the layers is planned on plain types, head and embeddings priced inside the same size', m.includes('echo "[a-z0-9_.]+" || echo "$CODED_MUST"') && m.includes('--must "\\.($CODED_MUST)\\.weight\\$"') &&
    m.includes('parts_drift.py') && (m.match(/--match "\$PM"/g) || []).length === 2 && m.includes('"${PARTS_ERR[@]}" --budget-bytes') && m.includes('"${GUARD_OK[@]}" --keep8'));
  fs.rmSync(t, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

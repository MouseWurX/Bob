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

check('the Hessians weigh words by the spans only when asked (off by default)', /ap\.add_argument\("--spans", default=None/.test(read('model-lab/forge/pod/trellis/hess_hf.py')) && /"--spans-out", default=None/.test(read('model-lab/forge/pod/trellis/calib_text.py')));
check('Help has the FAQ and the glossary entry', (() => { const h = read('public/help-content.js'); return h.includes("id: 'faq-wicktrim'") && h.includes('<dt>WickTrim</dt>') && h.includes("'faq-wicktrim': 'lab-forge'"); })());

// 21 Dec (laptop runner's checklist for the 3-model WickTrim runs): the MoE kit pins the brain's commit, takes the rate
// from the rented card, keeps trellis calls at 2048 tiles, refuses A40s, reads RAM from the container limit, and saves the
// ladder, each size and the results off the pod as they finish, taking finished groups back on a restart
{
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
  // Dec 21 (owner: "rebuild nemochonk too"): plain GGUF by default, H_out's diagonal from Lamplight's llama-grad-stats on the
  // brain's own answers, a short grad-stats check on the real brain before anything costly (laptop runner)
  {
    const t = fs.mkdtempSync(path.join(os.tmpdir(), 'goal-'));
    fs.writeFileSync(path.join(t, 'mixed.jsonl'), JSON.stringify({ id: 'a', split: 'dev', field: 'shell', prompt: 'x' }) + '\n' + JSON.stringify({ id: 'b', split: 'final', field: 'shell', prompt: 'y' }) + '\n');
    const g = spawnSync('python3', ['-I', path.join(dir, 'goal_chats.py'), '--jobs', path.join(t, 'mixed.jsonl'), '--server', 'http://127.0.0.1:9', '--out', path.join(t, 'o.jsonl')], { encoding: 'utf8' });
    check('goal chats: a file holding the blind final split is refused before any call', g.status !== 0 && /only the dev split/.test(g.stderr), g.stderr);
    const cm = read('model-lab/forge/pod/trellis/calib/calib-make.sh');
  }
  // Dec 21 (laptop runner: Nano's planning failed: no H_out gave nan drift, and no --cuts stopped wick_plan): x_dump rows
  // -> x_to_hess -> trl_run --drift-in at 2 and 3 bits -> wick_plan with every expert kept. Needs torch and gguf-py.
  const gg = process.env.GGUF_PY;
  // Dec 21 (laptop runner, Cascade: 2688x1856 experts fall back to IQ4_NL, so "STOCK-IQ3_XXS" is ~4.5 bits, and the
  // ladder tops out under 4.25): the budget is the smallest of stock bytes, the type's own bits and the top rung
  {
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

// 1 Dec (canary 2: "no Hessian for blk.0.ssm_out.weight"; "no heal rows"): Qwen3.5's ssm_out columns are reordered by the
// converter, so the Hessian, the match and the heal all follow that order; a short heal text still heals in smaller chunks
{
  const h = read('model-lab/forge/pod/trellis/hess_hf.py'), heal = read('model-lab/forge/pod/trellis/heal_trl.py');
  const order = spawnSync('python3', ['-c', `
import numpy as np
K, V, D, o = 4, 2, 3, 5; n = K * V * D; W = np.random.randn(o, n)
Wg = W.reshape(o, K, V, D).transpose(0, 2, 1, 3).reshape(o, n)  # the converter's _reorder_v_heads on dim -1
idx = np.arange(n).reshape(K, V, D).transpose(1, 0, 2).reshape(n)  # v_head_order
x = np.random.randn(7, n); H = x.T @ x
assert np.allclose(Wg, W[:, idx]) and np.allclose(x[:, idx].T @ x[:, idx], H[idx][:, idx]) and np.allclose(x @ W.T, x[:, idx] @ Wg.T)
print("ok")`], { encoding: 'utf8' });
  check('the reorder is the converter\'s: same weights, same outputs, Hessian reordered alike', order.status === 0 && /ok/.test(order.stdout), order.stderr);
}

// 1 Dec (canary 3: "Missing importance matrix for tensor blk.32.attn_k.weight", the next-word layer): every layer means
// the brain's own layers, and before the stock files every tensor the imatrix misses is listed: a coded one stops the run

// 1 Dec (canary 4: NARIQ-1.6 1.7% under budget stopped the run; rows were Q8 outside the coded set while stock was IQ2)

// 1 Dec (canary 4b: a kept pod with 37 GB free, the rest its own files): the disk check counts this test's own files

// 2 Dec (the owner: no more canaries): the full test checks its cost after each job round and stops before the cap

// 2 Dec (the owner: "Wicktrim the heretic"): the brain is Qwen3.5 4B Heretic, its repo checked before the build

// 2 Dec (full run: out of card memory at the Hessians of all 32 layers at once): layers go in groups, one layer alone on OOM

// 3 Dec (the owner: "So there could have been bad tool calls it learned on?"): the heal reads only lessons the scorers
// passed plus neutral text, never the frame brain's own chats; failed and held-out lessons are left out

// 3 Dec (the owner's format rule: sensitive parts I-quant at higher bits, the rest K-quant for speed, the least used
// down to 1-bit): ik_plan.py splits tensors into tiers by drift inside one byte budget, on made-up ladders

// 3 Dec: split_plan.py picks busy and rare experts from routing counts and gives each part its type inside one budget
// (the busy part a K-quant or, when sensitive, a higher I-quant; the rare part a 1-2 bit I-quant), on made-up counts

// 4 Dec: the stock-only run's graph rows stopped on a SyntaxError (two print() calls on one line in a heredoc); every
// Python block the kit runs from a heredoc must at least parse


// 4 Dec (the owner: WickTrim quants of the uncensored Qwen 4 35B "without any reaping", posted with how to run them):
// the MoE kit keeps every expert, never downloads the pickle, deletes each group's Hessians once coded, uploads every
// file privately first and only files that beat their stock file publicly, and the card says stock llama.cpp can't load them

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
  // Dec 21: every kit checks its download against the hashes Hugging Face lists for the pinned revision
  const call = 'hf_verify.py" "$HF_MODEL" "$HF_REV" "$W/hf"';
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
  // Dec 21 (Qwen 4 canary, runner's fix): split expert names match one at a time, layers go on the cards by real size,
  // and the Hessian pass stops instead of reading chunks under 1,024 tokens
  const h = read('model-lab/forge/pod/trellis/hess_hf.py');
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
}

// Dec 22 (Glimmer's probe: the tables fell 100x front to back, the real cost rose 5x): plain_correct.py puts each layer's drifts on
// the scale of the layers measured for real, keeps what the tables say inside a layer, and predicts a file's KLD gain

// Dec 22 (Cascade for 16 GB cards: its experts exist at two types, and every probe, plan and plain mix is a choice between them)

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
}
// Dec 21 (Glimmer canary 1: its template ignored thinking off and thought at xhigh; every idea hit the token limit):
// one effort setting a brain (CALIB_EFFORT) for ideas, goal and UltraTerminal chats, and a one-word smoke test first
// Dec 21, reworded Dec 22 (owner): "Trimming the wick lets it burn brighter with less" is a heading under each model card's title
{
  const cd = path.join(dir, 'cards');
  const cards = ['muse-glimmer-15-30b.md', 'qwen4-35b-a3b-uncensored.md', 'nemotron-cascade-3.md', 'mistral5-nano.md'];
  check('every model card has the heading "Trimming the wick lets it burn brighter with less" under its title',
    cards.every((c) => /^# .*WickTrim GGUF\r?\n\r?\n## Trimming the wick lets it burn brighter with less\r?$/m.test(fs.readFileSync(path.join(cd, c), 'utf8'))));
}
// Dec 21 (Qwen 4 canary: "0 assistant turns" because llama-perplexity read chat markers as plain text; the canary
// also uploaded): the pod patches parse_special on, imatrix gets --parse-special, canaries upload nothing
// Dec 21 (Glimmer canary: 0.1228+-0.0037 vs stock 0.1229+-0.0036 passed as "lower"): a tie is not a win
// Dec 21 (Qwen 4 full run stopped: 1-4 of 256 experts never picked in some layers): --partial-ok keeps a coded expert
// tensor with some experts seen at its asked type; one with none seen is still a gap
// Dec 21 (Cascade: release files went up public before the card and the runner could not hold them)
// Dec 22 (Glimmer full run: the drift tables under-priced layers 27-51 ~100x; the plan came out 3.3x worse than stock):
// single-layer probes check the tables against real KLD before any plan
// Dec 22 (owner: "I think we build the tool"): iq_round.py lowers the real output error inside the same types and bytes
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
// Dec 22 (owner: "Is there other parts we didn't look at before?"): every weight in the layers is planned, the head and the embeddings get a price
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

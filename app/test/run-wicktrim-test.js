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

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

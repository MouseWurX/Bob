# kit-common/safety_check.py POD_SCRIPT [INTENT] (Dec 3 2026): refuses a kit that doesn't go through safety.sh.
# Called by kc_prelaunch (harness.sh) and make-kit-zip.sh. A refusal is final; there is no override key.
import sys, re
src = open(sys.argv[1], encoding='utf-8', errors='replace').read()
code = '\n'.join(l for l in src.splitlines() if not l.lstrip().startswith('#'))
bad = []
if not re.search(r'(source|\.)\s+["\']?\$\{?KC\}?/safety\.sh', code):
    bad.append('does not source kit-common/safety.sh')
if 'kc_safety_start' not in code:
    bad.append('never calls kc_safety_start (dollar-cap check + 90 s live mirror)')
if 'kc_job_saved' not in code:
    bad.append('never calls kc_job_saved after a job (save per job)')
# setup steps (self-tests, health checks, downloads) may have a timeout; jobs and runs may not.
# Mark any other setup step with the comment  # kc-setup-timeout  on the same line.
setup = re.compile(r'selftest|self-test|health|canary|curl|wget|kc-setup-timeout', re.I)
if any(re.search(r'\btimeout\s+(-\S+\s+)*[0-9]+[smhd]?\s+\S', l) and not setup.search(l)
       for l in src.splitlines() if not l.lstrip().startswith('#')):
    bad.append('wraps a job or run in `timeout` (only the dollar cap may stop a run)')
if re.search(r'runpodctl\s+(remove|stop)|podTerminate|/pods/\S*.*-X\s*DELETE', code):
    bad.append('deletes or stops its own pod (only the laptop deletes, after the final pull)')
# Dec 3 (wfs1: stage 2 wrote 5.8 h of output to a folder the fetch list never named; gather5: the stray sweep then
# packed 766 MB of inputs, so the sweep now skips $W, the kit and input folders): every output folder of every stage
# must be passed to kc_safety_start or kc_add_output, or sit inside one that is. A fetch list is never the source of
# truth for what comes home.
packed = ' '.join(re.findall(r'kc_(?:safety_start|add_output)\s+([^\n;&|]+)', code))
declared = set(re.findall(r'\$\{?(\w+)\}?', packed))
assign = {}
for m in re.finditer(r'^\s*(?:export\s+|local\s+|readonly\s+)?(\w*(?:OUT|RESULT|OUTDIR|DEST)\w*)=["\']?(/[^\s"\';]*|\$\{?\w+\}?[^\s"\';]*)', code, re.M):
    assign.setdefault(m.group(1), m.group(2))
def covered(var, seen=()):
    if var in declared: return True
    val = assign.get(var, '')
    if val and val in packed: return True
    base = re.match(r'^\$\{?(\w+)\}?/', val)
    return bool(base) and base.group(1) not in seen and covered(base.group(1), seen + (var,))
for var, val in assign.items():
    if not covered(var):
        bad.append(f'output folder {var}={val} is not passed to kc_safety_start/kc_add_output (and not inside one that is)')
if re.search(r'["\']?fetch["\']?\s*[:=]', code) and 'kc_safety_start' in code and not re.search(r'kc_safety_start\s+\S', code):
    bad.append('kc_safety_start is called without output folders')
# Dec 6 (Qwen 4 Bobs rerun: its download crawled for 3 hours and nothing stopped it): every download goes through
# kc_download, which stops the run under a rate floor. This checks the pod script and every other .sh of its kit
# (kit-common left out), since stages often live in their own scripts. A tiny fetch may carry  # kc-small-download.
import os
DL = re.compile(r'\bhf\s+download\b|huggingface-cli\s+download\b|\bsnapshot_download\s*\(|\bhf_hub_download\s*\('
                r'|\bwget\s|\baria2c\b|\bcurl\b.*\s-[a-zA-Z]*[oO]\b|\bcurl\b.*--(remote-name|output)\b')
kit_dir = os.path.dirname(os.path.abspath(sys.argv[1]))
scripts = [os.path.abspath(sys.argv[1])]
for root, dirs, files in os.walk(kit_dir):
    dirs[:] = [d for d in dirs if d not in ('kit-common', '.git', '__pycache__', 'node_modules')]
    scripts += [os.path.join(root, f) for f in sorted(files) if f.endswith('.sh') and os.path.join(root, f) not in scripts]
for path in scripts:
    for n, line in enumerate(open(path, encoding='utf-8', errors='replace').read().replace('\r\n', '\n').split('\n'), 1):
        if line.lstrip().startswith('#') or not DL.search(line): continue
        if 'kc_download' in line or 'kc-small-download' in line: continue
        bad.append(f'{os.path.relpath(path, kit_dir)}:{n} downloads without kc_download (no rate floor): {line.strip()[:120]}')
    for m in re.finditer(r'\bKC_DL_MIN_MBS=["\']?0+(?:\.0*)?["\']?(?=\s|$)', open(path, encoding='utf-8', errors='replace').read()):
        bad.append(f'{os.path.relpath(path, kit_dir)} sets KC_DL_MIN_MBS to 0 (turns the download floor off)')
    for m in re.finditer(r'\bKC_STALL_SECS=["\']?([0-9]+)', open(path, encoding='utf-8', errors='replace').read()):
        if int(m.group(1)) > 1800: bad.append(f'{os.path.relpath(path, kit_dir)} sets KC_STALL_SECS={m.group(1)} (over 30 minutes)')
# Dec 20 (owner: HF couldn't tell the quant variants of WICK-2.gguf and friends): a kit script that uploads to Hugging
# Face must check each GGUF name first with kc_hf_name_ok (or hf_names.py check), so every name carries a standard
# quant type (Q4_K_M, IQ2_XXS ...) beside our own tags.
UP = re.compile(r'\bhf\s+upload\b|huggingface-cli\s+upload\b|\bupload_file\s*\(|\bupload_folder\s*\(|\bcreate_commit\s*\(')
for path in scripts:
    text = open(path, encoding='utf-8', errors='replace').read()
    live = '\n'.join(l for l in text.splitlines() if not l.lstrip().startswith(('#', 'def ')))  # a dry run's fake HF defines upload_file
    if UP.search(live) and not re.search(r'kc_hf_name_ok|hf_names\.py\s+check', live):
        bad.append(f'{os.path.relpath(path, kit_dir)} uploads to Hugging Face without kc_hf_name_ok (standard quant type in each GGUF name)')
# Dec 22 (a head-to-head run spent its whole cap writing files, 31 minutes each, and never scored one): a kit plans its time
# against the cap (budget.sh), times what is slow on the pod before the expensive part, and leaves room to score and save.
kit = '\n'.join('\n'.join(l for l in open(p, encoding='utf-8', errors='replace').read().replace('\r\n', '\n').split('\n') if not l.lstrip().startswith('#')) for p in scripts)
for fn, why in (('kc_plan ', 'has no plan of its steps and their seconds'), ('kc_plan_wrap ', 'keeps no time for scoring and saving before the cap'),
                ('kc_check_fit', 'never checks that the plan fits the cap before the expensive part')):
    if not re.search(r'(^|[\s;&|])' + re.escape(fn.strip()) + r'(\s|$)', kit, re.M): bad.append(f'{fn.strip()} is missing: the kit {why} (kit-common/budget.sh)')
if any(re.search(r'llama-quantize"?\s', l) and '--target' not in l for l in kit.split('\n')) and 'kc_quant_trial' not in kit:
    bad.append('runs llama-quantize without kc_quant_trial (nobody has timed it on this pod)')
# Dec 23 and 24 (the owner: "MAKE SURE YOU DELETE ANY SCRIPT THAT LETS YOU EVEN TRY TO NOT CHECK EVERYTHING FIRST"): no plan until every part was tested
# alone at every size, no rounding until that plan beat the rivals' real files on kept-back text. No comment or key excuses a kit from it.
# The kit's Python is read too: a planner or a rounding that is imported counts like one that is called
pys = [os.path.join(r, f) for r, ds, fs in os.walk(kit_dir) for f in sorted(fs) if f.endswith('.py') and not re.search(r'(^|/)(kit-common|\.git|__pycache__|node_modules)(/|$)', os.path.relpath(r, kit_dir).replace(os.sep, '/'))]
py = '\n'.join('\n'.join(l for l in open(p, encoding='utf-8', errors='replace').read().replace('\r\n', '\n').split('\n') if not l.lstrip().startswith('#')) for p in pys)
both = kit + '\n' + py
def calls(fn): return re.search(r'(^|[\s;&|({])' + fn + r'(\s|$)', kit, re.M)
def gate(what): return re.search(r'\bkc_gate\s+\S+\s+' + what + r'\b', kit)
for word in re.findall(r'\b(?:GATE_OVERRIDE|KC_GATE_LOST|GO_ON|SKIP_(?:TESTS?|SWEEP|GATE|PRICES|CHECKS?)|FORCE_(?:PLAN|ROUND))\b|--(?:override(?!-kv\b)|anyway|once|no-more-passes|partial-ok-prices)\b|kc-no-(?:gate|sweep)\b', both + '\n' + src):
    bad.append(f'has {word}, a way past the checks. There is none')
if re.search(r'\bKC_SMALL=["\']?1', kit): bad.append('sets KC_SMALL itself: only kc_small_pass does')
CALC = re.search(r'\b(plain_drift|parts_drift|plain_probe|plain_correct|plan_speed|rco_pick|tensor_err|quant_recipe|wick_plan)\b', both)
if CALC: bad.append(f'uses {CALC[1]}: prices that were calculated, not measured. part_sweep.py measures them')
rounds = re.search(r'\b(iq_round|hyround|quant_round|wickbook_quant|trellis_quant)\b', both)
own_plan = re.search(r'\b(bits_pick|clean_ladder|make_plan)\b|\b\w*plan\w*\.py\b(?<!plan_gate\.py)(?<!plan_guard\.py)', both)
# Dec 29 (sec1214's mix kit switches experts on and off in one finished file; its pick() ranks experts, and the only sizes in it are in that file's own name): a function with one of these
# everyday names is a planner unless BOTH hold: the kit names at most one size outside the names of finished .gguf files, so there is nothing to choose between, and nothing in it writes a model
named = re.search(r'\bdef\s+(pick|plan|planner|knapsack)\s*\(', both)
if named and not own_plan:
    rest = re.sub(r'[\w${}%.-]*\.gguf\b', '', both)
    real = '\n'.join([kit] + ['\n'.join(l for l in open(p, encoding='utf-8', errors='replace').read().splitlines() if not l.lstrip().startswith('#')) for p in pys if os.path.relpath(p, kit_dir).replace(os.sep, '/').split('/')[0] != 'bare'])  # bare/ holds only the rehearsal
    writes = re.search(r'\b(GGUFWriter|gguf_new_metadata|gguf_cut_experts|save_file|save_pretrained|llama-quantize|llama-export-lora|tofile|memmap)\b|--tensor-type|--override-tensor-type', real)
    if len(set(re.findall(r'\bI?Q[1-8]_\w+', rest))) > 1 or re.search(r'\bMXFP4\b|quantize|\bI?Q[{%]|\b(?:bpw|tensor_types?|prices)\b|sweep', rest) or writes: own_plan = named
plans = re.search(r'\b(quant_many|plain_plan)\.py\b|--tensor-type-file', kit) or own_plan and re.search(r'\bI?Q[1-8]_|\bMXFP4\b|quantize', both)
if re.search(r'plan_gate\.py["\']?\s+(run|trial|require)\b', both):
    bad.append('calls plan_gate.py itself: go through kc_gate (gate.sh), which ends the run when the gate says stop (Dory2 went on and lost $1.50)')
if plans and not (calls('kc_sweep_ok') and calls('kc_lists_ok')) and not (calls('kc_parts_ok') and calls('kc_plan_ok')):
    bad.append('makes a plan without kc_sweep_ok and kc_lists_ok, or for a kit with its own reader kc_parts_ok and kc_plan_ok (checks.sh): every part is tested alone at every size first')
if rounds and not all(map(gate, ('run', 'trial', 'require'))) and not calls('kc_round_ok'):
    bad.append("rounds a model without 'kc_gate DIR run', 'trial' and 'require' (gate.sh), or kc_round_ok (checks.sh): the plan must first beat the rivals' real files")
# Dec 24 (the owner: "Our kit must make too many assumptions before proceeding"): what broke four runs that day (checks.sh).
# A comment  # kc-no-small-pass: why  or  # kc-no-card-proof: why  gives the owner's reason for leaving one of these two out
def excused(what): return any(re.search(r'#\s*' + what + r':\s*\S+\s+\S+', open(p, encoding='utf-8', errors='replace').read()) for p in scripts)
if re.search(r'\bhess_hf\.py\b', kit) and not calls('kc_card_proof') and not excused('kc-no-card-proof'):
    bad.append('takes the input sums without kc_card_proof (checks.sh): two runs ran out of card memory there at sizes nobody had tried')
if (plans or rounds) and not calls('kc_small_pass') and not excused('kc-no-small-pass'):
    bad.append('never runs its steps once, small, on the real model (kc_small_pass, checks.sh)')
if re.search(r'\bnproc\b', kit): bad.append("uses nproc, which counts the whole machine; kc_threads gives the pod's own share")
if re.search(r'\bfree\s+-[a-z]|\bMemTotal\b|\bMemAvailable\b|\bvirtual_memory\b', kit):
    bad.append("reads the machine's memory (free, MemTotal, psutil): a pod's own limit is in its cgroup; kc_ram_gb, kc_ram_left_mb and kc_ram_plan use it")
# Dec 24 (the owner: "How do we prevent from spending multiple times and doing the same work multiple times?"): one question, tried for free first,
# a no that ends it, and nothing measured that is already in the paid-for list (once.py). It is asked at the kit's top folder
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import once
top = kit_dir if os.path.isfile(os.path.join(kit_dir, 'question.json')) or not os.path.isfile(os.path.join(os.path.dirname(kit_dir), 'question.json')) else os.path.dirname(kit_dir)
bad += once.check(top)
# Dec 25 (Hy4.1's kit passed every check here and failed twice at its start on a paid pod: a package and a variable that only our own machines had):
# the kit is started bare, the way the pod does it, before anything is rented (bare_start.sh), and not changed after
import bare_check
bad += bare_check.faults(top) + ['this kit ' + x for x in bare_check.record(top)]
if len(sys.argv) > 2:
    intent = open(sys.argv[2]).read()
    if not re.search(r'^\s*cap_usd\s*=\s*[0-9.]+', intent, re.M):
        bad.append('intent.txt has no cap_usd')
if bad:
    print('SAFETY REFUSED (' + sys.argv[1] + '):')
    for b in bad: print('  ' + b)
    sys.exit(1)
print('SAFETY OK: safety.sh, live mirror, save per job, dollar cap only, no self-delete, downloads under a rate floor, time planned against the cap, nothing assumed that can be checked, nothing paid for twice, started bare')

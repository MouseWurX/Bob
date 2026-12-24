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
# Dec 23 (owner, after a full Glimmer run came out behind another maker's file): no full rounding without the planner's gate (gate.sh).
# Leaving it out takes the owner's word, in a comment in the kit:  # kc-no-gate: why
if re.search(r'\biq_round\.py\b', kit) and not any(re.search(r'#\s*kc-no-gate:\s*\S+\s+\S+', open(p, encoding='utf-8', errors='replace').read()) for p in scripts):
    for what in ('run', 'trial', 'require'):
        if not re.search(r'\bkc_gate\s+\S+\s+' + what + r'\b', kit): bad.append(f"rounds a model without 'kc_gate DIR {what}' (kit-common/gate.sh): a plan that loses must stop before the full run")
# Dec 24 (the owner: "Our kit must make too many assumptions before proceeding"): what broke four runs that day is checked in every new kit (checks.sh).
# A comment  # kc-no-sweep: why  (or kc-no-small-pass, kc-no-card-proof) gives the owner's reason for leaving one out
def excused(what): return any(re.search(r'#\s*' + what + r':\s*\S+\s+\S+', open(p, encoding='utf-8', errors='replace').read()) for p in scripts)
def calls(fn): return re.search(r'(^|[\s;&|({])' + fn + r'(\s|$)', kit, re.M)
if re.search(r'plan_gate\.py["\']?\s+(run|trial|require)\b', kit):
    bad.append('calls plan_gate.py itself: go through kc_gate (gate.sh), which ends the run when the gate says stop (Dory2 went on and lost $1.50)')
plans = re.search(r'\bplain_plan\.py\b|\bquant_many\.py\b|--tensor-type-file', kit)
if re.search(r'\bplain_plan\.py\b', kit) and not calls('kc_sweep_ok') and not excused('kc-no-sweep'):
    bad.append('makes a plan without kc_sweep_ok (checks.sh): prices are measured part by part on the real model, and must add up to real plans')
if plans and not calls('kc_lists_ok'):
    bad.append("writes files from a plan without kc_lists_ok (checks.sh): Dory2's lists had lost two matrices, found an hour later")
if re.search(r'\bhess_hf\.py\b', kit) and not calls('kc_card_proof') and not excused('kc-no-card-proof'):
    bad.append('takes the input sums without kc_card_proof (checks.sh): two runs ran out of card memory there at sizes nobody had tried')
if (plans or re.search(r'\biq_round\.py\b', kit)) and not calls('kc_small_pass') and not excused('kc-no-small-pass'):
    bad.append('never runs its steps once, small, on the real model (kc_small_pass, checks.sh)')
if re.search(r'\bnproc\b', kit): bad.append("uses nproc, which counts the whole machine; kc_threads gives the pod's own share")
if re.search(r'\bfree\s+-[a-z]|\bMemTotal\b|\bMemAvailable\b|\bvirtual_memory\b', kit):
    bad.append("reads the machine's memory (free, MemTotal, psutil): a pod's own limit is in its cgroup; kc_ram_gb, kc_ram_left_mb and kc_ram_plan use it")
if len(sys.argv) > 2:
    intent = open(sys.argv[2]).read()
    if not re.search(r'^\s*cap_usd\s*=\s*[0-9.]+', intent, re.M):
        bad.append('intent.txt has no cap_usd')
if bad:
    print('SAFETY REFUSED (' + sys.argv[1] + '):')
    for b in bad: print('  ' + b)
    sys.exit(1)
print('SAFETY OK: safety.sh, live mirror, save per job, dollar cap only, no self-delete, downloads under a rate floor, time planned against the cap, nothing assumed that can be checked')

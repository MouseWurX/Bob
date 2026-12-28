"""sandbox.py: runs code a model wrote: its own user id, no network (nonet.c), clean environment, time and file limits. Lean too (Lean files can run programs)."""
import os, re, shutil, signal, subprocess, tempfile, threading
NONET = os.environ.get('NONET', '/workspace/nl/nonet'); JOBS = os.environ.get('JOBS_DIR', '/srv/nl-jobs'); LEAN = {}
SLOTS = threading.BoundedSemaphore(int(os.environ.get('CPU_SLOTS', '12')))
def run(cmd, cwd, uid, env=None, limit=120, fsize=200, nproc=400, net=False):
    """(exit code or None on time-out, output)"""
    e = {'HOME': cwd, 'PATH': '/usr/local/bin:/usr/bin:/bin', 'LANG': 'C.UTF-8', 'PYTHONDONTWRITEBYTECODE': '1', 'TMPDIR': cwd, **(env or {})}
    full = ['setpriv', '--reuid', str(uid), '--regid', str(uid), '--clear-groups', 'prlimit', f'--fsize={fsize << 20}', f'--nproc={nproc}', '--core=0', *([] if net else [NONET]), *cmd]
    with SLOTS:
        p = subprocess.Popen(full, cwd=cwd, env=e, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, start_new_session=True)
        try: out, _ = p.communicate(timeout=limit); rc = p.returncode
        except subprocess.TimeoutExpired:
            os.killpg(p.pid, signal.SIGKILL); rc = None
            try: out, _ = p.communicate(timeout=10)
            except subprocess.TimeoutExpired: out = b''
        finally: subprocess.run(['pkill', '-KILL', '-u', str(uid)], capture_output=True)   # nothing a job started outlives its command
    return rc, out.decode('utf-8', 'replace')
def scratch(uid):
    d = f'{JOBS}/{uid}/s'; shutil.rmtree(d, ignore_errors=True); os.makedirs(d); os.chmod(f'{JOBS}/{uid}', 0o755); os.chown(d, uid, uid); return d
def python(code, uid):
    d = scratch(uid); open(d + '/main.py', 'w').write(code); rc, o = run(['python3', '-I', 'main.py'], d, uid, limit=60)
    o = o.replace(d + '/', ''); return 'Error: it ran past 60 seconds and was stopped.' if rc is None else (o[-4000:].rstrip() or '(It printed nothing.)') if rc == 0 else 'Error: ' + (o[-2000:].strip() or f'it stopped with exit code {rc}.')
def tests(code, checks_, uid):
    """(passed, why): the program with its tests after it; the last line prints only if every test held"""
    code = re.sub(r'''^if\s+\(?\s*__name__\s*==\s*["']__main__["']\s*\)?\s*:''', 'if False:', code, flags=re.M)   # its own demo or unittest.main() may exit before our tests are reached
    code = re.sub(r'^(\s*)unittest\.main\(.*\)\s*$', r'\1pass', code, flags=re.M)
    d = scratch(uid); w = os.urandom(8).hex(); open(d + '/main.py', 'w').write(code + '\n\n' + '\n'.join(checks_) + f'\nprint("{w}")\n'); rc, o = run(['python3', '-I', 'main.py'], d, uid, limit=60)
    return (True, '') if rc == 0 and o.rstrip().endswith(w) else (False, 'the tests ran past 60 seconds' if rc is None else ('a test fails: ' + o.strip()[-200:]).replace('\n', ' '))
def lean(code, uid, limit=180):
    """(accepted, text), the text in the words of the shared run_code contract (Bob science/tools.json)"""
    d = scratch(uid); open(d + '/main.lean', 'w').write(code)
    rc, o = run([LEAN['bin'], 'main.lean'], d, uid, env={'LEAN_PATH': LEAN['path']}, limit=limit); o = o.replace(d + '/', '')
    if rc is None: return False, f'Error: it ran past {limit} seconds and was stopped.'
    if "declaration uses 'sorry'" in o or 'declaration uses `sorry`' in o: return False, ("Error: the proof uses sorry, so Lean doesn't accept it.\n" + o.strip())[:2000]
    if re.search(r'^\s*axiom\s', code, re.M): return False, "Error: it adds an axiom of its own, so Lean doesn't accept it."
    if rc != 0 or re.search(r'\berror(\(|:)', o): return False, 'Error: ' + (o[:2000].strip() or f'it stopped with exit code {rc}.')
    return True, ('Lean accepts it.\n' + o.strip())[:4000].strip()
BAN = r'\b(sorry|admit|axiom|native_decide|unsafe|macro|macro_rules|elab|notation|infixl?|infixr|prefix|postfix|syntax|run_cmd|run_tac|implemented_by|extern|instance|namespace|section|variable|universe|opaque|unseal)\b|#exit|debug\.'
def lean_answer(c, reply, uid):
    m = re.findall(r'```lean4?\s*\n(.*?)```', reply, re.S)
    if not m: return False, 'no lean block'
    body = m[-1]; bare = re.sub(r'--[^\n]*', '', re.sub(r'/-.*?-/', '', body, flags=re.S)); n = lambda s: ' '.join(s.split()); name = re.search(r'(?:theorem|lemma)\s+(\S+)', c['statement']).group(1)
    if n(c['statement']) + ' := by' not in n(bare): return False, 'the statement was changed'
    if re.search(BAN, bare): return False, 'uses ' + re.search(BAN, bare).group(0)
    if re.search(r'^\s*(open|set_option|attribute|local)\b(?!.*\bin\b)', n2 := '\n'.join(l for l in bare.splitlines() if n(l) not in [n(x) for x in c['preamble'].splitlines()]), re.M): return False, 'changes the settings around the statement'
    lines = [l for l in body.splitlines() if n(l) not in [n(x) for x in c['preamble'].splitlines() if x.strip()]]
    ok, t = lean(c['preamble'] + '\n' + '\n'.join(lines) + f'\n\n#print axioms {name}\n', uid)
    if not ok: return False, t[:600]
    ax = re.search(re.escape(name) + r"' (does not depend on any axioms|depends on axioms: \[([^\]]*)\])", t)
    if not ax: return False, 'Lean did not report the axioms'
    extra = {x.strip() for x in (ax.group(2) or '').split(',') if x.strip()} - {'propext', 'Classical.choice', 'Quot.sound'}
    return (True, '') if not extra else (False, f'leans on {sorted(extra)}')

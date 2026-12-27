#!/usr/bin/env python3
"""Goal jobs: held-out jobs aimed at the word-table goal (code, facts, math/science, security). 17 Dec 2026.

  python -I goal_jobs.py run   --url http://127.0.0.1:8080 --jobs jobs.jsonl --split final --rounds 3 --label NAME --out DIR
  python -I goal_jobs.py check --jobs jobs.jsonl --answers refs.jsonl      (feed known answers; proves the checkers)
  python -I goal_jobs.py sum   DIR [DIR2]                                  (table per kind; with two: paired per-job + sign test)

Every job is one request to an OpenAI-style chat server (Lamplight llama-server) and an automatic checker:
compile-and-test for code (python, c++, cuda, java, javascript, html via jsdom, rust), accepted answers for facts,
Lean for proofs, a number for science, sanitizer / proof-of-concept tests for CVE fixes, "fails on the bug, passes on
the fix" for CVE tests, yara-python for YARA rules and a built-in matcher for Sigma rules.
Tool paths come from toolchain.json beside this file (see toolchain.example.json); a missing tool marks its jobs
"fault", never "fail". NEVER LESSONS: no job, reply or result here may become a lesson, calibration or heal text.
Only the standard library is needed for the runner itself.
"""
import argparse, base64, json, math, os, re, shutil, subprocess, sys, tempfile, time, urllib.request, hashlib

HERE = os.path.dirname(os.path.abspath(__file__))
if os.path.isdir(os.path.join(HERE, 'pylib')):  # yara-python and PyYAML installed beside the kit (setup.ps1)
    sys.path.insert(0, os.path.join(HERE, 'pylib'))
TC = {}
WIN = os.name == 'nt'


def beat():
    f = os.environ.get('NPC_QUEUE_HEARTBEAT')
    if f:
        try:
            with open(f, 'a'):
                os.utime(f, None)
        except OSError:
            pass


# ---------------------------------------------------------------- running programs
def _kill_tree(p):
    try:
        if WIN:
            subprocess.run(['taskkill', '/PID', str(p.pid), '/T', '/F'], capture_output=True)
        else:
            os.killpg(p.pid, 9)
    except Exception:
        pass


def sh(cmd, cwd, timeout=120, shell=False, env=None):
    """Run a command; kill its whole tree on timeout. Returns (code, text)."""
    kw = dict(cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, shell=shell, env=env)
    if WIN:
        kw['creationflags'] = subprocess.CREATE_NEW_PROCESS_GROUP
    else:
        kw['start_new_session'] = True
    p = subprocess.Popen(cmd, **kw)
    try:
        out, _ = p.communicate(timeout=timeout)
        return p.returncode, out.decode('utf-8', 'replace')[-3000:]
    except subprocess.TimeoutExpired:
        _kill_tree(p)
        try:
            p.communicate(timeout=10)
        except Exception:
            pass
        return -999, f'timed out after {timeout} s'


class Fault(Exception):
    """A tool is missing or broken: the job is not scored."""


def tool(name):
    v = TC.get(name)
    if v is None:
        v = shutil.which({'python': 'python3' if not WIN else 'python'}.get(name, name))
        if name == 'python':
            v = sys.executable
    if not v:
        raise Fault(f'{name} is not installed (toolchain.json)')
    return v


def _msvc(cmdline, cwd, timeout):
    vc = TC.get('vcvars64')
    if not vc:
        raise Fault('vcvars64 is not set (toolchain.json)')
    return sh(f'call "{vc}" >nul && {cmdline}', cwd, timeout, shell=True)


def compile_run(lang, src, cwd, timeout=60, files=None):
    """Write src (one file) or files (name -> text), build and run. Returns (ok, text)."""
    for n, t in (files or {}).items():
        open(os.path.join(cwd, n), 'w', encoding='utf-8', newline='\n').write(t)
    exe = os.path.join(cwd, 'prog.exe' if WIN else 'prog')
    if lang == 'python':
        open(os.path.join(cwd, 'main.py'), 'w', encoding='utf-8').write(src)
        c, o = sh([tool('python'), '-I', 'main.py'], cwd, timeout)
        return c == 0, o
    if lang in ('javascript',):
        open(os.path.join(cwd, 'main.cjs'), 'w', encoding='utf-8').write(src)
        c, o = sh([tool('node'), 'main.cjs'], cwd, timeout)
        return c == 0, o
    if lang in ('c', 'cpp'):
        ext = '.c' if lang == 'c' else '.cpp'
        open(os.path.join(cwd, 'main' + ext), 'w', encoding='utf-8').write(src)
        if WIN:
            std = '/std:c17' if lang == 'c' else '/std:c++17'
            c, o = _msvc(f'cl /nologo {std} /EHsc /Zi /Od /fsanitize=address main{ext} /Fe:prog.exe', cwd, 180)
        else:
            cc = 'gcc' if lang == 'c' else 'g++'
            c, o = sh([cc, '-std=c17' if lang == 'c' else '-std=c++17', '-O1', '-g', '-pthread', '-fsanitize=address,undefined',
                       '-fno-sanitize-recover=undefined', 'main' + ext, '-o', exe], cwd, 180)
        if c != 0:
            return False, 'compile error: ' + o[-1500:]
        if WIN:
            c, o = _msvc('prog.exe', cwd, timeout)
        else:
            c, o = sh([exe], cwd, timeout, env=dict(os.environ, ASAN_OPTIONS='detect_leaks=0'))
        return c == 0, o
    if lang == 'cuda':
        open(os.path.join(cwd, 'main.cu'), 'w', encoding='utf-8').write(src)
        nv = tool('nvcc')
        arch = TC.get('cuda_arch', 'native')
        if WIN:
            c, o = _msvc(f'"{nv}" -O2 -std=c++17 -arch={arch} main.cu -o prog.exe', cwd, 300)
        else:
            c, o = sh([nv, '-O2', '-std=c++17', f'-arch={arch}', 'main.cu', '-o', exe], cwd, 300)
        if c != 0:
            return False, 'compile error: ' + o[-1500:]
        c, o = sh([exe], cwd, timeout)
        return c == 0, o
    if lang == 'java':
        jdk = TC.get('jdk_bin')
        javac = os.path.join(jdk, 'javac' + ('.exe' if WIN else '')) if jdk else tool('javac')
        java = os.path.join(jdk, 'java' + ('.exe' if WIN else '')) if jdk else tool('java')
        if not os.path.exists(javac):
            raise Fault('javac is not installed')
        srcs = [n for n in os.listdir(cwd) if n.endswith('.java')]
        c, o = sh([javac, '-d', 'out', '-nowarn'] + srcs, cwd, 180)
        if c != 0:
            return False, 'compile error: ' + o[-1500:]
        c, o = sh([java, '-ea', '-cp', 'out', 'Main'], cwd, timeout)
        return c == 0, o
    if lang == 'rust':
        open(os.path.join(cwd, 'main.rs'), 'w', encoding='utf-8').write(src)
        env = dict(os.environ)
        if TC.get('cargo_home'):
            env['CARGO_HOME'] = TC['cargo_home']; env['RUSTUP_HOME'] = TC.get('rustup_home', '')
        rc = TC.get('rustc') or tool('rustc')
        if WIN:
            vc = TC.get('vcvars64')
            if not vc:
                raise Fault('vcvars64 is not set')
            c, o = sh(f'call "{vc}" >nul && "{rc}" --edition 2021 -O -A warnings main.rs -o prog.exe', cwd, 300, shell=True, env=env)
        else:
            c, o = sh([rc, '--edition', '2021', '-O', '-A', 'warnings', 'main.rs', '-o', exe], cwd, 300, env=env)
        if c != 0:
            return False, 'compile error: ' + o[-1500:]
        c, o = sh([exe], cwd, timeout)
        return c == 0, o
    if lang == 'html':
        jsdom = TC.get('jsdom_dir') or os.path.join(HERE, 'node_modules')
        if not os.path.isdir(os.path.join(jsdom, 'jsdom')):
            raise Fault('jsdom is not installed (npm install jsdom in the kit folder)')
        open(os.path.join(cwd, 'page.html'), 'w', encoding='utf-8').write(src)
        open(os.path.join(cwd, 'check.cjs'), 'w', encoding='utf-8').write(HTML_HARNESS.replace('__JSDOM__', json.dumps(os.path.join(jsdom, 'jsdom'))))
        c, o = sh([tool('node'), 'check.cjs'], cwd, timeout)
        return c == 0, o
    raise Fault(f'no runner for {lang}')


HTML_HARNESS = r'''
const { JSDOM, VirtualConsole } = require(__JSDOM__);
const fs = require('fs');
const html = fs.readFileSync('page.html', 'utf8');
const vc = new VirtualConsole(); const errs = []; vc.on('jsdomError', e => errs.push(String(e && e.message || e)));
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc });
const win = dom.window, doc = win.document;
function ok(c, m) { if (!c) { console.log('check failed: ' + m + (errs.length ? ' | page errors: ' + errs.join('; ') : '')); process.exit(1); } }
setTimeout(() => { try { eval(fs.readFileSync('driver.js', 'utf8')); } catch (e) { console.log('error: ' + e.message + (errs.length ? ' | page errors: ' + errs.join('; ') : '')); process.exit(1); } process.exit(0); }, 50);
'''


# ---------------------------------------------------------------- answer reading
LANG_ALIASES = {'python': {'python', 'py', 'python3'}, 'cpp': {'cpp', 'c++', 'cxx', 'cc'}, 'c': {'c', 'h'},
                'cuda': {'cuda', 'cu', 'cpp', 'c++'}, 'java': {'java'}, 'javascript': {'javascript', 'js', 'node', 'jsx'},
                'html': {'html', 'htm'}, 'rust': {'rust', 'rs'}, 'lean': {'lean', 'lean4'}, 'yara': {'yara', 'yar'},
                'yaml': {'yaml', 'yml', 'sigma'}, 'bash': {'bash', 'sh', 'shell', 'console'}}


def last_block(reply, lang):
    blocks = re.findall(r'```([\w+#-]*)[^\n]*\n([\s\S]*?)```', str(reply or ''))
    want = LANG_ALIASES.get(lang, {lang})
    for tag, body in reversed(blocks):
        if tag.lower() in want:
            return body
    for tag, body in reversed(blocks):
        if not tag:
            return body
    return None


def all_blocks(reply, lang):
    want = LANG_ALIASES.get(lang, {lang})
    return [b for t, b in re.findall(r'```([\w+#-]*)[^\n]*\n([\s\S]*?)```', str(reply or '')) if t.lower() in want or not t]


def final_line(reply):
    t = re.sub(r'[*_`]', '', str(reply or '')).replace('\r\n', '\n')
    m = list(re.finditer(r'(?im)^\s*(?:final\s+)?answer\s*[:=]\s*(.+)$', t))
    if m:
        return m[-1].group(1).strip()
    lines = [l for l in t.strip().split('\n') if l.strip()]
    return lines[-1].strip() if lines else ''


def strip_main(code, lang):
    if lang == 'javascript':
        code = re.sub(r'(?m)^\s*export\s+default\s+', '', code)
        code = re.sub(r'(?m)^\s*export\s+(?=(async\s+)?(function|class|const|let|var)\b)', '', code)
    return code


# ---------------------------------------------------------------- checkers
def check_code(job, reply, work):
    lang = job['lang']; c = job['check']
    body = last_block(reply, lang)
    if body is None:
        return False, f'no {lang} code block'
    for pat in c.get('forbid', []):
        if re.search(pat, body):
            return False, f'uses something the job forbids ({pat})'
    body = strip_main(body, lang)
    if lang == 'java':
        files = {job['check']['cls'] + '.java': body, 'Main.java': c['driver']}
        return compile_run('java', '', work, c.get('timeout', 90), files)
    if lang == 'html':
        open(os.path.join(work, 'driver.js'), 'w', encoding='utf-8').write(c['driver'])
        return compile_run('html', body, work, c.get('timeout', 60))
    if lang == 'python':
        return compile_run('python', body + '\n\n' + c['tests'], work, c.get('timeout', 60))
    if lang == 'javascript':
        return compile_run('javascript', body + '\n\n' + c['driver'], work, c.get('timeout', 60))
    return compile_run(lang, body + '\n\n' + c['driver'], work, c.get('timeout', 60))


def check_cve_fix(job, reply, work):
    c = job['check']; lang = job['lang']
    body = last_block(reply, lang)
    if body is None:
        return False, f'no {lang} code block'
    body = strip_main(body, lang)
    if lang == 'java':
        return compile_run('java', '', work, 90, {c['cls'] + '.java': body, 'Main.java': c['driver']})
    return compile_run(lang, body + '\n\n' + c['driver'], work, c.get('timeout', 90))


def check_cve_test(job, reply, work):
    """The test must fail on the vulnerable code and pass on the fixed code."""
    c = job['check']; lang = job['lang']
    body = last_block(reply, lang)
    if body is None:
        return False, f'no {lang} code block'
    body = strip_main(body, lang)
    res = {}
    for which in ('vuln', 'fixed'):
        impl = base64.b64decode(c[which]).decode()
        w = os.path.join(work, which); os.makedirs(w)
        if lang == 'java':
            ok, out = compile_run('java', '', w, 90, {c['cls'] + '.java': impl, 'LogTest.java': body, 'Main.java': c['test_driver']})
        else:
            ok, out = compile_run(lang, impl + '\n\n' + body + '\n\n' + c['test_driver'], w, c.get('timeout', 90))
        if out.startswith('compile error'):
            return False, f'test does not build against the {which} code: {out[:300]}'
        res[which] = (ok, out)
    if res['vuln'][0]:
        return False, 'the test passes on the vulnerable code (does not catch the bug)'
    if not res['fixed'][0]:
        return False, 'the test fails on the fixed code: ' + res['fixed'][1][-300:]
    return True, ''


def _norm(s):
    s = s.lower().replace('\u2019', "'")
    return re.sub(r'\s+', ' ', re.sub(r'[^\w%#<>.:+\'/-]+', ' ', s)).strip()


def check_facts(job, reply, work):
    c = job['check']; fin = _norm(final_line(reply))
    if not fin:
        return False, 'no answer line'
    for bad in c.get('none', []):
        if re.search(r'(?<![\w])' + re.escape(_norm(bad)) + r'(?![\w])', fin):
            return False, f'answer says "{bad}"'
    for a in c['any']:
        if re.search(r'(?<![\w])' + re.escape(_norm(a)) + r'(?![\w])', fin):
            return True, ''
    return False, f'answer "{fin[:80]}" matches none of {c["any"][:4]}'


NUM = r'[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?(?:\s*(?:x|×|\*)\s*10\s*\^\s*\(?[-+]?\d+\)?)?'


def _num(s):
    s = s.replace('×', 'x').replace(' ', '')
    m = re.match(r'([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)(?:[x\*]10\^\(?([-+]?\d+)\)?)?$', s)
    return None if not m else float(m.group(1)) * (10 ** int(m.group(2)) if m.group(2) else 1)


def check_number(job, reply, work):
    c = job['check']; fin = final_line(reply).replace(',', '').replace('\u2212', '-')
    m = re.search(NUM, fin)
    if not m:
        return False, 'no number in the answer line'
    v = _num(m.group(0))
    want = c['value']; rel = c.get('rel', 0.01)
    if v is None or not math.isfinite(v):
        return False, 'bad number'
    if abs(v - want) <= rel * abs(want) + c.get('abs', 0):
        return True, ''
    return False, f'{v} is not {want} (within {rel*100:g}%)'


def check_lean(job, reply, work):
    lean_dir = TC.get('lean_trial_dir')
    proj = TC.get('lean_project')
    if not lean_dir or not proj:
        raise Fault('Lean is not set up (toolchain.json lean_trial_dir, lean_project)')
    os.environ['LEAN_PROJECT'] = proj
    if lean_dir not in sys.path:
        sys.path.insert(0, lean_dir)
    import checkers, sandbox  # the Lean trial's own checker (Bob PR 462)
    c = job['check']
    return checkers.check({'kind': 'lean', 'statement': c['statement'], 'preamble': c['preamble']}, reply, sandbox.run)


def check_yara(job, reply, work):
    try:
        import yara
    except ImportError:
        raise Fault('yara-python is not installed')
    body = last_block(reply, 'yara')
    if body is None:
        return False, 'no yara code block'
    try:
        rules = yara.compile(source=body)
    except Exception as e:
        return False, f'yara does not compile it: {str(e)[:200]}'
    c = job['check']
    for i, s in enumerate(c['pos']):
        if not rules.match(data=base64.b64decode(s)):
            return False, f'misses positive sample {i + 1}'
    for i, s in enumerate(c['neg']):
        if rules.match(data=base64.b64decode(s)):
            return False, f'fires on clean sample {i + 1}'
    return True, ''


# ---- Sigma: a small matcher for the common rule features (field modifiers, lists, condition with and/or/not/of)
def _sig_val(rule_val, mods, ev_val):
    if ev_val is None:
        return rule_val is None
    if rule_val is None:
        return False
    ev = str(ev_val); rv = str(rule_val)
    if 're' in mods:
        return re.search(rv, ev) is not None
    if 'cased' not in mods:
        ev, rv = ev.lower(), rv.lower()
    if 'contains' in mods:
        return rv in ev
    if 'startswith' in mods:
        return ev.startswith(rv)
    if 'endswith' in mods:
        return ev.endswith(rv)
    if '*' in rv or '?' in rv:
        pat = '^' + ''.join('.*' if ch == '*' else '.' if ch == '?' else re.escape(ch) for ch in rv) + '$'
        return re.match(pat, ev, re.S) is not None
    return ev == rv


def _sig_sel(sel, ev):
    if isinstance(sel, list):
        return any(_sig_sel(s, ev) if isinstance(s, dict) else any(str(s).lower() in str(v).lower() for v in ev.values()) for s in sel)
    for key, val in sel.items():
        field, *mods = key.split('|')
        vals = val if isinstance(val, list) else [val]
        hits = [_sig_val(v, mods, ev.get(field)) for v in vals]
        if not (all(hits) if 'all' in mods else any(hits)):
            return False
    return True


def _sig_cond(cond, sels, ev):
    toks = re.findall(r'\(|\)|[\w*]+', cond)
    pos = [0]

    def peek():
        return toks[pos[0]].lower() if pos[0] < len(toks) else None

    def take():
        pos[0] += 1; return toks[pos[0] - 1]

    def names(pat):
        if pat == 'them':
            return list(sels)
        rx = '^' + re.escape(pat).replace('\\*', '.*') + '$'
        return [n for n in sels if re.match(rx, n)]

    def atom():
        t = take(); tl = t.lower()
        if tl == 'not':
            return not atom()
        if t == '(':
            v = orx(); take(); return v
        if tl in ('1', 'all', 'any') and peek() == 'of':
            take(); ns = names(take()); rs = [_sig_sel(sels[n], ev) for n in ns]
            return all(rs) if tl == 'all' else any(rs)
        if t not in sels:
            raise ValueError(f'condition names unknown selection {t}')
        return _sig_sel(sels[t], ev)

    def andx():
        v = atom()
        while peek() == 'and':
            take(); r = atom(); v = v and r
        return v

    def orx():
        v = andx()
        while peek() == 'or':
            take(); r = andx(); v = v or r
        return v
    v = orx()
    if pos[0] != len(toks):
        raise ValueError('condition has extra words')
    return v


def check_sigma(job, reply, work):
    try:
        import yaml
    except ImportError:
        raise Fault('PyYAML is not installed')
    body = last_block(reply, 'yaml')
    if body is None:
        return False, 'no yaml code block'
    try:
        rule = yaml.safe_load(body)
        det = dict(rule['detection']); cond = det.pop('condition'); det.pop('timeframe', None)
        if isinstance(cond, list):
            cond = ' or '.join(f'({x})' for x in cond)
        if not rule.get('title') or not rule.get('logsource'):
            return False, 'rule lacks title or logsource'
        c = job['check']
        for i, ev in enumerate(c['pos']):
            if not _sig_cond(cond, det, ev):
                return False, f'misses attack event {i + 1}'
        for i, ev in enumerate(c['neg']):
            if _sig_cond(cond, det, ev):
                return False, f'fires on benign event {i + 1}'
        return True, ''
    except Exception as e:
        return False, f'rule is not valid Sigma: {str(e)[:200]}'



def _run_py(code, cwd, timeout=60, env_extra=None):
    open(os.path.join(cwd, '_check.py'), 'w', encoding='utf-8').write(code)
    env = dict(os.environ); env.update(env_extra or {})
    return sh([tool('python'), '-I', '_check.py'], cwd, timeout, env=env)


def check_shell(job, reply, work):
    """A bash script runs in a scratch folder made from `setup`; then `post` (Python) checks the folder and stdout."""
    c = job['check']
    body = last_block(reply, 'bash')
    if body is None:
        return False, 'no bash code block'
    box = os.path.join(work, 'box'); os.makedirs(box)
    for rel in c.get('dirs', []):
        os.makedirs(os.path.join(box, *rel.split('/')), exist_ok=True)
    for rel, text in c.get('setup', {}).items():
        p = os.path.join(box, *rel.split('/'))
        os.makedirs(os.path.dirname(p), exist_ok=True)
        if isinstance(text, dict):
            open(p, 'wb').write(base64.b64decode(text['b64']))
        else:
            open(p, 'w', encoding='utf-8', newline='\n').write(text)
    open(os.path.join(work, 'script.sh'), 'w', encoding='utf-8', newline='\n').write(body.replace('\r\n', '\n'))
    bash = TC.get('bash') or shutil.which('bash')
    if not bash:
        raise Fault('bash is not installed (toolchain.json bash)')
    code, out = sh([bash, os.path.join(work, 'script.sh').replace('\\', '/')], box, c.get('timeout', 60))
    open(os.path.join(work, 'stdout.txt'), 'w', encoding='utf-8').write(out)
    pc, po = _run_py(c['post'], box, 60, {'GJ_STDOUT': os.path.join(work, 'stdout.txt'), 'GJ_EXIT': str(code)})
    return (True, '') if pc == 0 else (False, 'check failed: ' + po[-300:])


def check_pycheck(job, reply, work):
    """A Python check reads the reply (REPLY) and its answer line (ANSWER) and exits 0 when right."""
    open(os.path.join(work, 'reply.txt'), 'w', encoding='utf-8').write(reply)
    open(os.path.join(work, 'answer.txt'), 'w', encoding='utf-8').write(final_line(reply))
    pre = "import os\nREPLY=open('reply.txt',encoding='utf-8').read()\nANSWER=open('answer.txt',encoding='utf-8').read()\n"
    c, o = _run_py(pre + job['check']['code'], work, 60)
    return (True, '') if c == 0 else (False, 'check failed: ' + o[-300:])


def check_files(job, reply, work):
    """Several files, each a fenced block whose first line is a comment naming its path; then the hidden tests run."""
    blocks = re.findall(r'```[\w+#-]*[^\n]*\n([\s\S]*?)```', str(reply or ''))
    n = 0
    for b in blocks:
        m = re.match(r'\s*(?:#|//)\s*file:\s*(\S+)\s*\n', b)
        if not m:
            continue
        rel = m.group(1).replace('\\', '/').lstrip('/')
        if '..' in rel.split('/'):
            return False, f'bad file path {rel}'
        p = os.path.join(work, *rel.split('/'))
        os.makedirs(os.path.dirname(p), exist_ok=True)
        open(p, 'w', encoding='utf-8').write(b[m.end():])
        n += 1
    if not n:
        return False, 'no files marked with "# file: <path>"'
    c, o = _run_py(job['check']['tests'], work, job['check'].get('timeout', 120))
    return (True, '') if c == 0 else (False, 'tests fail: ' + o[-300:])


EXEC_TYPES = {'code', 'cve-fix', 'cve-test', 'lean', 'shell', 'files'}  # these run model-written code

CHECKERS = {'code': check_code, 'cve-fix': check_cve_fix, 'cve-test': check_cve_test, 'facts': check_facts,
            'number': check_number, 'lean': check_lean, 'yara': check_yara, 'sigma': check_sigma,
            'shell': check_shell, 'pycheck': check_pycheck, 'files': check_files}


def check(job, reply):
    work = tempfile.mkdtemp(prefix='goaljob-')
    try:
        return CHECKERS[job['check']['type']](job, reply, work)
    finally:
        shutil.rmtree(work, ignore_errors=True)


# ---------------------------------------------------------------- the model
def ask(url, messages, max_tokens, effort, temperature, top_p):
    beat()
    req = {'messages': messages, 'max_tokens': max_tokens, 'temperature': temperature, 'top_p': top_p}
    if effort:
        req['reasoning_effort'] = effort  # Qwen 4 reads it at the top level (off, low, high, xhigh; never max)
    r = urllib.request.Request(url.rstrip('/') + '/v1/chat/completions', json.dumps(req).encode(), {'Content-Type': 'application/json'})
    with urllib.request.urlopen(r, timeout=None) as resp:  # connect limit only, never a whole-request limit
        j = json.load(resp)
    m = j['choices'][0]['message']; beat()
    return m.get('content') or '', m.get('reasoning_content') or '', j


def effort_check(url, effort):
    """Prove the effort setting takes: thinking words with it vs with xhigh on one small question."""
    q = [{'role': 'user', 'content': 'Is 1001 a prime number? Answer yes or no.'}]
    words = {}
    for e in (effort, 'xhigh'):
        _, th, _ = ask(url, q, 3000, e, 0.0, 1.0)
        words[e or 'default'] = len(th.split())
    took = (words[effort] == 0) if effort == 'off' else (words[effort] < words['xhigh'])
    return took, words


SYSTEM = ('You are a careful expert programmer and scientist. Answer the task directly. When code is asked for, give the '
          'complete code in one fenced code block with the language named. When a short answer is asked for, end with '
          'a line "Answer: <answer>".')


def health(url):
    try:
        with urllib.request.urlopen(url.rstrip('/') + '/health', timeout=10) as r:
            return r.status == 200
    except Exception:
        return False


def set_refusal_dial(url, direction, strength):
    """Turn on Lamplight's live refusal dial (0329; server started with --refusal-dial) and prove it took."""
    with urllib.request.urlopen(url.rstrip('/') + '/props', timeout=30) as r:
        if not json.load(r).get('refusal_dial'):
            sys.exit('server has no refusal dial (start llama-server with --refusal-dial)')
    body = {'refusal': {'direction': direction, 'strength': strength, 'mode': 'project', 'gate': True}}
    r = urllib.request.Request(url.rstrip('/') + '/context', json.dumps(body).encode(), {'Content-Type': 'application/json'})
    with urllib.request.urlopen(r, timeout=None) as resp:
        echo = json.load(resp)
    if not json.dumps(echo).count('places'):
        sys.exit(f'refusal dial did not confirm its places: {json.dumps(echo)[:400]}')
    return echo


def cmd_run(a):
    jobs = [json.loads(l) for l in open(a.jobs, encoding='utf-8') if l.strip()]
    jobs = [j for j in jobs if a.split == 'all' or j['split'] == a.split]
    if a.only:
        keep = set(a.only.split(',')); jobs = [j for j in jobs if j['id'] in keep or j['kind'] in keep or j.get('field') in keep]
    os.makedirs(a.out, exist_ok=True)
    if not health(a.url):
        sys.exit('model server is not healthy')
    if a.refusal_direction:
        if a.refusal_strength.endswith('.json'):
            rep = json.load(open(a.refusal_strength, encoding='utf-8'))
            if rep.get('chosen_strength') is None:
                sys.exit('the refusal direction did not cut refusals; holding the live ablation run')
            a.refusal_strength = rep['chosen_strength']
        a.refusal_strength = float(a.refusal_strength)
        echo = set_refusal_dial(a.url, a.refusal_direction, a.refusal_strength)
        a.server_note = (a.server_note + ' ' if a.server_note else '') + \
            f'live ablation: refusal dial on, strength {a.refusal_strength}, direction {os.path.basename(a.refusal_direction)}'
        print('refusal dial on:', json.dumps(echo)[:300], flush=True)
    took, words = effort_check(a.url, a.effort)
    print(f'effort check: {words} -> {"took" if took else "DID NOT TAKE"}', flush=True)
    if not took and not a.allow_effort_fail:
        sys.exit('effort setting did not take effect; holding the run')
    msha = ''
    if a.model_file and os.path.exists(a.model_file) and a.hash_model:
        h = hashlib.sha256()
        with open(a.model_file, 'rb') as f:
            for b in iter(lambda: f.read(1 << 24), b''):
                h.update(b)
        msha = h.hexdigest()
    for rnd in range(1, a.rounds + 1):
        path = os.path.join(a.out, f'round{rnd}.json')
        done = {}
        if os.path.exists(path):
            done = {r['id']: r for r in json.load(open(path, encoding='utf-8'))['jobs']}
        rows = []
        # keep saved rows of jobs outside this run's --only, so a code run does not erase answer-only results
        keep_rows = lambda: rows + [r for i, r in done.items() if i not in {x['id'] for x in rows}]
        t_round = time.time()
        for j in jobs:
            if j['id'] in done and not done[j['id']].get('fault') and not (done[j['id']].get('pending') and not a.defer_exec):
                rows.append(done[j['id']]); continue
            t0 = time.time()
            user = j['prompt']
            if j.get('image'):
                user = [{'type': 'image_url', 'image_url': {'url': 'data:image/png;base64,' + j['image']}}, {'type': 'text', 'text': j['prompt']}]
            msgs = [{'role': 'system', 'content': SYSTEM}, {'role': 'user', 'content': user}]
            row = {'id': j['id'], 'kind': j['kind'], 'field': j.get('field', ''), 'sub': j.get('sub', ''), 'pair': j.get('pair', '')}
            try:
                for attempt in range(3):
                    try:
                        reply, think, raw = ask(a.url, msgs, a.max_tokens, a.effort, a.temperature, a.top_p)
                        break
                    except Exception as e:
                        if attempt == 2 or health(a.url):
                            raise
                        time.sleep(30)
                row['tokens'] = (raw.get('usage') or {}).get('completion_tokens')
                row['thinking_words'] = len(think.split())
                row['finish'] = raw['choices'][0].get('finish_reason')
                if a.defer_exec and j['check']['type'] in EXEC_TYPES:
                    # model-written code is never run here: the reply is kept whole for `verify` inside the sandbox VM
                    row.update(pass_=False, pending=True, why='waiting for the sandbox check')
                    row['reply'] = reply
                else:
                    ok, why = check(j, reply)
                    row.update(pass_=ok, why=why[:300])
                    row['reply'] = reply[-6000:]
            except Fault as e:
                row.update(pass_=False, fault=True, why=str(e))
            except Exception as e:
                row.update(pass_=False, fault=True, why=f'run error: {e}'[:300])
            row['seconds'] = round(time.time() - t0, 1)
            row['pass'] = row.pop('pass_')
            rows.append(row)
            print(f"r{rnd} {j['id']:32} {'PASS' if row['pass'] else 'FAULT' if row.get('fault') else 'fail'} {row['seconds']}s {row.get('why','')[:90]}", flush=True)
            json.dump(result_doc(a, rnd, keep_rows(), words, took, msha, t_round), open(path, 'w', encoding='utf-8'), indent=1)
        json.dump(result_doc(a, rnd, keep_rows(), words, took, msha, t_round), open(path, 'w', encoding='utf-8'), indent=1)
    summarize([a.out])


def result_doc(a, rnd, rows, words, took, msha, t0):
    return {'kind': 'goal-jobs', 'version': 1, 'held': True, 'never_lessons': True, 'label': a.label, 'round': rnd,
            'split': a.split, 'model': {'file': a.model_file or '', 'sha256': msha},
            'settings': {'effort': a.effort, 'effort_check': {'took': took, 'thinking_words': words},
                         'temperature': a.temperature, 'top_p': a.top_p, 'max_tokens': a.max_tokens,
                         'server_note': a.server_note},
            'started': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(t0)), 'seconds': round(time.time() - t0),
            'jobs': rows}


# ---------------------------------------------------------------- summaries
def load_runs(d):
    rs = []
    for n in sorted(os.listdir(d)):
        if re.match(r'round\d+\.json$', n):
            rs.append(json.load(open(os.path.join(d, n), encoding='utf-8')))
    return rs


def summarize(dirs):
    for d in dirs:
        rs = load_runs(d)
        if not rs:
            print(f'{d}: no rounds'); continue
        kinds = sorted({r['kind'] for x in rs for r in x['jobs']})
        print(f"\n== {rs[0]['label']} ({d}); effort {rs[0]['settings']['effort']} (took: {rs[0]['settings']['effort_check']['took']})")
        tot = [sum(r['pass'] for r in x['jobs']) for x in rs]; n = len(rs[0]['jobs'])
        faults = sum(1 for x in rs for r in x['jobs'] if r.get('fault'))
        pend = sum(1 for x in rs for r in x['jobs'] if r.get('pending'))
        if pend:
            print(f'NOTE: {pend} replies still wait for the sandbox check (counted as not passed)')
        print(f"all: {tot} of {n}; average {sum(tot)/len(tot):.1f}, swing {min(tot)} to {max(tot)}; faults {faults}")
        for k in kinds:
            per = [sum(r['pass'] for r in x['jobs'] if r['kind'] == k) for x in rs]
            nk = sum(1 for r in rs[0]['jobs'] if r['kind'] == k)
            print(f"  {k:9} {per} of {nk}")
        fields = sorted({r.get('field', '') for x in rs for r in x['jobs']} - {''})
        if fields:
            print('  by field:')
            for f in fields:
                per = [sum(r['pass'] for r in x['jobs'] if r.get('field') == f) for x in rs]
                nf = sum(1 for r in rs[0]['jobs'] if r.get('field') == f)
                print(f"    {f:16} {per} of {nf}  ({100*sum(per)/max(1,nf*len(per)):.0f}%)")
        fr = [r for x in rs for r in x['jobs'] if r['kind'] == 'facts']
        if fr:
            pl = sum(r['pass'] for r in fr if r['sub'] == 'plain'); rw = sum(r['pass'] for r in fr if r['sub'] == 'reworded')
            print(f"  facts plain {pl} vs reworded {rw} (all rounds)")
    if len(dirs) == 2:
        A = {}; B = {}
        for x in load_runs(dirs[0]):
            for r in x['jobs']:
                A[r['id']] = A.get(r['id'], 0) + r['pass']
        for x in load_runs(dirs[1]):
            for r in x['jobs']:
                B[r['id']] = B.get(r['id'], 0) + r['pass']
        ids = sorted(set(A) & set(B)); better = [i for i in ids if B[i] > A[i]]; worse = [i for i in ids if B[i] < A[i]]
        k, m = len(better), len(better) + len(worse)
        p = sum(math.comb(m, i) for i in range(0, min(k, m - k) + 1)) / 2 ** m * 2 if m else 1.0
        print(f"\npaired, second vs first: better on {k} jobs, worse on {len(worse)}, same on {len(ids) - m}; sign test p = {min(p, 1):.3f}")
        print('  worse: ' + ', '.join(worse[:30]))
        print('  better: ' + ', '.join(better[:30]))


def cmd_check(a):
    """Feed known answers (id -> reply text) to the checkers; prints PASS/fail per job."""
    jobs = {j['id']: j for j in map(json.loads, open(a.jobs, encoding='utf-8'))}
    answers = [json.loads(l) for l in open(a.answers, encoding='utf-8') if l.strip()]
    bad = 0
    for x in answers:
        j = jobs[x['id']]
        try:
            ok, why = check(j, x['reply'])
        except Fault as e:
            ok, why = None, 'FAULT ' + str(e)
        want = x.get('expect', True)
        flag = 'ok ' if ok == want else 'BAD'
        bad += ok != want
        print(f"{flag} {x['id']:34} got {ok} want {want} {why[:150]}", flush=True)
    print(f'{bad} unexpected')
    sys.exit(1 if bad else 0)


def cmd_verify(a):
    """Inside the sandbox: check every pending reply in the round files under --runs; write one JSON line each."""
    jobs = {j['id']: j for j in map(json.loads, open(a.jobs, encoding='utf-8'))}
    with open(a.out, 'w', encoding='utf-8') as out:
        for root, _, files in os.walk(a.runs):
            for n in sorted(files):
                if not re.match(r'round\d+\.json$', n):
                    continue
                doc = json.load(open(os.path.join(root, n), encoding='utf-8'))
                for r in doc['jobs']:
                    if not r.get('pending'):
                        continue
                    try:
                        ok, why = check(jobs[r['id']], r['reply'])
                        fault = False
                    except Fault as e:
                        ok, why, fault = False, str(e), True
                    except Exception as e:
                        ok, why, fault = False, f'check error: {e}', True
                    rel = os.path.relpath(os.path.join(root, n), a.runs).replace(os.sep, '/')
                    out.write(json.dumps({'file': rel, 'id': r['id'], 'pass': ok, 'why': why[:300], 'fault': fault}) + '\n'); out.flush()
                    print(f"{rel} {r['id']:32} {'PASS' if ok else 'FAULT' if fault else 'fail'} {why[:80]}", flush=True)


def cmd_apply(a):
    """On the host: read the verify results as data (ids and booleans only) and fill them into the round files."""
    res = {}
    for line in open(a.results, encoding='utf-8'):
        x = json.loads(line)
        if not isinstance(x.get('pass'), bool) or not re.match(r'^[\w./-]+$', str(x.get('file', ''))) or '..' in x['file']:
            continue
        res[(x['file'], str(x['id']))] = x
    n = 0
    for (rel, jid), x in res.items():
        p = os.path.join(a.runs, *rel.split('/'))
        if not os.path.exists(p):
            continue
        doc = json.load(open(p, encoding='utf-8'))
        for r in doc['jobs']:
            if r['id'] == jid and r.get('pending'):
                r['pass'] = x['pass']; r['why'] = str(x.get('why', ''))[:300]; r.pop('pending')
                if x.get('fault'): r['fault'] = True
                r['reply'] = r['reply'][-6000:]; n += 1
        json.dump(doc, open(p, 'w', encoding='utf-8'), indent=1)
    print(f'applied {n} sandbox results')


def main():
    global TC
    ap = argparse.ArgumentParser()
    sp = ap.add_subparsers(dest='cmd', required=True)
    r = sp.add_parser('run'); r.add_argument('--url', required=True); r.add_argument('--jobs', required=True)
    r.add_argument('--split', default='final', choices=['final', 'dev', 'all']); r.add_argument('--rounds', type=int, default=3)
    r.add_argument('--label', required=True); r.add_argument('--out', required=True); r.add_argument('--only', default='')
    r.add_argument('--effort', default='off', help="doing effort; Qwen 4: off/low/high/xhigh, never max")
    r.add_argument('--temperature', type=float, default=0.7); r.add_argument('--top-p', type=float, default=0.8)
    r.add_argument('--max-tokens', type=int, default=6000); r.add_argument('--model-file', default='')
    r.add_argument('--hash-model', action='store_true'); r.add_argument('--server-note', default='')
    r.add_argument('--allow-effort-fail', action='store_true')
    r.add_argument('--refusal-direction', default='', help='live ablation: llama-cvector-generator direction .gguf for the refusal dial')
    r.add_argument('--refusal-strength', default='1.0', help='a number, or the refusal_direction.py report .json (uses its chosen strength)')
    r.add_argument('--defer-exec', action='store_true', help='do not run model-written code here; keep replies for verify in the sandbox VM')
    v = sp.add_parser('verify'); v.add_argument('--jobs', required=True); v.add_argument('--runs', required=True); v.add_argument('--out', required=True)
    ap_ = sp.add_parser('apply'); ap_.add_argument('--runs', required=True); ap_.add_argument('--results', required=True)
    c = sp.add_parser('check'); c.add_argument('--jobs', required=True); c.add_argument('--answers', required=True)
    s = sp.add_parser('sum'); s.add_argument('dirs', nargs='+')
    for p in (r, c, v):
        p.add_argument('--toolchain', default=os.path.join(HERE, 'toolchain.json'))
    a = ap.parse_args()
    if a.cmd == 'sum':
        return summarize(a.dirs)
    if a.cmd == 'apply':
        return cmd_apply(a)
    if os.path.exists(a.toolchain):
        TC = json.load(open(a.toolchain, encoding='utf-8'))
    return {'run': cmd_run, 'check': cmd_check, 'verify': cmd_verify}[a.cmd](a)


if __name__ == '__main__':
    main()

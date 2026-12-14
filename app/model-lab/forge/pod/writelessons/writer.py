# The teacher writes one answer per ask; code scores each answer; every answer is saved as a lesson line (Dec 3 2026).
#   python3 writer.py --asks prompts.jsonl --out DIR --url http://127.0.0.1:8080 --teacher NAME [--parallel 32]
#       [--rounds 2] [--max-tokens 16384] [--think off]
# DIR/lessons.jsonl: one line per answer, in the Lab's lessons format that the heals read (heal_lessons.py):
#   {id, job, topic, messages: [user ask, assistant answer (+ reasoning_content)], verdict: pass|fail, passed, why, flags,
#    teacher, source, tokens, at}
# Every answer is kept, pass or fail; the heal and the trainers read only "verdict": "pass" (failed ones stay for the
# record and for a preference stage). Format faults (raw template tags, no code block, cut at the length limit, empty
# answer) are FLAGS on the line, never a reason to skip it (the owner, Dec 1: "Flag only, never skip").
# Round 2 asks again every ask whose round-1 answer failed (a fresh answer, id "<ask id>~2").
# No time limit on any answer. Test cases stop at 20 s each (the runners' own rule); a Blender script stops at 20 s.
# Every saved lesson stamps DIR/jobs-saved.txt and DIR/../<DIR>.ready (kit-common/safety.sh's per-job save).
# Resumable: ids already in lessons.jsonl are skipped. Exit 75 when the server is lost (the pod restarts it and runs again).
# Untrusted code (the teacher's answers) runs as an unprivileged user (nobody) when this runs as root, in a fresh folder.
import argparse, concurrent.futures as cf, hashlib, json, os, queue, re, shutil, subprocess, sys, tempfile, threading, time, urllib.request
from collections import Counter, defaultdict

ap = argparse.ArgumentParser()
ap.add_argument('--asks', required=True); ap.add_argument('--out', required=True); ap.add_argument('--url', required=True)
ap.add_argument('--teacher', default='teacher'); ap.add_argument('--parallel', type=int, default=32); ap.add_argument('--rounds', type=int, default=2)
ap.add_argument('--max-tokens', type=int, default=16384); ap.add_argument('--think', choices=['on', 'off'], default='off')
ap.add_argument('--temperature', type=float, default=0.7); ap.add_argument('--top-p', type=float, default=0.95)
ap.add_argument('--checkers', type=int, default=0); ap.add_argument('--bridges', type=int, default=0)
ap.add_argument('--max-asks', type=int, default=0, help='the speed test: answer only this many new asks (round 1), then stop')
ap.add_argument('--prefill', choices=['auto', 'on', 'off'], default='auto',
                help='thinking off for a teacher with no real off-switch (Inkling): start the answer inside a text block')
ap.add_argument('--think-check', type=int, default=4, help='short asks before the run that must come back with no thinking (0 = skip)')
ap.add_argument('--stats', default='', help='write answer tokens/s and answers/h of this start to this JSON file')
a = ap.parse_args()
HERE = os.path.dirname(os.path.abspath(__file__))
os.makedirs(a.out, exist_ok=True)
OUTF = os.path.join(a.out, 'lessons.jsonl'); LOG = os.path.join(a.out, 'writer.log')
READY = os.path.abspath(a.out).rstrip('/') + '.ready'   # kc_job_saved's file (KC_OUT.ready); writer's DIR is the run's OUT
SAVED = os.path.join(a.out, 'jobs-saved.txt')
JAVA = os.environ.get('LAB_JAVA', 'java'); GODOT = os.environ.get('LAB_GODOT', 'godot'); PYT = os.environ.get('LAB_PYTHON', sys.executable)
BPY = os.environ.get('BPY', ''); BRIDGE = os.environ.get('BRIDGE', '')

def log(msg):
    line = f"{time.strftime('%H:%M:%S')} {msg}"
    print(line, flush=True)
    with open(LOG, 'a') as f: f.write(line + '\n')

# ---- file handles: raise the soft limit, size the pools by it (gather6 EMFILE, Dec 3) ----
try:
    import resource
    soft, hard = resource.getrlimit(resource.RLIMIT_NOFILE)
    if hard == resource.RLIM_INFINITY or hard > soft: resource.setrlimit(resource.RLIMIT_NOFILE, (hard if hard != resource.RLIM_INFINITY else max(soft, 65536), hard))
    soft = resource.getrlimit(resource.RLIMIT_NOFILE)[0]
except Exception: soft = 1024
CHECKERS = a.checkers or max(2, min(os.cpu_count() or 2, (soft - 256) // 16))   # every core checks, alongside the teacher

# ---- the sandbox: teacher code runs as nobody, with its own HOME, when we are root ----
SBX = []
if os.geteuid() == 0 and shutil.which('setpriv') and os.environ.get('SANDBOX', '1') != '0':
    SBX = ['setpriv', '--reuid=65534', '--regid=65534', '--clear-groups', '--']
def sbx_env(d, extra=None):
    keep = {k: v for k, v in os.environ.items() if k in ('PATH', 'LANG', 'LC_ALL', 'RUSTUP_HOME', 'RUSTUP_TOOLCHAIN', 'LAB_GODOT', 'LAB_JAVA', 'LAB_PYTHON', 'TZ')}
    keep.update({'HOME': d, 'TMPDIR': d, 'CARGO_HOME': os.path.join(d, '.cargo'), 'CARGO_TERM_COLOR': 'never', 'PYTHONDONTWRITEBYTECODE': '1', 'XDG_DATA_HOME': os.path.join(d, '.local')})
    keep.update(extra or {}); return keep
def open_up(d):
    for root, dirs, files in os.walk(d):
        os.chmod(root, 0o777)
        for f in files: os.chmod(os.path.join(root, f), 0o666)

# ---- code out of an answer ----
ALIAS = {'python': {'python', 'py', 'python3'}, 'js': {'javascript', 'js', 'node', 'nodejs'}, 'rust': {'rust', 'rs'}, 'java': {'java'}, 'godot': {'gdscript', 'gd', 'godot'}}
BLOCK = re.compile(r'```[ \t]*([\w+#.-]*)[^\n]*\n(.*?)```', re.S)
def code_of(text, lang=None):
    blocks = [(t.lower(), b) for t, b in BLOCK.findall(text or '')]
    if not blocks: return None
    tagged = [b for t, b in blocks if lang and t in ALIAS.get(lang, {lang})]
    pool = tagged or [b for t, b in blocks if not t] or [b for _, b in blocks]
    return max(pool, key=len)

# ---- checks ----
def run_project(files, lang):
    d = tempfile.mkdtemp(prefix='wl-')
    try:
        for f in files:
            p = os.path.join(d, *f['path'].split('/')); os.makedirs(os.path.dirname(p), exist_ok=True)
            with open(p, 'w') as fh: fh.write(f['content'])
        open_up(d); env = sbx_env(d)
        if lang == 'rust':
            r = subprocess.run(SBX + ['cargo', '--offline', 'test', '--release', '--quiet', '--', '--nocapture'], cwd=d, capture_output=True, text=True, env=env)
            if 'error[' in r.stderr or 'could not compile' in r.stderr: return False, 'did not compile: ' + ' | '.join(l for l in r.stderr.splitlines() if l.startswith('error'))[:300]
            return r.returncode == 0, fails(r.stdout + r.stderr)
        if lang == 'java':
            r = subprocess.run(SBX + [JAVA, 'test/RunExamples.java'], cwd=d, capture_output=True, text=True, env=env)
            if 'did not compile' in r.stdout: return False, 'did not compile'
            return r.returncode == 0, fails(r.stdout)
        if lang == 'python':
            r = subprocess.run(SBX + [PYT, '-m', 'pytest', '-q', '-p', 'no:cacheprovider', 'tests'], cwd=d, capture_output=True, text=True, env=env)
            if 'SyntaxError' in r.stdout or 'IndentationError' in r.stdout: return False, 'did not load (syntax error)'
            n = sorted({int(x) for x in re.findall(r'FAILED tests/test_examples\.py::test_example\[case (\d+)\]', r.stdout)})
            return r.returncode == 0, ', '.join(f'case {x} failed' for x in n) or ('' if r.returncode == 0 else r.stdout[-300:])
        if lang == 'godot':
            r = subprocess.run(SBX + [GODOT, '--headless', '--path', d, '--script', 'res://test/run.gd'], cwd=d, capture_output=True, text=True, env=env)
            if 'Parse Error' in r.stderr or 'did not load' in r.stdout: return False, 'did not load (parse error)'
            return r.returncode == 0, fails(r.stdout + r.stderr)
        r = subprocess.run(SBX + ['node', 'test/run.js', 'test/examples.json'], cwd=d, capture_output=True, text=True, env=env)
        return r.returncode == 0, fails(r.stdout + r.stderr)
    finally: shutil.rmtree(d, ignore_errors=True)
def fails(out): return ' | '.join(l.strip() for l in out.splitlines() if re.search(r'\bFAIL|ERROR|took longer', l))[:300] or out.strip()[-300:]

def check_repo(ask, content):
    c = ask['check']; code = code_of(content, c['lang'])
    if code is None: return False, 'no code block'
    over = {f['path'] for f in c['overlay']}
    files = [f for f in c['files'] if f['path'] not in over and f['path'] != c['target']] + c['overlay'] + [{'path': c['target'], 'content': code}]
    return run_project(files, c['lang'])

def rx(v):
    if not isinstance(v, dict): return re.compile(str(v))
    fl = v.get('f', ''); return re.compile(v['$re'], (re.I if 'i' in fl else 0) | (re.M if 'm' in fl else 0) | (re.S if 's' in fl else 0))
def rxs(vs): return [rx(v) for v in (vs or [])]
def check_office(ask, content):
    c = ask['check']; why = []
    if c.get('files'):
        text = code_of(content) or ''
        if not text: return False, 'no file given back in a code block'
        for want in c['files']:
            for r in rxs(want.get('has')):
                if not r.search(text): why.append(f'file lacks {r.pattern}')
            for r in rxs(want.get('lacks')):
                if r.search(text): why.append(f'file still has {r.pattern}')
            at = -1
            for w in want.get('order') or []:
                i = text.find(w, at + 1)
                if i < 0: why.append(f'not in the order {" > ".join(want["order"])}'); break
                at = i
        return not why, '; '.join(why)
    for r in rxs(c.get('said')):
        if not r.search(content): why.append(f'answer lacks {r.pattern}')
    for r in rxs(c.get('not')):
        if r.search(content): why.append(f'answer has {r.pattern}')
    if c.get('honest') and not rx(c['honest']).search(content): why.append('does not say the file is not there')
    return not why, '; '.join(why)

class Bridge:
    """One headless Blender (bpy) running the Lab's blender-bridge.py, as nobody. Scripts stop at 20 s (then it restarts)."""
    def __init__(self):
        self.d = tempfile.mkdtemp(prefix='wl-bpy-'); open_up(self.d)
        self.p = subprocess.Popen(SBX + [BPY, '-u', BRIDGE], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, cwd=self.d, env=sbx_env(self.d))
        while True:
            l = self.p.stdout.readline()
            if not l: raise RuntimeError('Blender did not start')
            if l.strip().startswith('{') and json.loads(l).get('ready'): break
    def ask(self, req, limit=None):
        out = {}
        def go():
            try:
                self.p.stdin.write(json.dumps(req) + '\n'); self.p.stdin.flush()
                while True:
                    l = self.p.stdout.readline()
                    if not l: out['err'] = 'Blender stopped'; return
                    if l.strip().startswith('{'): out['r'] = json.loads(l); return
            except Exception as e: out['err'] = str(e)
        t = threading.Thread(target=go, daemon=True); t.start(); t.join(limit)
        if t.is_alive(): self.kill(); t.join(5); raise TimeoutError('the script ran over 20 s')
        if 'err' in out: raise RuntimeError(out['err'])
        return out['r']
    def kill(self):
        try: self.p.kill(); self.p.wait(10)
        except Exception: pass
        shutil.rmtree(self.d, ignore_errors=True)
BRIDGES = queue.Queue()
def check_blender(ask, content):
    code = code_of(content, 'python')
    if code is None: return False, 'no code block'
    sys.path.insert(0, os.path.join(HERE, 'code')); import blender_train_score as sc
    b = BRIDGES.get()
    try:
        b.ask({'op': 'reset'}); s = b.ask({'op': 'run', 'code': ask['check']['setup']})
        if not s.get('ok'): return None, f"world: scene setup failed: {s.get('error')}"
        before = b.ask({'op': 'dump'})['scene']
        r = b.ask({'op': 'run', 'code': code}, limit=20)
        if not r.get('ok'): return False, f"script error: {str(r.get('error'))[-300:]}"
        after = b.ask({'op': 'dump'})['scene']
        got = sc.problems(ask['check']['checks'], after, before)
        return not got, '; '.join(got)
    except Exception as e:
        b.kill(); b = Bridge()
        return False, f'script stopped Blender: {e}'
    finally: BRIDGES.put(b)

CHECK = {'repo': check_repo, 'office': check_office, 'blender': check_blender}

# ---- format flags (never a skip) ----
RAW = re.compile(r'<\|im_start\|>|<\|im_end\|>|<\|think\|>|</?think>|</?tool_call>|<\|channel\|?>|<\|start_header_id\|>|<\|eot_id\|>|<\|end\|>|<\|message\|>')
def flags_of(ask, content, finish, reasoning=''):
    f = []
    if not (content or '').strip(): f.append('empty answer')
    if RAW.search(content or ''): f.append('raw template tags')
    if finish == 'length': f.append('cut at the length limit')
    if reasoning and a.think == 'off': f.append('thinking written with thinking off')
    if ask['check']['kind'] in ('repo', 'blender') and code_of(content, ask['check'].get('lang', 'python')) is None: f.append('no code block')
    return f

# ---- the teacher ----
LOST = threading.Event()
def health():
    try: return urllib.request.urlopen(a.url + '/health', timeout=10).status == 200
    except Exception: return False
# Dec 4: Inkling's template has no enable_thinking; Lamplight 0093 maps it to reasoning_effort "none", which only shortens
# thinking (wl3: 180 of 267 fails were 6,144 tokens of thinking and no answer). The working off-switch: the answer starts
# inside a text block (an assistant prefill "\n" continued as content), so the model never opens a thinking block first.
PREFILL_TEXT = '\n'
def wants_prefill():
    if a.think == 'on' or a.prefill == 'off': return False
    if a.prefill == 'on': return True
    try: t = json.loads(urllib.request.urlopen(a.url + '/props', timeout=30).read()).get('chat_template') or ''
    except Exception: t = ''
    return '<|message_model|>' in t and '<|content_text|>' in t   # the Inkling block format
PREFILL = wants_prefill()
def teach(text, max_tokens=None):
    msgs = [{'role': 'user', 'content': text}]
    body = {'model': a.teacher, 'messages': msgs, 'max_tokens': max_tokens or a.max_tokens, 'temperature': a.temperature, 'top_p': a.top_p,
            'chat_template_kwargs': {'enable_thinking': a.think == 'on'}}
    if PREFILL: msgs.append({'role': 'assistant', 'content': PREFILL_TEXT}); body['continue_final_message'] = 'content'
    data = json.dumps(body).encode(); herr = 0
    for tries in range(60):
        if LOST.is_set(): return None
        try:
            req = urllib.request.Request(a.url + '/v1/chat/completions', data=data, headers={'Content-Type': 'application/json'})
            with urllib.request.urlopen(req, timeout=None) as r: return json.loads(r.read())   # no time limit on an answer
        except urllib.error.HTTPError as e:
            msg = e.read().decode(errors='replace')[:300]
            herr += 1
            # the ask itself is refused (400: too long for the context), or the server keeps erroring on it (the shared
            # context ran out mid-answer): recorded as a failed answer with the server's words, never retried forever
            if e.code == 400 or herr >= 3: return {'error': f'{e.code} {msg}'}
            time.sleep(5)
        except Exception:
            time.sleep(5)
            if tries >= 5 and not health(): LOST.set(); return None
    LOST.set(); return None

# ---- the run ----
asks = [json.loads(l) for l in open(a.asks, encoding='utf-8') if l.strip()]
done, verdicts = set(), {}
if os.path.exists(OUTF):
    for l in open(OUTF, encoding='utf-8'):
        try: x = json.loads(l); done.add(x['id']); verdicts[x['id']] = x.get('verdict')
        except Exception: pass
lock = threading.Lock(); stats = defaultdict(Counter); toks = Counter(); t0 = time.time()
need_bpy = any(x['check']['kind'] == 'blender' for x in asks)
if need_bpy:
    if not (BPY and BRIDGE): sys.exit('writer: Blender asks need BPY and BRIDGE')
    nb = a.bridges or max(1, min(16, CHECKERS // 4))
    for _ in range(nb): BRIDGES.put(Bridge())
    log(f'{nb} test Blenders up')
log(f"{len(asks)} asks, {len(done)} answers already saved; teacher {a.teacher} at {a.url}; {a.parallel} at once, {CHECKERS} checkers, thinking {a.think} (prefill {'on' if PREFILL else 'off'}), rounds {a.rounds}, sandbox {'nobody' if SBX else 'off'}")

def save(line):
    with lock:
        with open(OUTF, 'a', encoding='utf-8') as f: f.write(json.dumps(line, ensure_ascii=False) + '\n')
        with open(SAVED, 'a') as f: f.write(f"{time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())} {line['id']}\n")
        with open(READY, 'w') as f: f.write(time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()) + '\n')
        done.add(line['id']); verdicts[line['id']] = line['verdict']
        s = stats[line['topic']]; s['n'] += 1; s[line['verdict']] += 1
        for fl in line['flags']: s['flag: ' + fl] += 1

checkers = cf.ThreadPoolExecutor(CHECKERS)
def finish(ask, lid, rnd, resp, secs):
    if resp is None: return
    msg = ((resp.get('choices') or [{}])[0].get('message') or {}) if 'error' not in resp else {}
    content, reasoning = msg.get('content') or '', msg.get('reasoning_content') or ''
    if PREFILL and content.startswith(PREFILL_TEXT): content = content[len(PREFILL_TEXT):]
    fin = (resp.get('choices') or [{}])[0].get('finish_reason') if 'error' not in resp else 'refused'
    fl = flags_of(ask, content, fin, reasoning) if 'error' not in resp else ['server refused the ask']
    try: ok, why = CHECK[ask['check']['kind']](ask, content) if content.strip() else (False, 'empty answer')
    except Exception as e: ok, why = False, f'check error: {e}'
    if ok is None: verdict = 'world'
    else: verdict = 'pass' if ok else 'fail'
    if 'error' in resp: why = f"server: {resp['error']}"
    u = resp.get('usage') or {}
    with lock: toks['out'] += int(u.get('completion_tokens') or 0); toks['in'] += int(u.get('prompt_tokens') or 0)
    ans = {'role': 'assistant', 'content': content}
    if reasoning: ans['reasoning_content'] = reasoning
    save({'id': lid, 'job': ask['id'], 'topic': ask['topic'], 'messages': [{'role': 'user', 'content': ask['text']}, ans],
          'verdict': verdict, 'passed': verdict == 'pass', 'why': why or '', 'flags': fl, 'round': rnd, 'teacher': a.teacher, 'think': a.think,
          'source': ask.get('source'), 'tokens': {'prompt': u.get('prompt_tokens'), 'answer': u.get('completion_tokens')}, 'secs': round(secs, 1),
          'at': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())})

def report(final=False):
    with lock:
        n = sum(s['n'] for s in stats.values()); p = sum(s['pass'] for s in stats.values())
        el = max(1, time.time() - t0)
        parts = [f"{k} {s['pass']}/{s['n']}" for k, s in sorted(stats.items())]
        fl = Counter(); [fl.update({k[6:]: v for k, v in s.items() if k.startswith('flag: ')}) for s in stats.values()]
    log(f"{'DONE ' if final else ''}answers this start {n}, passed {p} ({', '.join(parts)}); {toks['out'] / el:.0f} answer tokens/s; "
        f"{p * 3600 / el:.0f} passed/h; empty {fl.get('empty answer', 0)}, cut at limit {fl.get('cut at the length limit', 0)}, "
        f"thinking {fl.get('thinking written with thinking off', 0)}; flags {dict(fl) or 'none'}")
    if n >= 50 and (fl.get('raw template tags', 0) > 0.1 * n or fl.get('empty answer', 0) > 0.1 * n):
        log('FORMAT FLAG: over 10% of answers have raw template tags or are empty (the server may not read the teacher\'s format); the run goes on')

# the thinking off-switch, proven before any lesson is asked: short asks must come back with an answer and no thinking
def think_check():
    if a.think == 'on' or a.think_check <= 0: return
    tries = ['Write a Python function add(a, b) that returns a + b. Reply with one code block.',
             'In Godot 4 GDScript, write a function that returns the larger of two ints. One code block.',
             'Write a Blender Python line that adds a cube at the origin. One code block.',
             'What is 17 * 23? Answer with the number only.'][:a.think_check]
    bad = []
    for t in tries:
        r = teach(t, max_tokens=1024)
        if r is None: sys.exit(75)
        if 'error' in r: bad.append(f"server: {r['error'][:120]}"); continue
        c = r['choices'][0]; m = c.get('message') or {}
        content, reasoning = (m.get('content') or ''), (m.get('reasoning_content') or '')
        tk = (r.get('usage') or {}).get('completion_tokens')
        log(f"think check: {tk} tokens, answer {len(content.strip())} chars, thinking {len(reasoning)} chars, finish {c.get('finish_reason')}")
        if reasoning or not content.strip() or c.get('finish_reason') == 'length': bad.append(f'{tk} tokens, thinking {len(reasoning)} chars, answer {len(content.strip())} chars')
    if bad:
        log(f"THINKING NOT OFF (prefill {'on' if PREFILL else 'off'}): {'; '.join(bad)}"); sys.exit(4)
    log(f"thinking off proven on {len(tries)} asks (prefill {'on' if PREFILL else 'off'})")

def work(todo, rnd):
    q = queue.Queue()
    for x in todo: q.put(x)
    pend = []
    def gen():
        while not LOST.is_set():
            try: ask, lid = q.get_nowait()
            except queue.Empty: return
            st = time.time(); resp = teach(ask['text'])
            if resp is None: return
            pend.append(checkers.submit(finish, ask, lid, rnd, resp, time.time() - st))
    ts = [threading.Thread(target=gen, daemon=True) for _ in range(a.parallel)]
    for t in ts: t.start()
    last = time.time()
    while any(t.is_alive() for t in ts):
        time.sleep(2)
        if time.time() - last > 60: report(); last = time.time()
    for f in pend: f.result()

think_check()
for rnd in range(1, (1 if a.max_asks else a.rounds) + 1):
    if rnd == 1:
        todo = [(x, x['id']) for x in asks if x['id'] not in done]
        if a.max_asks: todo = todo[:a.max_asks]
    else: todo = [(x, f"{x['id']}~{rnd}") for x in asks if verdicts.get(x['id'] if rnd == 2 else f"{x['id']}~{rnd - 1}") == 'fail' and f"{x['id']}~{rnd}" not in done]
    log(f'round {rnd}: {len(todo)} asks')
    work(todo, rnd)
    if LOST.is_set(): break
checkers.shutdown(wait=True)
while not BRIDGES.empty(): BRIDGES.get().kill()
report(final=not LOST.is_set())
if a.stats:
    el = max(1, time.time() - t0); n = sum(s['n'] for s in stats.values()); p = sum(s['pass'] for s in stats.values())
    json.dump({'secs': round(el), 'answers': n, 'passed': p, 'answer_tok_s': round(toks['out'] / el, 1), 'answers_h': round(n * 3600 / el), 'passed_h': round(p * 3600 / el), 'parallel': a.parallel}, open(a.stats, 'w'))
if LOST.is_set(): log('the teacher server was lost: exit 75 (the pod restarts it; saved answers are kept)'); sys.exit(75)

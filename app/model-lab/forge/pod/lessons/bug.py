"""bug.py (Dec 23 2026): real bug fixes from SWE-rebench V2.1, without Docker (term.py's boxes). A job's public image is unpacked, the project's new tests are put in
and committed, and it is used only if, in this box, the named tests fail before the project's own fix and pass after it. The model then works in a copy of
the box as it was before the fix. Its change is taken out as a diff, without anything it did to tests, put on a fresh copy, and the tests decide."""
import json, os, re, shutil, subprocess, sys, threading, time
import term
LIMIT = int(os.environ.get('BUG_SECS', '480')); STEP = 300   # seconds: one run of a project's tests; one command of the model
SLOTS = threading.BoundedSemaphore(int(os.environ.get('PREP_SLOTS', '6'))); NOTE = threading.Lock(); TALLY = {'ok': 0, 'out': 0}
GIT = ['git', '-c', 'user.name=you', '-c', 'user.email=you@localhost', '-c', 'safe.directory=*', '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'commit.gpgsign=false', '-c', 'core.quotePath=false']
TEST = re.compile(r'(^|/)(tests?|__tests__|specs?|test[-_]?data|test[-_]?fixtures?|fixtures|testing|[\w.]+[._]Tests?)/|_tests?\.\w+$|\.(test|spec|cy)\.\w+$|(^|/)(test_|conftest)[^/]*$|(^|/)tests?\.py$|(Tests?|Spec|IT|Suite)\.(java|kt|kts|cs|swift|scala|php|groovy)$|_spec\.\w+$|\.snap$', re.I)
SETUP = re.compile(r'(^|/)(pyproject\.toml|setup\.(py|cfg)|tox\.ini|pytest\.ini|noxfile\.py|sitecustomize\.py|[^/]*\.pth|go\.(mod|sum|work)|tsconfig[^/]*\.json|\.babelrc[^/]*|babel\.config[^/]*|package\.json|jest\.config[^/]*|vitest\.config[^/]*|\.mocharc[^/]*|Cargo\.toml|build\.rs|pom\.xml|[^/]*\.gradle(\.kts)?|gradle\.properties|phpunit[^/]*|composer\.json|Package\.swift|[^/]*\.(cs|fs)proj|Directory\.Build\.[^/]*|build\.sbt|mix\.exs|pubspec\.yaml|Makefile[^/]*|GNUmakefile|CMakeLists\.txt|[^/]*\.mk)$|(^|/)(\.cargo|\.mvn|gradle|\.github)/')
JOBS = str(max(4, int(os.environ.get('POD_THREADS') or os.cpu_count() or 4) // 4))   # compilers one box may start at once: many boxes build side by side, and C++ takes about 1 GB each. nproc in a box says this number
touched = lambda t: {l[6:].split('\t')[0] for l in t.splitlines() if l[:6] in ('+++ b/', '--- a/')}
def tests(b, task):
    """({test: held}, what the run said). The job's own script runs the tests in the box; the log is read out here, where nothing in the box can touch the grader"""
    if os.path.isdir(task + '/grade'): import seed; return seed.tests(b, task)   # an outside job: its run.sh says yes or no
    b.plain('rm', '-rf', b.root + '/tests', b.root + '/logs/verifier'); b.plain('mkdir', '-p', b.root + '/logs/verifier'); b.put(task + '/tests', '/tests')
    rc, o = b.cmd(['bash', '/tests/test.sh'], limit=LIMIT); p = b.real('/logs/verifier/test_output.log'); q = b.top + '/report.json'
    if rc is None: return None, f'the tests ran past {LIMIT} seconds'
    if not os.path.isfile(p) or os.path.islink(p): return None, 'no test output: ' + o[-300:]
    r = subprocess.run([sys.executable, '-I', os.path.abspath(task) + '/tests/grade.py', os.path.abspath(task) + '/tests/config.json', p, q], capture_output=True, text=True, timeout=120)
    try: j = json.load(open(q)); os.remove(q)
    except (OSError, ValueError): return None, 'the grader failed: ' + r.stderr[-300:]
    t = open(p, encoding='utf-8', errors='replace').read(); e = [l.strip()[:200] for l in t.splitlines() if re.search(r'\berror\b|not permitted|denied|unable to', l, re.I)][:4]; return {**j['pass_to_pass'], **j['fail_to_pass']}, ' / '.join(e) + ' ... ' + t[-400:]
def ready(j, tasks, uid):
    if j.get('seed'): import seed; return seed.ready(j, tasks, uid)   # an outside job from the public dataset
    if j.get('crash'): import crash; return crash.ready(j, tasks, uid)   # a memory bug in C or C++, not tests
    if j.get('proven'): import hist; return hist.proven(j, tasks, uid)   # proven before the machine was rented (prove.py)
    if j.get('plant'): import plant; return plant.ready(j, tasks, uid)   # one small mistake put into a ready image's project, labelled as planted
    if j.get('hist'): import hist; return hist.ready(j, tasks, uid)   # one of many old fixes from a ready image's own history
    if j.get('mined'): import mined; return mined.ready(j, tasks, uid)   # a fix from a big project's own history
    """(where the prepared box is, '') or (None, why this job can't be used here); fills in the tests that count on this pod"""
    task = f"{tasks}/{j['key']}"; p = f"{term.STORE}/prep/{j['key']}"; os.makedirs(f'{term.STORE}/prep', exist_ok=True); b = None; t0 = time.time()
    try:
        if os.path.exists(p + '.ok'): m = json.load(open(p + '.ok')); j.update(target=m['target'], keep=m['keep']); return p, ''
        with SLOTS:
            b, note = term.build(task, uid); b.put(task + '/tests/test.patch', '/tmp/new-tests.patch')
            rc, o = b.cmd([*GIT, 'log', '--all', '--format=%H', '--not', 'HEAD'], limit=60)
            if rc or o.strip(): raise RuntimeError('the history holds later commits, or git does not run: ' + o[-200:])
            rc, o = b.cmd([*GIT, 'apply', '--whitespace=nowarn', '--exclude=*.zip', '--exclude=*.tgz', '--exclude=*.tar.gz', '/tmp/new-tests.patch'], limit=120)
            if rc: raise RuntimeError('the new tests do not go in: ' + o[-200:])
            b.plain('rm', '-f', b.root + '/tmp/new-tests.patch'); new = sorted(x for x in touched(open(task + '/tests/test.patch', encoding='utf-8', errors='replace').read()) if os.path.lexists(b.real(x)))
            for i in range(0, len(new), 50): b.cmd([*GIT, 'add', '-f', '--', *new[i:i + 50]], limit=60)
            b.cmd([*GIT, 'add', '-u'], limit=120); rc, o = b.cmd([*GIT, 'commit', '-q', '--no-verify', '-m', 'Add tests'], limit=120)
            if rc: raise RuntimeError('commit: ' + o[-200:])
            base = b.cmd([*GIT, 'rev-parse', 'HEAD'], limit=30)[1].strip().splitlines()[-1]; loose = [x for x in b.cmd([*GIT, 'ls-files', '-o', '--exclude-standard'], limit=120)[1].splitlines() if x]
            json.dump({'env': b.env, 'cwd': b.cwd, 'notes': note, 'base': base, 'loose': loose[:5000]}, open(p + '.json', 'w')); b.save(p, own=True); term.done_with(term.ref_of(task))
            b = term.fresh(p, uid); before, o = tests(b, task)
            if before is None and 'ran past' in o: raise RuntimeError('before the fix ' + o)
            b = term.fresh(p, uid); b.put(task + '/solution', '/solution'); rc, x = b.cmd(['bash', '/solution/solve.sh'], limit=120); b.plain('rm', '-rf', b.root + '/solution'); after, o = tests(b, task)
            if after is None: raise RuntimeError('after the fix ' + o)
            miss = [x for x in j['target'] if not after.get(x)]; t = [x for x in j['target'] if not (before or {}).get(x)]; keep = [x for x in j['keep'] if after.get(x)]
            if miss: raise RuntimeError(f"{len(miss)} of {len(j['target'])} fix tests still fail with the project's own fix: {o}")
            if not t: raise RuntimeError('its tests pass before the fix')
            if len(keep) < .9 * len(j['keep']): raise RuntimeError(f"only {len(keep)} of {len(j['keep'])} other tests hold here: {o}")
        j.update(target=t, keep=keep); json.dump({'target': t, 'keep': keep}, open(p + '.ok', 'w'))
        with NOTE: TALLY['ok'] += 1
        print(f"ready {j['key']} {time.time() - t0:.0f} s, {len(t)} tests fail before the fix and pass after it, {len(keep)} others hold", flush=True); return p, ''
    except Exception as e:
        with NOTE: TALLY['out'] += 1
        print(f"out {j['key']} {type(e).__name__} {str(e)[:500]}".replace('\n', ' '), flush=True); drop(j); return None, str(e)[:300]
    finally:
        if b: b.close()
def drop(j): p = f"{term.STORE}/prep/{j['key']}"; shutil.rmtree(p, ignore_errors=True); [os.remove(p + x) for x in ('.json', '.ok', '.own') if os.path.exists(p + x)]
def box(p, uid): b = term.fresh(p, uid); b.limit = STEP * (3 if os.path.exists(b.real('/usr/local/bin/rebuild')) else 1); return b   # a C++ project can take minutes to build
def judge(b, j, tasks, p):
    if j.get('crash'): import crash; return crash.judge(b, j, tasks, p)   # a memory bug in C or C++, not tests
    if j.get('mined'): import mined; return mined.judge(b, j, tasks, p)   # a fix from a big project's own history
    """(passed, why, the change)"""
    task = f"{tasks}/{j['key']}"; m = json.load(open(p + '.json')); gold = touched(open(task + '/solution/gold.patch', encoding='utf-8', errors='replace').read())
    b.cmd(['rm', '-f', '.git/index.lock'], limit=30); rc, o = b.cmd([*GIT, 'add', '-A'], limit=180); rc2, names = b.cmd([*GIT, 'diff', '--cached', '--name-only', '--no-renames', m['base']], limit=120)
    if rc or rc2: return False, 'git no longer works in the project: ' + (o + names)[-200:], ''
    names = [x for x in names.splitlines() if x and x not in set(m['loose'])]; src = [x for x in names if x in gold or not TEST.search(x)]
    if not src: return False, 'no source file changed', ''
    if j.get('planted') and j['planted']['file'] not in src: return False, 'the planted mistake was not touched', ''
    if bad := [x for x in src if SETUP.search(x) and x not in gold]: return False, 'changed the build or test setup: ' + ', '.join(bad[:3]), ''
    if len(src) > 60: return False, f'changed {len(src)} files', ''
    rc, o = b.cmd([*GIT, 'diff', '--cached', '--binary', '--no-renames', '--no-ext-diff', '--no-textconv', '--output=/tmp/agent.diff', m['base'], '--', *src], limit=120); q = b.real('/tmp/agent.diff')
    if rc or not os.path.isfile(q) or not 0 < os.path.getsize(q) < 4e5: return False, 'the change is empty or too large', ''
    d = open(q, 'rb').read(); n = term.fresh(p, b.uid); s = n.top + '/agent.diff'; open(s, 'wb').write(d); n.put(s, '/tmp/agent.diff'); rc, o = n.cmd([*GIT, 'apply', '--whitespace=nowarn', '/tmp/agent.diff'], limit=120); d = d.decode('utf-8', 'replace')
    if rc: return False, 'the change does not go on a fresh copy: ' + o[-200:], d
    ok, o = tests(n, task)
    if ok is None: return False, o[:300], d
    miss = [x for x in j['target'] if not ok.get(x)]; broke = [x for x in j['keep'] if not ok.get(x)]
    if miss or broke:   # what the tests said when they failed a change, so that a wrong no can be found later
        try: L = os.environ.get('OUT', '/tmp') + '/judge-logs'; os.makedirs(L, exist_ok=True); open(f"{L}/{j['key']}-{time.time_ns()}.log", 'w').write(f"{miss[:20]} {broke[:20]}\n" + open(n.real('/logs/verifier/test_output.log'), encoding='utf-8', errors='replace').read()[-60000:])
        except OSError: pass
    if (miss or broke) and j.get('proven'):   # does the test change its mind about the same change? Then it can't judge anything
        again, _ = tests(n, task); flips = [x for x in miss + broke if (again or {}).get(x)]
        if flips: return False, f"random tests, no verdict: {', '.join(flips[:5])[:200]}", d
    return not miss and not broke, (f"{len(miss)} of {len(j['target'])} fix tests still fail" if miss else '') + (f'; {len(broke)} other tests broke' if broke else ''), d
def prompt(j):
    if j.get('seed'): import seed; return seed.prompt(j)   # an outside job from the public dataset
    if j.get('crash'): import crash; return crash.prompt(j)   # a memory bug in C or C++, not tests
    if j.get('mined'): import mined; return mined.prompt(j)   # a fix from a big project's own history
    t = ', '.join(j['target'][:8]) + (f" and {len(j['target']) - 8} more" if len(j['target']) > 8 else '')
    return f"The project in {j['cwd']} ({j['repo']}) has this bug:\n\n{j['issue']}\n\nPlease find the cause and fix it in the source. {'The tests in ' + ', '.join(j['test_files'][:8]) if j['test_files'] else 'Its tests'} already describe the right behaviour; these fail today: {t}.\n\nThe project's tests run from {j['cwd']} with:\n{j['test_cmd']}\n\nDon't change the tests or the build setup. Run the tests when you're done, then tell me what was wrong and what you changed."

"""prove.py BASES TASKS JOBS.jsonl OUT.jsonl (Dec 24 2026): proves bug jobs before any machine is rented. One ready-made image at a time: its project is set up once, then its
old fixes and many small planted mistakes are tried in that one box. A test counts only if it fails every time with the bug (three runs) and holds every time without it
(three runs for planted mistakes, two for old fixes). Tests that ever change their mind on their own are left out for the whole project."""
import contextlib, difflib, json, os, random, re, subprocess, sys, time
import bug, hist, plant, term
SKIP = {'elixir': r'"""[\s\S]*?"""|~[sS]"""', 'julia': r'"""[\s\S]*?"""|#=[\s\S]*?=#', 'clojure': r'"(?:\\.|[^"\\])*"', 'ocaml': r'\(\*[\s\S]*?\*\)', 'lua': r'--\[\[[\s\S]*?\]\]', 'python': r'"""[\s\S]*?"""'}; CLIKE = r'/\*[\s\S]*?\*/|"""[\s\S]*?"""'
def words(text, lang):
    """the lines that lie inside a comment or a text of several lines: a change there is no bug"""
    out = set()
    for m in re.finditer(SKIP.get(lang, CLIKE), text):
        a, b = text.count('\n', 0, m.start()), text.count('\n', 0, m.end())
        if b > a: out |= set(range(a, b + 1))
    return out
NAME = re.compile(r'(?<![\w.:@$"\'])[a-z_][A-Za-z0-9_]{2,}(?![\w(:"\'])')
def sites(text, lang):
    """(kind, first line, last line, new lines): every small mistake this file offers"""
    L = text.split('\n'); no = words(text, lang); out = [('drop' if n is None else 'flip', i, i, [] if n is None else [n]) for i, n in plant.sites(text, lang) if i not in no]
    for i, l in enumerate(L):
        if i in no or plant.NOTE.match(l) or len(l) > 160 or not l.strip(): continue
        m = re.match(r'^(\s*)(if|when|unless|guard)\b.*(\{|then|do)\s*$', l)   # a check that was forgotten
        if m:
            e = next((k for k in range(i + 1, min(i + 5, len(L))) if re.match(re.escape(m[1]) + r'(end|\})\s*;?\s*$', L[k])), None)
            if e: out += [('check', i, e, [])] * 2
        q = re.sub(r'"[^"]*"|\'[^\']*\'', lambda m: ' ' * len(m[0]), l)
        for m in re.finditer(r'\((\w+), (\w+)\)', q):   # two arguments in the wrong order
            if m[1] != m[2] and not re.search(r'\b(def\w*|fun|func|function|let|fn)\b', l): out.append(('order', i, i, [f'{l[:m.start()]}({m[2]}, {m[1]}){l[m.end():]}']))
        for m in list(re.finditer(r'(?<![\w.])\d{1,3}(?![\w.])', q))[:2]: out.append(('number', i, i, [l[:m.start()] + str(int(m[0]) + 1) + l[m.end():]]))
        near = [x for x in NAME.findall('\n'.join(L[max(0, i - 12):i + 6])) if x not in KEY]; here = [m for m in NAME.finditer(q) if m[0] not in KEY and near.count(m[0]) > 1]   # the wrong variable
        if here and '=' in l:
            m = here[-1]; other = sorted({x for x in near if x != m[0] and near.count(x) > 1})
            if other: out.append(('variable', i, i, [l[:m.start()] + other[i % len(other)] + l[m.end():]]))
    return out
KEY = set('and not local then else elseif end function return nil true false let var val fun func def defp when case cond with for while loop recur import module struct mutable const final static void int char bool double float string null this self super new class enum type switch break continue default try catch throw throws raise rescue after begin match rec open using where guard override private public internal protected async await yield late required extends implements get set out inout some any'.split())
RAN = re.compile(r'\b(\d+)(?: \w+)? (?:tests?|examples?|specs?|assertions?|test cases?|checks?|passed|passing|successful|successes|ok)\b|[Tt]ests? run: *(\d+)|\bRan (\d+)|\bTests?: *(\d+)|[Tt]otal(?: [Tt]ests?)?: *(\d+)|\bPASSED\W+(\d+)|tests failed out of (\d+)|^\d\d:\d\d \+(\d+)|^\S[^|]*\|(?: +\d+)*? +(\d+) +[\dm.]+s$', re.I)
def ran(log):
    """how many tests the run says it ran, for a project whose test names our reader can't read; 0 when it does not say"""
    return max([int(next(x for x in m if x)) for l in log if len(l) < 400 for m in RAN.findall(l)] or [0])
def run(b, task): r, o = bug.tests(b, task); return r or {}, o
SRC = {'lua': r'\.(lua|moon|fnl|tl)$', 'clojure': r'\.clj[cs]?$', 'ocaml': r'\.ml[iyl]?$', 'dart': r'\.dart$', 'kotlin': r'\.kt$', 'julia': r'\.jl$', 'elixir': r'\.exs?$', 'swift': r'\.swift$', 'rust': r'\.rs$', 'php': r'\.php$', 'java': r'\.java$', 'c': r'\.[ch]$', 'cpp': r'\.(cc|cpp|cxx|h|hpp|hh|hxx|inl|ipp)$', 'scala': r'\.scala$', 'csharp': r'\.cs$', 'go': r'\.go$', 'js': r'\.[cm]?jsx?$', 'ts': r'\.[cm]?tsx?$', 'python': r'\.py$'}
T = re.compile(r'(^|/)(unit)?[_-]?(tests?|specs?|testing)([_-]\w+)?/|(^|/)src/\w*[tT]est\w*/|(^|/)test_|_(test|spec)s?\.\w+$|[tT]ests?\.\w+$|Spec\.\w+$|(^|/)Tests/')
FIX = re.compile(r'\b(fix(es|ed|ing)?|bug|crash|regress\w*|overflow|incorrect(ly)?|wrong(ly)?|leak|race|deadlock|out[- ]of[- ]bounds|segfault|corrupt\w*|undefined behaviou?r|uninit\w*|broken|handle|properly|correct(ly)?)\b', re.I); NO = re.compile(r'\b(typo|docs?|readme|warnings?|compile error|build|ci|format(ting)?|lint|comment|revert|sync|flaky|bump|deps|release|changelog)\b', re.I)
def fixes(b, j, most=80):
    """the project's own fixes that came with tests, newest first, from the history in its image; not those in used.txt (written already) """
    out = []; u = os.path.dirname(os.path.abspath(__file__)) + '/data/used.txt'; used = set(open(u).read().split()) if os.path.exists(u) else set(); rc, o = b.cmd([*bug.GIT, 'log', '--no-merges', '--no-renames', '--numstat', '--date=short', '-n', '6000', '--format=%x01%H%x00%ad%x00%s%x02'], limit=280)
    for x in (o or '').split('\x01')[1:]:
        if '\x02' not in x: continue
        h, st = x.split('\x02', 1); H, D, t = h.split('\0', 2); f = [y.split('\t') for y in st.strip().splitlines() if y.count('\t') == 2]
        if len(out) >= most: break
        if not FIX.search(t) or NO.search(t) or H in used: continue
        s = [y for y in f if re.search(SRC[j['level']], y[2]) and not T.search(y[2])]; q = [y[2] for y in f if T.search(y[2])]; m = sum(int(c) + int(d) for c, d, _ in s if c != '-')
        if s and q and len(f) <= 15 and len(s) <= 5 and 2 <= m <= 80: out.append({'key': f"hist-{j['repo'].replace('/', '__').lower()}-{H[:10]}", 'fix': H, 'date': D, 'src': [y[2] for y in s], 'test_files': q, 'lines': m, 'title': t[:160]})
    return out
def gold(f, a, b): return ''.join(x if x.endswith('\n') else x + '\n\\ No newline at end of file\n' for x in difflib.unified_diff(a.splitlines(True), b.splitlines(True), 'a/' + f, 'b/' + f))
def clock(): return f'{time.time() - T0:.0f} s'
def planted(j, task, uid, want, secs, note):
    ref = j['image']; R = random.Random(j['repo']); G = bug.GIT; b, _ = term.build(task, uid); out = []; t0 = time.time(); kinds = {}
    try:
        hist.must(b.cmd([*G, 'reset', '-q', '--hard'], limit=120), 'reset')
        base = [run(b, task)]; t1 = time.time() - t0; good = {x for x, y in base[0][0].items() if y}
        said = ran(hist.log(b)); only = hist.WHOLE in good and len(good - {hist.WHOLE}) < 3 and (said >= 5 or good == {hist.WHOLE} and len(base[0][0]) < 3 and j['level'] == 'ocaml')   # no test names we can read, but the run says how many it ran: then the whole run is the one test there is
        if len(good - {hist.WHOLE}) < 3 and not only:
            try: open(f"/p/logs/{re.sub(chr(92) + 'W', '_', j['repo'])}.base", 'w').write('\n'.join(hist.log(b))[-20000:])
            except OSError: pass
            return [], f'its own tests do not run ({len(good)} hold): ' + ' '.join(base[0][1][-160:].split())
        t0 = time.time(); base += [run(b, task), run(b, task)]; t = (time.time() - t0) / 2; good = {x for x in good if all(r.get(x) for r, _ in base)}; plain = hist.log(b); shaky = set().union(*[set(r) for r, _ in base]) - good; n0 = len(good); note(f'{len(good)} tests hold three times, {len(shaky)} do not; {t1:.0f} s the first time, {t:.0f} s after it')
        if len(good - {hist.WHOLE}) < 3 and not only or not good: return [], 'too few tests hold every time'
        bug.LIMIT = int(max(40, t1 * 1.3, 4 * t))   # a run that hangs is a miss, and should not cost minutes
        if t > 60: return [], f'one run of its tests takes {t:.0f} s'
        src = [x for x in b.cmd([*G, 'ls-files'], limit=60)[1].splitlines() if re.search(j['source_re'], x) and not re.search(j['test_re'], x) and not bug.TEST.search(x) and not re.search(r'(^|/)(docs?|examples?|bench\w*|vendor|third_party|node_modules|scripts?|tools?)/', x)]; P = []
        if m := re.match(r'cd (\S+) && ', j.get('test_cmd') or ''): src = [x for x in src if x.startswith(m[1].strip('/') + '/')] or src   # one package of several: its tests rarely see the others
        for f in src:
            try: x = open(b.real(f), encoding='utf-8').read()
            except (OSError, ValueError): continue
            if len(x) < 400000: S = sites(x, j['level']); R.shuffle(S); P += [(f, s) for s in S[:max(60, 300 // len(src))]]
        R.shuffle(P); seen = 0
        for f in list(dict.fromkeys(f for f, _ in P))[:5]:   # is this source built and loaded by the tests at all?
            x = open(b.real(f), encoding='utf-8').read(); hist.write(b, f, ')]} this is broken on purpose ((\n' + x); v, _ = run(b, task); hist.write(b, f, x); seen += any(not v.get(z) for z in good)
            if seen: break
        if P and not seen: return [], 'its tests do not see its source: files broken outright change nothing'
        run(b, task)   # built whole again
        t1 = time.time(); runs = 0; lim = bug.LIMIT; bug.LIMIT = max(300, 8 * lim); n0 = len(good)   # slow is not broken
        with busy():   # the healthy code again and again on a crowded machine: a test that only fails when it is slow has to go before it can judge anything
            while runs < HEALTHY and (runs < 5 or time.time() - t1 < 300):
                v, o = run(b, task); runs += 1; lost = {z for z in good if not v.get(z)}; shaky |= lost; good -= lost; RANDOM.update(lost)
                if len(good - {hist.WHOLE}) < 1 and not (only and good): return [], 'its own tests do not run steadily on a crowded machine: ' + o[-120:]
        bug.LIMIT = lim; note(f'{n0 - len(good)} of {n0} tests failed at least once in {runs} crowded runs of healthy code, {clock()}')
        most = len(good) - 1 if len(good) < 7 else .3 * len(good) + 1   # with only a few tests, one that still passes shows that it builds and runs
        used = set(); files = {}; odd = {}; built = {}; tried = 0; t0 = time.time(); dead = {}
        for f, (kind, i, e, new) in P:
            if len(out) >= want or time.time() - t0 > secs or tried >= 25 and not out: break
            if (f, i // 12) in used or files.get(f, 0) >= max(3, want // 6, 2 * want // len(src)) or dead.get(f, 0) >= max(4, 60 // len(src))   or kinds.get(kind, 0) >= max(3, want // 3): continue
            if f not in built:   # a file the tests never build or load would only waste tries
                x = open(b.real(f), encoding='utf-8').read(); hist.write(b, f, ')]} this is broken on purpose ((\n' + x); v, _ = run(b, task); hist.write(b, f, x); built[f] = any(not v.get(z) for z in good)
                if not built[f]: dead[f] = 99; odd['file not built or loaded'] = odd.get('file not built or loaded', 0) + 1
            if not built[f]: continue
            tried += 1; x = open(b.real(f), encoding='utf-8').read(); L = x.split('\n'); y = '\n'.join(L[:i] + new + L[e + 1:]); hist.write(b, f, y); r = []
            for _ in range(3):
                v, o = run(b, task); bad = {z for z in good if not v.get(z)} - shaky; r.append(bad)
                if only and v and bad and re.search(r'^Error( \(|:)', '\n'.join(hist.log(b)), re.M): bad = set()   # it does not build
                if only and said and bad and ran(hist.log(b)) < said / 2: bad = set()   # most tests never ran, so this is no failing test
                r[-1] = bad
                if not v or not bad - (set() if only else {hist.WHOLE}) or not only and len(bad) > most:
                    lost = 'random' if len(r) > 1 else 'the run ended early' if not v or only and said and ran(hist.log(b)) < said / 2 else 'most tests broke' if len(bad) > most else 'no test noticed'
                    odd[lost] = odd.get(lost, 0) + 1
                    if odd[lost] == 1 and lost != 'no test noticed': note(f'{lost}, first time: ' + ' '.join(o[-300:].split()))
                    break   # it does not build, nobody notices, or it breaks too much
            else:
                same = set.intersection(*r); shaky |= set.union(*r) - same
                if same - (set() if only else {hist.WHOLE}) and (issue := hist.said(hist.log(b), plain, same)).strip():
                    used.add((f, i // 12)); files[f] = files.get(f, 0) + 1; kinds[kind] = kinds.get(kind, 0) + 1; out.append({'key': f"plant-{j['repo'].replace('/', '__').lower()}-{len(out):03d}v2", 'file': f, 'patch': gold(f, y, x), 'issue': issue, 'target': sorted(same, key=lambda z: z == hist.WHOLE), 'src': [f], 'planted': {'kind': kind, 'file': f, 'line': i + 1, 'right': '\n'.join(L[i:e + 1]).strip()[:300], 'wrong': '\n'.join(new).strip()[:300] or '(left out)'}, 'secs': round(t)})
            if len(r) == 1: dead[f] = dead.get(f, 0) + (not r[0])   # a file no test looks at
            hist.write(b, f, x)
            if tried % 12 == 0:   # still as it was?
                v, _ = run(b, task); lost = {z for z in good if not v.get(z)}; shaky |= lost
                if len(lost) > .3 * len(good): note('the project no longer holds: a new box'); b.close(); b, _ = term.build(task, uid); b.cmd([*G, 'reset', '-q', '--hard'], limit=120); run(b, task); shaky -= lost
                note(f'{tried} tried, {len(out)} hold, {clock()}')
        v, _ = run(b, task); shaky |= {z for z in good if not v.get(z)}; RANDOM.update(shaky); keep = sorted(good - shaky)
        for x in out: x['healthy'] = runs + 4; x['target'] = [z for z in x['target'] if z not in shaky]; x['keep'] = [z for z in keep if z not in x['target']]
        return [x for x in out if [z for z in x['target'] if only or z != hist.WHOLE]], f'{tried} tried; ' + ', '.join(f'{k} {v}' for k, v in odd.items())
    finally: b.close()
HEALTHY = int(os.environ.get('HEALTHY', 8)); RANDOM = set()   # RANDOM: tests of this project that have failed on healthy code
@contextlib.contextmanager
def busy(n=int(os.environ.get('BUSY', 8))):
    """everything this process starts, on two cores that n other programs keep busy; those give way a little (nice), or many projects at once would spend the machine on nothing"""
    had = os.sched_getaffinity(0); os.sched_setaffinity(0, random.sample(sorted(had), min(2, len(had)))); P = [subprocess.Popen(['nice', '-n', '5', sys.executable, '-c', 'while True: pass']) for _ in range(n)]
    try: yield
    finally:
        for p in P: p.kill(); p.wait()
        os.sched_setaffinity(0, had)
def old(J, j0, task, uid, want, secs, note):
    G = bug.GIT; must = hist.must; b, _ = term.build(task, uid); out = []; t0 = time.time(); miss = 0; own = None; why = {}
    try:
        base = must(b.cmd([*G, 'rev-parse', 'HEAD'], limit=60), 'git').strip().splitlines()[-1]; had = b.cmd([*G, 'ls-files'], limit=60)[1].splitlines(); J = J or fixes(b, j0); note(f'{len(J)} old fixes to try')
        bug.LIMIT = int(os.environ.get('BUG_SECS', 200))
        for j in J:
            if len(out) >= want or time.time() - t0 > secs or miss >= (6 if not out else 9): break
            for mode in ([own] if own else ['image', 'fix']):   # whose package files: the image's (its packages are there), or the fix's own
                try:
                    must(b.cmd([*G, 'cat-file', '-e', j['fix'] + '^'], limit=60), 'the fix is not in the image'); must(b.cmd([*G, 'checkout', '-q', '-f', j['fix']], limit=300), 'checkout'); now = set(b.cmd([*G, 'ls-files'], limit=60)[1].splitlines())
                    if mode == 'image' and (keep := [x for x in had if x in now and hist.NEEDS.search(x)]): must(b.cmd([*G, 'checkout', '-q', base, '--', *keep], limit=60), 'the package files')
                    src = [x for x in j['src'] if not hist.NEEDS.search(x)]; must(b.cmd([*G, 'diff', '--binary', '--no-renames', '--no-ext-diff', '--output=/tmp/gold.patch', j['fix'] + '^', j['fix'], '--', *src], limit=60), 'the fix'); patch = open(b.real('/tmp/gold.patch'), encoding='utf-8', errors='surrogateescape').read(); after = []; before = []
                    v, o = run(b, task); hold = {x for x, y in v.items() if y}; said = ran(hist.log(b)); lone = hist.WHOLE in hold and len(hold) < 3 and said >= 5
                    if not lone and (len(hold) < (1 if j0['level'] == 'ocaml' and len(v) == 1 else 2) or len(hold) < .5 * len(v)): raise RuntimeError(f'only {len(hold)} of {len(v)} checks hold with the fix: ' + o[-120:])
                    plain = hist.log(b); must(b.cmd([*G, 'apply', '-R', '--whitespace=nowarn', '/tmp/gold.patch'], limit=60), 'taking the fix out'); t = hold
                    for _ in range(3):
                        v, o = run(b, task); t = {x for x in t if not v.get(x)}; before.append(v)
                        if lone and ran(hist.log(b)) < said / 2: raise RuntimeError('without the fix most tests never ran')
                        if not t - {hist.WHOLE} and not (t and (lone or len(hold) > 1 or j0['level'] == 'ocaml')): raise RuntimeError('nothing fails without the fix every time')
                    bad = hist.log(b); must(b.cmd([*G, 'apply', '--whitespace=nowarn', '/tmp/gold.patch'], limit=60), 'putting the fix back'); again = []; lim = bug.LIMIT; bug.LIMIT = 900
                    with busy():
                        for _ in range(3): again.append(run(b, task)[0]); t = {x for x in t if again[-1].get(x)}; hold = {x for x in hold if again[-1].get(x)}
                    bug.LIMIT = lim; t -= RANDOM; keep = sorted(x for x in hold - RANDOM if all(z.get(x) for z in before))
                    if not t: raise RuntimeError('its tests do not hold every time with the fix')
                    issue = hist.said(bad, plain, t)
                    if not issue.strip(): raise RuntimeError('the failing run says nothing')
                    own = mode; miss = 0; out.append({'key': j['key'], 'patch': patch, 'issue': issue, 'target': sorted(t, key=lambda z: z == hist.WHOLE), 'keep': keep, 'src': src, 'needs': mode, 'healthy': 4 + HEALTHY, **{k: j[k] for k in ('fix', 'date', 'test_files', 'lines', 'title') if k in j}, 'message': b.cmd([*G, 'log', '-1', '--format=%B', j['fix']], limit=30)[1][:3000]}); note(f"old fix {j['key'][-10:]} holds, {len(out)} so far, {clock()}"); break
                except (RuntimeError, OSError, ValueError) as e: w = str(e)[:150].replace('\n', ' '); why[w[:60]] = why.get(w[:60], 0) + 1; bug.LIMIT = int(os.environ.get('BUG_SECS', 200)); b.cmd([*G, 'reset', '-q', '--hard'], limit=120)
            else: miss += 1
        return out, f'{len(out)} of {len(J)}: ' + json.dumps(sorted(why.items(), key=lambda x: -x[1])[:3])
    finally: b.close()
if __name__ == '__main__':
    bases, tasks, jobs, dest = sys.argv[1:5]; J = [json.loads(l) for l in open(jobs)]; P = next(j for j in J if j.get('plant')); H = [j for j in J if j.get('hist')]; T0 = time.time(); uid = int(os.environ.get('BOX_UID', 30001)); task = f"{tasks}/{P['key']}"; say = lambda s: print(f"{time.strftime('%H:%M:%S')} {P['level']} {P['repo']}: {s}", flush=True)
    d = bases + '/' + P['image'].split('@sha256:')[1][:16]
    if bases != '-': term.image = lambda ref: (d, json.load(open(d + '.json'))); term.done_with = lambda ref: None
    def keep(X):
        with open(dest, 'a') as f: f.write(''.join(json.dumps({'repo': P['repo'], 'image': P['image'], 'level': P['level'], **x}, ensure_ascii=False) + '\n' for x in X))
    n = [0, 0]
    for k, what in enumerate(('PLANTED', 'OLD')):
        try:
            if k == 0: x, w = planted(P, task, uid, int(os.environ.get('PLANT', 30)), int(os.environ.get('PLANT_SECS', 1500)), say)
            else: x, w = old(H, P, task, uid, int(os.environ.get('OLD', 40)), int(os.environ.get('OLD_SECS', 1500)), say)
        except Exception as e: import traceback; traceback.print_exc(); x, w = [], f'{type(e).__name__} {str(e)[:200]}'
        keep(x); n[k] = len(x); say(f'{what} {len(x)} ({w})')
        if 'own tests do not run' in w or 'do not see its source' in w: break
    say(f'DONE {n[1]} old, {n[0]} planted, {clock()}')

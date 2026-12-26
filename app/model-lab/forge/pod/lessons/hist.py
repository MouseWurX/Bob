"""hist.py (Dec 24 2026): several real bugs from one project's set-up. A ready-made image holds the project with its tools, its packages and its whole history. A job is
one older merged fix in that history that came with tests: the project is put at that fix, the files that say which packages it needs stay as they are in the image, the
fix's source change is taken out again, and the history is thrown away. The job is used only if, in this box, a test fails like that and passes with the fix put back."""
import json, os, re, shutil, time
import bug, term
NEEDS = re.compile(r'(^|/)(mix\.(exs|lock)|Project\.toml|Manifest\.toml|pubspec\.(yaml|lock)|Cargo\.(toml|lock)|composer\.(json|lock)|go\.(mod|sum)|pom\.xml|[^/]*\.gradle(\.kts)?|gradle\.properties|[^/]*\.versions\.toml|gradle-wrapper\.properties|project\.clj|deps\.edn|Package\.(swift|resolved)|build\.sbt|package(-lock)?\.json)$')
def must(r, what):
    if r[0]: raise RuntimeError(f'{what}: {r[1][-200:]}')
    return r[1]
def log(b): return re.sub(r'\x1b\[[0-9;]*[A-Za-z]', '', open(b.real('/logs/verifier/test_output.log'), encoding='utf-8', errors='replace').read()).splitlines()[:-1]
def said(bad, good, names):
    """the part of the failing run that a person would paste into a bug report: what it says that the run without the bug does not (some projects have tests that always fail here)"""
    same = lambda l: re.sub(r'0x[0-9a-f]+|\d+', '#', l).strip(); ok = {same(l) for l in good}; new = [i for i, l in enumerate(bad) if l.strip() and same(l) not in ok]; n = [x for x in names if len(x) > 5][:20]; first = [i for i in new if any(x in bad[i] for x in n) or re.search(r'FAIL|[Ff]ail(ed|ure)?\b|[Ee]rror\b|[Ee]xpected|[Aa]ssert|panick|[Mm]ismatch', bad[i])]; want = set()
    for i in first or new:
        want |= set(range(i - 1, i + 8))
        if len(want) > 110: break
    return '\n'.join(bad[i][:240] for i in sorted(want) if 0 <= i < len(bad))[:4000]
def untracked(b): return ''.join('/' + re.sub(r'([\\*?\[\]!#])', r'\\\1', x) + '\n' for x in b.cmd([*bug.GIT, 'ls-files', '-o', '--exclude-standard', '--directory'], limit=120)[1].splitlines() if x)   # what the image has beside the project (an editor, a cache) stays out of its new history
def start(b, p, note, loose=None):
    """a new history that begins with the project as it is now, saved for this job"""
    G = bug.GIT; loose = untracked(b) if loose is None else loose; b.plain('rm', '-rf', b.real(b.cwd + '/.git')); must(b.cmd([*G, 'init', '-q', '.'], limit=60), 'init'); x = b.top + '/exclude'; open(x, 'w').write(loose); b.put(x, b.cwd + '/.git/info/exclude')
    must(b.cmd([*G, 'add', '-A'], limit=300), 'add'); must(b.cmd([*G, 'commit', '-q', '--no-verify', '-m', 'Start'], limit=300), 'commit'); m = {'env': b.env, 'cwd': b.cwd, 'notes': note, 'base': must(b.cmd([*G, 'rev-parse', 'HEAD'], limit=30), 'git').strip().splitlines()[-1], 'loose': b.cmd([*G, 'ls-files', '-o', '--exclude-standard'], limit=120)[1].splitlines()[:5000]}
    json.dump(m, open(p + '.json', 'w')); b.save(p, own=True)
def write(b, f, text): x = b.top + '/edit'; open(x, 'w', encoding='utf-8', errors='surrogateescape', newline='').write(text); os.chmod(x, os.stat(b.real(f)).st_mode & 0o777); b.put(x, f)
def ready(j, tasks, uid):
    task = f"{tasks}/{j['key']}"; p = f"{term.STORE}/prep/{j['key']}"; os.makedirs(f'{term.STORE}/prep', exist_ok=True); b = None; t0 = time.time(); ref = j['image'] if j.get('own') else term.ref_of(task); G = bug.GIT
    with term.GUARD: term.USES.setdefault(ref, j['sisters'])   # the last job of an image deletes it
    try:
        if BAD.get(ref, 0) >= 3: raise RuntimeError('its image did not work here for the first jobs')
        if os.path.exists(p + '.ok'): j.update(json.load(open(p + '.ok'))); return p, ''
        with bug.SLOTS:
            b, note = term.build(task, uid); base = must(b.cmd([*G, 'rev-parse', 'HEAD'], limit=60), 'git').strip().splitlines()[-1]; must(b.cmd([*G, 'cat-file', '-e', j['fix'] + '^'], limit=60), 'the fix is not in the image'); had = b.cmd([*G, 'ls-files'], limit=60)[1].splitlines()
            must(b.cmd([*G, 'checkout', '-q', '-f', j['fix']], limit=300), 'checkout'); now = set(b.cmd([*G, 'ls-files'], limit=60)[1].splitlines())
            if keep := [x for x in had if x in now and NEEDS.search(x)]: must(b.cmd([*G, 'checkout', '-q', base, '--', *keep], limit=60), 'the package files')
            loose = untracked(b)
            src = [x for x in j['src'] if not NEEDS.search(x)]; must(b.cmd([*G, 'diff', '--binary', '--no-renames', '--no-ext-diff', '--output=/tmp/gold.patch', j['fix'] + '^', j['fix'], '--', *src], limit=60), 'the fix'); must(b.cmd([*G, 'apply', '-R', '--whitespace=nowarn', '/tmp/gold.patch'], limit=60), 'taking the fix out')
            os.makedirs(task + '/solution', exist_ok=True); shutil.copyfile(b.real('/tmp/gold.patch'), task + '/solution/gold.patch'); b.plain('rm', '-rf', b.real('/tmp/gold.patch'), b.real(b.cwd + '/.git'))
            start(b, p, note, loose); j['cwd'] = b.cwd
            b = term.fresh(p, uid); before, o = bug.tests(b, task)
            if before is None: raise RuntimeError('without the fix ' + o)
            if all(before.values()): raise RuntimeError(f'all {len(before)} checks hold without the fix')
            bad = log(b)
            b.close(); b = term.fresh(p, uid); b.put(task + '/solution/gold.patch', '/tmp/gold.patch'); must(b.cmd([*G, 'apply', '--whitespace=nowarn', '/tmp/gold.patch'], limit=60), 'putting the fix back'); b.plain('rm', '-f', b.real('/tmp/gold.patch')); after, o = bug.tests(b, task)
            if after is None: raise RuntimeError('with the fix ' + o)
            t = [x for x, y in after.items() if y and not before.get(x)]; keep = [x for x, y in after.items() if y and before.get(x)]
            if not t or t == [WHOLE] and len(after) < 2: raise RuntimeError(f'nothing fails without the fix and passes with it ({sum(after.values())} of {len(after)} hold with it): ' + o[-200:])
            issue = said(bad, log(b), t)
            if not issue.strip(): raise RuntimeError('the failing run says nothing')
            if sum(after.values()) < .5 * len(after): raise RuntimeError(f'only {sum(after.values())} of {len(after)} checks hold with the fix')
        m = {'target': sorted(t, key=lambda x: x == WHOLE), 'keep': keep, 'cwd': j['cwd'], 'issue': f'Some of its tests fail. This is the part of the output that shows it:\n\n```\n{issue}\n```'}; j.update(m); json.dump(m, open(p + '.ok', 'w'))
        with bug.NOTE: bug.TALLY['ok'] += 1; BAD[ref] = -99
        print(f"ready {j['key']} {time.time() - t0:.0f} s, {len(t)} tests fail without the fix and pass with it, {len(keep)} others hold", flush=True); return p, ''
    except Exception as e:
        with bug.NOTE: bug.TALLY['out'] += 'its image did not' not in str(e); BAD[ref] = BAD.get(ref, 0) + 1
        print(f"out {j['key']} {time.time() - t0:.0f} s {type(e).__name__} {str(e)[:400]}".replace('\n', ' '), flush=True); bug.drop(j); return None, str(e)[:300]
    finally:
        if b: b.close()
        term.done_with(ref)
def proven(j, tasks, uid):
    """a job that prove.py has proven already (three runs with the bug, two or three without): only the box is made here. The first job of an image is run once, to see that the image works on this machine as it did there"""
    task = f"{tasks}/{j['key']}"; p = f"{term.STORE}/prep/{j['key']}"; os.makedirs(f'{term.STORE}/prep', exist_ok=True); b = None; t0 = time.time(); ref = j['image'] if j.get('own') else term.ref_of(task); G = bug.GIT
    with term.GUARD: term.USES.setdefault(ref, j['sisters'])
    try:
        if BAD.get(ref, 0) > 0: raise RuntimeError('its image did not work here')
        if os.path.exists(p + '.ok'): j.update(json.load(open(p + '.ok'))); return p, ''
        with bug.SLOTS:
            b, note = term.build(task, uid); had = b.cmd([*G, 'ls-files'], limit=60)[1].splitlines(); base = must(b.cmd([*G, 'rev-parse', 'HEAD'], limit=60), 'git').strip().splitlines()[-1]
            if j.get('fix'):
                must(b.cmd([*G, 'checkout', '-q', '-f', j['fix']], limit=300), 'checkout'); now = set(b.cmd([*G, 'ls-files'], limit=60)[1].splitlines())
                if j['needs'] == 'image' and (keep := [x for x in had if x in now and NEEDS.search(x)]): must(b.cmd([*G, 'checkout', '-q', base, '--', *keep], limit=60), 'the package files')
            else: must(b.cmd([*G, 'reset', '-q', '--hard'], limit=120), 'reset')
            loose = untracked(b); b.put(task + '/solution/gold.patch', '/tmp/gold.patch'); must(b.cmd([*G, 'apply', '-R', '--whitespace=nowarn', '/tmp/gold.patch'], limit=60), 'putting the bug in'); b.plain('rm', '-f', b.real('/tmp/gold.patch')); start(b, p, note, loose); cwd = b.cwd
            if ref not in SEEN:
                with term.lock('first ' + ref):
                    if ref not in SEEN and BAD.get(ref, 0) < 1:
                        b.close(); b = term.fresh(p, uid); r, o = bug.tests(b, task); r = r or {}; bad = [x for x in j['target'] if r.get(x)]; hold = [x for x in j['keep'] if r.get(x)]
                        if bad or not r or len(hold) < .7 * len(j['keep']): BAD[ref] = 1; raise RuntimeError(f"it is not here as it was where it was proven: {len(hold)} of {len(j['keep'])} hold: {o[-200:]}")
                        SEEN.add(ref)
            if BAD.get(ref, 0) > 0: raise RuntimeError('its image did not work here')
        m = {'cwd': cwd}; j.update(m); json.dump(m, open(p + '.ok', 'w'))
        with bug.NOTE: bug.TALLY['ok'] += 1
        print(f"ready {j['key']} {time.time() - t0:.0f} s, proven before", flush=True); return p, ''
    except Exception as e:
        with bug.NOTE: bug.TALLY['out'] += 'its image did not' not in str(e)
        print(f"out {j['key']} {time.time() - t0:.0f} s {type(e).__name__} {str(e)[:400]}".replace('\n', ' '), flush=True); bug.drop(j); return None, str(e)[:300]
    finally:
        if b: b.close()
        term.done_with(ref)
SEEN = set(); WHOLE = 'the whole test run'; BAD = {}   # BAD: jobs of an image that did not work, until one does

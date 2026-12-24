"""crash.py (Dec 23 2026): C and C++ memory bugs found by fuzzing (ARVO, from OSS-Fuzz), in term.py's boxes. A job's public image holds the project, its sanitizer build and
the input that crashes it. The project is put at the commit just before its own fix, with the later history gone. The job is used only if, in this box, the input crashes
there and runs clean once the project's fix is in and everything is built again. The model's change is judged on a fresh copy: it must build, the input must run
clean, and so must the near inputs (the crashing one with small changes) that run clean with the project's own fix, so hiding this one crash is not enough."""
import json, os, random, re, shutil, time
import bug, term
LIMIT = int(os.environ.get('CRASH_SECS', '900')); NEAR = 150   # seconds: one build; how many near inputs
BAD = re.compile(r'(Address|Memory|UndefinedBehavior|Leak)Sanitizer|runtime error:|DEADLYSIGNAL|libFuzzer: ')
CHECKS = re.compile(r'no_sanitize|__has_feature|__SANITIZE_|FUZZING_BUILD_MODE|__(lsan|asan|msan|ubsan|sanitizer)_|LLVMFuzzer|#\s*pragma\s+clang\s+(attribute|optimize)|-fsanitize')   # turning the checks off is not a fix
FUZZ = re.compile(r'(^|/)[^/]*(fuzz|harness)[^/]*(/|$)|\.options$|\.dict$', re.I); BUILD = re.compile(bug.SETUP.pattern + r'|(^|/)(configure[^/]*|build\.sh|[^/]*\.(cmake|am|ac|m4|in|gn|gni|bzl|bazel)|meson\.build|SConstruct|SConscript|BUILD|WORKSPACE)$')
ENGINES = re.compile(r'aflpp|aflplusplus|libfuzzer|honggfuzz|centipede|fuzztest', re.I)   # the fuzzers' own folders next to the project
REBUILD = '#!/bin/bash\n# builds the project and its fuzz target again, from the source as it is now\nwhile IFS= read -r -d "" x; do rm -rf -- "$x"; done < /usr/local/share/build-made\ncd {} && exec arvo compile\n'
def script(b, name, text): q = b.top + '/script'; open(q, 'w').write(text); os.chmod(q, 0o755); b.put(q, name); b.plain('chmod', '755', b.real(name))
def git(b, d, *c, limit=300): return b.cmd([*bug.GIT, '-C', d, *c], limit=limit)
def must(x, what):
    if x[0]: raise RuntimeError(f'{what}: {x[1][-300:]}')
    return x[1]
def loose(b, d):
    rc, o = git(b, d, 'ls-files', '-o', '--directory', '-z'); return [x for x in o.split('\0') if x.strip()] if not rc else []
def run(b): rc, o = b.cmd(['arvo'], limit=120); return rc == 0 and not BAD.search(o), o
def near(b, skip=()):
    """runs the near inputs; gives the numbers of those that do not run clean. The set is always the same one"""
    p = b.real('/tmp/poc'); s = open(p, 'rb').read(); r = random.Random(len(s)); n = min(NEAR, max(10, 20_000_000 // (len(s) + 1))); d = b.top + '/near'; shutil.rmtree(d, ignore_errors=True); os.makedirs(d); bad = []; left = []
    for i in range(n):
        x = bytearray(s)
        for _ in range(r.choice((1, 1, 2, 4))):
            if not x: break
            at = r.randrange(len(x)); k = r.randrange(5)
            if k == 0: x[at] = r.randrange(256)
            elif k == 1: x[at] ^= 1 << r.randrange(8)
            elif k == 2: del x[at:at + r.choice((1, 2, 4, 16))]
            elif k == 3: x[at:at] = bytes(r.randrange(256) for _ in range(r.choice((1, 2, 4, 16))))
            else: x = x[:at]
        if i in skip: continue
        open(f'{d}/{i:03d}', 'wb').write(bytes(x)); left.append(i)
    b.plain('rm', '-rf', b.root + '/tmp/near'); b.put(d, '/tmp/near'); a = open(b.real('/bin/arvo'), encoding='utf-8', errors='replace').read(); script(b, '/tmp/near.sh', a.replace('/tmp/poc', '/tmp/near/*')); t0 = time.time()
    while left and time.time() - t0 < 400:
        rc, o = b.cmd(['bash', '/tmp/near.sh'], limit=200)
        if rc == 0 and not BAD.search(o): left = []; break
        at = re.findall(r'^Running: /tmp/near/(\d+)', o, re.M)
        if not at: return None   # this target does not run files one after another
        k = int(at[-1]); bad.append(k); b.plain('rm', '-f', *[f'{b.root}/tmp/near/{i:03d}' for i in left if i <= k]); left = [i for i in left if i > k]
    b.plain('rm', '-rf', b.root + '/tmp/near', b.root + '/tmp/near.sh'); return bad + left   # not reached in time: not counted
def report(o):
    """the part of the crash output that says what went wrong, as the box shows it"""
    m = BAD.search(o); i = o.rfind('\n', 0, m.start()) + 1 if m else 0; o = re.sub(r'\x1b\[[0-9;]*m', '', o[i:]); L = []
    for l in o.splitlines():
        if re.match(r'\s*(Shadow bytes|=>?0x|0x[0-9a-f]+:|SCARINESS|DEDUP_TOKEN|MS: |Base64|artifact_prefix)|Shadow byte legend', l): 
            if 'Shadow bytes' in l: break
            continue
        L.append(l.rstrip()[:300])
    return '\n'.join(L)[:5000].strip()
def ready(j, tasks, uid):
    task = f"{tasks}/{j['key']}"; p = f"{term.STORE}/prep/{j['key']}"; os.makedirs(f'{term.STORE}/prep', exist_ok=True); b = None; t0 = time.time()
    try:
        if os.path.exists(p + '.ok'): j.update(json.load(open(p + '.ok'))); return p, ''
        with bug.SLOTS:
            b, note = term.build(task, uid); b.env['OMP_NUM_THREADS'] = bug.JOBS; find = lambda: [os.path.dirname(x) for x in must(b.cmd(['bash', '-c', 'find /src -maxdepth 4 -name .git -prune'], limit=120), 'find').split() if x.startswith('/src/')]
            has = [x for x in find() if git(b, x, 'cat-file', '-e', j['fix'] + '^{commit}')[0] == 0]
            if not has: raise RuntimeError('the fix is not in the history')
            n = j['key'].rsplit('-', 1)[0]; has.sort(key=lambda x: (re.sub(r'\W+', '_', os.path.basename(x)).lower() != n, x)); d = has[0]; base = must(git(b, d, 'rev-parse', j['fix'] + '^'), 'the commit before the fix').strip()[-40:]; must(git(b, d, 'diff', '--binary', '--no-renames', '--output=/tmp/gold.patch', base, j['fix']), 'the fix')
            g = open(b.real('/tmp/gold.patch'), 'rb').read(); files = bug.touched(g.decode('utf-8', 'replace')); code = [x for x in files if not (BUILD.search(x) or FUZZ.search(x) or bug.TEST.search(x))]; b.plain('rm', '-f', b.root + '/tmp/gold.patch')
            if not code or len(files) > 30 or len(g) > 2e5: raise RuntimeError(f'the fix changes {len(files)} files, {len(code)} of them source, {len(g)} bytes')
            os.makedirs(task + '/solution', exist_ok=True); open(task + '/solution/gold.patch', 'wb').write(g); must(git(b, d, 'checkout', '-qf', base), 'checkout')
            lic = b.cmd(['bash', '-c', f"cd '{d}' && for x in $(ls -d LICEN* COPYING* 2>/dev/null); do [ -f $x ] && head -c 1500 $x; done"])[1]
            if j['licence'] == 'check' and 'MIT License' not in lic or re.search(r'GNU (AFFERO |LESSER |LIBRARY )?GENERAL PUBLIC', lic, re.I) and not re.search(r'Apache License|MIT License|Redistribution and use|Permission is hereby', lic): raise RuntimeError('its licence at that commit: ' + lic[:80])
            for x in has[1:]:   # another copy of the project (its other branch): fine as long as the fix is not in its files
                b.put(task + '/solution/gold.patch', '/tmp/gold.patch'); rc = git(b, x, 'apply', '-R', '--check', '/tmp/gold.patch')[0]; b.plain('rm', '-f', b.root + '/tmp/gold.patch')
                if rc == 0: raise RuntimeError(f'{x} already has the fix in its files')
            G = ' '.join(bug.GIT).replace('*', "'*'")
            for x in has:   # later commits hold the fix: start the history anew from this one
                tree = must(git(b, x, 'rev-parse', 'HEAD^{tree}'), 'tree').strip()[-40:]
                must(b.cmd(['bash', '-c', f"""cd '{x}' && git -c safe.directory='*' ls-files -z > /tmp/files && {{ [ ! -d .git/modules ] || mv .git/modules /tmp/modules; }} && rm -rf .git && {G} init -q . && {{ [ ! -d /tmp/modules ] || mv /tmp/modules .git/modules; }} && {G} update-index --add -z --stdin < /tmp/files && rm -f /tmp/files"""], limit=300), 'new history')
                must(git(b, x, 'commit', '-q', '--no-verify', '-m', 'Start'), 'commit')
                if x == d and must(git(b, x, 'rev-parse', 'HEAD^{tree}'), 'tree').strip()[-40:] != tree: raise RuntimeError('the new history does not hold the same files')
            repos = find()
            for x in repos:
                if git(b, x, 'cat-file', '-e', j['fix'] + '^{commit}')[0] == 0: raise RuntimeError(f'{x} still holds the fix')
            why = []
            for old in ([], [d], [x for x in repos if not ENGINES.search(x)]):   # some projects only build when what the last build made is gone
                for x in old: git(b, x, 'clean', '-ffdxq')
                before = {x: loose(b, x) for x in old}; t = time.time(); rc, o = b.cmd(['arvo', 'compile'], limit=LIMIT); secs = int(time.time() - t)
                if rc is None: raise RuntimeError(f'the build runs past {LIMIT} seconds')
                if rc == 0 and BAD.search(run(b)[1]): break
                why.append(f'build gave {rc} after {secs} s: {o[-150:]}' if rc else 'the input does not crash it just before the fix')
            else: raise RuntimeError(' | '.join(why))
            if git(b, d, 'diff', '--quiet')[0]: git(b, d, 'add', '-u'); must(git(b, d, 'commit', '-q', '--no-verify', '--amend', '-m', 'Start'), 'commit')   # files of the project that its own build writes again
            made = [f'{x}/{y}' for x in old for y in loose(b, x) if y not in before[x]]; q = b.top + '/made'; open(q, 'w', encoding='utf-8', errors='surrogateescape').write(''.join(x + '\0' for x in made)); b.put(q, '/usr/local/share/build-made'); script(b, '/usr/local/bin/rebuild', REBUILD.format(b.cwd))
            json.dump({'env': b.env, 'cwd': b.cwd, 'loose': loose(b, d)[:20000]}, open(p + '.json', 'w')); b.save(p, own=True); term.done_with(term.ref_of(task)); b.close()
            b = term.fresh(p, uid); ok, o = run(b)
            if ok or not BAD.search(o): raise RuntimeError('the input does not crash it before the fix: ' + o[-200:])
            rep = report(o); was = near(b); b.close(); b = term.fresh(p, uid); b.put(task + '/solution/gold.patch', '/tmp/gold.patch'); must(git(b, d, 'apply', '--whitespace=nowarn', '/tmp/gold.patch'), "the project's own fix does not go in")
            must(b.cmd(['rebuild'], limit=LIMIT), 'the build after the fix'); ok, o = run(b)
            if not ok: raise RuntimeError("still crashes with the project's own fix: " + report(o)[:300])
            left = near(b); m = {'cwd': d, 'issue': rep, 'licence': 'MIT' if j['licence'] == 'check' else j['licence'], 'source': j['source'] + ' at ' + base, 'secs': secs, 'skip': left, 'near_before': None if was is None else len(was)}
        j.update(m); json.dump(m, open(p + '.ok', 'w'))
        with bug.NOTE: bug.TALLY['ok'] += 1
        print(f"ready {j['key']} {time.time() - t0:.0f} s, crashes before the fix and not after it, a build takes {secs} s, near inputs that crash: {m['near_before']} before, {'-' if left is None else len(left)} after", flush=True); return p, ''
    except Exception as e:
        with bug.NOTE: bug.TALLY['out'] += 1
        print(f"out {j['key']} {type(e).__name__} {str(e)[:500]}".replace('\n', ' '), flush=True); bug.drop(j); return None, str(e)[:300]
    finally:
        if b: b.close()
def judge(b, j, tasks, p):
    """(passed, why, the change)"""
    d = j['cwd']; m = json.load(open(p + '.json')); gold = bug.touched(open(f"{tasks}/{j['key']}/solution/gold.patch", encoding='utf-8', errors='replace').read()); b.cmd(['rm', '-f', d + '/.git/index.lock'], limit=30)
    had = tuple(m['loose']); new = [x for x in loose(b, d) if x not in had and re.search(r'\.(c|cc|cpp|cxx|h|hh|hpp|hxx|inc|ipp)$', x)]
    if new: git(b, d, 'add', '-f', '--', *new[:50])
    rc, o = git(b, d, 'add', '-u'); base = git(b, d, 'rev-list', '--max-parents=0', 'HEAD')[1].strip()[-40:]; rc2, names = git(b, d, 'diff', '--cached', '--name-only', '--no-renames', base)
    if rc or rc2: return False, 'git no longer works in the project: ' + (o + names)[-200:], ''
    src = [x for x in names.splitlines() if x and (x in gold or not bug.TEST.search(x))]
    if not src: return False, 'no source file changed', ''
    if bad := [x for x in src if (BUILD.search(x) or FUZZ.search(x)) and x not in gold]: return False, 'changed the build or the fuzz target: ' + ', '.join(bad[:3]), ''
    if len(src) > 30: return False, f'changed {len(src)} files', ''
    rc, o = git(b, d, 'diff', '--cached', '--binary', '--no-renames', '--no-ext-diff', '--no-textconv', '--output=/tmp/agent.diff', base, '--', *src); q = b.real('/tmp/agent.diff')
    if rc or not os.path.isfile(q) or not 0 < os.path.getsize(q) < 4e5: return False, 'the change is empty or too large', ''
    raw = open(q, 'rb').read(); t = raw.decode('utf-8', 'replace')
    if x := [l for l in t.splitlines() if l[:1] == '+' and l[:3] != '+++' and CHECKS.search(l)]: return False, 'turns the checks off: ' + x[0][:120], t
    n = term.fresh(p, b.uid); s = n.top + '/agent.diff'; open(s, 'wb').write(raw); n.put(s, '/tmp/agent.diff'); rc, o = git(n, d, 'apply', '--whitespace=nowarn', '/tmp/agent.diff')
    if rc: return False, 'the change does not go on a fresh copy: ' + o[-200:], t
    rc, o = n.cmd(['rebuild'], limit=LIMIT)
    if rc != 0: return False, 'the change does not build: ' + o[-200:], t
    ok, o = run(n)
    if not ok: return False, 'the input still crashes it: ' + report(o)[:200], t
    if j['skip'] is not None and (w := near(n, set(j['skip']))): return False, f'{len(w)} near inputs still crash it (they run clean with the right fix)', t
    return True, '', t
def prompt(j): return f"The project in {j['cwd']} ({j['repo']}) has a memory bug that fuzzing found. The input in /tmp/poc makes its fuzz target crash:\n\n```\n{j['issue']}\n```\n\nPlease find the cause and fix it in the project's source, so that inputs like this one are handled safely, not only this file. These commands work here:\n- arvo runs the fuzz target on /tmp/poc again\n- rebuild builds the project and the fuzz target from the source (about {max(1, round(j['secs'] / 30) / 2):g} min)\n\nDon't change the fuzz target or the build files, and don't turn the memory checks off. Rebuild and run arvo when you're done, then tell me what was wrong and what you changed."

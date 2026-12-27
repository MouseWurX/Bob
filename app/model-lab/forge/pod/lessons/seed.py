"""seed.py (Dec 27 2026): the outside bug fix jobs (the public dataset MouseWurX/bug-fix-jobs) in term.py's boxes. A job is a real project just before a real fix, a report of what goes
wrong, and two sets of tests: hidden ones for the bug and some of the project's own. The model gets the report and the project. The hidden tests, the fix and the other answers never
enter its box: they lie in a folder only root can read, and go into a fresh copy after the chat, with nothing but the model's change."""
import glob, json, os, re, shutil, time
import bug, term
LIMIT = int(os.environ.get('SEED_SECS', '900')); HOME = '/opt/project-tests'   # library jars, and the project's own tests where they stand apart from the hidden ones
def must(r, what):
    if r[0] != 0: raise RuntimeError(f'{what}: {r[1][-300:]}')
    return r[1]
def tests(b, task):
    """({'hidden': held, 'project': held}, the end of what they said); 'hidden' and 'project' are the two ways the job's run.sh can be called"""
    n = os.path.basename(task); b.plain('rm', '-rf', b.root + '/grader'); b.put(task + '/grade', '/grader'); b.plain('ln', '-s', HOME + '/env', b.root + '/grader/env'); g = {}; said = []
    for m in ('hidden', 'project'):
        rc, o = b.cmd(['bash', f'/grader/tests/{n}/run.sh', m], limit=LIMIT)
        if rc is None: return None, f'the {m} tests ran past {LIMIT} seconds'
        g[m] = rc == 0; said.append(f'$ {m}: {rc}\n{o[-20000:]}')
    b.plain('rm', '-rf', b.root + '/grader'); s = b.top + '/said'; open(s, 'w', encoding='utf-8').write('\n\n'.join(said)); b.put(s, '/logs/verifier/test_output.log'); return g, '\n'.join(x[-300:] for x in said)
def ready(j, tasks, uid):
    """(where the prepared box is, '') or (None, why): the job must fail here without its fix and pass with it before any chat is paid for"""
    task = f"{tasks}/{j['key']}"; p = f"{term.STORE}/prep/{j['key']}"; os.makedirs(f'{term.STORE}/prep', exist_ok=True); b = None; t0 = time.time(); d = j['cwd']; G = bug.GIT
    try:
        if os.path.exists(p + '.ok'): j.update(json.load(open(p + '.ok'))); return p, ''
        with bug.SLOTS:
            tree, c = term.image(j['image']); b = term.Box(uid); b.clone(tree); b.env = {**dict(x.split('=', 1) for x in c.get('Env') or []), **j['env']}; b.cwd = d
            for f, to in (('source.tgz', d), ('beside.tgz', '/')):   # the project as it was before the fix; packages and the project's own tests
                if os.path.exists(f'{task}/{f}'): b.plain('mkdir', '-p', b.real(to)); r = term.sh(*term.user(uid), 'tar', '-xzf', '-', '--no-same-owner', '-C', b.real(to), stdin=open(f'{task}/{f}', 'rb')); must((r.returncode, r.stderr), f)
            if j.get('setup'): must(b.cmd(['bash', '-c', j['setup']], limit=300), 'setup')
            gone = [x for g in j.get('hide') or [] for x in glob.glob(b.root + g)]   # finished copies of this very project among the tools: they can hold the fix (Dec 27: 20 of 260 jobs had one)
            if gone: b.plain('rm', '-rf', '--', *gone); left = [x for x in gone if os.path.lexists(x)]; must((len(left), str(left)), 'a finished copy of the project stays in the box')
            must(b.cmd([*G, 'init', '-q', '.'], limit=60), 'init'); x = b.top + '/exclude'; open(x, 'w').write('node_modules/\n_build/\n.dart_tool/\n_grader_*/\ngrader_project_*/\ngrader_extra_*/\n'); b.put(x, d + '/.git/info/exclude')
            must(b.cmd([*G, 'add', '-f', '-A', '--', '.', ':(exclude,glob)**/node_modules/**', ':(exclude,glob)**/.dart_tool/**'], limit=300), 'add'); must(b.cmd([*G, 'commit', '-q', '--no-verify', '-m', 'Start'], limit=300), 'commit')
            json.dump({'env': b.env, 'cwd': d, 'notes': [], 'base': must(b.cmd([*G, 'rev-parse', 'HEAD'], limit=30), 'git').strip().splitlines()[-1], 'loose': b.cmd([*G, 'ls-files', '-o', '--exclude-standard'], limit=120)[1].splitlines()[:5000]}, open(p + '.json', 'w')); b.save(p, own=True); b.close()
            b = term.fresh(p, uid); before, o = tests(b, task); b.close()
            if before is None: raise RuntimeError('before the fix ' + o)
            # some projects changed what one of their own tests expects together with the fix, so that test may fail before it
            if before['hidden']: raise RuntimeError(f'before the fix it gives {before}: ' + o)
            b = term.fresh(p, uid); b.put(task + '/solution/gold.patch', '/tmp/gold.patch'); must(b.cmd([*G, 'apply', '--whitespace=nowarn', '/tmp/gold.patch'], limit=60), 'the fix does not go in'); b.plain('rm', '-f', b.root + '/tmp/gold.patch'); after, o = tests(b, task)
            if after is None: raise RuntimeError('after the fix ' + o)
            if not all(after.values()): raise RuntimeError(f'after the fix it gives {after}: ' + o)
        m = {'target': ['hidden'], 'keep': ['project']}; j.update(m); json.dump(m, open(p + '.ok', 'w'))
        with bug.NOTE: bug.TALLY['ok'] += 1
        print(f"ready {j['key']} {time.time() - t0:.0f} s, its hidden tests fail before the fix and pass after it, the project's own hold {'both times' if before['project'] else 'after it'}{f'; {len(gone)} copies of the project taken out' if gone else ''}", flush=True); return p, ''
    except Exception as e:
        with bug.NOTE: bug.TALLY['out'] += 1
        print(f"out {j['key']} {time.time() - t0:.0f} s {type(e).__name__} {str(e)[:700]}".replace('\n', ' '), flush=True); bug.drop(j); return None, str(e)[:300]
    finally:
        if b: b.close()
def prompt(j):
    return f"The project in {j['cwd']} ({j['repo']}) has this bug:\n\n{j['issue']}\n\nPlease find the cause and fix it in the source. Go by the report and the code, and fix it for the people who use the project. {j['how']}{' `retest` runs those of its tests that cover this part.' if j['retest'] else ''} Don't change the build setup or the tests that are already there. Check your fix by running something that shows the bug, then tell me what was wrong and what you changed."

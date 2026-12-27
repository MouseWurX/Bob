#!/usr/bin/env python3
"""pack_seeds.py JOBS.jsonl[,MORE.jsonl] CLONES[,MORE] IDS.json OUT.jsonl OUTTASKS --apart FILE [--apart FILE] [--nm DIR]: outside bug fix jobs, packed for the writing kit (seed.py).
JOBS.jsonl is the one inside a dataset zip, with tests/ and answers/ beside it. CLONES holds bare clones named owner__name.git. IDS.json: a list of job ids. --apart: projects no lesson may
come from, as owner/name or as the job list's own project name in the second column. --nm DIR: DIR/JOB/node_modules, for the jobs that need packages from npm."""
import argparse, collections, io, json, os, re, shutil, subprocess, tarfile, tempfile
A = argparse.ArgumentParser(); [A.add_argument(x) for x in ('jobs', 'clones', 'ids', 'out', 'tasks')]; A.add_argument('--apart', action='append', required=True); A.add_argument('--nm', default=''); A.add_argument('--trim', type=float, default=0, help='MB: a project with over 25 MB of test data files larger than this comes without them; the proof in the box says whether the tests can do without'); a = A.parse_args()
WORDS = [l.split() for f in a.apart for l in open(f, encoding='utf-8')]; APART = {w.lower() for l in WORDS for w in l}
J = {}
for f in a.jobs.split(','):
    for l in open(f, encoding='utf-8'): j = json.loads(l); J[j['id']] = {**j, '_at': os.path.dirname(os.path.abspath(f))}
TOOLS = 'own/seed-tools@v1'; P = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'; JAVA = lambda d: {'JAVA_HOME': d, 'JAVA_OPTS': '-Xmx1500m'}
JARS = '/opt/project-tests/env'; OPAM = '/home/opam/.opam/5.3'; C = {'PATH': '/opt/cmake/bin:' + P, 'CC': 'gcc', 'CXX': 'g++', 'ASAN_OPTIONS': 'detect_leaks=0'}   # the leak checker can't run in these boxes (ptrace); passes are tested again in Docker, with it on
L = {   # the box's base, its environment, and what the model is told about its tools
    'c': (TOOLS, C, 'gcc 13, make, CMake and Python 3 are installed.'), 'cpp': (TOOLS, C, 'gcc 13, make, CMake and Python 3 are installed.'),
    'java': (TOOLS, {'PATH': '/opt/java/bin:' + P, **JAVA('/opt/java')}, f'There is no Maven or Gradle here: a Java 11 JDK is on the PATH, and library jars, JUnit among them, are in {JARS}/java/jars.'),
    'kotlin': (TOOLS, {'PATH': '/opt/java/bin:/opt/kotlinc/bin:' + P, **JAVA('/opt/java'), 'KOTLIN_HOME': '/opt/kotlinc'}, f'There is no Gradle here: kotlinc and a Java 11 JDK are on the PATH, and library jars, JUnit among them, are in {JARS}/kotlin/jars.'),
    'clojure': (TOOLS, {'PATH': '/opt/java21/bin:' + P, **JAVA('/opt/java21')}, 'There is no Clojure CLI or Leiningen here: Java 21 is on the PATH, and the jars, Clojure among them, are in /opt/jars.'),
    'javascript': (TOOLS, {}, 'Node.js 24 and Bun are installed.'),
    'dart': ('own/seed-dart@v1', {'PUB_CACHE': '/root/.pub-cache', 'DART_DISABLE_ANALYTICS': '1', 'CI': 'true'}, 'The Dart SDK is installed and the packages it needs are there already.'),
    'ocaml': ('own/seed-ocaml@v1', {'PATH': f'{OPAM}/bin:{P}', 'OPAM_SWITCH_PREFIX': OPAM, 'CAML_LD_LIBRARY_PATH': f'{OPAM}/lib/stublibs:{OPAM}/lib/ocaml/stublibs:{OPAM}/lib/ocaml', 'OCAMLTOP_INCLUDE_PATH': f'{OPAM}/lib/toplevel'}, 'OCaml 5.3 and dune are on the PATH, with the libraries it needs.')}
def fit(o):
    """a job's run.sh the way the kit checker wants it: what its Python tests read is exported, and the list of sanitizer flags doesn't share the name of the text handed to them"""
    o = re.sub(r'^(CMAKE|CTEST|JAVA)=(?="\$\{\1:-(cmake|ctest|java)\}"$)', r'export \1=', o, flags=re.M)
    return re.sub(r'\bSAN_FLAGS(?=\+?=\()|(?<=\$\{)SAN_FLAGS(?=\[)', 'SAN_ARGS', o)
DATA = re.compile(r'(^|/)(tests?|testdata|_data|resources|fixtures|docs?|third[_-]?party|bench\w*)/.*(?<!\.c)(?<!\.h)(?<!\.cc)(?<!\.cpp)(?<!\.hpp)(?<!\.java)(?<!\.dart)$', re.I)
APPS = {'c': 'libraries in C', 'cpp': 'libraries in C++'}
def tree(j, d):
    """the project's files at the commit before the fix, from a bare clone"""
    r = re.sub(r'\.git$', '', j['project_url'].rstrip('/')).split('github.com/')[1]; g = next(x for c in a.clones.split(',') for x in [f"{c}/{r.lower().replace('/', '__')}.git"] if os.path.isdir(x))
    e = {**os.environ, 'GIT_INDEX_FILE': d + '.index', 'GIT_DIR': g, 'GIT_WORK_TREE': d, 'GIT_LFS_SKIP_SMUDGE': '1'}; os.makedirs(d); [subprocess.run(['git', '-c', 'core.hooksPath=/dev/null', *c], cwd=d, env=e, check=True) for c in (['read-tree', j['buggy_commit']], ['checkout-index', '-a', '-f'])]; os.remove(d + '.index'); return r
def own_tests(s, t):
    """the project's own tests without the hidden ones, or False where the two can't be told apart. Whatever still speaks of hidden tests after they are gone is renamed or left out"""
    shutil.copytree(s, t, ignore=lambda d, n: [x for x in n if re.search(r'hidden', x, re.I) or x in ('upstream_tests.diff', 'setup.sh', 'lock.json', 'cmocka.lock', 'jars')], symlinks=True)
    if os.path.isdir(s + '/rbj'): shutil.rmtree(t + '/rbj')
    for d, _, F in os.walk(t):
        for f in F:
            x = f'{d}/{f}'; o = open(x, encoding='utf-8', errors='surrogateescape').read()
            if f not in ('run.sh', 'harness.py', 'config.json') and re.search(r'hidden', re.sub(r'\bhidden\b(?=[ -]regression harness)', '', o), re.I): return False   # the project's tests live in the hidden file
            n = re.sub(r'hidden', 'extra', re.sub(r'Hidden', 'Extra', re.sub(r'HIDDEN', 'EXTRA', o))) if f in ('run.sh', 'harness.py', 'config.json') else o
            n = re.sub(r'RB-[A-Z]+\d?-\d{3}', 'project', n); n = re.sub(r'(?m)^(#.*)[Gg]rader entry point', r'\1Test runner', n); n = re.sub(r'(?m)^# v1\.\d.*\n', '', n)
            if n != o: open(x, 'w', encoding='utf-8', errors='surrogateescape').write(n)
    return True
def tgz(p, d, names=None):
    with tarfile.open(p, 'w:gz', compresslevel=6) as t:
        for x in names or sorted(os.listdir(d)): t.add(f'{d}/{x}', x, filter=lambda i: i.replace(uid=0, gid=0, uname='', gname='', deep=False))
def copies(lang, project, w, patch):
    """where the box's tool set and packages may hold a finished copy of the job's own project, which can have the fix in it: seed.py takes these places out of the box"""
    own = project.split('/')[-1]; P = [own]
    if lang == 'dart':   # the package that is mended, in a project of many packages
        P = []
        for f in re.findall(r'^\+\+\+ b/(\S+)', open(patch, encoding='utf-8', errors='replace').read(), re.M):
            f = os.path.dirname(f)
            while f and not os.path.exists(f'{w}/{f}/pubspec.yaml'): f = os.path.dirname(f)
            m = os.path.exists(f'{w}/{f}/pubspec.yaml') and re.search(r'^name:\s*["\']?(\w+)', open(f'{w}/{f}/pubspec.yaml', encoding='utf-8').read(), re.M); P += [m[1]] if m and m[1] not in P else []
        return [f'/root/.pub-cache/hosted/pub.dev/{x}-[0-9]*' for x in P]
    if lang == 'ocaml': P += [f[:-5] for f in sorted(os.listdir(w)) if f.endswith('.opam') and f[:-5] not in ('', own)]; return [f'/home/opam/.opam/5.3/{d}/{x}' for x in P for d in ('lib', 'doc', 'share')]
    if lang == 'javascript': x = json.load(open(f'{w}/package.json', encoding='utf-8'))['name'] if os.path.exists(f'{w}/package.json') else own; N = '/workspace/node_modules'; return [f'{N}/{x}', f'{N}/.store/{x.replace("/", "+")}@*', f'{N}/.store/*/node_modules/{x}', f'{N}/.store/node_modules/{x}']
    if lang in ('java', 'kotlin'): return [f'/opt/project-tests/env/*/jars/{own}*.jar', f'/opt/kt-test-libs/{own}*.jar']
    return [f'/opt/jars/{own}-[0-9]*.jar'] if lang == 'clojure' else []
out = []
for i in json.load(open(a.ids)):
    j = J[i]; url = j['project_url'].split('github.com/')[1].lower()
    if j.get('split') == 'test' or {url, url.split('/')[1], j['project'].lower()} & APART: raise SystemExit(f'{i}: its project is kept back, no lesson may come from it')
    key = i; d = f'{a.tasks}/{key}'; shutil.rmtree(d, ignore_errors=True); [os.makedirs(f'{d}/{x}') for x in ('grade/tests', 'solution')]; at = j['_at']; img, env, how = L[j['language']]; setup = ''
    with tempfile.TemporaryDirectory() as t:
        repo = tree(j, t + '/w')
        big = [x for d_, _, F in os.walk(t + '/w') for f in F for x in [f'{d_}/{f}'] if not os.path.islink(x) and os.path.getsize(x) > a.trim * 1e6 and DATA.search(os.path.relpath(x, t + '/w'))] if a.trim else []
        if sum(map(os.path.getsize, big)) > 25e6: [os.remove(x) for x in big]; how += ' The largest test data files and pictures are left out of this copy.'
        if a.nm and os.path.isdir(f'{a.nm}/{i}/node_modules'): shutil.copytree(f'{a.nm}/{i}/node_modules', t + '/w/node_modules', symlinks=True, dirs_exist_ok=True); how += ' Its packages are in node_modules.'
        shutil.copytree(f'{at}/tests/{i}', f'{d}/grade/tests/{i}', symlinks=True)
        r = f'{d}/grade/tests/{i}/run.sh'; o = open(r, encoding='utf-8').read(); open(r, 'w', encoding='utf-8').write(fit(o))
        if os.path.isdir(f'{at}/tests/_shared') and '_shared' in open(f'{at}/tests/{i}/run.sh', encoding='utf-8').read(): shutil.copytree(f'{at}/tests/_shared', f'{d}/grade/tests/_shared', symlinks=True)
        o = t + '/beside/opt/project-tests/tests/project'; os.makedirs(os.path.dirname(o)); retest = own_tests(f'{at}/tests/{i}', o)
        if not retest: shutil.rmtree(o)
        if os.path.isdir(f'{at}/tests/{i}/jars'):
            shutil.copytree(f'{at}/tests/{i}/jars', t + '/beside/opt/jars')
            if retest: os.symlink('/opt/jars', o + '/jars')
        if j['language'] == 'dart':
            c = ' '.join(j['setup_commands']); s = f'{at}/tests/{i}/setup.sh'; s = open(s).read() if 'setup.sh' in c else ''; m = re.search(r'cd /workspace(/\S+)?', c); m = (m and m[1]) or ((m := re.search(r'cd "\$REPO_DIR(/[^"]+)?"', s)) and m[1]) or ''
            shutil.copy(f'{at}/tests/{i}/pubspec.lock', f'{t}/w{m}/pubspec.lock'); setup = f'cd /workspace{m} && dart pub get --offline --enforce-lockfile'
        if retest: os.makedirs(t + '/beside/usr/local/bin'); f = t + '/beside/usr/local/bin/retest'; open(f, 'w').write('#!/bin/bash\n# runs the tests of this project that cover the part the report is about\nexec bash /opt/project-tests/tests/project/run.sh project\n'); os.chmod(f, 0o755)
        hide = copies(j['language'], j['project'], t + '/w', f"{at}/{j['answer_patch']}")
        tgz(d + '/source.tgz', t + '/w'); tgz(d + '/beside.tgz', t + '/beside')
    shutil.copy(f"{at}/{j['answer_patch']}", d + '/solution/gold.patch')
    out.append({'id': 'bug-seed-' + i.lower(), 'key': key, 'type': 'bug', 'seed': 1, 'own': 1, 'level': j['language'], 'repo': repo, 'project': j['project'], 'cwd': '/workspace', 'issue': j['problem_report'], 'how': how, 'retest': retest, 'env': env, 'setup': setup, 'hide': hide, 'image': img, 'target': [], 'keep': [], 'difficulty': j['difficulty'], 'bug_type': j['bug_type'], 'start': 'high',
                'source': f"MouseWurX/bug-fix-jobs {i}: github.com/{repo} at {j['buggy_commit']}, fixed in {j['fix_commit']}", 'licence': j['licence'], 'check': {'type': 'tests'}})
open(a.out, 'w', encoding='utf-8').write(''.join(json.dumps(j, ensure_ascii=False) + '\n' for j in out)); print(len(out), 'jobs;', dict(collections.Counter(j['level'] for j in out)), 'with their own tests to run:', sum(j['retest'] for j in out), 'of', len(out))

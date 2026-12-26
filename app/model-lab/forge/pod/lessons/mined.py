"""mined.py (Dec 23 2026): bug fixes taken from big projects' own histories, in term.py's boxes. A job is a merged fix that came with a test. The project is put at the
commit just before the fix with the fix's test files added, and built. The job is used only if, in this box, a check fails there and passes with the project's own fix.
The model's change is judged on a fresh copy: those checks must pass and every check that held with the right fix must still hold.
The pod keeps one clone a project (root's, the boxes can't read it) and one Linux with the build tools a recipe, made with apt before any job runs."""
import json, os, re, shutil, subprocess, threading, time
import bug, crash, term
SRC = os.environ.get('SRC_DIR', '/srv/nl-src'); LIMIT = int(os.environ.get('MINED_SECS', '2400')); BASE = 'docker.io/library/ubuntu@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09'
CPP = 'build-essential cmake ninja-build git python3 pkg-config'; name = lambda t: os.path.basename(t)[:-4]
def llama(j, flags): return f"cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release -DGGML_NATIVE=OFF -DLLAMA_CURL=OFF -DLLAMA_OPENSSL=OFF -DGGML_CCACHE=OFF {flags} > /tmp/configure.log 2>&1 || {{ tail -20 /tmp/configure.log; exit 1; }}; ninja -j$(nproc) -C build {' '.join(sorted({name(t) for t in j['tests'] if re.search(r'/test-[^/]*[.]cpp$', t)}))}"
def llama_tests(j, backend, env=''):
    out = []
    for t in sorted({name(t) for t in j['tests'] if re.search(r'/test-[^/]*[.]cpp$', t)}): out.append(f"{env} ./build/bin/test-backend-ops test -b {backend} -o {j['ops']}" if t == 'test-backend-ops' else f'ctest --test-dir build -R "^{t}(-|$)" --output-on-failure')
    return out
def llama_read(cmd, rc, o):
    if 'test-backend-ops' in cmd:
        g = {a: b == 'OK' for a, b in re.findall(r'^\s+([A-Z_0-9]+\(.*\)):.*?\b(OK|FAIL)\b', o, re.M)}
        if rc != 0: g['the whole run'] = False
        elif g: g['the whole run'] = all(g.values())
        return g
    t = re.search(r'\^([\w-]+)\(', cmd)[1]; return {t: rc == 0 and 'No tests were found' not in o}
def sqlite_read(cmd, rc, o):
    t = cmd.split()[-1]; m = re.search(r'(\d+) errors? out of (\d+) tests', o); g = {x: False for x in re.findall(r'^! (\S+) expected', o, re.M)}; g.update({x: True for x in re.findall(r'^(\S+)\.\.\. Ok$', o, re.M)}); g[t] = rc == 0 and bool(m) and m[1] == '0'; return g
LLVM = '4587c4f81f6c17fa47e799a011e095488df420dd'; TOOLS = 'llc opt llvm-mc llvm-objdump llvm-readobj llvm-as llvm-dis llvm-config FileCheck not count split-file'
# clang won't replace an object file it may not write to, so those get that permission; it writes a new file and renames it, so the shared one never changes
# one build for all jobs. It lies in /opt, which the boxes share without being able to write into it, so what ninja and TableGen write in place is made the box's own first
LLVM_PREP = f"""pip install -q --break-system-packages cmake==3.31.6 && cd /src/llvm-project && cmake -S llvm -B /opt/llvm-build -G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_CXX_FLAGS_RELEASE=-O1 -DCMAKE_C_COMPILER=clang -DCMAKE_CXX_COMPILER=clang++ -DLLVM_USE_LINKER=lld -DLLVM_ENABLE_ASSERTIONS=ON -DLLVM_APPEND_VC_REV=OFF -DLLVM_TARGETS_TO_BUILD='AMDGPU;NVPTX' -DLLVM_INCLUDE_BENCHMARKS=OFF -DLLVM_INCLUDE_EXAMPLES=OFF -DLLVM_INCLUDE_DOCS=OFF -DLLVM_ENABLE_ZLIB=OFF -DLLVM_ENABLE_ZSTD=OFF -DLLVM_ENABLE_LIBXML2=OFF > /tmp/configure.log 2>&1 && ninja -j$POD_THREADS -C /opt/llvm-build {TOOLS} > /tmp/build.log 2>&1 || {{ tail -n 20 /tmp/configure.log /tmp/build.log; exit 1; }}; find /opt/llvm-build -name '*.o' -exec chmod a+w {{}} + ; touch /opt/llvm-build/.built"""
LLVM_BUILD = f"""B=/opt/llvm-build; own() {{ while IFS= read -r -d '' f; do cp -p "$f" "$f.own" && mv -f "$f.own" "$f"; done; }}
find $B -maxdepth 1 -name '.ninja_*' -type f -links +1 -print0 | own; [ -z "$(find llvm/lib/Target llvm/include -name '*.td' -newer $B/.built | head -1)" ] || find $B/lib/Target $B/include \\( -name '*.inc' -o -name '*.d' \\) -links +1 -print0 | own
ninja -j$(nproc) -C $B {TOOLS} > /tmp/build.log 2>&1 || {{ grep -A12 -E 'error:|FAILED' /tmp/build.log | head -60; exit 1; }}"""
def lit_read(cmd, rc, o): return {a: r in ('PASS', 'XFAIL') for r, a in re.findall(r'^(PASS|FAIL|XFAIL|XPASS|TIMEOUT|UNRESOLVED): LLVM :: (\S+)', o, re.M)}
R = {   # packages, clone, build, checks, how to read them
    'sqlite': dict(url='https://github.com/sqlite/sqlite', apt=f'{CPP} tcl-dev tclsh zlib1g-dev', build=lambda j: '[ -f Makefile ] || CFLAGS=-O0 ./configure --enable-all --enable-debug > /tmp/configure.log 2>&1; make -j$(nproc) testfixture', run=lambda j: ['./testfixture ' + t for t in [*[t for t in j['tests'] if t.endswith('.test')][:4], 'test/select1.test', 'test/insert.test', 'test/where.test']], read=sqlite_read),
    'llama': dict(url='https://github.com/ggml-org/llama.cpp', apt=CPP, build=lambda j: llama(j, ''), run=lambda j: llama_tests(j, 'CPU'), read=llama_read),
    'llama-vulkan': dict(url='https://github.com/ggml-org/llama.cpp', apt=f'{CPP} libvulkan-dev mesa-vulkan-drivers glslc glslang-tools spirv-headers spirv-tools', build=lambda j: llama(j, '-DGGML_VULKAN=ON'), run=lambda j: llama_tests(j, 'Vulkan0', 'GGML_VK_VISIBLE_DEVICES=0'), read=llama_read),
    # graphics card code of a compiler, no card needed. All jobs start from one commit of LLVM with their fix taken out again ("undo")
    'llvm-gpu': dict(url='https://github.com/llvm/llvm-project', at=LLVM, cwd='/src/llvm-project', keep=[['llvm', 'cmake', 'third-party', 'libc', ':(exclude)llvm/test', ':(exclude)llvm/docs', ':(exclude)libc/test'], ['llvm/test/*.py', 'llvm/test/*.in', ':(glob)llvm/test/**/CMakeLists.txt', 'llvm/test/FileCheck', 'llvm/test/TableGen', 'llvm/test/Unit', ':(glob)llvm/test/**/lit.local.cfg*', ':(glob)llvm/test/**/AMDGPU/**', ':(glob)llvm/test/**/NVPTX/**']], apt=f'{CPP} clang lld python3-pip', prep=LLVM_PREP, build=lambda j: LLVM_BUILD, run=lambda j: ['/opt/llvm-build/bin/llvm-lit -v ' + ' '.join(x) for x in (j['tests'], j['near']) if x], read=lit_read),
    # sm_86: RTX A4000 to A6000, 3090. NVIDIA's own image from Docker Hub brings the compiler; the driver is the pod's
    'llama-cuda': dict(url='https://github.com/ggml-org/llama.cpp', base='docker.io/nvidia/cuda@sha256:7fc48a36965c6d0e5c9717dd899b2851cabb2dfef43d95dd12046a2d40bdc90f', apt=CPP, card=True, build=lambda j: llama(j, '-DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES=86'), run=lambda j: llama_tests(j, 'CUDA0'), read=llama_read),
}
ref = lambda k: 'mined/' + k; tree = lambda k: f"{term.STORE}/img/{re.sub(r'[^A-Za-z0-9.]+', '_', ref(k))}"; clone = lambda k: f"{SRC}/{R[k]['url'].split('/')[-1]}"; host = lambda *c, **k: subprocess.run(c, capture_output=True, **k)
def fetch(r, c):
    """one commit of a project too big to clone whole"""
    x = host('git', 'init', '-q', '--bare', c, cwd='/'); return x if x.returncode else host('git', '-C', c, 'fetch', '-q', '--depth', '1', r['url'], r['at'])
def setup(k):
    """once a recipe, by root and with the network: the clone and the Linux with its build tools"""
    d, c = tree(k), clone(k)
    with term.lock('src' + c):
        if not os.path.exists(c + '.ok'):
            shutil.rmtree(c, ignore_errors=True); os.makedirs(SRC, exist_ok=True); os.chmod(SRC, 0o700); r = fetch(R[k], c) if 'at' in R[k] else host('git', 'clone', '-q', '--bare', R[k]['url'], c, cwd='/')
            if r.returncode: raise RuntimeError('clone: ' + r.stderr.decode()[-200:])
            open(c + '.ok', 'w').close()
    with term.lock(d):
        if os.path.exists(d + '/ok'): return
        base, conf = term.image(R[k].get('base', BASE)); shutil.rmtree(d, ignore_errors=True); os.makedirs(d); t = d + '/tree'; r = host('cp', '-a', base, t)
        for x in ('null', 'zero', 'random', 'urandom', 'full'):
            p = f'{t}/dev/{x}'; os.path.lexists(p) and os.remove(p); host('cp', '-a', '/dev/' + x, p)
            if not os.path.lexists(p): open(p, 'wb').write({'zero': bytes(1 << 20), 'random': os.urandom(1 << 20), 'urandom': os.urandom(1 << 20)}.get(x, b'')); os.chmod(p, 0o666)   # some pods may not make device files: plain files do for installing packages, and the boxes get the pod's real ones
        shutil.copy('/etc/resolv.conf', t + '/etc/resolv.conf'); r = host('chroot', t, 'bash', '-c', f"export DEBIAN_FRONTEND=noninteractive; chmod 1777 /tmp; apt-get -o APT::Sandbox::User=root update -qq && apt-get -o APT::Sandbox::User=root install -y -qq {R[k]['apt']} && apt-get clean")
        if r.returncode: raise RuntimeError('apt: ' + (r.stdout + r.stderr).decode('utf-8', 'replace')[-300:])
        if 'prep' in R[k]:   # one build for all jobs of this recipe
            w = t + R[k]['cwd']; os.makedirs(w); t0 = time.time()
            for x in R[k]['keep']: open(d + '/src.tar', 'wb').write(git(k, 'archive', R[k]['at'], '--', *x)); r = host('tar', '-xf', d + '/src.tar', '-C', w); os.remove(d + '/src.tar'); crash.must((r.returncode, r.stderr.decode('utf-8', 'replace')), 'the source')
            r = host('chroot', t, 'env', 'POD_THREADS=' + str(os.environ.get('POD_THREADS') or os.cpu_count()), 'bash', '-c', R[k]['prep']); print(f'{k}: the build all jobs share took {time.time() - t0:.0f} s', flush=True)
            if r.returncode: raise RuntimeError('the shared build: ' + (r.stdout + r.stderr).decode('utf-8', 'replace')[-900:])
        for x in ('null', 'zero', 'random', 'urandom', 'full'): os.path.lexists(f'{t}/dev/{x}') and os.remove(f'{t}/dev/{x}'); open(f'{t}/dev/{x}', 'w').close()
        json.dump({**conf, 'WorkingDir': '/src'}, open(d + '/config.json', 'w'))
        if R[k].get('card'):   # the boxes must reach the card before any job is tried
            b = start(k, next(term.UIDS)); rc, o = b.cmd(['python3', '-c', "import ctypes; c = ctypes.CDLL('libcuda.so.1'); n = ctypes.c_int(); print('cuda', c.cuInit(0), c.cuDeviceGetCount(ctypes.byref(n)), n.value)"]); b.close()
            if not re.search(r'cuda 0 0 [1-9]', o): print('NO CARD IN THE BOXES: ' + o[-300:], flush=True); os._exit(6)
        open(d + '/ok', 'w').close()
def start(k, uid):
    b = term.Box(uid); b.clone(tree(k) + '/tree'); c = json.load(open(tree(k) + '/config.json')); b.env = {**dict(x.split('=', 1) for x in c.get('Env') or []), 'OMP_NUM_THREADS': bug.JOBS}; return b
def git(k, *c): r = host('git', '-C', clone(k), *c); return r.stdout if r.returncode == 0 else (_ for _ in ()).throw(RuntimeError(f"git {c[0]}: {r.stderr.decode('utf-8', 'replace')[-200:]}"))
def ops(j, k):
    """which operations test-backend-ops should run: those whose test cases the fix added or changed"""
    d = git(k, 'diff', '-U40', j['parent'], j['fix'], '--', 'tests/test-backend-ops.cpp').decode('utf-8', 'replace'); f = git(k, 'show', j['fix'] + ':tests/test-backend-ops.cpp').decode('utf-8', 'replace'); add = ' '.join(l for l in d.splitlines() if l[:1] == '+'); out = set()
    for n in set(re.findall(r'new test_(\w+)', add)) or set(re.findall(r'(?:new|struct) test_(\w+)', d)): m = re.search(r'struct test_%s\b.*?\n\};' % n, f, re.S); out |= set(re.findall(r'return "([A-Z_0-9]+)"', m[0]) if m else []) or {n.upper()}
    if not out: raise RuntimeError('no operation named in the changed tests')
    return ','.join(sorted(out)[:5])
def checks(b, j):
    """({check: held}, the end of what was printed), or (None, why)"""
    g = {}; said = []; r = R[j['mined']]
    for c in r['run'](j):
        rc, o = b.cmd(['bash', '-c', c], cwd=j['cwd'], limit=900); o = re.sub(r'\x1b\[[0-9;]*m', '', o); x = r['read'](c, rc, o); g.update(x if rc is not None else {**x, c: False})
        if rc is None: g['ran out of time'] = False
        if not all(x.values()): said.append(f'$ {c}\n' + '\n'.join(l[:300] for l in [l for l in o.splitlines() if re.search(r'FAIL|^! |expected|rror|ssert|Got|UNREACHABLE', l)][:30] or [l for l in o.splitlines() if not l.endswith('... Ok')][-25:]))
    return g, '\n\n'.join(said)[:5000]
def ready(j, tasks, uid):
    p = f"{term.STORE}/prep/{j['key']}"; os.makedirs(f'{term.STORE}/prep', exist_ok=True); b = None; t0 = time.time(); k = j['mined']; d = j['cwd']; must = crash.must
    try:
        if os.path.exists(p + '.ok'): j.update(json.load(open(p + '.ok'))); return p, ''
        setup(k)
        with bug.SLOTS:
            b = start(k, uid)
            if 'at' in R[k]:   # the shared source, with this job's fix taken out again
                os.makedirs(f"{tasks}/{j['key']}/solution", exist_ok=True); g = f"{tasks}/{j['key']}/solution/gold.patch"; open(g, 'w', encoding='utf-8').write(j['gold']); b.put(g, '/tmp/gold.patch'); b.cwd = d
                must(b.cmd(['git', 'apply', '-R', '--whitespace=nowarn', '/tmp/gold.patch'], limit=120), 'taking the fix out'); b.plain('rm', '-f', b.root + '/tmp/gold.patch')
            else:
                s = b.top + '/src'; os.makedirs(s); tar = b.top + '/src.tar'; open(tar, 'wb').write(git(k, 'archive', j['parent'])); must((lambda r: (r.returncode, r.stderr.decode('utf-8', 'replace')))(host('tar', '-xf', tar, '-C', s)), 'the source'); os.remove(tar)
                for t in j['tests']:
                    try: x = git(k, 'show', f"{j['fix']}:{t}")
                    except RuntimeError: os.path.lexists(f'{s}/{t}') and os.remove(f'{s}/{t}'); continue   # the fix deletes this test
                    os.makedirs(os.path.dirname(f'{s}/{t}'), exist_ok=True); m = os.stat(f'{s}/{t}').st_mode if os.path.exists(f'{s}/{t}') else 0o644; open(f'{s}/{t}', 'wb').write(x); os.chmod(f'{s}/{t}', m)
                gold = git(k, 'diff', '--binary', '--no-renames', j['parent'], j['fix'], '--', '.', *[':!' + t for t in j['tests']]); os.makedirs(f"{tasks}/{j['key']}/solution", exist_ok=True); open(f"{tasks}/{j['key']}/solution/gold.patch", 'wb').write(gold)
                if any('test-backend-ops' in t for t in j['tests']): j['ops'] = ops(j, k)
                b.put(s, d); shutil.rmtree(s); b.cwd = d
            must(b.cmd([*bug.GIT, 'init', '-q', '.'], limit=60), 'init'); must(b.cmd([*bug.GIT, 'add', '-f', '-A'], limit=300), 'add'); must(b.cmd([*bug.GIT, 'commit', '-q', '--no-verify', '-m', 'Start'], limit=300), 'commit')
            line = R[k]['build'](j); run = R[k]['run'](j); crash.script(b, '/usr/local/bin/rebuild', f'#!/bin/bash\n# builds what the tests need, from the source as it is now\ncd {d} || exit 1\n{line}\n'); crash.script(b, '/usr/local/bin/retest', f'#!/bin/bash\n# runs the tests that go with this bug\ncd {d} || exit 1\nbad=0; set -o pipefail   # tests that hold are not printed\n' + ''.join(x + r" 2>&1 | sed -E '/(\.\.\. Ok|OK(\x1b\[0m)?)$|^(PASS|XFAIL|UNSUPPORTED): /d' || bad=1" + '\n' for x in run) + 'exit $bad\n')
            t = time.time(); rc, o = b.cmd(['rebuild'], limit=LIMIT); secs = int(time.time() - t)
            if rc != 0: raise RuntimeError(f'the build before the fix gave {rc} after {secs} s: ' + o[-300:])
            if b.cmd([*bug.GIT, 'diff', '--quiet'], limit=120)[0]: b.cmd([*bug.GIT, 'add', '-u'], limit=120); must(b.cmd([*bug.GIT, 'commit', '-q', '--no-verify', '--amend', '-m', 'Start'], limit=120), 'commit')
            json.dump({'env': b.env, 'cwd': d, 'loose': crash.loose(b, d)[:20000]}, open(p + '.json', 'w')); b.save(p, own=True); b.close(); b = term.fresh(p, uid); before, said = checks(b, j); b.close()
            b = term.fresh(p, uid); b.put(f"{tasks}/{j['key']}/solution/gold.patch", '/tmp/gold.patch'); must(b.cmd([*bug.GIT, 'apply', '--whitespace=nowarn', '/tmp/gold.patch'], limit=120), "the project's own fix does not go in"); b.plain('rm', '-f', b.root + '/tmp/gold.patch')
            must(b.cmd(['rebuild'], limit=LIMIT), 'the build after the fix'); after, o = checks(b, j)
            if 'ran out of time' in after: raise RuntimeError('its tests run past 15 minutes')
            t = [x for x, y in after.items() if y and not before.get(x)]; keep = [x for x, y in after.items() if y and before.get(x)]
            if not t: raise RuntimeError(f'nothing fails before the fix and passes after it ({sum(after.values())} of {len(after)} hold after): ' + o[-250:])
            m = {'issue': said, 'secs': secs, 'target': t, 'keep': keep, **({'ops': j['ops']} if 'ops' in j else {})}
        j.update(m); json.dump(m, open(p + '.ok', 'w'))
        with bug.NOTE: bug.TALLY['ok'] += 1
        print(f"ready {j['key']} {time.time() - t0:.0f} s, {len(t)} checks fail before the fix and pass after it, {len(keep)} others hold, a build takes {secs} s", flush=True); return p, ''
    except Exception as e:
        with bug.NOTE: bug.TALLY['out'] += 1
        print(f"out {j['key']} {type(e).__name__} {str(e)[:500]}".replace('\n', ' '), flush=True); bug.drop(j); return None, str(e)[:300]
    finally:
        if b: b.close()
def judge(b, j, tasks, p):
    """(passed, why, the change)"""
    d = j['cwd']; m = json.load(open(p + '.json')); gold = bug.touched(open(f"{tasks}/{j['key']}/solution/gold.patch", encoding='utf-8', errors='replace').read()); G = lambda x, *c: x.cmd([*bug.GIT, *c], cwd=d, limit=300); b.cmd(['rm', '-f', d + '/.git/index.lock'], limit=30)
    had = set(m['loose']); new = [x for x in crash.loose(b, d) if x not in had and re.search(r'\.(c|cc|cpp|cxx|h|hh|hpp|hxx|inc|inl|cu|cuh|comp|glsl|metal|rs|py)$', x)]
    if new: G(b, 'add', '-f', '--', *new[:50])
    rc, o = G(b, 'add', '-u'); base = G(b, 'rev-list', '--max-parents=0', 'HEAD')[1].strip()[-40:]; rc2, names = G(b, 'diff', '--cached', '--name-only', '--no-renames', base)
    if rc or rc2: return False, 'git no longer works in the project: ' + (o + names)[-200:], ''
    src = [x for x in names.splitlines() if x and (x in gold or not (x in j['tests'] or bug.TEST.search(x)))]
    if not src: return False, 'no source file changed', ''
    if bad := [x for x in src if crash.BUILD.search(x) and x not in gold]: return False, 'changed the build: ' + ', '.join(bad[:3]), ''
    if len(src) > 40: return False, f'changed {len(src)} files', ''
    rc, o = G(b, 'diff', '--cached', '--binary', '--no-renames', '--no-ext-diff', '--no-textconv', '--output=/tmp/agent.diff', base, '--', *src); q = b.real('/tmp/agent.diff')
    if rc or not os.path.isfile(q) or not 0 < os.path.getsize(q) < 4e5: return False, 'the change is empty or too large', ''
    raw = open(q, 'rb').read(); t = raw.decode('utf-8', 'replace'); n = term.fresh(p, b.uid); s = n.top + '/agent.diff'; open(s, 'wb').write(raw); n.put(s, '/tmp/agent.diff'); rc, o = G(n, 'apply', '--whitespace=nowarn', '/tmp/agent.diff')
    if rc: return False, 'the change does not go on a fresh copy: ' + o[-200:], t
    rc, o = n.cmd(['rebuild'], limit=LIMIT)
    if rc != 0: return False, 'the change does not build: ' + o[-200:], t
    got, o = checks(n, j); miss = [x for x in j['target'] if not got.get(x)]; broke = [x for x in j['keep'] if not got.get(x)]
    return not miss and not broke, (f"{len(miss)} of {len(j['target'])} checks still fail" if miss else '') + (f'; {len(broke)} other checks broke' if broke else ''), t
def prompt(j): return f"The project in {j['cwd']} is {j['repo']}, as it was in {j['date'][:7]}. Its tests show a bug:\n\n```\n{j['issue']}\n```\n\nThe tests in {', '.join(j['tests'][:6])} already describe the right behaviour. Please find the cause and fix it in the source. These commands work here:\n- rebuild builds what the tests need (about {max(1, round(j['secs'] / 30) / 2):g} min from nothing, less after a small change)\n- retest runs the tests that go with this bug\n\nDon't change the tests or the build files. Rebuild and run retest when you're done, then tell me what was wrong and what you changed."

"""term.py: UltraTerminal tasks without Docker (a rented pod can't run it). The task's public image is unpacked to a folder, its Dockerfile steps are replayed
there, and everything runs in that folder through proot: it looks like root on the task's own Linux, but it is a plain user of the pod with no network
(sandbox.py, nonet.c). A task is kept only if its checker says 0 before and 1 after the task's own solution, in this box.   term.py prep TASKS_DIR JOBS.jsonl OUT"""
import hashlib, itertools, json, os, re, shlex, shutil, stat, subprocess, sys, tarfile, threading, time
import sandbox
STORE = os.environ.get('TERM_DIR', '/srv/nl-term'); PYTEST = os.environ.get('PYTEST_DIR', ''); LOCKS = {}; UIDS = itertools.count(20000); GUARD = threading.Lock()   # PYTEST_DIR: pytest and what it needs, plain Python files
sh = lambda *c, **k: subprocess.run(c, capture_output=True, text=True, **k)
def lock(n):
    with GUARD: return LOCKS.setdefault(n, threading.Lock())
DISK_WAIT = int(os.environ.get('DISK_WAIT', 0))   # seconds to wait for free disk before an image is given up
BIGGEST = float(os.environ.get('IMAGE_MB', 0)); OWN = bool(BIGGEST or os.environ.get('OWN_BLOBS')); USES = {}   # how many tasks still need an image: the last one deletes it (a prepared task keeps its own names for the files)
def size(ref):
    r = sh('skopeo', 'inspect', '--raw', ref)
    try: return sum(l['size'] for l in json.loads(r.stdout).get('layers', [])) / 1e6
    except (ValueError, KeyError): return 0
def ref_of(task): return next((re.sub(r'--platform=\S+\s*', '', v.strip()).split()[0] for k, v, _ in steps(open(task + '/environment/Dockerfile').read()) if k == 'FROM'), '')
def done_with(ref):
    if ref.startswith('own/'): return   # many projects share it
    with GUARD: USES[ref] = USES.get(ref, 1) - 1; last = USES[ref] <= 0
    if last: shutil.rmtree(f"{STORE}/img/{re.sub(r'[^A-Za-z0-9.]+', '_', ref)}", ignore_errors=True)
def own(ref):
    """a base of our own: a public image with a folder of tools added (data/own/NAME: base.json and files/). Many small projects share one"""
    k = os.path.dirname(os.path.abspath(__file__)) + '/data/own/' + ref[4:].split('@')[0]; m = json.load(open(k + '/base.json')); d = f"{os.environ.get('OWN_BASES', STORE)}/img/{re.sub(r'[^A-Za-z0-9.]+', '_', ref)}"
    if m['image'] != ref: raise RuntimeError(f"image: this kit has {m['image']}")
    with lock(d):
        if not os.path.exists(d + '/ok'):
            tree, c = image(m['from']); shutil.rmtree(d, ignore_errors=True); os.makedirs(d); x = Box(next(UIDS)); x.clone(tree)
            for f in m.get('drop', []): x.plain('rm', '-rf', x.real(f))
            for y in m.get('also', []):   # one folder or file of another public image
                t, _ = image(y['image']); x.put(t + y['path'], y['to'])
            for i in {y['image'] for y in m.get('also', [])}: done_with(i)
            for f, to in m.get('links', {}).items(): x.plain('ln', '-sfn', to, x.root + f)
            for f in sorted(os.listdir(k + '/files')) if os.path.isdir(k + '/files') else []: x.put(f'{k}/files/{f}', '/' + f)
            if os.path.exists(k + '/files.tar.zst'): x.unpack(k + '/files.tar.zst')
            for f, s in m.get('times', {}).items(): x.plain('find', x.real(f), '-exec', 'touch', '-h', '-d', s, '{}', '+')   # Julia's compiled packages are only used while the source files keep the time they had
            x.save(d + '/tree'); x.close(); json.dump({**c, 'WorkingDir': '/'}, open(d + '/config.json', 'w')); open(d + '/ok', 'w').close()
    return d + '/tree', json.load(open(d + '/config.json'))
def image(ref):
    """pulls and unpacks an image once; gives (its folder, its config)"""
    if ref.startswith('own/'): return own(ref)
    d = f"{STORE}/img/{re.sub(r'[^A-Za-z0-9.]+', '_', ref)}"
    with lock(d):
        if not os.path.exists(d + '/ok'):
            shutil.rmtree(d, ignore_errors=True); os.makedirs(d); B = d + '/blobs' if OWN else f'{STORE}/blobs'; os.makedirs(B, exist_ok=True)
            for k in range(6):   # the copy on Hugging Face's registry first, then the image it was copied from
                o = re.sub(r':[^/:@]+@', '@', FROM.get(ref) or '') if k % 2 or os.environ.get('IMAGES_AT_SOURCE') else None; src = o or re.sub(r':[^/:@]+@', '@', ref)   # skopeo 1.13 refuses a tag and a digest together
                ref_ = src if ':/' in src else 'docker://' + src
                if BIGGEST and (mb := size(ref_)) > BIGGEST: raise RuntimeError(f'image: {mb:.0f} MB, over the {BIGGEST} MB this pod takes')
                t = time.time()
                while shutil.disk_usage(STORE).free < float(os.environ.get('DISK_FLOOR', 30e9)):   # other jobs give their disk back when they end
                    if time.time() - t > DISK_WAIT: raise RuntimeError('image: under 30 GB of disk left')
                    time.sleep(10)
                r = sh('skopeo', 'copy', '--quiet', '--dest-shared-blob-dir', B, ref_, f'oci:{d}/i:x')
                if r.returncode == 0: break
                time.sleep(15 * (k + 1))
            else: raise RuntimeError('image: ' + r.stderr[-300:])
            b = lambda h: f"{B}/{h.replace(':', '/')}"; m = json.load(open(b(json.load(open(f'{d}/i/index.json'))['manifests'][0]['digest']))); json.dump(json.load(open(b(m['config']['digest'])))['config'], open(d + '/config.json', 'w'))
            x = Box(next(UIDS)); x.layers([b(y['digest']) for y in m['layers']]); x.save(d + '/tree'); x.close(); open(d + '/ok', 'w').close()
            if OWN: shutil.rmtree(B, ignore_errors=True)   # unpacked: the packed copy is only disk
    return d + '/tree', json.load(open(d + '/config.json'))
FROM = json.load(open(os.environ['IMAGES'])) if os.path.exists(os.environ.get('IMAGES', '')) else {}
def user(uid): return ['setpriv', '--reuid', str(uid), '--regid', str(uid), '--clear-groups']
DEEP = ('root/.rustup/toolchains', 'root/.sdkman/candidates', 'root/.nvm/versions', 'root/.pyenv/versions', 'root/.julia/packages', 'root/.julia/artifacts', 'root/.m2/repository', 'root/.opam', 'home/opam/.opam', 'workspace/.opam', 'root/.pub-cache/hosted')   # big toolchains outside /usr and /opt: shared like those
LOOSE = ('root/.julia/packages', 'root/.m2/repository', 'root/.opam', 'home/opam/.opam', 'workspace/.opam', 'root/.pub-cache/hosted')
class Box:
    """what write.py's tools need: real(), cmd(), shown, root, uid"""
    shown = ''
    def __init__(self, uid):
        self.uid, self.top = uid, f'{sandbox.JOBS}/{uid}'; self.root = self.top + '/box'; self.env, self.cwd = {}, '/'; shutil.rmtree(self.top, ignore_errors=True); os.makedirs(self.root); os.makedirs(self.top + '/tmp'); sh('chown', '-R', f'{uid}:{uid}', self.top); os.chmod(self.top, 0o755)
    def unpack(self, tar):   # as the box's own user, so nothing in an image can write outside or own anything
        with open(tar, 'rb') as f: head = f.read(4)
        z = ['-I', 'zstd'] if head == b'\x28\xb5\x2f\xfd' else ['-z'] if head[:2] == b'\x1f\x8b' else []
        with open(tar, 'rb') as f: r = subprocess.run([*user(self.uid), 'tar', '-x', *z, '--no-same-owner', '--delay-directory-restore', '--exclude=dev/*', '--exclude=./dev/*', '-C', self.root], stdin=f, capture_output=True, text=True)
        bad = [l for l in r.stderr.splitlines() if not re.search(r'mknod|Exiting|time stamp|xattr|extended header', l)]
        if bad: raise RuntimeError('unpack: ' + ' | '.join(bad[:3]))
    def layers(self, ls):
        for l in ls:
            r = sh('tar', '-tf', l); gone = [x for x in r.stdout.splitlines() if os.path.basename(x).startswith('.wh.')]
            for x in gone:   # files an upper layer deletes
                d, n = os.path.split(x); p = os.path.join(self.root, d)
                for t in (os.listdir(p) if os.path.isdir(p) and not os.path.islink(p) else []) if n == '.wh..wh..opq' else [n[4:]]: self.plain('rm', '-rf', os.path.join(p, t))
            self.plain('chmod', '-R', 'u+rwX', self.root) if l != ls[0] else None; self.unpack(l)
            for x in gone: self.plain('rm', '-f', os.path.join(self.root, x))
        self.plain('chmod', '-R', 'u+rwX', self.root); self.plain('mkdir', '-p', *[f'{self.root}/{x}' for x in ('dev/shm', 'proc', 'tmp', 'root', 'run')]); self.plain('chmod', '1777', self.root + '/tmp'); self.plain('touch', *[f'{self.root}/dev/{x}' for x in DEV])
        for x, to in (('fd', ''), ('stdin', '/0'), ('stdout', '/1'), ('stderr', '/2')): self.plain('ln', '-sfn', '/proc/self/fd' + to, f'{self.root}/dev/{x}')   # without /dev/fd bash can't do <(...): kotlinc got no files, opened its prompt and waited for ever
    def plain(self, *c): return sh(*user(self.uid), *c)
    def real(self, p):
        """a path inside the box to its place on the pod, following links the way the box sees them"""
        todo = [x for x in ('/' + str(p) if str(p).startswith('/') else self.cwd + '/' + str(p)).split('/') if x not in ('', '.')]; at = []; n = 0
        while todo:
            x = todo.pop(0)
            if x == '..': at = at[:-1]; continue
            q = '/'.join([self.root, *at, x])
            if os.path.islink(q):
                n += 1; l = os.readlink(q)
                if n > 40: raise ValueError(f'{p}: too many links')
                if l.startswith('/'): at = []
                todo = [y for y in l.split('/') if y not in ('', '.')] + todo; continue
            at.append(x)
        return '/'.join([self.root, *at])
    def own(self): pass
    def cmd(self, cmd, cwd=None, limit=120, env=None, net=False):
        w = cwd[len(self.root):] or '/' if cwd and cwd.startswith(self.root) else cwd or self.cwd
        e = {'PATH': '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin', 'HOME': '/root', 'LANG': 'C.UTF-8', 'TMPDIR': '/tmp', 'PROOT_TMP_DIR': self.top + '/tmp', 'PROOT_NO_SECCOMP': '1', 'GIT_CONFIG_COUNT': '1', 'GIT_CONFIG_KEY_0': 'safe.directory', 'GIT_CONFIG_VALUE_0': '*', **self.env, **(env or {})}
        if net: e.update({k: v for k, v in os.environ.items() if k.lower() in ('http_proxy', 'https_proxy', 'no_proxy', 'pip_cert')})
        rc, o = sandbox.run([*OLDCALLS, os.environ.get('PROOT', 'proot'), '-r', self.root, '-0', '-w', w, '-b', '/proc', *[y for x in DEV for y in ('-b', '/dev/' + x)], *BINDS, *(NET_BINDS if net else []), *cmd], self.top, self.uid, env=e, limit=limit, fsize=2000, nproc=3000, net=net)
        return rc, '\n'.join(l for l in o.splitlines() if not re.match(r"proot (info|warning): |tcsetpgrp|bash: (cannot set terminal|no job control)", l))
    def clone(self, tree, whole=False):
        """a copy of a saved folder. /usr and /opt, nearly all of the size, share their files with the saved one: those stay root's, so the box can replace or
        delete them (its folders are its own) but never write into them. The rest is copied and belongs to the box's user. whole: copy it all (dpkg makes second names for files it replaces, which only their owner may)"""
        me = f'{self.uid}:{self.uid}'; big = [x for x in (() if whole else ('usr', 'opt', 'own', *DEEP)) if os.path.isdir(f'{tree}/{x}') and not os.path.islink(f'{tree}/{x}') and not any(os.path.islink(f'{tree}/' + '/'.join(x.split('/')[:i])) for i in range(1, x.count('/') + 1))]
        def part(x):
            s, t = f'{tree}/{x}', f'{self.root}/{x}'
            if x in big: c = ['cp', '-al', s, t]
            elif any(y.startswith(x + '/') for y in big): os.mkdir(t); shutil.copystat(s, t); os.chown(t, self.uid, self.uid); [part(f'{x}/{y}') for y in os.listdir(s)]; return
            else: c = ['cp', '-a', s, t]
            r = sh(*c)
            if r.returncode: raise RuntimeError('clone: ' + r.stderr[-200:])
            if x not in big: sh('chown', '-hR', me, t)
        for x in os.listdir(tree): part(x)
        for x in (open(tree + '.own', encoding='utf-8', errors='surrogateescape').read().split('\0') if big and os.path.exists(tree + '.own') else []):   # what the task's own setup put there is the box's to change, as it is for root in Docker
            if x: t = f'{self.root}/{x}'; sh('rm', '-f', t); sh('cp', '-a', f'{tree}/{x}', t); sh('chown', '-h', me, t)
        if big: sh('find', *[f'{self.root}/{x}' for x in big], '-type', 'd', '-exec', 'chown', me, '{}', '+')
        for x in big:   # package folders whose tools write into their own small files (Maven's notes, opam's locks): the box gets its own copy of those
            if x not in LOOSE: continue
            for d, _, F in os.walk(f'{self.root}/{x}'):
                for f in F:
                    q = f'{d}/{f}'; s = os.lstat(q)
                    if stat.S_ISREG(s.st_mode) and s.st_size < 16384: shutil.copy2(q, q + '.~own'); os.chown(q + '.~own', self.uid, self.uid); os.replace(q + '.~own', q)
    def put(self, src, dst):
        """COPY: from the pod into the box. The copy itself runs as the box's user, so a link inside the box can't lead it anywhere else"""
        t = self.top + '/stage'; sh('rm', '-rf', t); sh('cp', '-rT', src, t); sh('chown', '-hR', f'{self.uid}:{self.uid}', t); p = self.real(dst); d = os.path.isdir(src)
        if not d and os.path.isdir(p): p += '/' + os.path.basename(src)
        self.plain('mkdir', '-p', p if d else os.path.dirname(p)); r = self.plain('cp', '-rT', '--preserve=mode', t, p); sh('rm', '-rf', t)
        if r.returncode: raise RuntimeError('copy: ' + r.stderr[-200:])
    def save(self, d, own=False):
        shutil.rmtree(d, ignore_errors=True)
        if own:   # the image's files have a second name (the saved image); a file with one name was made by the task's setup
            o = sh('find', *[x for x in ('usr', 'opt') if os.path.isdir(f'{self.root}/{x}') and not os.path.islink(f'{self.root}/{x}')], '-type', 'f', '-links', '1', '-size', '-20M', '-print0', cwd=self.root, errors='surrogateescape').stdout
            open(d + '.own', 'w', encoding='utf-8', errors='surrogateescape').write(o if o.count('\0') < 20000 else '')
        os.rename(self.root, d); os.makedirs(self.root); sh('chown', '-hR', '0:0', d); sh('chmod', '-R', 'a+rX', *[f'{d}/{x}' for x in ('usr', 'opt', *DEEP) if os.path.isdir(f'{d}/{x}')]); os.chmod(os.path.dirname(d), 0o755)
    def close(self): shutil.rmtree(self.top, ignore_errors=True)
OLDCALLS = [os.environ['OLDCALLS']] if os.environ.get('OLDCALLS') else []   # file calls the packaged proot does not turn (oldcalls.c)
BINDS = [y for x in os.environ.get('BOX_BINDS', '').split(':') if x for y in ('-b', x)]   # a graphics card: its device files and the pod's driver libraries
NET_BINDS = [y for x in ('/etc/resolv.conf', '/etc/hosts', *os.environ.get('NET_BINDS', '').split(':')) if x for y in ('-b', x)]
DEV = ('null', 'zero', 'random', 'urandom', 'full')
def steps(text):
    """the Dockerfile's steps, with joined lines and heredocs"""
    L = text.splitlines(); out = []; i = 0
    while i < len(L):
        l = L[i]; i += 1
        if not l.strip() or l.lstrip().startswith('#'): continue
        while l.rstrip().endswith('\\') and i < len(L):
            n = L[i]; i += 1
            if n.lstrip().startswith('#'): continue
            l = l.rstrip()[:-1] + ' ' + n
        k, _, v = l.strip().partition(' '); k = k.upper(); docs = re.findall(r'<<-?\s*[\'"]?(\w+)[\'"]?', v) if k in ('RUN', 'COPY') else []; body = []
        for t in docs:
            while i < len(L) and L[i].strip() != t: body.append(L[i]); i += 1
            body.append(L[i] if i < len(L) else t); i += 1
        out.append((k, v.replace('\\\n', '\n'), body))
    return out
def do(S, b, e, note, net=False):
    """Dockerfile steps, done in box b; e is the folder COPY takes from"""
    sub = lambda s: re.sub(r'\$\{?(\w+)\}?', lambda m: b.env.get(m.group(1), m.group(0)), s)
    for k, v, body in S:
        v = v.strip()
        if k == 'FROM':
            if ' as ' in v.lower(): raise RuntimeError('more than one build stage')
            tree, c = image(re.sub(r'--platform=\S+\s*', '', v).split()[0]); b.clone(tree, whole=net); b.env = dict(x.split('=', 1) for x in c.get('Env') or []); b.cwd = c.get('WorkingDir') or '/'
        elif k == 'WORKDIR': b.cwd = sub(v) if v.startswith('/') else os.path.join(b.cwd, sub(v)); b.plain('mkdir', '-p', b.real(b.cwd))
        elif k == 'ENV': b.env.update({m[0]: sub(m[1].strip('"\'')) for m in re.findall(r'(\w+)=("[^"]*"|\'[^\']*\'|\S+)', v)} if '=' in v.split()[0] else {v.split()[0]: sub(v.split(None, 1)[1])})
        elif k in ('COPY', 'ADD'):
            if body or '--from' in v: raise RuntimeError('a COPY step this box does not know')
            w = [x for x in (json.loads(v) if v.startswith('[') else v.split()) if not x.startswith('--')]; dst = sub(w[-1])
            for s in w[:-1]:
                p = os.path.normpath(f'{e}/{s}'); import glob
                for q in glob.glob(p) or [p]:
                    if not (q + '/').startswith(os.path.normpath(e) + '/'): raise RuntimeError('COPY from outside')
                    b.put(q, dst + ('/' + os.path.basename(q) if (dst.endswith('/') or len(w) > 2 or q != p) and os.path.isfile(q) else ''))
        elif k == 'RUN':
            if v.startswith('['): c = json.loads(v)
            elif body: c = ['bash', '-c', v + '\n' + '\n'.join(body)] if not re.match(r'<<', v) else ['bash', '-c', '\n'.join(body[:-1])]
            else: c = ['bash', '-c', v]
            if net: b.plain('mkdir', '-p', b.root + '/etc/apt/apt.conf.d') if os.path.isdir(b.root + '/etc/apt') else None; os.path.isdir(b.root + '/etc/apt') and sh(*user(b.uid), 'tee', b.root + '/etc/apt/apt.conf.d/99box', input='APT::Sandbox::User "root";\n')
            rc, o = b.cmd(c, limit=1200 if net else 300, net=net)
            if rc and net: raise RuntimeError(f'setup: {v[:80]!r} gave {rc}: {o[-300:]}')
            if rc: note.append(f'{v[:60]!r} gave {rc}: {o[-120:]}')
def base(S, uid):
    """NET_SETUP=1: the image with the steps before the first COPY done once, with the internet, and shared by every task that starts the same way (they install packages).
    Nothing of the task's own is in the box yet. Gives (its folder, environment, working folder)"""
    d = f"{STORE}/base/{hashlib.sha256(json.dumps(S).encode()).hexdigest()[:16]}"
    with lock(d):
        if os.path.exists(d + '.bad'): raise RuntimeError(open(d + '.bad').read())
        if not os.path.exists(d + '.json'):
            os.makedirs(f'{STORE}/base', exist_ok=True); b = Box(uid)
            try:
                do(S, b, None, [], net=True); m = {'env': b.env, 'cwd': b.cwd}; b.save(d); json.dump(m, open(d + '.json', 'w'))
            except RuntimeError as e: open(d + '.bad', 'w').write(str(e)); raise
            finally: b.close()
    m = json.load(open(d + '.json')); return d, m['env'], m['cwd']
def build(task, uid):
    """a fresh box with the task's image and its Dockerfile steps in it"""
    e = f'{task}/environment'; S = steps(open(e + '/Dockerfile').read()); n = next((i for i, s in enumerate(S) if s[0] in ('COPY', 'ADD')), len(S)); at = None
    if os.environ.get('NET_SETUP') and any(s[0] == 'RUN' for s in S[:n]): at = base(S[:n], uid); S = S[n:]
    b = Box(uid); note = []
    if at: b.clone(at[0]); b.env, b.cwd = dict(at[1]), at[2]
    do(S, b, e, note); b.plain('mkdir', '-p', b.root + '/logs/verifier', b.root + '/logs/artifacts')
    if PYTEST and re.search(r'python3?( -\w)* -m pytest', open(task + '/tests/test.sh', errors='replace').read()) and b.cmd(['python3', '-I', '-c', 'import pytest'])[0]:   # the checker calls pytest and the image has none
        rc, o = b.cmd(['python3', '-I', '-c', 'import site; print(site.getsitepackages()[0])'])
        if rc == 0 and o.strip().startswith('/'):
            for x in os.listdir(PYTEST): b.put(f'{PYTEST}/{x}', o.strip() + '/' + x)
    return b, note
def fresh(prep, uid):
    b = Box(uid); m = json.load(open(prep + '.json')); b.env, b.cwd = m['env'], m['cwd']; b.clone(prep); return b
def judge(b, task, limit=600, prep=None):
    """(passed, why): the task's own checker. A task with a separate checker gets the change as a diff, in a fresh box"""
    if prep:
        rc, d = b.cmd(['bash', '-c', 'git config --global --add safe.directory "$PWD"; git add -A && git diff --cached --binary HEAD > /tmp/agent.diff; wc -c < /tmp/agent.diff'], limit=60); p = b.real('/tmp/agent.diff')
        if not os.path.isfile(p) or not os.path.getsize(p): return False, 'nothing was changed'
        d = open(p, 'rb').read(); b = fresh(prep, b.uid); q = b.top + '/agent.diff'; open(q, 'wb').write(d); b.put(q, '/logs/artifacts/agent.diff')
    b.plain('rm', '-rf', b.root + '/tests', b.root + '/logs/verifier'); b.plain('mkdir', '-p', b.root + '/logs/verifier'); b.put(task + '/tests', '/tests')
    rc, o = b.cmd(['bash', '/tests/test.sh'], limit=limit); p = b.real('/logs/verifier/reward.txt')
    if os.path.isfile(j := b.real('/logs/verifier/reward.json')) and not os.path.isfile(p):   # several marks, each 0 to 1: only full marks on every one passes
        try: m = json.loads(open(j).read(20000)); no = [k for k, v in m.items() if float(v) < 1]; return bool(m) and not no, 'the task\'s checker says no: ' + ', '.join(no)[:200] if no or not m else ''
        except (OSError, ValueError, TypeError, AttributeError): return False, 'the checker gave no score: ' + o[-200:]
    try: r = float(open(p).read(64).strip())
    except (OSError, ValueError): return False, 'the checker gave no score: ' + o[-200:]
    return r >= 1, '' if r >= 1 else 'the task\'s checker says no: ' + (re.findall(r'^(?:FAILED|E  ).*', o, re.M) or [o[-200:]])[0][:200]
def prep(task, name, sep, uid):
    """the row for a task that works here, or the reason it does not"""
    t0 = time.time(); p = f'{STORE}/prep/{name}'; os.makedirs(f'{STORE}/prep', exist_ok=True); b = None
    try:
        b, note = build(task, uid); json.dump({'env': b.env, 'cwd': b.cwd, 'notes': note}, open(p + '.json', 'w')); b.save(p, own=True); b = fresh(p, uid)
        if not sep and judge(b, task)[0]: return None, 'passes with nothing done'
        b = fresh(p, uid); b.put(task + '/solution', '/solution'); rc, o = b.cmd(['bash', '/solution/solve.sh'], limit=600); b.plain('rm', '-rf', b.root + '/solution'); ok, why = judge(b, task, prep=p if sep else None)
        return (p, f'{time.time() - t0:.0f} s') if ok else (None, f'its own solution does not pass here ({rc}): {why} {o[-150:]} {note[:2]}'.replace('\n', ' '))
    except Exception as e: return None, f'{type(e).__name__} {str(e)[:250]}'
    finally:
        if b: b.close()
        if USES: done_with(ref_of(task))
if __name__ == '__main__':
    from concurrent.futures import ThreadPoolExecutor
    tasks, jobs, out = sys.argv[2:5]; J = [json.loads(l) for l in open(jobs, encoding='utf-8')]; kept = []; tag = 45000
    for j in J: x = ref_of(f"{tasks}/{j['key']}"); USES[x] = USES.get(x, 0) + 1
    def one(x):
        i, j = x; p, why = prep(f"{tasks}/{j['key']}", j['key'], j['separate'], tag + i); print('ok ' if p else 'out', j['pool'], j['key'], why, flush=True)
        if not p: shutil.rmtree(f"{STORE}/prep/{j['key']}", ignore_errors=True)
        return j if p else None
    with ThreadPoolExecutor(int(os.environ.get('CPU_SLOTS', '4'))) as x: kept = [j for j in x.map(one, enumerate(J)) if j]
    open(out, 'w', encoding='utf-8').write(''.join(json.dumps(j, ensure_ascii=False) + '\n' for j in kept)); print(f'kept term: {len(kept)} of {len(J)}')

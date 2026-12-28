"""dockbox.py: the same box for shell.py on a computer that has Docker (a free dry run at home): a container with no network, its /home/you and /tmp kept in a folder here.
DOCKBOX=1 python shell.py prove ...   The rented pod has no Docker and uses term.Box (proot)."""
import os, re, shutil, subprocess
import term
JOBS = os.environ.get('JOBS_DIR', '/srv/nl-jobs'); sh = term.sh
def image(kind, text):
    n = f'shellbox-{kind}'
    x = [y for k in ('http_proxy', 'https_proxy') if os.environ.get(k) for y in ('--build-arg', f'{k}={os.environ[k]}')]
    r = subprocess.run(['docker', 'build', '-q', '--network', 'host', *x, '-t', n, '-'], input=text, capture_output=True, text=True)
    if r.returncode: raise RuntimeError(r.stderr[-800:])
    return n
class Box(term.Box):
    def __init__(self, uid, img):
        self.uid, self.top = uid, f'{JOBS}/{uid}'; self.root = self.top + '/box'; self.env, self.cwd = {}, '/'; self.name = f'shellbox-{uid}'; sh('docker', 'rm', '-f', self.name); shutil.rmtree(self.top, ignore_errors=True)
        for x in ('home/you', 'tmp'): os.makedirs(f'{self.root}/{x}')
        sh('chown', '-R', f'{uid}:{uid}', self.top); os.chmod(self.top, 0o755); r = sh('docker', 'run', '-d', '--init', '--name', self.name, '--network', 'none', '--memory', '2g', '--pids-limit', '400', '--user', f'{uid}:{uid}', '-v', f'{self.root}/home/you:/home/you', '-v', f'{self.root}/tmp:/tmp', '--entrypoint', '', img, *(('pwsh', '-NoProfile', '-Command', 'Start-Sleep 99999') if 'pwsh' in img else ('sleep', '99999')))
        if r.returncode: raise RuntimeError(r.stderr[-300:])
    def cmd(self, cmd, cwd=None, limit=120, env=None, net=False):
        w = cwd[len(self.root):] or '/' if cwd and cwd.startswith(self.root) else cwd or self.cwd; e = {'HOME': '/home/you', 'LANG': 'C.UTF-8', **self.env, **(env or {})}
        try: r = subprocess.run(['docker', 'exec', '-w', w, *[y for k, v in e.items() for y in ('-e', f'{k}={v}')], self.name, *cmd], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=limit); return r.returncode, r.stdout.decode('utf-8', 'replace')
        except subprocess.TimeoutExpired as x: sh('docker', 'restart', '-t', '0', self.name); return None, (x.stdout or b'').decode('utf-8', 'replace')
    def close(self): sh('docker', 'rm', '-f', self.name); shutil.rmtree(self.top, ignore_errors=True)

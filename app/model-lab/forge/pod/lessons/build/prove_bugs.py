#!/usr/bin/env python3
"""prove_bugs.py TASKS_DIR JOBS.jsonl OUT.jsonl [--slots 4]: the proof for each job, in its own public image under Docker, with no network and no sockets but local ones
(nonet), which is how the rented machine runs it: the named tests fail before the project's own fix and pass after it."""
import collections, json, os, re, shutil, subprocess, sys, threading, time
from concurrent.futures import ThreadPoolExecutor
HERE = os.path.dirname(os.path.abspath(__file__)); LIMIT = int(os.environ.get('BUG_SECS', '420')); L = threading.Lock(); LAST = {}
sh = lambda *c, t=900: subprocess.run(c, capture_output=True, text=True, errors='replace', timeout=t)
SETUP = r'''set -e; G="git -c user.name=you -c user.email=you@localhost -c safe.directory=* -c core.hooksPath=/dev/null -c commit.gpgsign=false"
$G status --porcelain | head -20 > /tmp/dirty0; $G log --all --format=%H --not HEAD | head -3 > /tmp/later
$G apply --whitespace=nowarn --exclude="*.zip" --exclude="*.tgz" --exclude="*.tar.gz" /t/tests/test.patch
sed -n 's/^+++ b\///p' /t/tests/test.patch | cut -f1 | while read -r f; do $G add -f -- "$f" 2>/dev/null || true; done; $G add -u; $G commit -q --no-verify -m "Add tests"; echo later=$(wc -l < /tmp/later) dirty=$(wc -l < /tmp/dirty0); rm -f /tmp/later /tmp/dirty0'''
def round_(n, task, tag, net):
    t = time.time(); p = ['/nonet'] if not net else []
    try: x = sh('docker', 'exec', n, *p, 'bash', '-c', f'rm -rf /logs /tests; mkdir -p /logs/verifier; cp -r /t/tests /tests; bash /tests/test.sh; rm -rf /tests', t=LIMIT)
    except subprocess.TimeoutExpired: return None, LIMIT, 'past the time limit'
    s = time.time() - t; o = sh('docker', 'exec', n, 'cat', '/logs/verifier/test_output.log').stdout; f = f'/tmp/{n}.log'; open(f, 'w').write(o)
    r = subprocess.run([sys.executable, '-I', task + '/tests/grade.py', task + '/tests/config.json', f, f + '.json'], capture_output=True, text=True); os.remove(f)
    try: j = json.load(open(f + '.json')); os.remove(f + '.json')
    except (OSError, ValueError): return None, s, 'no result: ' + (x.stdout + o)[-300:]
    E = [l.strip()[:200] for l in o.splitlines() if re.search(r'error|denied|not permitted|refused|could not|unable', l, re.I)][:6]; return {**j['pass_to_pass'], **j['fail_to_pass']}, s, ' / '.join(E) + ' ... ' + o[-500:]
def prove(j, tasks):
    i = j['instance_id']; task = f'{tasks}/{i}'; img = open(task + '/environment/Dockerfile').readline().split()[1]; n = 'b' + re.sub(r'\W', '-', i)[:50]; t0 = time.time(); r = {'id': i, 'language': j['language'], 'ok': False}
    try:
        for k in range(4):
            x = sh('docker', 'pull', '-q', img, t=1500)
            if x.returncode == 0: break
            time.sleep(10 * (k + 1))
        else: return {**r, 'why': 'image: ' + x.stderr[-200:]}
        r['pull_s'] = round(time.time() - t0); env = [y for e in j['env'] or [] for y in ('-e', f"{e['name']}={e['value']}")]
        x = sh('docker', 'run', '-d', '--name', n, '--network', 'host', '--memory', '7g', '--pids-limit', '3000', '-w', j['workdir'], *env, '-v', f'{os.path.abspath(task)}:/t:ro', '-v', f'{HERE}/nonet-static:/nonet:ro', '--entrypoint', 'sleep', img, '7200')
        if x.returncode: return {**r, 'why': 'run: ' + x.stderr[-200:]}
        x = sh('docker', 'exec', n, 'bash', '-c', SETUP); r['setup'] = x.stdout.strip()[-80:]
        if x.returncode: return {**r, 'why': 'setup: ' + (x.stdout + x.stderr)[-300:]}
        if os.path.exists(task + '/fetch.sh'):   # crates the image has not kept: cargo alone gets the network, never the project's code
            P = os.environ.get('HTTPS_PROXY', ''); CA = '/etc/ssl/certs/ca-certificates.crt'; sh('docker', 'cp', CA, n + ':/ca.crt')
            x = sh('docker', 'exec', '-e', 'HTTPS_PROXY=' + P, '-e', 'CARGO_HTTP_CAINFO=/ca.crt', n, 'bash', '-lc', f"cd {j['workdir']}; . /t/fetch.sh; git -c safe.directory=* status --short | head -3", t=400); r['fetch'] = (x.stdout + x.stderr)[-160:]
        c = json.load(open(task + '/tests/config.json')); f, k = c['FAIL_TO_PASS'], c['PASS_TO_PASS']
        before, s, o = round_(n, task, 'before', 0); r['before_s'] = round(s)
        if before is None and s >= LIMIT: return {**r, 'why': 'before: ' + o}
        x = sh('docker', 'exec', n, 'bash', '-c', 'cp -r /t/solution /solution; bash /solution/solve.sh; e=$?; rm -rf /solution; exit $e'); r['fix_rc'] = x.returncode
        after, s, o = round_(n, task, 'after', 0); r['after_s'] = round(s)
        if after is None: return {**r, 'why': 'after: ' + o}
        miss = [x for x in f if not after[x]]
        if miss:
            r['why'] = f'{len(miss)} of {len(f)} fix tests do not pass after the fix; {sum(after[x] for x in k)} of {len(k)} others do: ' + o[:1500]
            if False: a2, s, o = round_(n, task, 'local', 1); r['with_local_sockets'] = bool(a2) and all(a2[x] for x in f)
            return r
        t = [x for x in f if not (before or {}).get(x)]; keep = [x for x in k if after[x]]
        if not t: return {**r, 'why': 'its tests pass before the fix'}
        return {**r, 'ok': True, 'why': '', 'target': t, 'keep': keep, 'lost': len(k) - len(keep)}
    except subprocess.TimeoutExpired as e: return {**r, 'why': 'stuck: ' + str(e.cmd)[:80]}
    finally:
        r['all_s'] = round(time.time() - t0); sh('docker', 'rm', '-f', n)
        with L: old = LAST.get(j['language']); LAST[j['language']] = img   # the newest image of a language stays, so its base layers do
        if old and old != img: sh('docker', 'rmi', old)
D = threading.Lock()
if __name__ == '__main__':
    tasks, jobs, out = sys.argv[1:4]; slots = int(sys.argv[5]) if len(sys.argv) > 5 else 4; done = {json.loads(l)['id'] for l in open(out)} if os.path.exists(out) else set()
    def one(j):
        with D:
            if shutil.disk_usage('/').free < 16e9: sh('docker', 'image', 'prune', '-af')   # only this tool's idle images are on this machine
        try: r = prove(j, tasks)
        except Exception as e: r = {'id': j['instance_id'], 'language': j['language'], 'ok': False, 'why': f'{type(e).__name__} {str(e)[:200]}'}
        with L: open(out, 'a').write(json.dumps(r) + '\n')
        print('ok ' if r['ok'] else 'out', r['language'], r['id'], {k: r.get(k) for k in ('pull_s', 'before_s', 'after_s', 'lost', 'setup', 'with_local_sockets')}, r['why'][:90].replace('\n', ' '), flush=True)
    with ThreadPoolExecutor(slots) as x: list(x.map(one, [j for j in map(json.loads, open(jobs, encoding='utf-8')) if j['instance_id'] not in done]))

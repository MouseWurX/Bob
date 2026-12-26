"""pick_swift.py: Swift projects whose packages the base covers (want.txt, whole copies in repos/); writes pod-swift.tsv. apple = files that import a library only Apple's systems have"""
import json, os, re, subprocess
from concurrent.futures import ThreadPoolExecutor as TP
W = 'OWN/swift/'; S = W + 'src/'; os.makedirs(S, exist_ok=True)
L = {l.split('\t')[0]: l.rstrip('\n').split('\t') for l in open(W + 'cand.tsv')}; J = {x['repo']: x for x in map(json.loads, open(W + 'scan.jsonl'))}.values()
HAVE = {x.lower() for l in open(W + 'want.txt') for x in l.split()}; f = lambda u: re.sub(r'(\.git)?/?$', '', u.lower()).split('github.com')[-1].strip('/:')
CMD = ('export HOME=/tmp/h GIT_CONFIG_COUNT=4 GIT_CONFIG_KEY_0=url.file:///own/swift/repos/.insteadOf GIT_CONFIG_VALUE_0=https://github.com/ GIT_CONFIG_KEY_1=url.file:///own/swift/repos/.insteadOf GIT_CONFIG_VALUE_1=git' '@github.com: '
       'GIT_CONFIG_KEY_2=safe.directory GIT_CONFIG_VALUE_2="*" GIT_CONFIG_KEY_3=protocol.file.allow GIT_CONFIG_VALUE_3=always; mkdir -p /tmp/h; ' + '''for i in 1 2 3; do swift test -j 4 > /tmp/o 2>&1; rc=$?; grep -qE 'error: .*(invalid access|Permission denied|unresolved)' /tmp/o || break; done; echo "try $i"; cat /tmp/o; (exit $rc)''')
ok = [x for x in J if x.get('tests', 0) >= 8 and x['repo'] in L and x['apple'] <= 2 and {f(u) for u in x['need']} <= HAVE and int(L[x['repo']][3]) <= 20000 and not (x['tools'] or '4').startswith(('3', '6.2', '6.3', '6.4'))]
def c(r):
    d = S + r.replace('/', '__')
    if not os.path.isdir(d):
        try: subprocess.run(['git', 'clone', '-q', 'https://github.com/' + r, d], capture_output=True, timeout=60, env={**os.environ, 'GIT_TERMINAL_PROMPT': '0'})
        except subprocess.TimeoutExpired: subprocess.run(['rm', '-rf', d])
    k = os.path.isdir(d + '/.git') and int(subprocess.run(['du', '-sk', d + '/.git'], capture_output=True, text=True).stdout.split()[0])
    if k and k > 5000: subprocess.run(['rm', '-rf', d])   # too big for the kit
    return k
ok.sort(key=lambda x: (x['apple'], len(x['need'])))
if __name__ == '__main__':
    print(len(ok), flush=True)
    with TP(4) as ex: z = list(ex.map(c, [x['repo'] for x in ok]))
    n = [(k, x['repo']) for k, x in zip(z, ok) if k and k <= 5000]; open(W + 'pod-swift.tsv', 'w').write(''.join(f'{r}\t{L[r][1]}\t{CMD}\n' for _, r in n)); print(len(n), 'small enough,', sum(k for k, _ in n) // 1024, 'MB')

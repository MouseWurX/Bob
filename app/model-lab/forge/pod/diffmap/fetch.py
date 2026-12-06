# fetch.py REPO REV DEST PINS (Dec 3 2026): download every pinned weight file of REPO at commit REV into DEST and check
# each one's sha256 against pins.tsv. Exit 0 only when every file is there and matches; writes DEST/verified.txt.
# REPO "fixture:NAME" (dry runs) links $FIXTURES/NAME instead and checks nothing.
import hashlib, os, sys, time
from concurrent.futures import ThreadPoolExecutor
repo, rev, dest, pins = sys.argv[1:5]
os.makedirs(dest, exist_ok=True)
if repo.startswith('fixture:'):
    src = os.path.join(os.environ['FIXTURES'], repo[8:])
    for f in os.listdir(src):
        if not os.path.exists(os.path.join(dest, f)): os.symlink(os.path.join(src, f), os.path.join(dest, f))
    open(os.path.join(dest, 'verified.txt'), 'w').write(f'{repo} fixture (dry run, no sha check)\n'); print(f'{repo}: fixture linked'); sys.exit(0)
rows = [l.rstrip('\n').split('\t') for l in open(pins) if l.strip() and not l.startswith('#')]
rows = [r for r in rows if r[0] == repo]
if not rows: sys.exit(f'{repo}: no pinned files in {pins}')
if any(r[1] != rev for r in rows): sys.exit(f'{repo}: pins.tsv commit differs from the row commit {rev}')
os.environ.setdefault('HF_HUB_ENABLE_HF_TRANSFER', '1')
from huggingface_hub import hf_hub_download
t0 = time.time()
def sha(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for b in iter(lambda: f.read(1 << 24), b''): h.update(b)
    return h.hexdigest()
def one(r):
    _, _, fn, size, want = r
    p = os.path.join(dest, fn)
    for attempt in range(4):
        try:
            if not (os.path.isfile(p) and os.path.getsize(p) == int(size)):
                hf_hub_download(repo, fn, revision=rev, local_dir=dest, token=os.environ.get('HF_TOKEN') or None)
            got = sha(p)
            if got == want: return fn, 'ok'
            os.remove(p); print(f'{repo}/{fn}: sha256 {got[:12]} != pinned {want[:12]}, retry {attempt + 1}', flush=True)
        except Exception as e:
            print(f'{repo}/{fn}: download error ({str(e)[:160]}), retry {attempt + 1}', flush=True); time.sleep(10 * (attempt + 1))
    return fn, 'FAILED'
with ThreadPoolExecutor(int(os.environ.get('FETCH_PAR', '4'))) as ex:
    res = list(ex.map(one, rows))
bad = [f for f, s in res if s != 'ok']
gb = sum(int(r[3]) for r in rows) / 1e9
with open(os.path.join(dest, 'verified.txt'), 'w') as f:
    for fn, s in res: f.write(f'{repo}@{rev} {fn} sha256 {s}\n')
print(f'{repo}: {len(rows) - len(bad)}/{len(rows)} files sha256 ok, {gb:.1f} GB in {time.time() - t0:.0f} s', flush=True)
sys.exit(1 if bad else 0)

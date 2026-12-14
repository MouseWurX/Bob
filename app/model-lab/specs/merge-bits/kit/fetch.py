# merge-bits kit: downloads, always run through kit-common's kc_download (rate floor), each checked before use.
# Python, so no download line sits in a .sh file outside kc_download.
#   fetch.py model DEST   Qwen/Qwen3.6-35B-A3B (official BF16 safetensors) at a pinned commit. Each weight file's sha256
#                         must equal the LFS sha256 Hugging Face lists for that file at that commit (the commit is
#                         immutable, so this pins every byte without copying 26 hashes into the kit).
#   fetch.py texts DEST   wikitext-2 raw (ggml-org/ci) and the clean Bob lessons (MouseWurX/bob-lessons clean-2026-11-16),
#                         the same pins as the table-bits kit.
import sys, os, zipfile, hashlib
from huggingface_hub import hf_hub_download, snapshot_download, HfApi

MODEL = ('Qwen/Qwen3.6-35B-A3B', '345d467b117d1fd5eda9b879a5988de9ae5f47a7')
PINS = {
    'wikitext': ('ggml-org/ci', '927b3642933080f1b0e811e2f916e14c292992f9', 'dataset', [
        ('wikitext-2-raw-v1.zip', 'ef7edb566e3e2b2d31b29c1fdb0c89a4cc683597484c3dc2517919c615435a11')]),
    'lessons': ('MouseWurX/bob-lessons', 'e2a9a4edcbfeb57911c58221a557a7951f4f8eb3', 'dataset', [
        ('clean-2026-11-16/lessons.jsonl', '5f308c4da9ea6d119aaba8ef4741251ac9c4235f696d925f0b3d7dbb68b8cde6')]),
}


def sha(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for b in iter(lambda: f.read(1 << 24), b''): h.update(b)
    return h.hexdigest()


def get(key, dest):
    repo, rev, kind, files = PINS[key]; out = []
    for name, want in files:
        p = hf_hub_download(repo, name, revision=rev, repo_type=kind, local_dir=dest)
        got = sha(p)
        if got != want: sys.exit(f'SHA MISMATCH {repo}/{name}: {got} != {want}')
        print(f'{repo}@{rev[:12]} {name} sha256 {got[:16]} ok'); out.append(p)
    return out


def model(dest):
    repo, rev = MODEL
    info = HfApi().model_info(repo, revision=rev, files_metadata=True)
    lfs = {s.rfilename: s.lfs.sha256 for s in info.siblings if getattr(s, 'lfs', None)}
    want = [f for f in lfs if f.endswith('.safetensors')]
    if len(want) < 20: sys.exit(f'{repo}@{rev[:12]}: only {len(want)} weight files listed, expected 26')
    snapshot_download(repo, revision=rev, local_dir=dest, max_workers=8,
                      allow_patterns=['*.safetensors', '*.json', '*.txt', '*.jinja', 'LICENSE'])
    for f in sorted(want):
        got = sha(os.path.join(dest, f))
        if got != lfs[f]: sys.exit(f'SHA MISMATCH {repo}/{f}: {got} != {lfs[f]}')
    print(f'{repo}@{rev[:12]} {len(want)} weight files sha256 ok (match the LFS hashes at that commit)')


what, dest = sys.argv[1], sys.argv[2]
if what == 'model':
    model(dest)
elif what == 'texts':
    z = get('wikitext', dest)[0]
    with zipfile.ZipFile(z) as f: f.extractall(dest)
    for n in ('wiki.test.raw', 'wiki.train.raw'):
        p = [os.path.join(r, n) for r, _, fs in os.walk(dest) if n in fs][0]
        os.replace(p, os.path.join(dest, n))
    l = get('lessons', dest)[0]; os.replace(l, os.path.join(dest, 'lessons.jsonl'))
else:
    sys.exit('fetch.py model|texts DEST')

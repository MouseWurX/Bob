# word-table kit: downloads, always run through kit-common's kc_download (rate floor), each checked against a pinned
# sha256 before use. Python, so no download line sits in a .sh file outside kc_download.
#   fetch.py model DEST      Qwen 4 35B-A3B UD-Q4_K_XL, both parts, at a pinned commit
#   fetch.py texts DEST      wikitext-2 raw (ggml-org/ci) and the clean Bob lessons (MouseWurX/bob-lessons clean-2026-11-16)
import sys, os, zipfile, hashlib
from huggingface_hub import hf_hub_download
PINS = {
    'model': ('unsloth/Qwen4-35B-A3B-GGUF', '252c8a4e6592fd0e6e9a603f0230eb55eddcbe5c', 'model', [
        ('UD-Q4_K_XL/Qwen4-35B-A3B-UD-Q4_K_XL-00001-of-00002.gguf', 'df7f699db92f4950ec820c89925eb40d912ea6a4c3f0388610b37ffe8a9421e6'),
        ('UD-Q4_K_XL/Qwen4-35B-A3B-UD-Q4_K_XL-00002-of-00002.gguf', '419b93856e79a6f2338160d98d3b6b75042c57786af92c3010405b7b808dc4b4')]),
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
what, dest = sys.argv[1], sys.argv[2]
if what == 'model':
    get('model', dest)
elif what == 'texts':
    z = get('wikitext', dest)[0]
    with zipfile.ZipFile(z) as f: f.extractall(dest)
    for n in ('wiki.test.raw', 'wiki.train.raw'):
        p = [os.path.join(r, n) for r, _, fs in os.walk(dest) if n in fs][0]
        os.replace(p, os.path.join(dest, n))
    l = get('lessons', dest)[0]; os.replace(l, os.path.join(dest, 'lessons.jsonl'))
else:
    sys.exit('fetch.py model|texts DEST')

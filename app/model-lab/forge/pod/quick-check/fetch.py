# quick-check kit: downloads, always run through kit-common's kc_download (rate floor). Python, so no download line sits
# in a .sh file outside kc_download.
#   fetch.py model REPO REV DEST        the full-size brain at a pinned commit
#   fetch.py wikitext DEST              wikitext-2 raw (ggml-org/ci, the file our KLD numbers use)
#   fetch.py wick REPO DEST             every .gguf in a private WickTrim repo (needs HF_TOKEN); lists what it took
import sys, os, zipfile
from huggingface_hub import HfApi, snapshot_download, hf_hub_download
what = sys.argv[1]
if what == 'model':
    repo, rev, dest = sys.argv[2:5]
    snapshot_download(repo, revision=rev, local_dir=dest, allow_patterns=["*.json", "*.safetensors", "*.txt", "*.model", "*.jinja", "LICENSE*"])
    print(f"{repo} revision {rev}")
elif what == 'wikitext':
    dest = sys.argv[2]
    z = hf_hub_download('ggml-org/ci', 'wikitext-2-raw-v1.zip', repo_type='dataset', local_dir=dest)
    with zipfile.ZipFile(z) as f: f.extractall(dest)
    for n in ('wiki.test.raw', 'wiki.train.raw'):
        p = [os.path.join(r, n) for r, _, fs in os.walk(dest) if n in fs][0]
        os.replace(p, os.path.join(dest, n))
    print('wikitext-2 raw: test and train')
elif what == 'wick':
    repo, dest = sys.argv[2:4]
    if not os.environ.get('HF_TOKEN'):
        print('no HF_TOKEN: WickTrim files left out'); sys.exit(0)
    info = HfApi().model_info(repo, files_metadata=True)
    took = [s.rfilename for s in info.siblings if s.rfilename.endswith('.gguf') and (s.size or 0) < 4_000_000_000]
    for f in took: hf_hub_download(repo, f, revision=info.sha, local_dir=dest)
    print(f"{repo} revision {info.sha}: {len(took)} files: {' '.join(took)}")

#!/usr/bin/env python3
"""gsq-pod.sh's downloads (each run under kit-common's kc_download, which stops a crawl).
  gsq_fetch.py files REPO DEST NAME [NAME...]   files of a public repo at its current commit; writes DEST/<repo>.rev and
                                                 checks each file's sha256 against the repo's LFS record
  gsq_fetch.py match REPO PATTERN DEST          every file whose path holds PATTERN (a quant folder's parts), same checks
  gsq_fetch.py wiki DEST                         wikitext-2 raw (ggml-org/ci), unzipped to DEST/wiki.test.raw
8 Dec 2026 (thread "Switch our quant path to GSQ-RCO"). GPL-3.0-or-later."""
import hashlib, os, sys, zipfile
from concurrent.futures import ThreadPoolExecutor
from huggingface_hub import HfApi, hf_hub_download


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1 << 24), b""):
            h.update(b)
    return h.hexdigest()


def fetch(repo, dest, names):
    api = HfApi()
    info = api.model_info(repo, files_metadata=True)
    lfs = {s.rfilename: (s.lfs.sha256 if s.lfs else None) for s in info.siblings}
    os.makedirs(dest, exist_ok=True)
    open(os.path.join(dest, repo.replace("/", "__") + ".rev"), "w").write(info.sha + "\n")
    print(f"{repo} revision {info.sha}", flush=True)
    paths = []
    for n in names:
        if n not in lfs:
            sys.exit(f"{repo} has no file {n}")
        paths.append(hf_hub_download(repo, n, revision=info.sha, local_dir=dest))
        print(f"got {n}", flush=True)
    def check(pair):
        n, p = pair
        want = lfs[n]
        got = sha256(p) if want else None
        return n, p, want, got
    bad = 0
    with ThreadPoolExecutor(4) as ex:
        for n, p, want, got in ex.map(check, zip(names, paths)):
            ok = (want is None) or (want == got)
            bad += not ok
            print(f"{'sha256 ok' if ok else 'SHA256 MISMATCH'} {n} {got or 'small file'} {os.path.getsize(p)} bytes", flush=True)
    if bad:
        sys.exit(f"{bad} file(s) failed the sha256 check")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "files":
        fetch(sys.argv[2], sys.argv[3], sys.argv[4:])
    elif cmd == "match":
        repo, pat, dest = sys.argv[2], sys.argv[3], sys.argv[4]
        names = sorted(s.rfilename for s in HfApi().model_info(repo).siblings
                       if pat in s.rfilename and s.rfilename.endswith(".gguf") and "mmproj" not in s.rfilename)
        if not names:
            sys.exit(f"{repo}: nothing matches {pat}")
        fetch(repo, dest, names)
    elif cmd == "wiki":
        d = sys.argv[2]
        os.makedirs(d, exist_ok=True)
        z = zipfile.ZipFile(hf_hub_download("ggml-org/ci", "wikitext-2-raw-v1.zip", repo_type="dataset", local_dir=d))
        open(os.path.join(d, "wiki.test.raw"), "w", encoding="utf-8").write(z.read("wikitext-2-raw/wiki.test.raw").decode("utf-8"))
        print("wikitext-2 raw")
    else:
        sys.exit(__doc__)

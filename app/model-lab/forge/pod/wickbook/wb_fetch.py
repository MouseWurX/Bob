#!/usr/bin/env python3
"""wickbook-pod.sh's downloads (run under kit-common's kc_download, which stops a crawl):
  wb_fetch.py model REPO DIR        the model's safetensors, json and tokenizer files at the repo's current commit
  wb_fetch.py file REPO NAME DIR    one file of a (private) repo, with HF_TOKEN
  wb_fetch.py wiki DIR              wikitext-2 raw (ggml-org/ci), unzipped to DIR/wiki.train.raw and DIR/wiki.test.raw
7 Dec 2026 (thread "Get WickBook running"). GPL-3.0-or-later."""
import os, sys, zipfile
from huggingface_hub import HfApi, hf_hub_download, snapshot_download

if sys.argv[1] == "model":
    repo, d = sys.argv[2], sys.argv[3]
    sha = HfApi().model_info(repo).sha
    snapshot_download(repo, revision=sha, local_dir=d, allow_patterns=["*.json", "*.safetensors", "*.txt", "*.model", "*.jinja", "LICENSE*"])
    print(f"{repo} revision {sha}")
elif sys.argv[1] == "wiki":
    d = sys.argv[2]; os.makedirs(d, exist_ok=True)
    z = zipfile.ZipFile(hf_hub_download("ggml-org/ci", "wikitext-2-raw-v1.zip", repo_type="dataset", local_dir=d))
    for s in ("train", "test"):
        open(os.path.join(d, f"wiki.{s}.raw"), "w", encoding="utf-8").write(z.read(f"wikitext-2-raw/wiki.{s}.raw").decode("utf-8"))
    print("wikitext-2 raw")
elif sys.argv[1] == "file":
    print(hf_hub_download(sys.argv[2], sys.argv[3], local_dir=sys.argv[4]))
else:
    sys.exit("wb_fetch.py model REPO DIR | file REPO NAME DIR | wiki DIR")

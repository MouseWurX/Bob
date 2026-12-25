#!/usr/bin/env python3
"""Off-pod saves for the WickTrim kits (Dec 21, the laptop runner's checklist: "stats, ladders and sizes saved off-pod as
they finish, with resume"). Everything goes to one private Hugging Face repo, with a sha256 beside each file.

  wick_offpod.py push-group --ladder W --group 0-1 --repo R   the codes of layers 0 and 1 at every width, then the mark
  wick_offpod.py push-file --file F [--file G] --repo R       files (a size's GGUF, results) under files/
  wick_offpod.py pull --ladder W --repo R                     every group whose mark is in the repo, back into W

Layout in the repo: ladder/codes-<yaqa|ldlq>-<k>/<tensor>.npz, ladder/codes-<mode>-<k>/report.tsv (and experts.tsv),
ladder/done/<group> (written last: a group counts only once all its codes are up), files/<name>, and sha256.txt per
folder. Hessians are not saved: each group's are used once and deleted (a layer's expert sums are ~10 GB); its codes
are what a restart needs. The repo is made private if it doesn't exist; it is never made public here."""
import argparse, hashlib, os, re, shutil, sys


STOCK = {"1": "IQ1_M", "2": "IQ2_XXS", "3": "IQ3_XXS", "4": "IQ4_XS", "F": "Q2_0", "M": "MXFP4"}
QTYPE = re.compile(r"(?i)(IQ[1-4]_(XXS|XS|S|M|NL)|Q[2-8]_(0|1|K(_[SML])?)|MXFP4|BF16|F16|F32)")


def hf_name(n):
    """Dec 20 (owner): every GGUF uploaded carries a standard quant type Hugging Face recognizes. A WickTrim file is named
    after the stock type of the size it is budgeted from (WICK-3 -> WICK-3-IQ3_XXS.gguf), as the Dec 21 rename did"""
    if not n.endswith(".gguf") or QTYPE.search(n): return n
    m = re.fullmatch(r"(.*WICK-(\d|F|M)(?:[-.][\w.]*)?)\.gguf", n)
    return f"{m[1]}-{STOCK[m[2]]}.gguf" if m and m[2] in STOCK else n


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1 << 24), b""):
            h.update(b)
    return h.hexdigest()


def layers_of(group):
    return [int(x) for x in group.split("-") if x.strip()]


def group_files(ladder, group):
    pat = re.compile(r"^blk\.(%s)\." % "|".join(str(i) for i in layers_of(group)))
    out = []
    for d in sorted(os.listdir(ladder)):
        if not re.fullmatch(r"codes-(yaqa|ldlq)-\d+", d):
            continue
        for f in sorted(os.listdir(os.path.join(ladder, d))):
            if f.endswith(".npz") and pat.match(f):
                out.append(os.path.join(d, f))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["push-group", "push-file", "pull"])
    ap.add_argument("--repo", required=True); ap.add_argument("--ladder"); ap.add_argument("--group")
    ap.add_argument("--file", action="append", default=[])
    ap.add_argument("--visibility", default="private", choices=["private", "public"], help="for a new repo only (an existing one keeps its own)")
    a = ap.parse_args()
    from huggingface_hub import HfApi, CommitOperationAdd, hf_hub_download
    api = HfApi()
    if a.cmd != "pull":
        api.create_repo(a.repo, private=a.visibility != "public", exist_ok=True)
    if a.cmd == "push-group":
        rel = group_files(a.ladder, a.group)
        if not rel:
            sys.exit(f"no codes for group {a.group} in {a.ladder}")
        lines = [f"{sha256(os.path.join(a.ladder, r))}  {r}" for r in rel]
        ops = [CommitOperationAdd(path_in_repo="ladder/" + r, path_or_fileobj=os.path.join(a.ladder, r)) for r in rel]
        for d in sorted({os.path.dirname(r) for r in rel}):
            for t in ("report.tsv", "experts.tsv"):
                p = os.path.join(a.ladder, d, t)
                if os.path.exists(p):
                    ops.append(CommitOperationAdd(path_in_repo=f"ladder/{d}/{t}", path_or_fileobj=p))
        ops.append(CommitOperationAdd(path_in_repo=f"ladder/sha256/{a.group}.txt", path_or_fileobj=("\n".join(lines) + "\n").encode()))
        api.create_commit(a.repo, operations=ops, commit_message=f"ladder: layers {a.group} ({len(rel)} codes)")
        # the mark goes up only after the codes' commit succeeded
        api.upload_file(path_or_fileobj=b"done\n", path_in_repo=f"ladder/done/{a.group}", repo_id=a.repo, commit_message=f"ladder: layers {a.group} done")
        print(f"push-group {a.group}: {len(rel)} codes, sha256 list ladder/sha256/{a.group}.txt")
    elif a.cmd == "push-file":
        for f in a.file:
            if not os.path.exists(f):
                print(f"push-file: {f} missing, skipped"); continue
            s = sha256(f); n = hf_name(os.path.basename(f))
            api.upload_file(path_or_fileobj=f, path_in_repo="files/" + n, repo_id=a.repo, commit_message=f"{n}")
            api.upload_file(path_or_fileobj=f"{s}  {n}\n".encode(), path_in_repo=f"files/{n}.sha256", repo_id=a.repo)
            print(f"push-file {n}: sha256 {s[:16]}")
    else:
        try:
            names = api.list_repo_files(a.repo)
        except Exception as e:  # no repo yet: a first run
            print(f"pull: {a.repo} not readable ({type(e).__name__}); nothing to take back"); return
        groups = [n.split("/")[-1] for n in names if n.startswith("ladder/done/")]
        tmp = os.path.join(a.ladder, ".pull"); os.makedirs(tmp, exist_ok=True)
        for g in groups:
            mark = os.path.join(a.ladder, "ladder-done", g)
            if os.path.exists(mark):
                continue
            want = {}
            for line in open(hf_hub_download(a.repo, f"ladder/sha256/{g}.txt")):
                if line.strip():
                    s, r = line.split(None, 1); want[r.strip()] = s
            for r, s in want.items():
                dst = os.path.join(a.ladder, r)
                if os.path.exists(dst) and sha256(dst) == s:
                    continue
                os.makedirs(os.path.dirname(dst), exist_ok=True)
                src = hf_hub_download(a.repo, "ladder/" + r, local_dir=tmp)
                if sha256(src) != s:
                    sys.exit(f"pull: {r} sha256 differs from the list; not used")
                os.replace(src, dst)
            for n in names:  # the reports as of the newest push
                m = re.fullmatch(r"ladder/(codes-(?:yaqa|ldlq)-\d+)/(report|experts)\.tsv", n)
                if m:
                    os.replace(hf_hub_download(a.repo, n, local_dir=tmp), os.path.join(a.ladder, m.group(1), m.group(2) + ".tsv"))
            open(mark, "w").close()
            print(f"pull: layers {g} back ({len(want)} codes, sha256 checked)")
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""kit-common/job_check.py [--launch] JOB.json (Dec 26 2026): job files whose results never come home, or whose pod the laptop can't reach.
A Dory2 pod was deleted with all its answers: the job's "fetch" named a folder and it had no "liveOut". The laptop's driver copies single files, so all
that came home was the web page that lists the folder. Two other pods locked the laptop out: TUNNEL_PUB still held the words that stand for the key.
bare_start.sh runs this on every job. --launch is for the file the laptop is about to rent with: there the key has to be a real one."""
import json, re, sys

KEY = re.compile(r"(ssh-|ecdsa-|sk-)\S+ [A-Za-z0-9+/]{40,}={0,2}(\s|$)")


def folder(p):
    """a path that ends in / or whose last name has no dot reads as a folder (a file without an ending has to go inside liveOut)"""
    return p.endswith("/") or "." not in p.rsplit("/", 1)[-1]


def faults(job, launch=False):
    bad = []; f = job.get("fetch") or []; f = [f] if isinstance(f, str) else f; env = job.get("env") or {}
    if not job.get("liveOut") and (d := [p for p in f if folder(p)]):
        bad.append(f'"fetch" names a folder ({", ".join(d)}) and there is no "liveOut": the driver copies single files, so nothing in it comes home. Set "liveOut" to the run\'s own folder')
    if launch and ("TUNNEL_PUB" in env or re.search(r"\$\{?TUNNEL_PUB\b", job.get("run") or "")) and not KEY.match(str(env.get("TUNNEL_PUB", ""))):
        bad.append("TUNNEL_PUB is not a public ssh key, so the laptop could not get into the pod")
    return bad


if __name__ == "__main__":
    a = [x for x in sys.argv[1:] if x != "--launch"]
    if len(a) != 1: sys.exit("usage: job_check.py [--launch] JOB.json")
    b = faults(json.load(open(a[0], encoding="utf-8-sig")), "--launch" in sys.argv)
    for x in b: print("  " + x)
    print("JOB CHECK " + ("REFUSED" if b else "OK")); sys.exit(1 if b else 0)

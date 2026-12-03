#!/usr/bin/env python3
"""Freeze a pod's coding and Blender job lists into one id file, so every later pod makes the SAME jobs (Dec 1).

  python3 code/freeze-ids.py JOBS_DIR > frozen-ids.txt     (JOBS_DIR: a pod's $W/jobs; read only)
  python3 code/freeze-ids.py --check JOBS_DIR FROZEN       (exit 1 unless JOBS_DIR's lists are exactly FROZEN's)

Why: cm-her and cm-ink made different lists from the same TACO files (full job ids 0c01998df653 vs d238c47a9c10),
because the reference-solution check's 20 s limit and Godot's 2 s room depend on the pod's processor and load.
Reads full-train-SET.jsonl (the whole list, before the job split) or, when a pod had no split, train-SET.jsonl.
The fingerprint line is the pod's own "job split fingerprints ... full job ids" value, so it can be matched by eye.
"""
import hashlib, json, os, sys
SETS = ['train-code', 'train-rust', 'train-godot', 'train-python', 'train-blender']

def lists(jd, before_split=False):  # --check runs before the split, when SET.jsonl is the whole fresh list
    out = {}
    for s in SETS:
        for fn in ((f'{s}.jsonl',) if before_split else (f'full-{s}.jsonl', f'{s}.jsonl')):
            p = os.path.join(jd, fn)
            if os.path.exists(p):
                out[s] = [json.loads(l)['id'] for l in open(p, encoding='utf-8') if l.strip()]; break
    return out

def fingerprint(ids):  # the pod prints sha256 of the sorted ids, one a line, with print's newline
    return hashlib.sha256(('\n'.join(sorted(ids)) + '\n').encode()).hexdigest()[:12]

def read_frozen(fn):
    out, cur = {}, None
    for l in open(fn, encoding='utf-8'):
        l = l.rstrip('\r\n')
        if l.startswith('## '): cur = l[3:].split()[0]; out[cur] = []
        elif l.strip() and not l.startswith('#') and cur: out[cur].append(l.strip())
    return out

if __name__ == '__main__':
    if sys.argv[1] == '--check':
        got, want = lists(sys.argv[2], True), read_frozen(sys.argv[3]); bad = 0
        for s in sorted(set(got) | set(want)):
            g, w = set(got.get(s, [])), set(want.get(s, []))
            if s not in want: print(f'{s}: {len(g)} jobs (not in the frozen list: made the usual way)'); continue
            same = g == w; bad += not same
            print(f'{s}: {len(g)} jobs, frozen {len(w)}: ' + ('same' if same else f'DIFFERENT ({len(w - g)} missing, {len(g - w)} extra)'))
        print(f'full job ids {fingerprint([i for v in got.values() for i in v])}')
        sys.exit(1 if bad else 0)
    got = lists(sys.argv[1])
    if not got: sys.exit(f'no job lists in {sys.argv[1]}')
    allids = [i for v in got.values() for i in v]
    print(f'# frozen core mix job ids (code/freeze-ids.py): {len(allids)} jobs, full job ids {fingerprint(allids)}')
    print('# every pod given this file (JOB_IDS) makes exactly these coding jobs, with no reference check, and keeps only these Blender jobs')
    for s, ids in got.items():
        print(f'## {s} {len(ids)}')
        for i in ids: print(i)

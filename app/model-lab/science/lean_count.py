#!/usr/bin/env python3
"""Count proof jobs we could make from DeepMind's formal-papers Lean set (7 Dec 2026).

Free: runs on any computer, no rental, no GPU. It never builds Lean; it only reads the files.

  python -I lean_count.py --work /tmp/fp --out counts      (clones each period repo shallow, reads it, deletes it)
  python -I lean_count.py --local DIR [DIR ...] --out counts  (reads repos already on disk; deletes nothing)

A paper is left out when it uses an axiom beyond Lean's standard three (DeepMind's "megatheorems"), has any sorry,
or its scope is not "complete".
In a kept paper, a "prove" job is one theorem or lemma whose proof is at most --max-lines lines (default 25).
Papers whose README has a "Refuted Key Results" section (about 1,109) also give "disprove" jobs: each refutation theorem
named there, at most --max-refute-lines lines (default 80). The job is "show this Lean statement is false"; DeepMind says
these are not confirmed errors in the papers, so lessons talk about the Lean statement only, never "the paper is wrong".

Writes counts/papers.tsv (one row per paper), counts/jobs.tsv (one row per job) and counts/SUMMARY.md.
Source: https://github.com/google-deepmind/formal-papers (Apache-2.0). Credit it in any lesson set made from this.
"""
import argparse, os, re, shutil, subprocess, sys
from collections import Counter

PERIODS = [str(y) for y in range(2026, 1999, -1)] + ['1990s', '1980s', '1970s', '1960s', '1950s', '1940s', '1930s',
           '1920s', '1910s', '1900s', '1800s', '1700s', '1600s', '1500s', 'pre1500']
STD_AXIOMS = {'propext', 'Classical.choice', 'Quot.sound'}
DECL = re.compile(r'^(?:@\[[^\]]*\]\s*)?(?:private\s+|protected\s+|noncomputable\s+)*(theorem|lemma|def|abbrev|structure|class|instance|inductive|axiom|example|opaque)\b\s*([^\s:({\[]*)', re.M)
REFUTED = re.compile(r'^#+\s*Refuted[^\n]*\n([\s\S]*?)(?=^#+\s|^---|\Z)', re.M | re.I)
NAME = re.compile(r'`(?:[\w.]+\.)?(\w+)`')


def read(p):
    try:
        with open(p, encoding='utf-8', errors='replace') as f:
            return f.read().replace('\r\n', '\n')
    except OSError:
        return ''


def yaml_fields(text):
    """The few fields we need from formalization.yaml, read without a YAML library (the file is untrusted data)."""
    out = {'scope': '', 'sorry': None, 'axioms': [], 'category': '', 'year': '', 'license': ''}
    m = re.search(r'^\s*scope:\s*"?([\w-]+)', text, re.M); out['scope'] = m.group(1) if m else ''
    m = re.search(r'^\s*sorry_count:\s*(\d+)', text, re.M); out['sorry'] = int(m.group(1)) if m else None
    m = re.search(r'^\s*axioms:\s*\n((?:\s+-\s*.+\n)+)', text, re.M)
    if m: out['axioms'] = [a.strip().strip('"') for a in re.findall(r'-\s*(.+)', m.group(1))]
    m = re.search(r'^\s*source_category:\s*"?([^"\n]+)', text, re.M); out['category'] = m.group(1).strip() if m else ''
    m = re.search(r'^\s*year:\s*(\d{4})', text, re.M); out['year'] = m.group(1) if m else ''
    m = re.search(r'^\s{2,}license:\s*"?([^"\n]+)', text, re.M); out['license'] = m.group(1).strip() if m else ''
    return out


def proof_jobs(lean, max_lines, only=None):
    """Theorems and lemmas with a short proof: (name, statement lines + proof lines). `only`: keep just these names."""
    marks = list(DECL.finditer(lean))
    jobs = []
    for i, m in enumerate(marks):
        if m.group(1) not in ('theorem', 'lemma') or (only is not None and m.group(2).split('.')[-1] not in only):
            continue
        end = marks[i + 1].start() if i + 1 < len(marks) else len(lean)
        body = lean[m.start():end]
        # drop a trailing doc comment that belongs to the next declaration
        body = re.sub(r'/--(?:(?!-/)[\s\S])*-/\s*$', '', body).rstrip()
        n = body.count('\n') + 1
        if ':=' in body and n <= max_lines:
            jobs.append((m.group(2), n))
    return jobs


def scan_repo(root, period, max_lines, max_refute=80):
    papers, jobs = [], []
    for d, dirs, files in os.walk(root):
        dirs[:] = [x for x in dirs if x not in ('.git', '.lake', '.github')]
        if 'formalization.yaml' not in files:
            continue
        dirs[:] = [x for x in dirs if x not in ('.source',)]
        y = yaml_fields(read(os.path.join(d, 'formalization.yaml')))
        readme = read(os.path.join(d, 'README.md'))
        extra = [a for a in y['axioms'] if a not in STD_AXIOMS]
        ref = REFUTED.search(readme)
        refuters = {n for n in NAME.findall(ref.group(1)) if re.search(r'refut|false|counter|not_|fails', n, re.I)} if ref else set()
        why = ('extra-axiom' if extra else
               'sorry' if (y['sorry'] or 0) > 0 else 'incomplete' if y['scope'] and y['scope'] != 'complete' else '')
        pid = os.path.relpath(d, root)
        njobs = nref = 0
        if not why:
            for dd, _, ff in os.walk(d):
                if '.lake' in dd or '.source' in dd:
                    continue
                for f in ff:
                    if f.endswith('.lean'):
                        rel = os.path.relpath(os.path.join(dd, f), d)
                        text = read(os.path.join(dd, f))
                        for name, n in proof_jobs(text, max_lines):
                            if name.split('.')[-1] in refuters:
                                continue
                            jobs.append((period, pid, rel, name, n, 'prove')); njobs += 1
                        if refuters:
                            for name, n in proof_jobs(text, max_refute, refuters):
                                jobs.append((period, pid, rel, name, n, 'disprove')); nref += 1
        papers.append((period, pid, y['category'], y['year'], y['license'], why or ('kept-refuted' if ref else 'kept'), njobs, nref))
    return papers, jobs


def clone(period, work):
    dest = os.path.join(work, f'formal-papers-{period}')
    url = f'https://github.com/google-deepmind/formal-papers-{period}.git'
    r = subprocess.run(['git', 'clone', '-q', '--depth', '1', url, dest], capture_output=True, text=True, timeout=3600)
    return dest if r.returncode == 0 else None


def summary(papers, jobs, max_lines):
    why = Counter(p[5] for p in papers)
    kept = [p for p in papers if p[5].startswith('kept')]
    dis = [j for j in jobs if j[5] == 'disprove']
    by_period = Counter(p[0] for p in papers)
    jobs_by_period = Counter(j[0] for j in jobs)
    lines = ['# Lean proof jobs in formal-papers', '',
             f'- Papers read: {len(papers)}',
             f'- Kept: {len(kept)} (of them with a Refuted section: {why["kept-refuted"]}); left out: ' + ', '.join(f'{k} {v}' for k, v in sorted(why.items()) if not k.startswith('kept')),
             f'- Prove jobs (theorem or lemma, at most {max_lines} lines, in kept papers): {len(jobs) - len(dis)}',
             f'- Disprove jobs (refutation theorems named in a Refuted section, at most 80 lines): {len(dis)}, from {len({j[1] for j in dis})} papers',
             f'- Kept papers with at least one job: {sum(1 for p in kept if p[6])}', '',
             '| Period | Papers | Jobs |', '|---|---|---|']
    for per in PERIODS:
        if by_period[per]:
            lines.append(f'| {per} | {by_period[per]} | {jobs_by_period[per]} |')
    pj = [j for j in jobs if j[5] == 'prove']
    lines += ['', 'Prove job length (lines): ' + ', '.join(f'<={b} {sum(1 for j in pj if j[4] <= b)}' for b in (5, 10, 15, 25) if b <= max_lines)]
    return '\n'.join(lines) + '\n'


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument('--work'); ap.add_argument('--local', nargs='*'); ap.add_argument('--out', required=True)
    ap.add_argument('--periods', default=','.join(PERIODS)); ap.add_argument('--max-lines', type=int, default=25)
    ap.add_argument('--max-refute-lines', type=int, default=80)
    a = ap.parse_args(argv)
    os.makedirs(a.out, exist_ok=True)
    papers, jobs = [], []
    targets = [(os.path.basename(p.rstrip('/')).replace('formal-papers-', ''), p, False) for p in (a.local or [])]
    if not targets:
        if not a.work: ap.error('give --work or --local')
        os.makedirs(a.work, exist_ok=True)
        targets = [(p, None, True) for p in a.periods.split(',')]
    for period, path, fetched in targets:
        try:
            if fetched:
                path = clone(period, a.work)
                if not path:
                    print(f'{period}: clone failed', file=sys.stderr); continue
            p, j = scan_repo(path, period, a.max_lines, a.max_refute_lines)
            papers += p; jobs += j
            print(f'{period}: {len(p)} papers, {sum(x[5] == "prove" for x in j)} prove jobs, {sum(x[5] == "disprove" for x in j)} disprove jobs', flush=True)
        finally:
            if fetched and path and os.path.isdir(path):
                shutil.rmtree(path, ignore_errors=True)
    with open(os.path.join(a.out, 'papers.tsv'), 'w', encoding='utf-8') as f:
        f.write('period\tpaper\tcategory\tyear\tlicense\tstatus\tprove_jobs\tdisprove_jobs\n')
        f.writelines('\t'.join(map(str, p)) + '\n' for p in papers)
    with open(os.path.join(a.out, 'jobs.tsv'), 'w', encoding='utf-8') as f:
        f.write('period\tpaper\tfile\tname\tlines\tkind\n')
        f.writelines('\t'.join(map(str, j)) + '\n' for j in jobs)
    s = summary(papers, jobs, a.max_lines)
    with open(os.path.join(a.out, 'SUMMARY.md'), 'w', encoding='utf-8') as f:
        f.write(s)
    print(s)


if __name__ == '__main__':
    main()

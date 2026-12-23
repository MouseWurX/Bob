#!/usr/bin/env python3
"""wikidb.py WORK: after wikidump.py, puts the articles whose fact box gen_wiki.py knows into WORK/wiki.db (about 3 million) and every title into WORK/titles.txt. A few minutes, 12 GB of disk.
WORK/skip.txt (titles the drift tests use, one a line) and WORK/drift.txt (the drift-test texts) are made by hand; build.sh needs both."""
import glob, json, os, re, sqlite3, subprocess, sys
from multiprocessing import Pool
SRC = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'gen_wiki.py'), encoding='utf-8').read(); NS = {}; exec(SRC[SRC.index('PERSON ='):SRC.index('E1 = {}')], NS); TYPES = set(NS['G'])   # only its table of article types: importing it would start its own command line
def typ(s): return re.sub(r'<!--.*', '', s, flags=re.S).strip().lower().replace('infobox ', '').strip()
def one(f):
    """keeps one file's articles of a usable type"""
    with open(f[:-4] + '.flt', 'w', encoding='utf-8') as o:
        for l in open(f, encoding='utf-8'):
            n, b = l.rstrip('\n').split('\t', 1); t = typ(json.loads(b)[4])
            if t in TYPES: o.write(f'{n}\t{t}\t{b}\n')
if __name__ == '__main__':
    W = sys.argv[1]
    with Pool(4) as p: p.map(one, sorted(glob.glob(W + '/out/s*.tsv')))
    subprocess.run(['bash', '-c', 'set -eo pipefail; cd "$1"; LC_ALL=C sort -S 2G -T . -t "$(printf "\\t")" -k1,1 out/s*.flt > all.tsv; rm out/s*.flt; cat out/t*.txt > titles.txt', '_', W], check=True)   # in order, so the table is written once, front to back
    if os.path.exists(W + '/wiki.db'): os.remove(W + '/wiki.db')
    db = sqlite3.connect(W + '/wiki.db'); db.executescript('pragma journal_mode=off; pragma synchronous=off; create table a(name text primary key, type text, body text) without rowid;')
    db.executemany('insert or ignore into a values(?,?,?)', (l.rstrip('\n').split('\t', 2) for l in open(W + '/all.tsv', encoding='utf-8'))); db.execute('create index t on a(type)'); db.commit(); print(db.execute('select count(*) from a').fetchone()[0], 'articles')

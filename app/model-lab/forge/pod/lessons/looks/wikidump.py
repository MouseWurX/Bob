#!/usr/bin/env python3
"""wikidump.py WORK FIRST STEP: gets Wikipedia (English, 13 May 2026) and keeps the fact boxes, first paragraphs and links. Needs pyarrow and curl; no sign-in.
Source: huggingface.co/datasets/wikimedia/structured-wikipedia at the revision below, 86 files, 37.2 GB, CC BY-SA 4.0. Each file is deleted once it is read.
Run four beside each other: wikidump.py WORK 0 4, WORK 1 4, WORK 2 4, WORK 3 4. Then wikidb.py WORK."""
import pyarrow.parquet as pq, json, sys, os, subprocess, zlib, urllib.parse
REV='693ec78d0facb1bda16ed3356728f184cf2c4c83'
def title(u):
    p='https://en.wikipedia.org/wiki/'
    return urllib.parse.unquote(u[len(p):]).split('#')[0].replace('_',' ') if u.startswith(p) else None
def leaves(x,o,sec=''):
    for y in x:
        if y.get('type')=='field' and y.get('value'):
            o.append([y.get('name') or '',y['value'][:240],[[l.get('text') or '',title(l.get('url') or '')] for l in (y.get('links') or [])[:6] if title(l.get('url') or '')],sec])
        elif y.get('type')=='list' and y.get('has_parts'):
            it=[z for z in y['has_parts'] if z.get('type')=='list_item' and z.get('value')]
            if it: o.append([y.get('name') or '','; '.join(z['value'] for z in it)[:240],[[l.get('text') or '',title(l.get('url') or '')] for z in it for l in (z.get('links') or []) if title(l.get('url') or '')][:6],sec,len(it)])
        elif y.get('has_parts'): leaves(y['has_parts'],o,y.get('name') or sec)
def shard(i):
    dst=f'{W}/out/s{i}.tsv'
    if os.path.exists(dst): return
    p=f'{W}/wiki/s{i}.parquet'
    if not os.path.exists(p): subprocess.run(['curl','-sSfL','--retry','5','-o',p+'.part',f'https://huggingface.co/datasets/wikimedia/structured-wikipedia/resolve/{REV}/enwiki/data/enwiki_namespace_0_{i}.parquet'],check=True); os.rename(p+'.part',p)
    f=pq.ParquetFile(p); n=k=0
    with open(dst+'.t','w') as w, open(f'{W}/out/t{i}.txt','w') as tt:
        for b in f.iter_batches(2000,columns=['name','identifier','description','abstract','infoboxes','version']):
            for r in b.to_pylist():
                n+=1; tt.write(r['name']+'\n')
                if not r['infoboxes'] or len(r['infoboxes'])<60 or len(r['abstract'] or '')<120: continue
                try: ib=json.loads(r['infoboxes'])
                except ValueError: continue
                o=[]; leaves(ib[0].get('has_parts') or [],o); o=[x for x in o if x[0]][:40]
                if not o: continue
                k+=1; w.write(r['name']+'\t'+json.dumps([r['identifier'],r['version'].get('identifier'),r['description'] or '',r['abstract'][:1500],ib[0].get('name') or '',o],ensure_ascii=False)+'\n')
    os.rename(dst+'.t',dst); os.remove(p); print(i,n,k,flush=True)
if __name__=='__main__':
    W=sys.argv[1]; a,b=map(int,sys.argv[2:]); os.makedirs(W+'/out',exist_ok=True); os.makedirs(W+'/wiki',exist_ok=True)
    for i in range(a,86,b): shard(i)

#!/usr/bin/env python3
"""pack_cve.py CHECKED_DIR OUT: the CVE jobs whose tests fail before and pass after, as small folders for the kit"""
import collections, glob, io, json, os, re, sys, tarfile
src, out = sys.argv[1:3]; os.makedirs(out + '/cve', exist_ok=True); n = collections.Counter(); rows = []; ref = out + '-refs'; os.makedirs(ref, exist_ok=True)
for f in sorted(glob.glob(src + '/*/ok.json')):
    m = json.load(open(f)); w = os.path.dirname(f)
    if n[m['pkg']] >= 3 or len(m['target']) > 60 or not m['adv']: continue
    v = max(m['adv'], key=lambda x: len(x['details'])); al = sorted({a for x in m['adv'] for a in [x['id'], *x['aliases']] if a.startswith('CVE')}) or [v['id']]
    t = re.sub(r'https?://\S+', '', re.sub(r'\[([^\]]*)\]\([^)]*\)', r'\1', v['details'])); t = re.split(r'\n#+\s*(?:Patch|Fix|Reference|Credit|Workaround|Remediation|Solution|Suggested|Recommend|Acknowledg|Resource)', t, flags=re.I)[0].strip()[:2200]
    b = io.BytesIO()
    with tarfile.open(fileobj=b, mode='w:gz') as z:
        for d, ds, fs in os.walk(w + '/v'):
            ds[:] = [x for x in ds if x not in ('__pycache__', '.hypothesis', '.pytest_cache', '.git')]
            for x in fs:
                p = f'{d}/{x}'
                if os.path.islink(p) or x == '.r.xml': continue
                i = z.gettarinfo(p, os.path.relpath(p, w + '/v')); i.uid = i.gid = 0; i.uname = i.gname = ''; i.mode = 0o644 | (i.mode & 0o111); z.addfile(i, open(p, 'rb'))
    if len(b.getvalue()) > 8e6: print('big', m['key'], len(b.getvalue())); continue
    open(f"{out}/cve/{m['key']}.tgz", 'wb').write(b.getvalue()); n[m['pkg']] += 1
    rows.append({'id': f"cve-{m['key']}", 'key': m['key'], 'type': 'cve', 'pkg': m['pkg'], 'vuln': m['vuln'], 'fixed': m['fixed'], 'advisory': ', '.join(al) + ': ' + v['summary'] + '\n\n' + t, 'cwe': v['cwe'], 'run': m['run'], 'target': m['target'], 'keep': m['keep'], 'freeze': m['freeze'],
                 'source': f"PyPI {m['pkg']} {m['vuln']} to {m['fixed']}; advisory {v['id']} from OSV (GitHub Advisory Database, CC-BY-4.0)", 'licence': m['licence'], 'check': {'type': 'tests'}})
    json.dump({n_: open(f'{w}/f/{n_}', encoding='utf-8', errors='replace').read() for n_ in m['src']}, open(f"{ref}/{m['key']}.json", 'w'))
open(out + '/cve.jsonl', 'w').write(''.join(json.dumps(r) + '\n' for r in rows)); print(len(rows), 'jobs', sum(os.path.getsize(p) for p in glob.glob(out + '/cve/*')) // 1024, 'KB', n.most_common(8))

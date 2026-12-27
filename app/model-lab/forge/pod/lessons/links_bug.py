#!/usr/bin/env python3
"""links_bug.py DATA: asks whether Docker Hub answers and whether a few of the jobs' images are still there (HEAD, which does not count as taking one)"""
import glob, json, random, re, sys, urllib.request
bad = 0
def there(img):
    p, d = re.sub(r':[^:@/]+@', '@', img.removeprefix('docker.io/')).split('@'); t = json.load(urllib.request.urlopen(f'https://auth.docker.io/token?service=registry.docker.io&scope=repository:{p}:pull', timeout=30))['token']
    urllib.request.urlopen(urllib.request.Request(f'https://registry-1.docker.io/v2/{p}/manifests/{d}', headers={'Authorization': 'Bearer ' + t, 'Accept': 'application/vnd.oci.image.manifest.v1+json,application/vnd.docker.distribution.manifest.v2+json,application/vnd.oci.image.index.v1+json'}, method='HEAD'), timeout=30)
J = [json.loads(l) for f in sorted(glob.glob(sys.argv[1] + '/bug-*.jsonl') + glob.glob(sys.argv[1] + '/prove-*.jsonl')) for l in open(f, encoding='utf-8')]
J = [j for j in J if not j.get('own')] + [{'key': f, 'image': i} for f in glob.glob(sys.argv[1] + '/own/*/base.json') for m in [json.load(open(f))] for i in sorted({m['from'], *(y['image'] for y in m.get('also', []))})]   # our own bases start from public images too
for j in random.Random(5).sample(J, min(12, len(J))):
    try: there(j['image']); print('there:', j['key'])
    except Exception as e: bad = 1; print('NOT THERE:', j['key'], e)
import os
M = os.path.dirname(os.path.abspath(__file__)) + '/mined.py'; M = open(M).read() if os.path.exists(M) else ''   # not in a kit without those jobs
for img in sorted(set(re.findall(r"'(docker\.io/[^']+@sha256:\w+)'", M))):   # what the big projects' boxes start from
    if re.search(r':[^/:@]+@', img): bad = 1; print('A TAG AND A DIGEST TOGETHER, skopeo refuses that:', img); continue
    try: there(img); print('there:', img[:60])
    except Exception as e: bad = 1; print('NOT THERE:', img, e)
sys.exit(bad)

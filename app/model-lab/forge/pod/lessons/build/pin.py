#!/usr/bin/env python3
"""pin.py JOBS.jsonl OUT.jsonl: adds each image's digest (a HEAD request, which Docker Hub does not count as a pull); drops jobs whose image is gone"""
import json, sys, threading, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
def pin(r):
    if '@sha256:' in r['image_name']: return r
    p, t = r['image_name'].removeprefix('docker.io/').split(':')
    for k in range(5):
        try:
            tk = json.load(urllib.request.urlopen(f'https://auth.docker.io/token?service=registry.docker.io&scope=repository:{p}:pull', timeout=30))['token']
            q = urllib.request.Request(f'https://registry-1.docker.io/v2/{p}/manifests/{t}', method='HEAD', headers={'Authorization': 'Bearer ' + tk, 'Accept': 'application/vnd.oci.image.manifest.v1+json,application/vnd.docker.distribution.manifest.v2+json,application/vnd.oci.image.index.v1+json'})
            r['image_name'] = f"docker.io/{p}:{t}@{urllib.request.urlopen(q, timeout=30).headers['docker-content-digest']}"; return r
        except urllib.error.HTTPError as e:
            if e.code == 404: return None
        except OSError: pass
        time.sleep(3 * (k + 1))
    return None
J = [json.loads(l) for l in open(sys.argv[1], encoding='utf-8')]
with ThreadPoolExecutor(8) as x: R = list(x.map(pin, J))
open(sys.argv[2], 'w', encoding='utf-8').write(''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in R if r)); print(len(J), 'jobs,', sum(1 for r in R if r), 'with an image', [j['instance_id'] for j, r in zip(J, R) if not r][:10])

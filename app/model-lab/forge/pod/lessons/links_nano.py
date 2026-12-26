#!/usr/bin/env python3
"""links_nano.py KIT: the model files, the proot package, the engine's commit, and a few of the jobs' images are all still there (nothing is taken)"""
import glob, json, random, re, sys, urllib.request
bad = 0; K = sys.argv[1]; M = json.load(open(K + '/nanofix-model.json'))
def get(u, **h): return urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'kit-check', **h}), timeout=30)
def there(img):
    p, d = re.sub(r':[^:@/]+@', '@', img.removeprefix('docker.io/')).split('@'); t = json.load(get(f'https://auth.docker.io/token?service=registry.docker.io&scope=repository:{p}:pull'))['token']
    urllib.request.urlopen(urllib.request.Request(f'https://registry-1.docker.io/v2/{p}/manifests/{d}', headers={'Authorization': 'Bearer ' + t, 'Accept': 'application/vnd.oci.image.manifest.v1+json,application/vnd.docker.distribution.manifest.v2+json,application/vnd.oci.image.index.v1+json'}, method='HEAD'), timeout=30)
E = re.search(r'ENGINE_SHA:-(\w+)', open(K + '/nanofix.sh').read())[1]
todo = [(M[k]['file'], lambda k=k: get(f"https://huggingface.co/{M['repo']}/resolve/{M['rev']}/{M[k]['file']}", Range='bytes=0-0').read(1)) for k in ('main', 'small')]
todo += [('proot 5.4', lambda: get('http://archive.ubuntu.com/ubuntu/pool/universe/p/proot/proot_5.4.0-3_amd64.deb', Range='bytes=0-0').read(1)), ('the engine', lambda: get(f'https://github.com/MouseWurX/lamplight/commit/{E}.patch').read(1))]
J = [json.loads(l) for f in sorted(glob.glob(K + '/data/[abc].jsonl')) for l in open(f, encoding='utf-8')]
todo += [(j['key'], lambda j=j: there(j['image'])) for j in random.Random(5).sample(J, 8)]
for n, f in todo:
    try: f(); print('there:', n)
    except Exception as e: bad = 1; print('NOT THERE:', n, e)
sys.exit(bad)

#!/usr/bin/env python3
"""links_skill.py: asks for the first byte of every download the kit makes"""
import json, sys, urllib.request
bad = 0
def first(u, **h):
    with urllib.request.urlopen(urllib.request.Request(u, headers={'Range': 'bytes=0-0', 'User-Agent': 'kit-check', **h}), timeout=30) as r: return r.read(1)
def image():
    t = json.load(urllib.request.urlopen('https://auth.docker.io/token?service=registry.docker.io&scope=repository:library/python:pull', timeout=30))['token']
    first('https://registry-1.docker.io/v2/library/python/manifests/3.12-slim', Authorization='Bearer ' + t, Accept='application/vnd.oci.image.index.v1+json')
for n, f in (('python:3.12-slim', image), *((u, lambda u=u: first(u)) for u in ('http://archive.ubuntu.com/ubuntu/pool/universe/p/proot/proot_5.4.0-3_amd64.deb', 'http://deb.debian.org/debian/dists/stable/Release', 'https://pypi.org/simple/pytest/', 'https://pypi.org/simple/uv/'))):
    try: f(); print('there:', n)
    except Exception as e: bad = 1; print('NOT THERE:', n, e)
sys.exit(bad)

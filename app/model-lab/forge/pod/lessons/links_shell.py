#!/usr/bin/env python3
"""links_shell.py: asks for the first byte of every download the kit makes"""
import json, os, sys, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import shell
bad = 0
def first(u, **h):
    with urllib.request.urlopen(urllib.request.Request(u, headers={'Range': 'bytes=0-0', 'User-Agent': 'kit-check', **h}), timeout=30) as r: return r.read(1)
def ps(): first('https://mcr.microsoft.com/v2/powershell/manifests/' + shell.PS.split('@')[1], Accept='application/vnd.docker.distribution.manifest.v2+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.index.v1+json')
def ubuntu():
    t = json.load(urllib.request.urlopen('https://auth.docker.io/token?service=registry.docker.io&scope=repository:library/ubuntu:pull', timeout=30))['token']
    first('https://registry-1.docker.io/v2/library/ubuntu/manifests/' + shell.UB.split(':')[1], Authorization='Bearer ' + t, Accept='application/vnd.oci.image.index.v1+json')
for n, f in (('PowerShell image', ps), ('ubuntu image', ubuntu), *((u, lambda u=u: first(u)) for u in ('http://archive.ubuntu.com/ubuntu/pool/universe/p/proot/proot_5.4.0-3_amd64.deb', 'http://archive.ubuntu.com/ubuntu/dists/jammy/Release', 'http://archive.ubuntu.com/ubuntu/dists/noble/Release', 'https://pypi.org/simple/sympy/'))):
    try: f(); print('there:', n)
    except Exception as e: bad = 1; print('NOT THERE:', n, e)
sys.exit(bad)

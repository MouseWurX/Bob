#!/usr/bin/env python3
"""hub_left.py: how many images Docker Hub still lets this address take (asked with HEAD, which does not count); prints nothing when it does not say"""
import json, urllib.request
t = json.load(urllib.request.urlopen('https://auth.docker.io/token?service=registry.docker.io&scope=repository:ratelimitpreview/test:pull', timeout=20))['token']
r = urllib.request.urlopen(urllib.request.Request('https://registry-1.docker.io/v2/ratelimitpreview/test/manifests/latest', headers={'Authorization': 'Bearer ' + t}, method='HEAD'), timeout=20)
v = r.headers.get('ratelimit-remaining')
if v: print(v.split(';')[0])

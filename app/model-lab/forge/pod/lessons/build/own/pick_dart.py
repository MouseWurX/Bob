"""pick_dart.py: Dart packages without Flutter whose `dart pub get` worked (get/*.rc, all into one shared package folder), as pod-dart.tsv. A tried one (tried3.tsv: repo, folder, held, failed, code, seconds) must hold"""
import os
W = 'OWN/dart/'; L = {l.split('\t')[0]: l.split('\t')[1] for l in open(W + 'cand.tsv')}; bad = set(); n = 0
for l in open(W + 'tried3.tsv'):
    r, _, s, f, _, t = l.rstrip('\n').split('\t')
    if int(s) < 3 or int(s) <= 3 * int(f) or int(t) > 100: bad.add(r)
CMD = 'export HOME=/tmp/h PUB_CACHE=/tmp/pc; [ -f /tmp/pc/ok ] || { mkdir -p /tmp/h /tmp/pc/hosted; ln -sfn /own/dart/cache/hosted/pub.dev /tmp/pc/hosted/pub.dev; ln -sfn /own/dart/cache/hosted-hashes /tmp/pc/hosted-hashes; dart pub get --offline > /tmp/get 2>&1 && touch /tmp/pc/ok || tail -20 /tmp/get; }; dart test --reporter json'
with open(W + 'pod-dart.tsv', 'w') as o:
    for l in open(W + 'getlist.txt'):
        r, d = l.split(); g = W + 'get/' + r.replace('/', '__') + '.rc'
        if r in bad or not os.path.exists(g) or open(g).read().strip() != '0': continue
        n += 1; o.write(f"{r}\t{L[r]}\t{'cd ' + d + ' && ' if d != '.' else ''}{CMD}\n")
print(n, 'packages')

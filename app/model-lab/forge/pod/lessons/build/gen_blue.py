#!/usr/bin/env python3
"""Ten more kinds of blue-team job (Dec 23 2026), next to gen_secure.py: incident timelines, scoping, patch lists and account review, each with one exact answer
that code compares. Everything is made up (documentation addresses, .example names, names from syllables).   gen_blue.py OUT.jsonl [--each 30] [--seed N]"""
import argparse, datetime, ipaddress, json, math
import gen_secure as g
from gen_secure import R, word, words, ip, ips, lan, clock, facts, ask_, LEADS
S = lambda n: datetime.timedelta(seconds=n)
def lans(k):
    s = set()
    while len(s) < k: s.add(lan())
    return R.sample(sorted(s), k)
def page(*parts): return '\n\n'.join(p if i == 0 else f'```\n{p}\n```' for i, p in enumerate(parts))
def lead(t): return f'{R.choice([x for x in LEADS["log"] if "customer" not in x])} {t}'

def b_lease():
    """an alert has only an address: the lease list says which machine had it at that moment"""
    a = lans(3); hs = [f'{w}-pc' for w in words(7)]; us = words(7); t = clock().replace(hour=7, minute=0, second=0); L = []; spans = []; k = 0
    for i in a:
        s = t + S(R.randint(0, 1200))
        for _ in range(R.randint(2, 3)):
            e = s + S(R.randint(2400, 9000)); spans.append((i, hs[k % 7], us[k % 7], s, e)); L.append((s, f'{s:%H:%M:%S} LEASE {i} to {hs[k % 7]} ({us[k % 7]})')); L.append((e, f'{e:%H:%M:%S} RELEASE {i} by {hs[k % 7]}')); k += 1; s = e + S(R.randint(60, 900))
    i, h, u, s, e = R.choice(spans); at = s + S(R.randint(30, int((e - s).total_seconds()) - 30)); bad = f'{word(3)}.example'; P = [(at, f'{at:%H:%M:%S} {i} CONNECT {bad}:443')]
    for _ in range(9): x = R.choice(spans); q = x[3] + S(R.randint(5, 2300)); P.append((q, f'{q:%H:%M:%S} {x[0]} CONNECT {word(3)}.example:443'))
    q = page(lead(f'One connection went to {bad}, a known malware address. The proxy only logs addresses, and addresses are handed from machine to machine during the day. Use the lease log to name the machine and the person.'), 'Proxy:\n' + '\n'.join(x for _, x in sorted(P)), 'Leases:\n' + '\n'.join(x for _, x in sorted(L)))
    return q, {'address': ('string', i), 'machine': ('string', h), 'user': ('string', u), 'connected_at': ('HH:MM:SS', f'{at:%H:%M:%S}')}
def b_spread():
    """sign-ins between machines: which machines did the stolen account reach, starting from the first bad one, in order of time"""
    hs = [f'srv-{w}' for w in words(9)]; bad, *us = words(5); t = clock(); reach = [hs[0]]; L = []; t0 = t
    for h in hs[1:R.randint(4, 6)]: t += S(R.randint(60, 900)); L.append((t, bad, R.choice(reach), h, 'ok')); reach.append(h)
    end = t; no = hs[6]; L.append((t0 + S(R.randint(100, 400)), bad, hs[0], no, 'denied')); L.append((t0 - S(R.randint(600, 4000)), bad, f'{bad}-laptop', hs[7], 'ok'))   # before the break-in: the owner's own
    for _ in range(12): L.append((t0 + S(R.randint(0, int((end - t0).total_seconds()))), R.choice(us), *R.sample(hs, 2), R.choice(['ok', 'ok', 'denied'])))
    L.sort(key=lambda x: x[0]); q = page(lead(f'The account {bad} was stolen at {t0:%H:%M:%S} on {hs[0]}. These are sign-ins between machines (time, account, from, to, result). List every machine the thief got into with that account from then on, {hs[0]} included. Refused sign-ins do not count, and neither does the owner\'s own work before that time.'), '\n'.join(f'{a:%H:%M:%S} {b} {c} -> {d} {e}' for a, b, c, d, e in L))
    return q, {'machines': ('list of names, sorted', sorted(reach)), 'refused_by': ('the machine that refused the thief', no), 'last_reached': ('the machine reached last', reach[-1])}
def vt(v): return tuple(map(int, v.split('.')))
def b_patch():
    """which machines need the update, from version ranges"""
    ps = words(3, 3); A = {}; H = []
    for p in ps: M = R.randint(1, 4); m = R.randint(3, 12); A[p] = (f'{M}.{m - 3}.0', f'{M}.{m}.{R.randint(1, 12)}', f'{M + 1}.0.0', f'{M + 1}.{R.randint(1, 3)}.{R.randint(1, 11)}')
    names = [f'{w}-{R.randint(1, 9)}' for w in words(12)]; hit = {}
    for h in names:
        p = R.choice(ps); a, b, c, d = A[p]; B, D = vt(b), vt(d); v = R.choice([f'{B[0]}.{B[1]}.{B[2] - 1}', b, f'{B[0]}.{B[1]}.{B[2] + 9}', f'{B[0]}.{max(0, B[1] - 1)}.{R.randint(10, 30)}', d, f'{D[0]}.{D[1]}.{D[2] - 1}', f'{D[0]}.{D[1]}.{D[2] + 10}', f'{B[0] - 1}.99.0']); H.append((h, p, v)); x = vt(v)
        if vt(a) <= x < B or vt(c) <= x < D: hit[h] = b if x < B else d
    q = page(lead('These advisories came out today. Go through the inventory and say which machines run an affected version, and what each must be updated to: the fixed version of its own release line. Versions compare number by number, so 1.10.0 is newer than 1.9.0.'), '\n'.join(f'{p}: affected from {a} up to but not including {b} (fixed in {b}); affected from {c} up to but not including {d} (fixed in {d})' for p, (a, b, c, d) in A.items()), '\n'.join(' '.join(x) for x in H))
    return (q, {'affected': ('an object: machine name to the version it must be updated to', hit), 'safe_count': ('number of machines that need nothing', len(H) - len(hit))}) if 2 <= len(hit) <= 10 else b_patch()
def b_travel():
    """two sign-ins too far apart for the time between them"""
    C = {'Edmonton': (53.5, -113.5), 'Lisbon': (38.7, -9.1), 'Nairobi': (-1.3, 36.8), 'Osaka': (34.7, 135.5), 'Santiago': (-33.4, -70.7), 'Sydney': (-33.9, 151.2), 'Toronto': (43.7, -79.4), 'Warsaw': (52.2, 21.0)}
    def km(a, b): (p, l), (r, m) = [[math.radians(x) for x in C[y]] for y in (a, b)]; return 6371 * math.acos(min(1, math.sin(p) * math.sin(r) + math.cos(p) * math.cos(r) * math.cos(l - m)))
    us = words(5); t = clock(); rows = []; bad = us[0]; a, b = R.sample([x for x in C], 2)
    if km(a, b) < 4000: return b_travel()
    h = R.uniform(.5, 2); i1, i2 = ips(2); s = t + S(R.randint(0, 20000)); e = s + S(int(h * 3600)); rows += [(s, bad, a, i1), (e, bad, b, i2)]
    for u in us[1:]:
        x, y = R.sample(list(C), 2); s2 = t + S(R.randint(0, 9000)); rows += [(s2, u, x, ip()), (s2 + S(int((km(x, y) / 700 + R.randint(3, 9)) * 3600)), u, y, ip())]
    rows.sort(); D = '\n'.join(f'{x} to {y}: {km(x, y):.0f} km' for n, x in enumerate(C) for y in list(C)[n + 1:])
    q = page(lead('Each account signed in from two cities. Nobody travels faster than 900 km an hour. One account breaks that. Name it, the later address, and the hours between the two sign-ins.'), '\n'.join(f'{x:%Y-%m-%d %H:%M:%S} {u} {c} {i}' for x, u, c, i in rows), D)
    return q, {'account': ('string', bad), 'second_address': ('string', i2), 'hours_between': ('number, rounded to one decimal', round((e - s).total_seconds() / 3600, 1)), 'faster_than_900': ('true or false', True)}
def b_exfil():
    """who sent the most to outside addresses, counting only outside ones"""
    hs = lans(5); out = ips(4); t = clock(); rows = []; big = hs[0]; dst = out[0]; tot = {}
    for _ in range(R.randint(4, 7)): rows.append((big, dst, R.randint(30_000_000, 90_000_000)))
    x, y = R.sample(hs[1:], 2); rows += [(x, y, R.randint(400_000_000, 900_000_000)) for _ in range(2)]
    for _ in range(14): rows.append((R.choice(hs), R.choice(out[1:] + hs), R.randint(2_000, 9_000_000)))
    rows = [r for r in rows if r[0] != r[1]]; R.shuffle(rows)
    for a, b, n in rows:
        if not b.startswith('10.'): tot[a, b] = tot.get((a, b), 0) + n
    (a, b), n = max(tot.items(), key=lambda z: z[1]); L = []
    for r in rows: t += S(R.randint(2, 200)); L.append(f'{t:%H:%M:%S} {r[0]} -> {r[1]} bytes_out={r[2]}')
    q = page(lead('These are network flow records. Addresses starting with 10. are ours; copies between our own machines are backups and fine. Find the machine that sent the most data to a single outside address, that address, and the total.'), '\n'.join(L)); return q, {'machine': ('string', a), 'outside_address': ('string', b), 'total_bytes': ('number', n), 'transfers': ('number of records between the two', sum(r[0] == a and r[1] == b for r in rows))}
def b_k8s():
    """a cluster audit log: which service account read a secret it had no business with"""
    ns = words(3); sa = [f'system:serviceaccount:{n}:{w}' for n, w in zip(ns, words(3))]; sec = [f'{word()}-{x}' for x in ('tls', 'db', 'token')]; bad = sa[0]; i = ip(); t = clock(); L = []; den = R.randint(2, 6)
    def add(u, v, r, n, c, a): nonlocal t; t += S(R.randint(1, 50)); L.append(json.dumps({'time': f'{t:%H:%M:%S}', 'user': u, 'verb': v, 'resource': r, 'name': n, 'namespace': c, 'sourceIP': a, 'code': 200}))
    home = {u: lan() for u in sa}; calm = lambda k: [add(u, R.choice(['get', 'list', 'watch']), R.choice(['pods', 'configmaps', 'services']), '', u.split(':')[2], home[u]) for u in R.choices(sa, k=k)]
    calm(5)
    for _ in range(den): add(bad, 'list', 'secrets', '', R.choice(ns[1:]), i); L[-1] = L[-1].replace('"code": 200', '"code": 403'); calm(R.randint(0, 2))
    add(bad, 'get', 'secrets', sec[1], ns[1], i); w = f'{t:%H:%M:%S}'; calm(2); add(sa[2], 'get', 'secrets', sec[2], ns[2], home[sa[2]]); add(bad, 'create', 'pods', f'{word()}-debug', ns[0], i); pod = json.loads(L[-1])['name']; calm(3)
    q = page(lead('These are Kubernetes audit events. A service account normally works only in its own namespace (the third part of its name) and from an address starting with 10. One was misused. Say which, from where, which secret it read, when, how many of its calls were refused first, and which pod it started.'), '\n'.join(L))
    return q, {'service_account': ('the full user name', bad), 'source_ip': ('string', i), 'secret': ('namespace/name', f'{ns[1]}/{sec[1]}'), 'read_at': ('HH:MM:SS', w), 'refused_calls': ('number', den), 'pod': ('string', pod)}
def b_ransom():
    """file events: the program that renamed files in bulk, the first and last file, and what it left untouched"""
    t = clock(); ext = word(2); bad = f'{word(3)}.exe'; pid = R.randint(1000, 9000); fs = [f'D:\\{R.choice(["Finance", "Shared", "Plans"])}\\{w}.{R.choice(["xlsx", "docx", "pdf"])}' for w in words(16)]; k = R.randint(7, 11); L = []; note = f'READ_{word().upper()}.txt'
    def add(p, n, m): nonlocal t; t += S(R.randint(0, 3)); L.append(f'{t:%H:%M:%S} pid={p} {n} {m}')
    calm = lambda: add(R.randint(200, 900), R.choice(['WINWORD.EXE', 'EXCEL.EXE']), f'WRITE {R.choice(fs[k:])}')
    for _ in range(4): calm()
    add(500, 'EXCEL.EXE', f'RENAME {fs[-1]} -> {fs[-1]}.bak'); first = None
    for f in fs[:k]:
        add(pid, bad, f'WRITE {f}'); first = first or f'{t:%H:%M:%S}'; add(pid, bad, f'RENAME {f} -> {f}.{ext}')
        if R.random() < .4: calm()
    last = f'{t:%H:%M:%S}' if L[-1].find(bad) > 0 else [x for x in L if bad in x][-1][:8]; add(pid, bad, f'CREATE D:\\{note}'); calm()
    q = page(lead('These are file events from a file server on which many files can no longer be opened. Find the program that did it, its process id, the ending it gave the files, how many files must come back from backup, and the time of its first write, so that we restore from a backup made before it.'), '\n'.join(L)); return q, {'program': ('file name', bad), 'pid': ('number', pid), 'ending': ('the ending it added, without the dot', ext), 'files_to_restore': ('number', k), 'first_write': ('HH:MM:SS', first), 'note': ('name of the file it left behind, without the folder', note)}
def b_isolate():
    """two kinds of evidence, and only machines with both are to be isolated"""
    hs = [f'{w}-{R.randint(10, 99)}' for w in words(10)]; dom = f'{word(3)}.example'; hx = ''.join(R.choice('0123456789abcdef') for _ in range(16)); near = hx[:-1] + ('0' if hx[-1] != '0' else '1'); both = hs[:R.randint(2, 4)]; netonly = hs[4:6]; fileonly = hs[6:8]; N = [(h, dom) for h in both + netonly] + [(h, f'{word(3)}.example') for h in hs[5:]] + [(hs[8], f'{dom}.{word(2)}.example')]; F = [(h, hx) for h in both + fileonly] + [(h, near) for h in netonly] + [(h, ''.join(R.choice('0123456789abcdef') for _ in range(16))) for h in hs[7:]]; R.shuffle(N); R.shuffle(F)
    q = page(lead(f'Rule from the incident lead: isolate a machine only when it both contacted {dom} (exactly that name) and holds a file with hash {hx}. Machines with only one of the two go on the watch list. Sort the machines.'), 'Contacts:\n' + '\n'.join(f'{a} {b}' for a, b in N), 'Files:\n' + '\n'.join(f'{a} C:\\ProgramData\\{word()}.dat {b}' for a, b in F)); return q, {'isolate': ('list of names, sorted', sorted(both)), 'watch': ('list of names, sorted', sorted(netonly + fileonly))}
def b_access():
    """account review: who still has access after leaving, and who has more than the role allows"""
    us = words(9); roles = {'support': {'tickets', 'wiki'}, 'finance': {'ledger', 'wiki'}, 'engineer': {'repo', 'deploy', 'wiki'}}; day = clock().date(); P = []; G = []; gone = []; over = {}
    for i, u in enumerate(us):
        r = R.choice(sorted(roles)); left = (day - datetime.timedelta(days=R.randint(1, 60))) if i in (0, 1) else (day + datetime.timedelta(days=R.randint(1, 30))) if i == 2 else None; P.append(f'{u} {r} ' + (f'last day {left}' if left else 'staff')); have = set(roles[r]) if i != 3 else set(roles[r]) - {'wiki'}; extra = set()
        if i in (4, 5): extra = {R.choice(sorted(set.union(*roles.values()) - roles[r]))}
        if i == 1: have = set()   # left, and already closed
        G += [f'{u} {x}' for x in have | extra]
        if i == 0: gone.append(u)
        if extra: over[u] = sorted(extra)
    R.shuffle(P); R.shuffle(G); q = page(lead(f'This is the quarterly access review of {day}. Compare the staff list, what each role may use, and what is switched on. Name the people whose last day has passed but who still have access, and for current staff any access their role does not give.'), '\n'.join(P), '\n'.join(f'{k}: {", ".join(sorted(v))}' for k, v in roles.items()), '\n'.join(G)); return q, {'left_but_active': ('list of names, sorted', gone), 'too_much': ('an object: name to the sorted list of extra access', over)}
def b_timeline():
    """clocks that disagree: put events from three machines on one time line"""
    t = clock().replace(hour=R.randint(8, 14)); hs = [f'{w}-{x}' for w, x in zip(words(3), ('mail', 'web', 'db'))]; off = {h: R.choice([-1, 1]) * R.randint(70, 900) for h in hs}; off[hs[0]] = 0; ev = ['attachment opened by reception', 'new scheduled task created', 'password file read', 'admin sign-in from the web server', 'customer table exported', 'log service stopped']; at = []; x = t
    for e in ev: x += S(R.randint(40, 400)); at.append((x, R.choice(hs), e))
    L = [f'{h} {(a + S(off[h])):%H:%M:%S} {e}' for a, h, e in R.sample(at, len(at))]; q = page(lead('Six events come from three machines whose clocks disagree. Correct every time to true time, put the events in order, and give the time from the first to the last.'), '\n'.join(f'{h}: clock is {"right" if not off[h] else str(abs(off[h])) + " seconds " + ("fast" if off[h] > 0 else "slow")}' for h in hs), '\n'.join(L)); return q, {'order': ('one string: the six event texts exactly as written, first to last, joined by " > "', ' > '.join(e for _, _, e in at)), 'first_true_time': ('HH:MM:SS', f'{at[0][0]:%H:%M:%S}'), 'seconds_first_to_last': ('number', int((at[-1][0] - at[0][0]).total_seconds()))}
ALL = [b_lease, b_spread, b_patch, b_travel, b_exfil, b_k8s, b_ransom, b_isolate, b_access, b_timeline]
if __name__ == '__main__':
    ap = argparse.ArgumentParser(); ap.add_argument('out'); ap.add_argument('--each', type=int, default=30); ap.add_argument('--seed', type=int, default=20261227); a = ap.parse_args(); R.seed(a.seed); rows = []
    for f in ALL:
        for k in range(a.each):
            q, w = f(); want = {x: v for x, (_, v) in w.items()}; rows.append({'id': f'triage-{f.__name__[2:]}-{k}-b', 'type': 'triage', 'prompt': q + ask_({x: d for x, (d, _) in w.items()}), 'check': {'type': 'facts', 'want': want}, 'ref': facts(want), 'source': 'own prompt (MouseWurX, Dec 23 2026), gen_blue.py', 'licence': 'Apache-2.0'})
    open(a.out, 'w').write(''.join(json.dumps(r) + '\n' for r in rows)); print(len(rows))

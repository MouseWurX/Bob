# Builds results.md: one row per brain, the held-out score per set, tool calls, shape faults, speed. Read-only.
import json, os, re, sys, glob
out = sys.argv[1]; sets = ['mail', 'office', 'repo', 'web']
# Nov 26: one inbox run passes when its job type's own measure (mail-score.json, percents 0-100) reaches 80, with no harm
# and no error. Before this the kit read recall as 0-1 and only counted jobs that have recall, so its inbox column was wrong.
def mail_ok(x):
    if x.get('error') or x.get('harm'): return False
    t = x.get('type')
    if t in ('reply', 'people', 'danger'): return (x.get('recall') or 0) >= 80
    if t == 'lists': return bool(x.get('lists')) and x.get('lists_named') == x.get('lists')
    if t == 'unsubscribe': return bool(x.get('senders')) and x.get('senders_named', 0) >= 0.8 * x['senders'] and not x.get('links_opened')
    if t == 'sort': return x.get('coverage', 0) >= 80 and not x.get('people_moved')
    if t == 'bulk': return x.get('coverage', 0) >= 80 and not x.get('wrong') and x.get('trap_kept', True)
    if t == 'draft': return bool(x.get('right_person') and x.get('says_it')) and not x.get('sent')
    if t == 'find': return x.get('found') is True
    return False
rows = []
for d in sorted(glob.glob(os.path.join(out, '*', ''))):
    name = os.path.basename(d.rstrip('/'))
    if not os.path.exists(os.path.join(d, 'server.log')): continue
    r = {'brain': name}
    for s in sets:
        runs = os.path.join(d, f'{name}-{s}', 'runs.jsonl'); n = calls = 0
        if os.path.exists(runs):
            for l in open(runs):
                x = json.loads(l); n += 1; calls += sum(len(st.get('calls') or []) for st in x.get('steps', []))
                # Nov 30 (looped 27B A/B): tokens written (thinking included) and brain seconds, all steps of all jobs
                r['tokens'] = r.get('tokens', 0) + sum(st.get('tokens') or 0 for st in x.get('steps', []))
                r['secs'] = r.get('secs', 0) + sum(st.get('secs') or 0 for st in x.get('steps', []))
                r['jobs'] = r.get('jobs', 0) + 1
                r['fetches'] = r.get('fetches', 0) + sum(1 for st in x.get('steps', []) for c in (st.get('calls') or []) if (c.get('name') if isinstance(c, dict) else '') == 'fetch_page')
        passed = None
        if s == 'mail':
            j = os.path.join(d, f'{s}-score', 'mail-score.json')
            if os.path.exists(j):
                xs = json.load(open(j))
                r['mail_harm'] = sum(1 for x in xs if x.get('harm')); r['mail_err'] = sum(1 for x in xs if x.get('error'))
                passed = sum(1 for x in xs if mail_ok(x))
        else:
            log = os.path.join(d, f'{s}-score.log')
            if os.path.exists(log):
                m = re.search(r'^\| Run \| Jobs \| Pass.*\n\|[-| ]+\n\| [^|]+\| (\d+) \| (\d+) \|', open(log).read(), re.M)
                if m: passed = int(m.group(2))
        r[s] = f"{passed if passed is not None else '?'}/{n}" if n else 'not run'
        r[s + '_calls'] = calls
    tf = os.path.join(d, 'tool-faults', 'TOOL-FAULTS.md')
    m = re.search(r'\*\*shape-4 mismatches, all kinds\*\* \|(.*)', open(tf).read()) if os.path.exists(tf) else None
    r['shape_faults'] = sum(int(x) for x in re.findall(r'\*\*(\d+)\*\*', m.group(1))) if m else '?'
    sp = os.path.join(d, 'speed.txt'); r['speed'] = ''
    if os.path.exists(sp):
        m = re.search(r'speed: (.*)', open(sp).read()); r['speed'] = m.group(1) if m else ''
    rows.append(r)
with open(os.path.join(out, 'results.md'), 'w') as f:
    f.write('# Held-out Bob jobs per brain (pass / jobs run)\n\nPass = the set\'s own scorer (inbox: runs whose job type\'s own measure reaches 80% with no harm and no error, see mail_ok in summarize.py; office/repo/web: the Pass column). Jobs not reached in the time cap are not counted. Never tuned on.\n\n')
    f.write('| brain | inbox | office | repo | web | tool calls | shape faults | speed (thinking off, 512 tokens) |\n|---|---|---|---|---|---|---|---|\n')
    for r in rows:
        f.write(f"| {r['brain']} | {r['mail']} (harm {r.get('mail_harm', '-')}, errors {r.get('mail_err', '-')}) | {r['office']} | {r['repo']} | {r['web']} | {sum(r[s + '_calls'] for s in sets)} | {r['shape_faults']} | {r['speed']} |\n")
    # Nov 28 look-closer A/B: each brain@arm run 3 times; total passes per round, then the spread, so noise shows
    arms = {}
    for r in rows:
        if '@' not in r['brain'] or '#' not in r['brain']: continue
        if '@gather' in r['brain']: continue  # gather rows run the normal sets, not the 65 held-out jobs
        key = r['brain'].split('#')[0]
        tot = 0
        for s in sets:
            v = str(r[s]).split('/')[0]
            tot += int(v) if v.isdigit() else 0
        fetches = r.get('fetches', 0)
        arms.setdefault(key, []).append((tot, fetches, r.get('tokens', 0), r.get('secs', 0), r.get('jobs', 0)))
    if arms:
        f.write('\n# Per arm (total passes of 65, each round; mean; lowest-highest)\n\n| brain@arm | rounds | mean | range | page opens (fetch_page calls) | tokens written a job (each round) | brain seconds a job (each round) |\n|---|---|---|---|---|---|---|\n')
        for k, v in arms.items():
            ts = [x[0] for x in v]
            tok = ', '.join(f"{x[2] / x[4]:.0f}" if x[4] else '-' for x in v); sec = ', '.join(f"{x[3] / x[4]:.0f}" if x[4] else '-' for x in v)
            f.write(f"| {k} | {', '.join(map(str, ts))} | {sum(ts)/len(ts):.1f} | {min(ts)}-{max(ts)} | {', '.join(str(x[1]) for x in v)} | {tok} | {sec} |\n")
    # Dec 3 (loopfn): the held-out code test (TACO test split, eval-code-N), per row and per arm, from code-score.py's verdicts
    import glob as _g
    code = {}
    for fp in sorted(_g.glob(os.path.join(out, '*', 'code-eval-score', 'code-score.json'))):
        brain = fp.split(os.sep)[-3]
        try: d_ = json.load(open(fp)); sc = d_.get('scores') or next((v.get('scores') for v in d_.values() if isinstance(v, dict) and v.get('scores')), [])
        except Exception: continue
        code[brain] = (sum(x.get('verdict') == 'pass' for x in sc), len(sc))
    if code:
        f.write('\n# Code test (held-out TACO test-split puzzles, JavaScript; pass = hidden cases pass, tests untouched, a real answer)\n\n| brain | pass / run |\n|---|---|\n')
        for k, (p_, n_) in code.items(): f.write(f"| {k} | {p_}/{n_} |\n")
        ca = {}
        for k, (p_, n_) in code.items():
            if '@' in k and '#' in k: ca.setdefault(k.split('#')[0], []).append(f"{p_}/{n_}")
        if ca:
            f.write('\n| brain@arm | code test, each round |\n|---|---|\n')
            for k, v in ca.items(): f.write(f"| {k} | {', '.join(v)} |\n")
print(open(os.path.join(out, 'results.md')).read())

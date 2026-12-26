"""prove_all.py JOBS.jsonl TASKS OUT --at-once N --stop-at T: runs prove.py over many projects at once, each in folders and under a user of its own. A project's image is thrown away after it.
What is proven is in OUT/proven.jsonl at once; a restart skips the projects that are done."""
import argparse, json, os, re, shutil, subprocess, sys, threading, time
A = argparse.ArgumentParser(); [A.add_argument(x) for x in ('jobs', 'tasks', 'out')]; A.add_argument('--at-once', type=int, default=8); A.add_argument('--stop-at', type=float, required=True); a = A.parse_args(); K = os.path.dirname(os.path.abspath(__file__)); W = os.environ['TERM_DIR']; L = threading.Lock(); F = a.out + '/done.tsv'
done = {l.split('\t')[0] for l in open(F)} if os.path.exists(F) else set(); Q = [j for j in map(json.loads, open(a.jobs, encoding='utf-8')) if j['repo'] not in done]; N = len(Q); now = {}; n = [0, 0, 0]; os.makedirs(a.out + '/logs', exist_ok=True); log = lambda s: print(time.strftime('%H:%M:%S ', time.gmtime()) + s, flush=True)
if own := sorted({j['image'].split('#')[0] for j in Q if j.get('own')}):   # bases of our own are built once, before anything else, and shared
    os.environ.update(OWN_BASES=W + '/own-bases', JOBS_DIR=W + '/own-jobs'); os.makedirs(W + '/own-bases', exist_ok=True); os.makedirs(W + '/own-jobs', exist_ok=True); [os.chmod(W + x, 0o755) for x in ('/own-bases', '/own-jobs')]; sys.path.insert(0, K); import term
    term.STORE = W + '/own-bases'
    for r in own: t0 = time.time(); term.own(r); log(f'our own base {r[:30]} is ready, {time.time() - t0:.0f} s')
def work(i):
    while Q and time.time() < a.stop_at - 420:
        with L:
            if not Q: return
            j = Q.pop(0); now[i] = j['repo']
        name = re.sub(r'\W', '_', j['repo']); d = f'{W}/{name}'; shutil.rmtree(d, ignore_errors=True); [os.makedirs(f'{d}/{x}', exist_ok=True) for x in ('t', 'j')]; [os.chmod(x, 0o755) for x in (d, d + '/t', d + '/j')]; f = f'{d}/job.jsonl'; open(f, 'w').write(json.dumps(j) + '\n'); t0 = time.time(); left = a.stop_at - t0 - 60; S = str(int(max(120, min(float(os.environ.get('EACH_SECS', 700)), left / 2.4))))
        e = {**os.environ, 'TERM_DIR': d + '/t', 'JOBS_DIR': d + '/j', 'BOX_UID': str(30001 + i), 'PLANT_SECS': S, 'OLD_SECS': S}
        with open(f'{a.out}/logs/{name}.log', 'w') as o:
            p = subprocess.Popen([sys.executable, '-u', K + '/prove.py', os.environ.get('BASES', '-'), a.tasks, f, d + '/proven.jsonl'], env=e, stdout=o, stderr=subprocess.STDOUT)
            try: rc = p.wait(timeout=max(60, left))
            except subprocess.TimeoutExpired: p.kill(); rc = -9
        subprocess.run(['pkill', '-KILL', '-u', str(30001 + i)]); R = open(d + '/proven.jsonl', encoding='utf-8').read() if os.path.exists(d + '/proven.jsonl') else ''; h = R.count('"needs": '); k = len(R.splitlines()); end = (open(f'{a.out}/logs/{name}.log', errors='replace').read().strip().splitlines() or [''])[-1][-160:]
        with L:
            open(a.out + '/proven.jsonl', 'a', encoding='utf-8').write(R); n[0] += 1; n[1] += h; n[2] += k - h; now.pop(i, None)
            if rc != -9: open(F, 'a').write(f"{j['repo']}\t{j['level']}\t{h}\t{k - h}\t{time.time() - t0:.0f}\t{end}\n")
            log(f"{j['level']} {j['repo']}: {h} old, {k - h} planted in {time.time() - t0:.0f} s{'' if k else ' | ' + end}")
        shutil.rmtree(d, ignore_errors=True)
T = [threading.Thread(target=work, args=(i,), daemon=True) for i in range(a.at_once)]; [t.start() for t in T]; t1 = time.time()
while any(t.is_alive() for t in T):
    time.sleep(5)
    if time.time() - t1 > 60:
        t1 = time.time(); m = open('/proc/meminfo').read(); log(f"{n[0]} of {N} projects done, {n[1]} old fixes and {n[2]} planted ones proven; {len(now)} open; memory {int(re.search(r'MemAvailable: +(\d+)', m)[1]) >> 20} GB free on the machine, disk {shutil.disk_usage(W).free >> 30} GB free")
        if n[0] >= 25 and not n[1] + n[2]: log('NOTHING HOLDS HERE: 25 projects and not one job'); os._exit(5)
log(f'PROVING DONE: {n[1]} old fixes and {n[2]} planted ones from {n[0]} projects')

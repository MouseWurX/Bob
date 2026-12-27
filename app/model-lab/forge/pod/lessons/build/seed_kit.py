#!/usr/bin/env python3
"""seed_kit.py KIT PAID_LIST: (over pack_seeds.py's output in KIT/data) puts this folder's programs into the kit for the outside bug jobs, only the ones it uses, with the question it
pays for (kit-common/once.py). Then: BARE_PYTHON=3.12 bash kit-common/make-kit-zip.sh KIT OUT.zip JOB.json, on Linux as root"""
import glob, hashlib, json, os, shutil, sys
K, PAID = sys.argv[1:]; H = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
for f in os.listdir(K):
    if f != 'data': shutil.rmtree(f'{K}/{f}') if os.path.isdir(f'{K}/{f}') else os.remove(f'{K}/{f}')
for f in 'buglessons-pod.sh buglessons.sh buglessons-intent.txt nonet.c oldcalls.c heap.c write.py bug.py seed.py term.py sandbox.py checks.py lookup.py keydoor.py doorcheck.py first_look.py sum.py links_bug.py hub_left.py'.split(): shutil.copy(f'{H}/{f}', K)
os.makedirs(K + '/looks'); shutil.copy(H + '/looks/looks.py', K + '/looks'); shutil.copytree(H + '/build/bare', K + '/bare'); shutil.copy(H + '/build/fakeseek.py', K + '/bare'); shutil.copy(H + '/build/mock_bugs.py', K + '/bare/mock.py')
shutil.copy(PAID, K + '/paid-for.json'); J = [json.loads(l) for f in glob.glob(K + '/data/bug-*.jsonl') for l in open(f, encoding='utf-8')]
open(K + '/runs.txt', 'w').writelines(f"DeepSeek-V4.1-Flash-1214 | {hashlib.sha256(j['issue'].encode()).hexdigest()} | {j['key']} | one chat, thinking high | its hidden tests and the project's own\n" for j in J)
json.dump({'question': f'Does DeepSeek V4.1 Flash fix enough of these {len(J)} outside bugs, with whole chats, to pay for the other seeds?', 'topic': 'does deepseek fix the outside bug jobs',
           'yes': {'then': 'launch', 'what': 'the rest of the seeds are priced from this and offered to the owner'}, 'no': {'then': 'stop', 'what': 'the seeds stay a public dataset and no lessons come from them'},
           'free_test': {'could_not': "Only DeepSeek's own service can give DeepSeek's answers; everything else in the kit was tried on our own processor with made-up answers."},
           'paid': 'paid-for.json', 'paid_from': os.path.abspath(PAID), 'loads': {}, 'runs': 'runs.txt',
           'not_used': {m['id']: 'it measured our own model files, and this kit writes bug fix lessons' for m in json.load(open(PAID, encoding='utf-8'))['measurements']}}, open(K + '/question.json', 'w'), indent=1)

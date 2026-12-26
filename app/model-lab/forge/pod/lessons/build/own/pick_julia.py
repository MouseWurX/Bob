import json,re,subprocess,os
from concurrent.futures import ThreadPoolExecutor as TP
W='OWN/julia/'; env=set(re.findall(r'^\[\[deps\.(\S+)\]\]',open(W+'env/Manifest.toml').read(),re.M)); L={l.split('\t')[0]:l.rstrip('\n').split('\t') for l in open(W+'cand.tsv')}
X=[json.loads(x) for x in open(W+'scan.jsonl')]; g=[x for x in X if x.get('tests',0)>=15 and set(x['need'])<=env and int(L[x['repo']][3])<20000]; print(len(g))
def c(x):
    d=W+'src/'+x['repo'].replace('/','__')
    if not os.path.isdir(d):
        try: subprocess.run(['git','clone','-q','https://github.com/'+x['repo'],d],capture_output=True,timeout=40,env={**os.environ,'GIT_TERMINAL_PROMPT':'0'})
        except subprocess.TimeoutExpired: subprocess.run(['rm','-rf',d])
    return x, (os.path.isdir(d+'/.git') and int(subprocess.run(['du','-sk',d+'/.git'],capture_output=True,text=True).stdout.split()[0]))
with TP(4) as ex: Z=list(ex.map(c,g))
CMD="[ -f Manifest.toml ] || { cp /own/julia/env/Manifest.toml . && echo /Manifest.toml >> .git/info/exclude; }; cd test && JULIA_DEPOT_PATH=/tmp/jd:/own/julia/depot JULIA_LOAD_PATH=\"$PWD/..:/own/julia/env:@stdlib\" JULIA_CPU_TARGET=generic JULIA_PKG_PRECOMPILE_AUTO=0 julia -O1 --startup-file=no --color=no -e 'using Test; @testset verbose=true \"all\" begin include(joinpath(pwd(), \"runtests.jl\")) end'"
n=[(x,k) for x,k in Z if k and k<=6000 and not subprocess.run(['git','-C',W+'src/'+x['repo'].replace('/','__'),'ls-files','Manifest.toml','Manifest-v1.10.toml','test/Manifest.toml'],capture_output=True,text=True).stdout]; open(W+'pod-julia.tsv','w').write(''.join(f"{x['repo']}\t{L[x['repo']][1]}\t{CMD}\n" for x,k in n)); print(len(n),sum(k for _,k in n)//1024,'MB')

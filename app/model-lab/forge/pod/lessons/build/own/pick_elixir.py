import json,re,subprocess,os,sys
from concurrent.futures import ThreadPoolExecutor as TP
W='OWN/elixir/'; env=set(os.listdir(W+'build/lib')); SKIP=set(json.load(open(W+'pk.json'))[1]); L={l.split('\t')[0]:l.rstrip('\n').split('\t') for l in open(W+'cand.tsv')}
X=[json.loads(x) for x in open(W+'scan.jsonl')]; g=[x for x in X if x.get('tests',0)>=15 and set(x['need'])-SKIP<=env and int(L[x['repo']][3])<8000]; g.sort(key=lambda x:-int(L[x['repo']][2])); print(len(g)); g=g[:int(sys.argv[1])]
def c(x):
    d=W+'src/'+x['repo'].replace('/','__')
    if not os.path.isdir(d):
        try: subprocess.run(['git','clone','-q','https://github.com/'+x['repo'],d],capture_output=True,timeout=40,env={**os.environ,'GIT_TERMINAL_PROMPT':'0'})
        except subprocess.TimeoutExpired: subprocess.run(['rm','-rf',d])
    return x, (os.path.isdir(d+'/.git') and int(subprocess.run(['du','-sk',d+'/.git'],capture_output=True,text=True).stdout.split()[0]))
with TP(4) as ex: Z=list(ex.map(c,g))
CMD="[ -d /tmp/b ] || cp -rs /own/elixir/build /tmp/b; MIX_ENV=test MIX_DEPS_PATH=/own/elixir/deps MIX_BUILD_PATH=/tmp/b HEX_OFFLINE=1 ERL_LIBS=/own/elixir/build/lib mix do compile --no-deps-check --no-prune-code-paths --no-elixir-version-check + test --no-deps-check --no-elixir-version-check --trace --seed 0 --no-color"
n=[(x,k) for x,k in Z if k and k<=4000]; open(W+'pod-elixir.tsv','w').write(''.join(f"{x['repo']}\t{L[x['repo']][1]}\t{CMD}\n" for x,k in n)); print(len(n),sum(k for _,k in n)//1024,'MB')

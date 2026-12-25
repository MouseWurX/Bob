"""pick_c.py c|cpp: projects the base with test libraries covers; writes pod-LANG.tsv"""
import json,os,subprocess,sys
from concurrent.futures import ThreadPoolExecutor as TP
W='OWN/c/'; lang=sys.argv[1]; S=W+'src/'; cand='cand2.tsv' if lang=='c' else 'candpp2.tsv'
L={l.split('\t')[0]:l.rstrip('\n').split('\t') for l in open(W+cand)}; J={x['repo']:x for x in map(json.loads,open(W+('scan.jsonl' if lang=='c' else 'scanpp.jsonl')))}.values(); ok=[]
LIB={'Threads','PkgConfig','Git','Python','Python3','PythonInterp','OpenMP','Doxygen','GTest','Catch2','doctest','fmt','nlohmann_json','benchmark','spdlog','cxxopts'}
SRC={'GOOGLETEST':'googletest','GTEST':'googletest','CATCH2':'catch2','CATCH':'catch2','DOCTEST':'doctest','FMT':'fmt','JSON':'json','NLOHMANN_JSON':'json','BENCHMARK':'benchmark','GOOGLEBENCHMARK':'benchmark','GOOGLE_BENCHMARK':'benchmark','SPDLOG':'spdlog','CXXOPTS':'cxxopts','UNITY':'unity','CMOCKA':'cmocka','UT':'ut'}
D=' '.join(f'-DFETCHCONTENT_SOURCE_DIR_{k}=/own/src/{v}' for k,v in SRC.items())
for x in J:
    if not x.get('tests') or x['sub'] or x['repo'] not in L or int(L[x['repo']][3])>15000: continue
    if x['ctest'] and not set(x['find'])-LIB: ok.append((x['repo'],f"export PATH=/own/cmake/bin:$PATH; {{ [ -f build/CMakeCache.txt ] || cmake -S . -B build -DCMAKE_BUILD_TYPE=Debug -DCMAKE_PREFIX_PATH=/own/prefix {D} {' '.join('-D'+y+'=ON' for y in x['opts'])}; }} 2>&1 | grep -A6 'CMake Error' | head -40; cmake --build build -j4 2>&1 | grep -E 'error|Error' | head -60; cmake --build build > /dev/null 2>&1 && ctest --test-dir build --output-on-failure -j4"))
    elif x['make']: ok.append((x['repo'],f"export PATH=/own/cmake/bin:$PATH CPATH=/own/prefix/include LIBRARY_PATH=/own/prefix/lib; make -j4 {x['make'][0]}"))
def c(r):
    d=S+r.replace('/','__')
    if not os.path.isdir(d):
        try: subprocess.run(['git','clone','-q','https://github.com/'+r,d],capture_output=True,timeout=40,env={**os.environ,'GIT_TERMINAL_PROMPT':'0'})
        except subprocess.TimeoutExpired: subprocess.run(['rm','-rf',d])
    k=os.path.isdir(d+'/.git') and int(subprocess.run(['du','-sk',d+'/.git'],capture_output=True,text=True).stdout.split()[0])
    if k and k>5000: subprocess.run(['rm','-rf',d])   # too big for the kit
    return k
print(len(ok),flush=True)
with TP(4) as ex: z=list(ex.map(c,[r for r,_ in ok]))
n=[(k,r,m) for k,(r,m) in zip(z,ok) if k and k<=5000]; open(W+f'pod-{lang}.tsv','w').write(''.join(f"{r}\t{L[r][1]}\t{m}\n" for k,r,m in n)); print(len(n),'small enough,',sum(k for k,_,_ in n)//1024,'MB')

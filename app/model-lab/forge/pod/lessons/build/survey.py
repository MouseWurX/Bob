#!/usr/bin/env python3
"""survey.py: how many merged bug fixes since 2023 came with a test, for big projects. Clones without file contents, one at a time; keeps only the counts. Reads bench/repos.json, bench/repos_py.json (projects of public tests) and arvo/cg.json (CyberGym)"""
import json,os,re,subprocess,sys
def names(o):
    if isinstance(o,str): return {o.lower()} if '/' in o else set()
    if isinstance(o,dict): return set().union(*[names(k)|names(v) for k,v in o.items()],set())
    return set().union(*map(names,o),set()) if isinstance(o,list) else set()
T=names(json.load(open('./bench/repos.json')))|names(json.load(open('./bench/repos_py.json'))); CG={'/'.join((x.get('project_main_repo') or '').lower().removesuffix('.git').rstrip('/').split('/')[-2:]) for x in json.load(open('./arvo/cg.json'))}
L='''graphics cards|rapidsai/cudf|C++/CUDA|Apache-2.0
graphics cards|NVIDIA/cccl|C++/CUDA|Apache-2.0
graphics cards|gfx-rs/wgpu|Rust/shaders|MIT or Apache-2.0
graphics cards|halide/Halide|C++|MIT
graphics cards|taichi-dev/taichi|C++/Python|Apache-2.0
AI engines|pytorch/pytorch|C++/Python|BSD-3-Clause
AI engines|microsoft/onnxruntime|C++|MIT
databases|postgres/postgres|C|PostgreSQL
databases|facebook/rocksdb|C++|Apache-2.0
databases|apache/datafusion|Rust|Apache-2.0
networking|libuv/libuv|C|MIT
networking|rustls/rustls|Rust|Apache-2.0 or MIT
encryption|jedisct1/libsodium|C|ISC
encryption|randombit/botan|C++|BSD-2-Clause
encryption|google/boringssl|C/C++|Apache-2.0
media|image-rs/image|Rust|MIT or Apache-2.0
media|libsdl-org/SDL|C|Zlib
compilers|rust-lang/rust|Rust|MIT or Apache-2.0
compilers|llvm/llvm-project|C++|Apache-2.0 with LLVM exception
compilers|golang/go|Go|BSD-3-Clause
compilers|microsoft/TypeScript|TypeScript|Apache-2.0
compilers|bytecodealliance/wasmtime|Rust|Apache-2.0
games|godotengine/godot|C++|MIT
games|bevyengine/bevy|Rust|MIT or Apache-2.0
games|jrouwe/JoltPhysics|C++|MIT
operating systems|SerenityOS/serenity|C++|BSD-2-Clause
operating systems|microsoft/terminal|C++|MIT
web|LadybirdBrowser/ladybird|C++/Rust|BSD-2-Clause
web|nodejs/node|C++/JavaScript|MIT
web|oven-sh/bun|Zig/Rust|MIT
languages|JuliaLang/julia|Julia/C|MIT
languages|ruby/ruby|C/Ruby|BSD-2-Clause'''.splitlines()
FIX=re.compile(r'\b(fix(es|ed|ing)?|bug|crash|regress\w*|overflow|incorrect|wrong|leak|race|deadlock|out[- ]of[- ]bounds|segfault|corrupt\w*|undefined behaviou?r|uninit\w*)\b',re.I); NO=re.compile(r'\b(typo|docs?|readme|warnings?|compile error|build|ci|format|lint|comment|revert|sync|flaky)\b',re.I)
TS=re.compile(r'(^|/)(unit)?[_-]?tests?([_-]\w+)?/|(^|/)test_|_tests?\.\w+$|\.test\.\w+$|[Tt]ests?\.\w+$'); SRC=re.compile(r'\.(c|cc|cpp|cxx|h|hpp|hh|cu|cuh|inl|rs|go|ts|js|zig|jl|py|glsl|comp|wgsl|metal|rb|td)$'); GPU=re.compile(r'\.(cu|cuh|comp|glsl|wgsl|metal|hlsl|cl)$|cuda|vulkan|/gpu|webgpu|amdgpu|nvptx|/hal/|/naga',re.I)
out='./survey.jsonl'; done={json.loads(l)['repo'] for l in open(out)} if os.path.exists(out) else set()
for l in L:
    kind,repo,lang,lic=l.split('|')
    if repo in done: continue
    r={'kind':kind,'repo':repo,'lang':lang,'licence':lic,'public_test':repo.lower() in T,'cybergym':repo.lower() in CG}
    if not r['public_test'] and not r['cybergym']:
        d=os.path.abspath('sv/'+repo.replace('/','_')); p=subprocess.run(['git','clone','-q','--bare','--filter=blob:none','--single-branch','--shallow-since=2023-01-01','https://github.com/'+repo,d],cwd='/',capture_output=True,text=True,timeout=1500)
        if p.returncode: r['error']=p.stderr[-200:]
        else:
            o=subprocess.run(['git','-C',d,'log','--no-merges','--no-renames','--since=2023-01-01','--name-only','--format=%x01%H%x00%s%x02'],capture_output=True,text=True,errors='replace').stdout; n=g=al=0
            for c in o.split('\x01')[1:]:
                a,b=c.split('\x02',1); h,s=a.split('\0'); F=b.split(); al+=1
                if FIX.search(s) and not NO.search(s) and len(F)<=25 and any(TS.search(f) for f in F) and (q:=[f for f in F if SRC.search(f) and not TS.search(f)]): n+=1; g+=any(GPU.search(f) for f in q)
            r.update(commits=al,fixes=n,gpu=g); subprocess.run(['rm','-rf',d])
    open(out,'a').write(json.dumps(r)+'\n'); print(r,flush=True)

#!/usr/bin/env python3
"""Several GGUF files from one brain, each tensor quantized once per type (Dec 22 2026: three files at 31 minutes each ate a run's cap, and they
shared many of their tensors).

    quant_many.py REF.gguf IMATRIX OUTDIR LLAMA_QUANTIZE THREADS [--extra ARG ...] --file NAME=types.txt [--file ...]

types.txt: llama-quantize's --tensor-type-file lines ("^blk\\.0\\.attn_q\\.weight$=iq3_xxs"), one per planned tensor, the same tensors in every file. The first file is written
whole. For each next one, tensors that an earlier file already has at that type are left as the brain stores them (no work) and then
copied over from it (gguf_mix.py), so the file comes out as if it had been written alone. A file that is already there is kept,
so a kit can call it again with one more --file and save each file as soon as it is finished."""
import argparse, os, re, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)


def read_types(p):
    out = {}
    for l in open(p):
        m = re.fullmatch(r"\^?(.+?)\$?=(\w+)", l.strip())
        if m: out[m[1].replace("\\", "")] = m[2].lower()
    return out


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("ref"); ap.add_argument("imatrix"); ap.add_argument("out"); ap.add_argument("quantize"); ap.add_argument("threads")
    ap.add_argument("--extra", nargs="*", default=[], help="more llama-quantize options, as NAME=VALUE (token-embedding-type=q8_0)"); ap.add_argument("--file", action="append", required=True); ap.add_argument("--rest", default="Q8_0")
    ap.add_argument("--absent-ok", action="store_true", help="leave out planned tensors the brain does not have (someone else's layout), and say how many")
    a = ap.parse_args(); import gguf
    from gguf_mix import mix
    have = {t.name: t.tensor_type.name.lower() for t in gguf.GGUFReader(a.ref).tensors}; made = {}; names = None
    extra = [x for e in a.extra for x in ("--" + e.split("=", 1)[0], e.split("=", 1)[1])]
    for spec in a.file:
        name, tf = spec.split("=", 1); want = read_types(tf); dst = os.path.join(a.out, name + ".gguf")
        bad = [n for n in want if n not in have]
        if bad and a.absent_ok and len(bad) < len(want): print(f"quant_many: {name}: {len(bad)} planned tensor(s) are not in the brain, e.g. {bad[0]}", flush=True); want = {n: t for n, t in want.items() if n in have}; bad = []
        if not want or bad: sys.exit(f"quant_many: {tf}: " + (f"{bad[0]} is not in the brain" if bad else "no types"))
        if names is not None and set(want) != names: sys.exit(f"quant_many: {tf} plans other tensors than the first file")
        names = set(want); took = {}  # earlier file -> its tensors
        for n, t in want.items():
            if (n, t) in made: took.setdefault(made[(n, t)], []).append(n)
        t0 = time.time()
        if not os.path.exists(dst):
            skip = {n for ns in took.values() for n in ns}; part = dst + (".new" if skip else ".part"); lst = dst + ".types"
            with open(lst, "w") as f:
                for n, t in want.items(): f.write("^" + re.escape(n).replace("\\_", "_") + "$=" + (have[n] if n in skip else t) + "\n")
            with open(os.path.join(a.out, f"quant-{name}.log"), "w") as log:
                r = subprocess.run([a.quantize, "--imatrix", a.imatrix, "--tensor-type-file", lst, *extra, a.ref, part, a.rest, a.threads], stdout=log, stderr=subprocess.STDOUT)
            if r.returncode: sys.exit(f"quant_many: {name}: llama-quantize failed, see quant-{name}.log")
            if skip: mix(part, dst + ".part", [(p, "^(" + "|".join(re.escape(n) for n in ns) + ")$") for p, ns in took.items()]); os.remove(part)
            os.replace(dst + ".part", dst); os.remove(lst)
        for n, t in want.items(): made.setdefault((n, t), dst)
        print(f"quant_many: {name}: {len(want) - sum(map(len, took.values()))} tensors quantized, {sum(map(len, took.values()))} reused, {time.time() - t0:.0f} s", flush=True)


if __name__ == "__main__":
    main()

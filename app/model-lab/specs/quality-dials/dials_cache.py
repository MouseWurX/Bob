#!/usr/bin/env python3
"""Fill the quality dials' cache: every part of a model coded once at each width, kept as pieces
(spec: README.md beside this file; Lightsmith recipe dials-cache.json).

  dials_cache.py --model full.gguf --lessons lessons.jsonl --quantize llama-quantize [--llamacpp dir]
                 --methods stock[,wickbook,trellis] --widths common|all|<list> --groups all|dense|experts
                 --cache <lab>/dials --work dir --report r.json [--imatrix im.gguf] [--stage all|manifest|stock|
                 wickbook|trellis|index] [--shard i/n] [--keep-quants false]

DRAFT, 8 Dec 2026. The manifest, stock pieces and the index are written and checked on a tiny made-up model
(test/run_dials_cache_test.py). The WickBook and trellis stages call the Lab programs lab_wickbook.py and
lab_trellis.py (Bob PRs 473 and 475, specs/squeeze/); they are untested here until those merge and the WickBook ladder
has run on a real model. Nothing measured on a real model: unproven in our lab, as we have yet to test.

What it writes, under <cache>/<first 16 hex of the parent's sha256>/:
  manifest.json            the parent and every part: name, kind, layer, shape, experts, bytes at full size
  pieces/stock/<TYPE>/<part>.bin              the part's bytes exactly as llama-quantize wrote them
  pieces/stock/<TYPE>/<part>.<e>.bin          one expert's slice of an expert tensor (experts are the outer dim)
  pieces/trellis/<TRLk>/<part>.piece.json + .bin   the part's TRL tensor and its side tensors, and its trellis keys
  wickbook/                lab_wickbook.py's own work folder, kept: hessians/, ladder/<part>.json (the predicted map),
                           codes/<part>/<width>.pt (the codes the assembler packs with wb_format.pack_part)
  pieces.json              the index: one entry a piece (method, type, part, expert, ggml type, bytes, sha256)
Experts: stock pieces cover them (one piece an expert). WickBook and trellis expert pieces are not made yet: the Lab
programs code only dense parts (an expert needs its own statistics from the tokens routed to it). Lamplight can run
WickBook experts (0309, PR 84), so WickBook experts are the next stage to add here.
Every stage skips what is already there, so it can be stopped and run again.

GPL-3.0-or-later."""
import argparse, hashlib, json, os, re, shutil, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
SQUEEZE = os.path.join(HERE, "..", "squeeze")

COMMON_STOCK = ["Q8_0", "Q6_K", "Q4_K", "Q3_K", "Q2_K", "IQ2_XXS"]
ALL_STOCK = ["Q8_0", "Q6_K", "Q5_K", "Q4_K", "IQ4_XS", "IQ4_NL", "Q3_K", "IQ3_S", "IQ3_XXS", "Q2_K", "IQ2_S", "IQ2_XS",
             "IQ2_XXS", "IQ1_M", "Q2_0"]
NEEDS_IMATRIX = re.compile(r"^IQ[123]")
COMMON_WB = ["d4b6", "d4b8", "d4b10", "d4b12", "d2b8"]                 # 1.5, 2, 2.5, 3, 4 bits a weight
ALL_WB = [f"d4b{b}" for b in range(6, 13)] + [f"d2b{b}" for b in range(7, 13)]
COMMON_TRL = ["TRL2", "TRL3", "TRL4"]

# part kinds by name; anything 2-D or 3-D named *.weight that matches none is "other" (still a part)
KINDS = [
    ("token", r"^token_embd\.weight$"), ("output", r"^output\.weight$"),
    ("wordpair", r"^(per_layer_token_embd|blk\.\d+\.ple_(key|value))\.weight$"),
    ("experts", r"_exps\.weight$"), ("router", r"ffn_gate_inp(_shexp)?\.weight$"),
    ("attn", r"\.attn_(q|k|v|qkv|output|gate)\.weight$"), ("linattn", r"\.(ssm_\w+|attn_qkv_gate)\.weight$"),
    ("ffn", r"\.ffn_(gate|up|down)(_shexp)?\.weight$"),
]
NOT_PARTS = ("router",)   # routers and norms stay at the parent's type: they are tiny and every dial setting keeps them


def log(msg): print(f"dials_cache: {msg}", file=sys.stderr, flush=True)
def step(words, f): print(f"step {words}", flush=True); print(f"progress {f:.3f}", flush=True)
def fail(msg): print(f"dials_cache: {msg}", file=sys.stderr, flush=True); sys.exit(1)
def truthy(v): return str(v).strip().lower() in ("1", "true", "yes", "on")


def atomic_write(path, data, mode="wb"):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + ".part", mode) as f: f.write(data)
    os.replace(path + ".part", path)


def atomic_json(path, obj): atomic_write(path, json.dumps(obj, indent=1, sort_keys=True), "w")


def sha256_file(path, block=1 << 24):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(block), b""): h.update(b)
    return h.hexdigest()


def kind_of(name):
    for k, pat in KINDS:
        if re.search(pat, name): return k
    return "other"


def layer_of(name):
    m = re.match(r"^blk\.(\d+)\.", name)
    return int(m.group(1)) if m else None


def stem(name): return name[:-len(".weight")] if name.endswith(".weight") else name


def tensor_bytes(t):
    return t.data.tobytes() if hasattr(t.data, "tobytes") else bytes(t.data)


def manifest(gguf, path, sha):
    r = gguf.GGUFReader(path)
    arch = str(r.fields["general.architecture"].contents()) if "general.architecture" in r.fields else "?"
    parts = []
    for t in r.tensors:
        if not t.name.endswith(".weight") or len(t.shape) < 2: continue
        k = kind_of(t.name)
        if k in NOT_PARTS: continue
        ne = [int(x) for x in t.shape]
        parts.append({"name": t.name, "stem": stem(t.name), "kind": k, "layer": layer_of(t.name), "ne": ne,
                      "experts": ne[2] if len(ne) == 3 else 0, "weights": int(t.n_elements),
                      "type": t.tensor_type.name, "bytes": int(t.n_bytes)})
    return {"version": 1, "parent": sha, "file": os.path.basename(path), "architecture": arch,
            "layers": 1 + max([p["layer"] for p in parts if p["layer"] is not None] or [-1]), "parts": parts}


def in_group(p, groups):
    if groups == "all": return True
    if groups == "experts": return p["experts"] > 0
    return p["experts"] == 0   # dense


def run(cmd, what):
    log(f"{what}: {' '.join(cmd)}")
    r = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace")
    if r.returncode != 0:
        fail(f"{what} failed (exit {r.returncode}):\n" + "\n".join(r.stdout.splitlines()[-20:]))
    return r.stdout


def stock_stage(gguf, a, root, man, types):
    """one whole-model llama-quantize run a type, then every part's bytes cut out of it (a tensor's bytes don't depend
    on its neighbours, so a piece is byte for byte what a stock file of that type holds)"""
    want = [p for p in man["parts"] if in_group(p, a.groups)]
    for i, ty in enumerate(types):
        tdir = os.path.join(root, "pieces", "stock", ty)
        done = os.path.join(tdir, ".done")
        if os.path.exists(done): continue
        if NEEDS_IMATRIX.match(ty) and not a.imatrix:
            log(f"{ty} skipped: IQ types need an importance matrix (--imatrix)"); continue
        step(f"Stock pieces at {ty} ({i + 1} of {len(types)})", 0.05 + 0.6 * i / max(len(types), 1))
        os.makedirs(a.work, exist_ok=True)
        q = os.path.join(a.work, f"stock-{ty}.gguf")
        if not os.path.exists(q):
            cmd = [a.quantize] + (["--imatrix", a.imatrix] if a.imatrix else []) + [a.model, q + ".part", ty]
            run(cmd, f"llama-quantize {ty}"); os.replace(q + ".part", q)
        r = gguf.GGUFReader(q); tf = {t.name: t for t in r.tensors}
        for p in want:
            t = tf.get(p["name"])
            if t is None: fail(f"{ty}: the quantized file has no {p['name']}")
            raw = tensor_bytes(t); actual = t.tensor_type.name
            if p["experts"]:
                n = p["experts"]
                if len(raw) % n: fail(f"{p['name']}: {len(raw)} bytes don't split into {n} experts")
                each = len(raw) // n
                for e in range(n):
                    f = os.path.join(tdir, f"{p['name']}.{e}.bin")
                    if not os.path.exists(f): atomic_write(f, raw[e * each:(e + 1) * each])
            else:
                f = os.path.join(tdir, p["name"] + ".bin")
                if not os.path.exists(f): atomic_write(f, raw)
            # llama-quantize falls back to another type where rows don't fit the blocks (such as 640-wide experts)
            atomic_json(os.path.join(tdir, p["name"] + ".type.json"), {"asked": ty, "ggml_type": actual})
        del r, tf
        if not truthy(a.keep_quants): os.remove(q)
        atomic_write(done, b"")


def trellis_stage(gguf, a, root, man, kinds):
    """lab_trellis.py once a width, then each coded part's tensors (the TRL tensor and its side tensors, all named
    <stem>.*) and its keys cut out of the result"""
    prog = os.path.join(SQUEEZE, "lab_trellis.py")
    if not os.path.exists(prog): fail(f"{prog} is missing (Bob PR 473). Trellis pieces need it.")
    names = {p["stem"] for p in man["parts"] if in_group(p, a.groups) and not p["experts"]}
    for i, k in enumerate(kinds):
        bits = int(k[3:]); tdir = os.path.join(root, "pieces", "trellis", k)
        if os.path.exists(os.path.join(tdir, ".done")): continue
        step(f"Trellis pieces at {k} ({i + 1} of {len(kinds)})", 0.65 + 0.1 * i / max(len(kinds), 1))
        out = os.path.join(a.work, f"trellis-{k}.gguf"); wk = os.path.join(a.work, f"trellis-{k}")
        if not os.path.exists(out):
            run([sys.executable, prog, "--model", a.model, "--lessons", a.lessons, "--quantize", a.quantize]
                + (["--llamacpp", a.llamacpp] if a.llamacpp else [])
                + ["--bits", str(bits), "--parts", "all", "--base", "Q8_0", "--work", wk, "--out", out,
                   "--report", os.path.join(a.work, f"trellis-{k}.report.json")], f"lab_trellis {k}")
        r = gguf.GGUFReader(out)
        glob = {f: r.fields[f].contents() for f in r.fields if f.startswith("trellis.") and not any(s in f for s in names)}
        for s in names:
            ts = [t for t in r.tensors if t.name == s + ".weight" or t.name.startswith(s + ".")]
            ts = [t for t in ts if t.name != s + ".weight" or t.tensor_type.name.startswith("TRL")]
            if not any(t.name == s + ".weight" for t in ts): continue   # this part was not trellis-coded
            keys = {f: r.fields[f].contents() for f in r.fields if s in f}
            blob, desc, off = bytearray(), [], 0
            for t in ts:
                raw = tensor_bytes(t)
                desc.append({"name": t.name, "ggml_type": t.tensor_type.name, "ne": [int(x) for x in t.shape],
                             "offset": off, "bytes": len(raw)})
                blob += raw; off += len(raw)
            atomic_write(os.path.join(tdir, s + ".weight.bin"), bytes(blob))
            atomic_json(os.path.join(tdir, s + ".weight.piece.json"), {"tensors": desc, "keys": keys})
        atomic_json(os.path.join(tdir, "global-keys.json"), glob)
        del r
        if not truthy(a.keep_quants): os.remove(out); shutil.rmtree(wk, ignore_errors=True)
        atomic_write(os.path.join(tdir, ".done"), b"")


def wickbook_stage(a, root, widths):
    """lab_wickbook.py's hess and ladder stages into the cache's wickbook/ folder, which is kept as it is (the ladder
    errors are the predicted map; the codes are what the assembler packs)"""
    prog = os.path.join(SQUEEZE, "lab_wickbook.py")
    if not os.path.exists(prog): fail(f"{prog} is missing (Bob PR 475). WickBook pieces need it.")
    wk = os.path.join(root, "wickbook")
    common = [sys.executable, prog, "--model", a.model, "--lessons", a.lessons, "--quantize", a.quantize] \
        + (["--llamacpp", a.llamacpp] if a.llamacpp else []) \
        + ["--parts", "wick", "--widths", ",".join(widths), "--work", wk, "--keep-work", "true",
           "--out", os.path.join(a.work, "wb-unused.gguf"), "--report", os.path.join(a.work, "wb-unused.json")]
    step("WickBook: each part's statistics on the lesson text", 0.75)
    if not os.path.exists(os.path.join(wk, "want.json")): run(common + ["--stage", "hess"], "lab_wickbook hess")
    step(f"WickBook: every part at {len(widths)} widths (shard {a.shard})", 0.8)
    run(common + ["--stage", "ladder", "--shard", a.shard], "lab_wickbook ladder")


def index_stage(root, man):
    """pieces.json: every piece on disk, with its bytes and sha256"""
    step("Index the pieces", 0.95)
    out, byname = [], {p["name"]: p for p in man["parts"]}
    sdir = os.path.join(root, "pieces", "stock")
    for ty in sorted(os.listdir(sdir)) if os.path.isdir(sdir) else []:
        for f in sorted(os.listdir(os.path.join(sdir, ty))):
            m = re.match(r"^(.+\.weight)(?:\.(\d+))?\.bin$", f)
            if not m or m.group(1) not in byname: continue
            path = os.path.join(sdir, ty, f)
            tj = os.path.join(sdir, ty, m.group(1) + ".type.json")
            gt = json.load(open(tj, encoding="utf-8"))["ggml_type"] if os.path.exists(tj) else ty
            e = {"part": m.group(1), "method": "stock", "type": ty, "ggml_type": gt,
                 "path": os.path.relpath(path, root).replace(os.sep, "/"), "bytes": os.path.getsize(path),
                 "sha256": sha256_file(path)}
            if m.group(2) is not None: e["expert"] = int(m.group(2))
            out.append(e)
    tdir = os.path.join(root, "pieces", "trellis")
    for k in sorted(os.listdir(tdir)) if os.path.isdir(tdir) else []:
        for f in sorted(os.listdir(os.path.join(tdir, k))):
            if not f.endswith(".weight.bin"): continue
            path = os.path.join(tdir, k, f); pj = json.load(open(path[:-4] + ".piece.json", encoding="utf-8"))
            out.append({"part": f[:-4], "method": "trellis", "type": k, "ggml_type": k,
                        "path": os.path.relpath(path, root).replace(os.sep, "/"), "bytes": os.path.getsize(path),
                        "tensors": pj["tensors"], "sha256": sha256_file(path)})
    lad = os.path.join(root, "wickbook", "ladder")
    for f in sorted(os.listdir(lad)) if os.path.isdir(lad) else []:
        if not f.endswith(".json"): continue
        g = f[:-5]; r = json.load(open(os.path.join(lad, f), encoding="utf-8"))
        for on in sorted(r["opts"]):
            c = os.path.join(root, "wickbook", "codes", g, on + ".pt")
            if os.path.exists(c):
                out.append({"part": g, "method": "wickbook", "type": on, "tiles": len(r["opts"][on]),
                            "path": os.path.relpath(c, root).replace(os.sep, "/"),
                            "predicted_err": r["opts"][on], "norm": r["norm"]})
    atomic_json(os.path.join(root, "pieces.json"), {"version": 1, "parent": man["parent"], "pieces": out})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True, help="the parent: a BF16/F16/F32 GGUF")
    ap.add_argument("--lessons", default="", help="lessons.jsonl (WickBook and trellis read it)")
    ap.add_argument("--quantize", required=True); ap.add_argument("--llamacpp", default="")
    ap.add_argument("--methods", default="stock"); ap.add_argument("--widths", default="common")
    ap.add_argument("--groups", default="all", choices=["all", "dense", "experts"])
    ap.add_argument("--cache", required=True); ap.add_argument("--work", required=True); ap.add_argument("--report", required=True)
    ap.add_argument("--imatrix", default=""); ap.add_argument("--shard", default="0/1")
    ap.add_argument("--stage", default="all", choices=["all", "manifest", "stock", "wickbook", "trellis", "index"])
    ap.add_argument("--keep-quants", default="false", help="true keeps the whole-model files the pieces were cut from")
    a = ap.parse_args()
    if a.llamacpp and os.path.isdir(os.path.join(a.llamacpp, "gguf-py")): sys.path.insert(0, os.path.join(a.llamacpp, "gguf-py"))
    try: import gguf
    except ImportError: fail("gguf-py is missing: give --llamacpp (a llama.cpp folder with gguf-py) or install gguf.")
    if not os.path.exists(a.model): fail(f"The model is missing: {a.model}")
    methods = [m.strip() for m in a.methods.split(",") if m.strip()]
    if any(m not in ("stock", "wickbook", "trellis") for m in methods): fail(f"Unknown way to code in {a.methods}.")
    if ("wickbook" in methods or "trellis" in methods) and not a.lessons: fail("WickBook and trellis need a lesson set.")
    t0 = time.time()

    step("Read the parent", 0.0)
    sha = sha256_file(a.model); root = os.path.join(a.cache, sha[:16])
    mf = os.path.join(root, "manifest.json")
    if os.path.exists(mf): man = json.load(open(mf, encoding="utf-8"))
    else: man = manifest(gguf, a.model, sha); atomic_json(mf, man)
    if man["parent"] != sha: fail(f"{mf} belongs to another parent.")

    if a.widths == "common": stock_t, wb_w, trl = COMMON_STOCK, COMMON_WB, COMMON_TRL
    elif a.widths == "all": stock_t, wb_w, trl = ALL_STOCK, ALL_WB, COMMON_TRL
    else:
        ws = [w.strip() for w in a.widths.split(",") if w.strip()]
        stock_t = [w for w in ws if not re.match(r"^(d\d+b\d+|TRL\d)$", w)]
        wb_w = [w for w in ws if re.match(r"^d\d+b\d+$", w)]; trl = [w for w in ws if re.match(r"^TRL\d$", w)]
    if a.stage in ("all", "stock") and "stock" in methods: stock_stage(gguf, a, root, man, stock_t)
    if a.stage in ("all", "trellis") and "trellis" in methods and trl: trellis_stage(gguf, a, root, man, trl)
    if a.stage in ("all", "wickbook") and "wickbook" in methods and wb_w: wickbook_stage(a, root, wb_w)
    pieces = index_stage(root, man) if a.stage in ("all", "index", "stock", "trellis", "wickbook") else []

    total = sum(p.get("bytes", 0) for p in pieces)
    by = {}
    for p in pieces: by.setdefault((p["method"], p["type"]), 0); by[(p["method"], p["type"])] += 1
    rows = [[m, t, str(n)] for (m, t), n in sorted(by.items())]
    atomic_json(a.report, {
        "method": "dials-cache", "parent": sha, "cache": root, "parts": len(man["parts"]), "pieces": len(pieces),
        "bytes": total, "seconds": round(time.time() - t0, 1),
        "summary": [f"{len(pieces)} pieces for {len(man['parts'])} parts in {root} ({total / 1e9:.2f} GB on disk, WickBook codes not counted).",
                    "The quality dials can now put files together from these pieces."],
        "table": {"head": ["Way", "Width", "Pieces"], "rows": rows}})
    step("Done", 1.0)


if __name__ == "__main__":
    main()

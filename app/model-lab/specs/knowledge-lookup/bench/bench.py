"""Embedding model bake-off for knowledge lookup (Models project, test script only).

Compares keyword search (BM25, tantivy's defaults k1=1.2 b=0.75), each embedding model alone,
and keyword + embedding blended with reciprocal rank fusion (RRF), on:
  - scifact  (BEIR SciFact, science claims -> abstracts)
  - nfcorpus (BEIR NFCorpus, plain-words health questions -> medical abstracts)
  - para     (paraphrase.jsonl: 30 questions worded differently from their passage,
              mixed into the SciFact corpus as distractors)

Embeddings come from Lamplight's llama-server (--embedding), one model at a time.
Usage:
  python bench.py --server PATH\\llama-server.exe --work DIR [--models all] [--cpu-sample 300]
Needs Python 3.9+ and numpy. Downloads data and GGUFs into DIR. Writes DIR/results.json and
DIR/results.md. Cleans up the server it starts, also on Ctrl-C or error.
Under the npc job queue pass --no-lock (the runner holds the lock) and it touches NPC_QUEUE_HEARTBEAT.
GPU lock (outside the queue): set GPU_LOCK_FILE; waits while it exists, creates it,
deletes it when done.
"""
import argparse, atexit, io, json, math, os, re, signal, subprocess, sys, time, urllib.request, zipfile
from collections import Counter, defaultdict
from datetime import datetime
import numpy as np

LOCK = os.environ.get("GPU_LOCK_FILE") or "/nonexistent/no-gpu-lock"  # the home computer's GPU lock file, when run there
BEIR = "https://public.ukp.informatik.tu-darmstadt.de/thakur/BEIR/datasets/{}.zip"
QWEN_Q = "Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery: "

# repo, file pattern, query prefix, doc prefix, pooling
MODELS = {
    "qwen3-embed-0.6b": ("Qwen/Qwen3-Embedding-0.6B-GGUF", "Q8_0", QWEN_Q, "", "last"),
    "embeddinggemma-300m": ("unsloth/embeddinggemma-300m-GGUF", "Q8_0",
                            "task: search result | query: ", "title: none | text: ", "mean"),
    "embeddinggemma-2": ("unsloth/embeddinggemma-2-GGUF", "Q8_0",
                         "task: search result | query: ", "title: none | text: ", "mean"),
    "harrier-0.6b": ("cstr/harrier-0.6b-GGUF", "Q8_0", QWEN_Q, "", "last"),
}

procs = []


def cleanup(*_):
    for p in procs:
        if p.poll() is None:
            p.terminate()
            try:
                p.wait(10)
            except Exception:
                p.kill()
    procs.clear()
    if os.path.exists(LOCK) and open(LOCK, encoding="utf-8").read().startswith("Models embed-bench"):
        os.remove(LOCK)


atexit.register(cleanup)
signal.signal(signal.SIGINT, lambda *a: sys.exit(1))


def beat():
    hb = os.environ.get("NPC_QUEUE_HEARTBEAT")
    if hb:
        with open(hb, "a"):
            os.utime(hb, None)


def log(*a):
    beat()
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def take_lock():
    while os.path.exists(LOCK):
        log("GPU lock held:", open(LOCK, encoding="utf-8", errors="replace").read().strip()[:200], "- waiting")
        time.sleep(60)
    with open(LOCK, "w", encoding="utf-8") as f:
        f.write(f"Models embed-bench, embedding model bake-off, started {datetime.now():%Y-%m-%d %H:%M}\n")


def fetch(url, dest):
    if os.path.exists(dest) and os.path.getsize(dest) > 0:
        return dest
    log("download", url)
    tmp = dest + ".part"
    with urllib.request.urlopen(url, timeout=60) as r, open(tmp, "wb") as f:
        while True:
            b = r.read(1 << 20)
            if not b:
                break
            f.write(b)
            beat()
    os.replace(tmp, dest)
    return dest


def load_beir(name, work):
    z = fetch(BEIR.format(name), os.path.join(work, name + ".zip"))
    zf = zipfile.ZipFile(z)
    rd = lambda p: zf.read(f"{name}/{p}").decode("utf-8").replace("\r\n", "\n")
    docs = {}
    for line in rd("corpus.jsonl").splitlines():
        d = json.loads(line)
        docs[d["_id"]] = (d.get("title", "") + ". " + d["text"]).strip(". ")[:2000]
    queries = {json.loads(l)["_id"]: json.loads(l)["text"] for l in rd("queries.jsonl").splitlines()}
    qrels = defaultdict(dict)
    for line in rd("qrels/test.tsv").splitlines()[1:]:
        q, d, s = line.split("\t")
        if int(s) > 0:
            qrels[q][d] = int(s)
    queries = {q: t for q, t in queries.items() if q in qrels}
    return docs, queries, dict(qrels)


def load_para(work, scifact_docs):
    here = os.path.dirname(os.path.abspath(__file__))
    docs = dict(scifact_docs)
    queries, qrels = {}, {}
    for line in open(os.path.join(here, "paraphrase.jsonl"), encoding="utf-8").read().replace("\r\n", "\n").splitlines():
        if line.strip():
            r = json.loads(line)
            docs["para-" + r["id"]] = r["doc"]
            queries[r["id"]] = r["q"]
            qrels[r["id"]] = {"para-" + r["id"]: 1}
    return docs, queries, qrels


TOK = re.compile(r"[a-z0-9]+")


def toks(t):
    return TOK.findall(t.lower())


def bm25_rank(docs, queries, k1=1.2, b=0.75, top=100):
    ids = list(docs)
    tf = [Counter(toks(docs[i])) for i in ids]
    dl = np.array([sum(c.values()) for c in tf], dtype=np.float64)
    avg = dl.mean()
    df = Counter(w for c in tf for w in c)
    n = len(ids)
    post = defaultdict(list)
    for j, c in enumerate(tf):
        for w, f in c.items():
            post[w].append((j, f))
    out = {}
    for q, text in queries.items():
        s = np.zeros(n)
        for w in set(toks(text)):
            if w not in post:
                continue
            idf = math.log(1 + (n - df[w] + 0.5) / (df[w] + 0.5))
            for j, f in post[w]:
                s[j] += idf * f * (k1 + 1) / (f + k1 * (1 - b + b * dl[j] / avg))
        o = np.argsort(-s)[:top]
        out[q] = [ids[j] for j in o if s[j] > 0]
    return out


def gpu_mem():
    try:
        r = subprocess.run(["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
                           capture_output=True, text=True, timeout=20)
        return int(r.stdout.split()[0])
    except Exception:
        return None


def http_json(url, body=None, timeout=600):
    req = urllib.request.Request(url, data=None if body is None else json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())


def start_server(server, gguf, pooling, gpu, port):
    args = [server, "-m", gguf, "--embedding", "--pooling", pooling, "--port", str(port),
            "--host", "127.0.0.1", "-c", "8192", "-b", "4096", "-ub", "4096", "--parallel", "4",
            "-ngl", "99" if gpu else "0"]
    logf = open(gguf + (".gpu" if gpu else ".cpu") + ".log", "w")
    p = subprocess.Popen(args, stdout=logf, stderr=subprocess.STDOUT)
    procs.append(p)
    for _ in range(240):
        if p.poll() is not None:
            raise RuntimeError(f"server exited, see {logf.name}")
        try:
            if http_json(f"http://127.0.0.1:{port}/health", timeout=5).get("status") == "ok":
                return p
        except Exception:
            pass
        time.sleep(1)
    raise RuntimeError("server did not become healthy")


def stop_server(p):
    p.terminate()
    try:
        p.wait(20)
    except Exception:
        p.kill()
    procs.remove(p)


def embed(port, texts, batch=32):
    out = []
    for i in range(0, len(texts), batch):
        if i % 640 == 0:
            beat()
        r = http_json(f"http://127.0.0.1:{port}/v1/embeddings", {"input": texts[i:i + batch]})
        out += [d["embedding"] for d in sorted(r["data"], key=lambda d: d["index"])]
    v = np.array(out, dtype=np.float32)
    return v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-9)


def dense_rank(dv, ids, qv, qids, top=100):
    s = qv @ dv.T
    o = np.argsort(-s, axis=1)[:, :top]
    return {q: [ids[j] for j in o[i]] for i, q in enumerate(qids)}


def rrf(*ranks, k=60, w=None):
    w = w or [1.0] * len(ranks)
    out = {}
    for q in ranks[0]:
        s = defaultdict(float)
        for r, wt in zip(ranks, w):
            for i, d in enumerate(r.get(q, [])):
                s[d] += wt / (k + i + 1)
        out[q] = sorted(s, key=lambda d: -s[d])[:100]
    return out


def score(rank, qrels):
    nd, r5, mrr = [], [], []
    for q, rel in qrels.items():
        got = rank.get(q, [])
        dcg = sum((2 ** rel.get(d, 0) - 1) / math.log2(i + 2) for i, d in enumerate(got[:10]))
        ideal = sorted(rel.values(), reverse=True)[:10]
        idcg = sum((2 ** g - 1) / math.log2(i + 2) for i, g in enumerate(ideal))
        nd.append(dcg / idcg if idcg else 0)
        r5.append(len([d for d in got[:5] if d in rel]) / min(len(rel), 5))
        mrr.append(next((1 / (i + 1) for i, d in enumerate(got[:10]) if d in rel), 0))
    return {"ndcg10": round(float(np.mean(nd)), 4), "recall5": round(float(np.mean(r5)), 4),
            "mrr10": round(float(np.mean(mrr)), 4)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--server", required=True)
    ap.add_argument("--work", required=True)
    ap.add_argument("--models", default="all")
    ap.add_argument("--cpu-sample", type=int, default=300)
    ap.add_argument("--port", type=int, default=18931)
    ap.add_argument("--plan-downloads", action="store_true", help="print url<TAB>dest for every download, fetch nothing")
    ap.add_argument("--no-lock", action="store_true", help="the npc job queue holds the GPU lock for us")
    a = ap.parse_args()
    os.makedirs(a.work, exist_ok=True)
    names = list(MODELS) if a.models == "all" else a.models.split(",")
    if a.plan_downloads:  # the rental kit fetches these through kc_download (the stall watchdog), then runs us
        for n in ("scifact", "nfcorpus"):
            print(f"{BEIR.format(n)}\t{os.path.join(a.work, n + '.zip')}")
        for name in names:
            repo, pat = MODELS[name][:2]
            try:
                files = http_json(f"https://huggingface.co/api/models/{repo}", timeout=60)["siblings"]
                fn = next(f["rfilename"] for f in files if pat in f["rfilename"] and f["rfilename"].endswith(".gguf"))
                print(f"https://huggingface.co/{repo}/resolve/main/{fn}\t{os.path.join(a.work, os.path.basename(fn))}")
            except Exception as e:
                print(f"# {name}: {e!r}"[:300], file=sys.stderr)
        return

    sets = {}
    sci = load_beir("scifact", a.work)
    sets["scifact"] = sci
    sets["nfcorpus"] = load_beir("nfcorpus", a.work)
    sets["para"] = load_para(a.work, sci[0])
    for s, (d, q, _) in sets.items():
        log(s, len(d), "docs", len(q), "queries")

    res = {"when": datetime.now().isoformat(timespec="minutes"), "sets": {}, "models": {}}
    kw = {s: bm25_rank(d, q) for s, (d, q, _) in sets.items()}
    for s in sets:
        res["sets"][s] = {"keyword": score(kw[s], sets[s][2])}
    log("keyword done", json.dumps({s: res["sets"][s]["keyword"] for s in sets}))

    if not a.no_lock:
        take_lock()
    base_mem = gpu_mem()
    for name in names:
        repo, pat, qp, dp, pool = MODELS[name]
        info = {}
        try:
            files = http_json(f"https://huggingface.co/api/models/{repo}", timeout=60)["siblings"]
            fn = next(f["rfilename"] for f in files if pat in f["rfilename"] and f["rfilename"].endswith(".gguf"))
            gguf = fetch(f"https://huggingface.co/{repo}/resolve/main/{fn}", os.path.join(a.work, os.path.basename(fn)))
            info["file"] = f"{repo}/{fn}"
            info["file_mb"] = round(os.path.getsize(gguf) / 2**20)
            p = start_server(a.server, gguf, pool, True, a.port)
            time.sleep(3)
            m = gpu_mem()
            info["vram_mb"] = (m - base_mem) if (m is not None and base_mem is not None) else None
            emb_cache = {}
            for s, (docs, queries, qrels) in sets.items():
                ids = list(docs)
                key = id(docs) if s != "para" else None
                t0 = time.time()
                if s == "para":
                    extra = [i for i in ids if i.startswith("para-")]
                    sci_ids, sci_v = emb_cache["scifact"]
                    ev = embed(a.port, [dp + docs[i] for i in extra])
                    ids, dv = sci_ids + extra, np.vstack([sci_v, ev])
                else:
                    dv = embed(a.port, [dp + docs[i] for i in ids])
                    emb_cache[s] = (ids, dv)
                    info[f"{s}_docs_per_s_gpu"] = round(len(ids) / (time.time() - t0), 1)
                qids = list(queries)
                t1 = time.time()
                qv = embed(a.port, [qp + queries[q] for q in qids], batch=1)
                info["query_ms_gpu"] = round(1000 * (time.time() - t1) / len(qids), 1)
                dr = dense_rank(dv, ids, qv, qids)
                row = {"meaning": score(dr, qrels)}
                for k in (20, 60):
                    row[f"blend_rrf{k}"] = score(rrf(kw[s], dr, k=k), qrels)
                row["blend_rrf60_meaning2x"] = score(rrf(kw[s], dr, k=60, w=[1, 2]), qrels)
                res["sets"][s][name] = row
                log(name, s, json.dumps(row))
            stop_server(p)
            # CPU speed: the brain may hold the card, so the model may run on the processor
            p = start_server(a.server, gguf, pool, False, a.port)
            sample = list(sets["scifact"][0].values())[: a.cpu_sample]
            t0 = time.time()
            embed(a.port, [dp + t for t in sample])
            info["docs_per_s_cpu"] = round(len(sample) / (time.time() - t0), 1)
            qs = list(sets["scifact"][1].values())[:30]
            t0 = time.time()
            embed(a.port, [qp + q for q in qs], batch=1)
            info["query_ms_cpu"] = round(1000 * (time.time() - t0) / len(qs), 1)
            stop_server(p)
        except Exception as e:
            info["error"] = repr(e)[:300]
            log(name, "FAILED", e)
            cleanup_servers = [x for x in procs]
            for x in cleanup_servers:
                stop_server(x)
        res["models"][name] = info
        log(name, json.dumps(info))
        with open(os.path.join(a.work, "results.json"), "w") as f:
            json.dump(res, f, indent=1)

    cleanup()
    lines = ["# Embedding bake-off results", "", f"Run {res['when']} on this computer.", ""]
    for s in sets:
        lines += [f"## {s}", "", "| method | nDCG@10 | recall@5 | MRR@10 |", "|---|---|---|---|"]
        for m, row in res["sets"][s].items():
            sub = {"": row} if m == "keyword" else row
            for k, v in sub.items():
                lines.append(f"| {m} {k} | {v['ndcg10']} | {v['recall5']} | {v['mrr10']} |".replace("  ", " "))
        lines.append("")
    lines += ["## Size and speed", "", "```", json.dumps(res["models"], indent=1), "```"]
    open(os.path.join(a.work, "results.md"), "w", encoding="utf-8").write("\n".join(lines))
    log("done", os.path.join(a.work, "results.md"))


if __name__ == "__main__":
    main()

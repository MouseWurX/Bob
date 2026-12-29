"""The last resort: choose some experts less, when their weights can't be fixed. Called by repair.py as  python less.py JOB.json ENGINE_FOLDER

It pushes the experts' router score down against the average input the router sees, in three strengths, and makes the same change to other experts for the comparison."""
import json
import os
import subprocess
import sys
import tempfile

import gguf
import numpy as np

import addon


def weight(path, name):
    for t in gguf.GGUFReader(path, "r").tensors:
        if t.name == name:
            return np.asarray(gguf.quants.dequantize(t.data, t.tensor_type), np.float32)
    raise SystemExit(f"{name} is not in the model file")


def main(job, engine):
    j = json.load(open(job, encoding="utf-8"))
    q = {x["id"]: x["prompt"] for x in map(json.loads, open(j["practice"], encoding="utf-8"))}
    good = [x for x in map(json.loads, open(j["good"], encoding="utf-8")) if not x["loop"]][:32]
    layers = sorted({l for l, _ in j["experts"]})
    with tempfile.TemporaryDirectory() as d:
        with open(os.path.join(d, "p.txt"), "w", encoding="utf-8", newline="\n") as f:
            for x in good:
                f.write((q[x["id"].split("#")[0]] + x["text"]).replace("\\", "\\\\").replace("\n", "\\n") + "\n")
        exe = os.path.join(engine, "llama-act-dump" + (".exe" if os.name == "nt" else ""))
        lora = ["--lora", j["parent"]] if j["parent"] else []
        subprocess.run([exe, "-m", j["model"], *lora, "--act-prompts", os.path.join(d, "p.txt"), "--act-out", d, "--act-layers", ",".join(map(str, layers)), "--act-tensors", "in", "--act-dtype", "f32"], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        X = {}
        for l in layers:
            e = os.path.join(d, "experts", f"layer-{l}")
            rows = {}
            for f in sorted(os.listdir(e)):
                if f.endswith(".in.f32"):
                    tok = np.fromfile(os.path.join(e, f[:-7] + ".tok.i32"), np.int32)
                    rows.update(zip(tok.tolist(), np.fromfile(os.path.join(e, f), np.float32).reshape(len(tok), -1)))
            X[l] = np.stack(list(rows.values()))
    r = gguf.GGUFReader(j["model"], "r")
    arch = r.fields["general.architecture"].contents()
    for amount in (1, 2, 4):
        for tag, ex in (("less", j["experts"]), ("random-less", j["others"])):
            P = {}
            for l in sorted({l for l, _ in ex}):
                n = f"blk.{l}.ffn_gate_inp.weight"
                if l not in X:   # an other expert's layer: the average input of the nearest layer read is not its own, so stay in the read layers
                    raise SystemExit("the comparison experts must be in the same layers")
                w = weight(j["model"], n)
                es = [e for k, e in ex if k == l]
                m = X[l].mean(0)
                a = np.stack([-amount * float((X[l] @ w[e]).std()) * m / float(m @ m) for e in es])
                b = np.zeros((w.shape[0], len(es)), np.float32)
                b[es, range(len(es))] = 1
                P[n] = (a.astype(np.float32), b)
            out = os.path.join(os.path.dirname(j["out"]), f"{tag}-{amount}.gguf")
            addon.write(out + ".fix", P, arch)
            if j["parent"]:
                lost = addon.join(j["parent"], out + ".fix", out)
                if lost > 0.001:
                    print(f"   folded into the parent's size, {lost:.1%} of the change to one expert lost", flush=True)
                os.remove(out + ".fix")
            else:
                os.replace(out + ".fix", out)


if __name__ == "__main__":
    main(*sys.argv[1:3])

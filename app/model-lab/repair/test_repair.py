"""Checks the repair loop's decisions with a pretend engine: no model, no graphics card. Run: python test_repair.py (needs numpy and gguf)."""
import contextlib
import io
import json
import os
import tempfile

import numpy as np

import addon
import judge
import repair

ARCH, L, E, D = "granitemoe", 4, 8, 16


class Pretend:
    """Gets stuck on every other job while any piece at fault is stronger than `limit`; `plain` = also with no LoRA at all."""
    fault, limit, plain, harm, need = [], 0.4, False, None, 1
    size = {}

    def __init__(self, cfg, log):
        self.at_once = 1

    def __enter__(self):
        return self

    def __exit__(self, *_):
        pass

    def drop(self, path):
        pass

    def tokens(self, text):
        return [hash(w) % 9999 for w in text.split()]

    def picks(self, tokens, lora):
        return {(l, e): len(tokens) for l in range(L) for e in range(E)}, E

    def strong(self, lora):
        if lora is None:
            return {}
        P = addon.read(lora)[0]
        return {(l, e): float(np.linalg.norm(P[f"blk.{l}.ffn_down_exps.weight"][1][e])) / self.size[l, e] for l in range(L) for e in range(E)}

    def write(self, rows, lora, out, note=""):
        s = self.strong(lora)
        bad = self.plain or sum(s.get(u, 0) > self.limit for u in self.fault) >= self.need and bool(self.fault)
        hurt = self.harm and lora is not None and s[self.harm] < 0.9
        a = {}
        for i, r in enumerate(rows):
            stuck = bad and i % 2 == 0
            text = "well then " + "round and round we go " * 60 if stuck else "Answer: 4"
            ok = judge.check(r, text, "eos")
            a[r["id"]] = dict(id=r["id"], kind=r["kind"], text=text, tokens=9, stop="loop" if stuck else "eos", loop=judge.loops(text), ok=ok and not hurt)
        return a


def world(d, **k):
    g = np.random.default_rng(0)
    P = {f"blk.{l}.ffn_{p}_exps.weight": (g.normal(size=(E, 2, D)).astype(np.float32), g.normal(size=(E, D, 2)).astype(np.float32)) for l in range(L) for p in ("gate", "up", "down")}
    f = os.path.join(d, "parent.gguf")
    addon.write(f, P, ARCH)
    Pretend.size = {(l, e): float(np.linalg.norm(P[f"blk.{l}.ffn_down_exps.weight"][1][e])) for l in range(L) for e in range(E)}
    for n, v in dict(dict(fault=[], limit=0.4, plain=False, harm=None, need=1), **k).items():
        setattr(Pretend, n, v)
    c = dict(model="pretend.gguf", lora=f, out=os.path.join(d, "out"))
    for w, n in (("find", 24), ("practice", 24), ("final", 40)):
        c[w] = os.path.join(d, w + ".jsonl")
        with open(c[w], "w", encoding="utf-8") as h:
            h.writelines(json.dumps(dict(id=f"{w}{i}", kind="maths", prompt=f"{w} question {i}", check=dict(kind="number", answer=4))) + "\n" for i in range(n))
    return c


def go(more=None, **k):
    repair.Engine = Pretend
    with tempfile.TemporaryDirectory() as d, contextlib.redirect_stdout(io.StringIO()) as o:
        c = dict(world(d, **k), **(more or {}))
        before = repair.sha(c["lora"])
        r = repair.Round(c).run()
        again = repair.Round(c)
        assert repair.sha(c["lora"]) == before, "the parent changed"
        idx = again.book.x
        extra = dict(now=idx["now"], list=[{x: y for x, y in z.items() if x in ("state", "turned", "fix", "parent")} for z in idx["list"]])
        return r, extra, o.getvalue()


def main():
    r, b, o = go(fault=[(2, 5)])
    assert r["what"] == "won" and b["now"] == 1 and b["list"][1]["turned"] == ["layer 2 expert 5"] and b["list"][1]["fix"] == "turned to 0.25", (r, b, o)
    r, b, o = go(fault=[(0, 1), (3, 6)])
    assert r["what"] == "won" and sorted(b["list"][1]["turned"]) == ["layer 0 expert 1", "layer 3 expert 6"], (r, b, o)
    r, b, o = go()
    assert r["what"] == "nothing" and b["now"] == 0 and len(b["list"]) == 1, (r, b, o)
    r, b, o = go(fault=[(2, 5)], plain=True)
    assert r["what"] == "base" and len(b["list"]) == 1, (r, b, o)
    r, b, o = go(fault=[(2, 5)], harm=(2, 5))
    assert r["what"] == "unfixed" and r["lessons"] and len(b["list"]) == 1, (r, b, o)
    r, b, o = go(fault=[(l, e) for l in range(L) for e in range(E)], need=8)
    assert r["what"] == "spread" and len(b["list"]) == 1, (r, b, o)

    r, b, o = go(dict(only_find=True, suspects=[[1, 1], [2, 5]]), fault=[(2, 5)])
    assert r == dict(what="found", bad=["layer 2 expert 5"]) and "END: found" in o and len(b["list"]) == 1, (r, b, o)
    x = " ".join(str(i * 7919 % 1000) for i in range(150))
    assert judge.loops("Start. " + x + " " + x) and not judge.loops("Start. " + x)

    assert judge.loops("yes yes " * 100) and not judge.loops(" ".join(str(i * i) for i in range(300)))
    t = [str(i) for i in range(100)] + ["a", "b", "c", "d", "e"] * 30
    assert 90 <= judge.loop_start(t) <= 110, judge.loop_start(t)
    q = dict(check=dict(kind="tool", call=dict(name="f", arguments={"a": 1})))
    assert judge.check(q, '<|tool_call|>[{"name": "f", "arguments": {"a": 1}}]', "eos") is True
    assert judge.check(q, '[TOOL_CALLS]f[ARGS]{"a": 1}', "eos") is True
    assert judge.check(q, '{"name": "f", "arguments": {"a": 2}}', "eos") is False
    assert judge.check(dict(check=dict(kind="tool", call=None)), "Oslo.", "eos") is True

    with tempfile.TemporaryDirectory() as d:   # join is exact
        g = np.random.default_rng(1)
        f = [os.path.join(d, x) for x in "abc"]
        p, x = [{"m": (g.normal(size=(r, 6)).astype(np.float32), g.normal(size=(5, r)).astype(np.float32))} for r in (2, 3)]
        addon.write(f[0], p, ARCH)
        addon.write(f[1], x, ARCH)
        addon.join(f[0], f[1], f[2])
        a, b = addon.read(f[2])[0]["m"]
        assert np.allclose(b @ a, p["m"][1] @ p["m"][0] + x["m"][1] @ x["m"][0], atol=1e-5)
    print("All checks passed.")


if __name__ == "__main__":
    main()

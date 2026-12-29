"""Checks the repair loop's decisions with a pretend engine: no model, no graphics card. Run: python test_repair.py (needs numpy and gguf)."""
import contextlib
import io
import json
import os
import random
import tempfile

import numpy as np

import addon
import answers
import judge
import needs
import repair

ARCH, L, E, D = "granitemoe", 4, 8, 16


class Pretend:
    """Gets stuck on every other job while any piece at fault is stronger than `limit`; `plain` = also with no LoRA at all."""
    fault, limit, plain, harm, need = [], 0.4, False, None, 1
    size = {}
    late = None   # when set: a prompt of at least this many tokens gets any model stuck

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
            stuck = bad and i % 2 == 0 or self.late is not None and len(r["prompt"]) >= self.late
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
    for n, v in dict(dict(fault=[], limit=0.4, plain=False, harm=None, need=1, late=None), **k).items():
        setattr(Pretend, n, v)
    c = dict(model="pretend.gguf", lora=f, out=os.path.join(d, "out"))
    for w, n in (("find", 24), ("practice", 24), ("final", 40)):
        c[w] = os.path.join(d, w + ".jsonl")
        with open(c[w], "w", encoding="utf-8") as h:
            h.writelines(json.dumps(dict(id=f"{w}{i}", kind="maths", prompt=f"{w} question {i}", check=dict(kind="number", answer=4))) + "\n" for i in range(n))
    return c


def go(more=None, worn=False, **k):
    repair.Engine = Pretend
    with tempfile.TemporaryDirectory() as d, contextlib.redirect_stdout(io.StringIO()) as o:
        c = dict(world(d, **k), **(more or {}))
        before = repair.sha(c["lora"])
        if worn:
            try:
                repair.Round(c).run()
            except SystemExit as e:
                return "worn" if "worn out" in str(e) else e, None, o.getvalue()
        r = repair.Round(c).run()
        again = repair.Round(c)
        assert repair.sha(c["lora"]) == before, "the parent changed"
        idx = again.book.x
        extra = dict(now=idx["now"], list=[{x: y for x, y in z.items() if x in ("state", "turned", "fix", "parent")} for z in idx["list"]])
        return r, extra, o.getvalue()


def again():
    """A promising fix is saved, and more questions can settle it; a clearly worse one leaves only its record."""
    repair.Engine = Pretend
    with tempfile.TemporaryDirectory() as d, contextlib.redirect_stdout(io.StringIO()):
        def final(f, n):
            with open(os.path.join(d, f), "w", encoding="utf-8") as h:
                h.writelines(json.dumps(dict(id=f"{f}{i}", kind="maths", prompt=f"{f} question {i}", check=dict(kind="number", answer=4))) + "\n" for i in range(n))
            return os.path.join(d, f)
        c = dict(world(d, fault=[(2, 5)]), final=final("small", 8))   # four loops gone could be luck
        assert repair.Round(c).run()["what"] == "promising"
        x = repair.Round(c).book.x
        assert x["now"] == 0 and os.path.exists(x["list"][1]["lora"])
        for bad in (c, dict(c, final=final("small", 8))):
            try:
                repair.Round(bad).retest(1)
                raise AssertionError("tested again on the same questions")
            except SystemExit as e:
                assert "already been tested" in str(e)
        assert repair.Round(dict(c, final=final("big", 12))).retest(1) == "better"   # 4 and 6 stuck replies gone, judged together
        x = repair.Round(c).book.x
        assert x["now"] == 1 and x["list"][1]["state"] == "better"
        a = os.path.join(c["out"], "checkpoints", "active.json")
        assert json.load(open(a))["active"]["n"] == 1 and json.load(open(a))["before"]["n"] == 0
        far = repair.Round(dict(c, final=final("look", 40)))
        assert far.look() == "better" and far.book.x["anchor"] == 1
        Pretend.fault, far.book.x["anchor"], far.book.x["since_look"] = [], 0, 3   # now pretend the fix does harm: the look back that is due undoes it
        repair.save(far.book.f, far.book.x)
        Pretend.harm = (2, 5)
        repair.Round(dict(c, final=final("look2", 40))).run()
        x = repair.Round(c).book.x
        assert x["now"] == 0 and x["list"][1]["state"] == "undone" and x["looks"][-1]["state"] == "worse"
        x["now"], x["list"][1]["state"] = 1, "better"
        repair.save(repair.Round(c).book.f, x)
        b = repair.Round(c).book
        assert b.back()["n"] == 0 and json.load(open(a))["active"]["n"] == 0 and b.x["list"][1]["state"] == "undone" and os.path.exists(b.x["list"][1]["lora"])
    with tempfile.TemporaryDirectory() as d:
        c = world(d)
        b = repair.Book(c["out"], c["lora"], "m")
        for f in ("fix.gguf", "random.gguf"):
            addon.scale(c["lora"], os.path.join(d, f), {})
        r = b.add(os.path.join(d, "fix.gguf"), os.path.join(d, "random.gguf"), dict(fix="turned to 0.5", turned=["layer 1 expert 2"], why=["x"]), "worse")
        assert r["lora"] is None and not os.path.exists(os.path.join(d, "fix.gguf")) and b.x["now"] == 0 and b.was_worse("turned to 0.5", ["layer 1 expert 2"]) and not b.was_worse("turned to 0.75", ["layer 1 expert 2"])


def undone():
    """The owner's undo in the app is followed: what was built on the undone checkpoint goes too."""
    with tempfile.TemporaryDirectory() as d, contextlib.redirect_stdout(io.StringIO()):
        c = world(d)
        b = repair.Book(c["out"], c["lora"], "m")
        def make(f):
            for x in ("fix.gguf", "random.gguf"):
                addon.scale(c["lora"], os.path.join(d, x), {("expert", 1, 2): f})
            return b.add(os.path.join(d, "fix.gguf"), os.path.join(d, "random.gguf"), dict(fix=f"turned to {f}", turned=["layer 1 expert 2"], why=["x"]), "better")
        press = lambda *r: repair.save(os.path.join(c["out"], "lora.json"), dict(undone=[x["sha256"] for x in r], on=True))
        one, two, three = make(.75), make(.5), make(.25)
        b.x["anchor"] = 3
        repair.save(b.f, b.x)
        press()
        assert repair.Round(c).n == 3
        press(two)
        try:
            make(.1)
            raise AssertionError("saved a checkpoint built on an undone one")
        except SystemExit as e:
            assert "undone in the app" in str(e) and len(b.x["list"]) == 4
        x = repair.Round(c).book
        active = json.load(open(os.path.join(c["out"], "checkpoints", "active.json")))["active"]
        assert x.x["now"] == x.x["anchor"] == active["n"] == 1 and [r["state"] for r in x.x["list"]] == ["given", "better", "undone", "undone"], x.x
        assert repair.Round(c).n == 1   # followed once: a second start changes nothing
        press(b.x["list"][0])
        try:
            repair.Round(c)
            raise AssertionError("built on an undone start")
        except SystemExit as e:
            assert "started from" in str(e)


def main():
    undone()
    r, b, o = go(fault=[(2, 5)])
    assert r["what"] == "better" and b["now"] == 1 and b["list"][1]["turned"] == ["layer 2 expert 5"] and b["list"][1]["fix"] == "turned to 0.25", (r, b, o)
    r, b, o = go(fault=[(0, 1), (3, 6)])
    assert r["what"] == "better" and sorted(b["list"][1]["turned"]) == ["layer 0 expert 1", "layer 3 expert 6"], (r, b, o)
    r, b, o = go()
    assert r["what"] == "nothing" and b["now"] == 0 and len(b["list"]) == 1, (r, b, o)
    r, b, o = go(fault=[(2, 5)], plain=True)
    assert r["what"] == "base" and len(b["list"]) == 1, (r, b, o)
    # replies saved earlier: just before the loop any model goes on looping, so the restarts must begin earlier
    with tempfile.TemporaryDirectory() as d:
        f = os.path.join(d, "stuck.jsonl")
        for start, what in ((dict(start=100), "found"), ({}, "found"), (None, "base")):
            with open(f, "w", encoding="utf-8") as h:
                h.writelines(json.dumps(dict(id=f"s{i}", ids=[1] * 99 + [7] + [2] * 1200, loop=1100, **(start or {}))) + "\n" for i in range(8))
            r, b, o = go(dict(stuck=f, only_find=True, think=7 if start is not None else 8), fault=[(2, 5)], late=600)
            assert r["what"] == what and ("from 25% of the way: 8 of 16 get stuck, 0 with the LoRA off" in o) == (what == "found"), (what, r, o)
    r, b, o = go(fault=[(2, 5)], harm=(2, 5))
    assert r["what"] == "unfixed" and r["lessons"] and len(b["list"]) == 1, (r, b, o)
    r, b, o = go(fault=[(l, e) for l in range(L) for e in range(E)], need=8)
    assert r["what"] == "spread" and len(b["list"]) == 1, (r, b, o)

    r, b, o = go(dict(only_find=True, suspects=[[1, 1], [2, 5]], suspects_up=[1.5]), fault=[(2, 5)])
    assert r == dict(what="found", bad=["layer 2 expert 5"]) and "END: found" in o and "turned up to 1.5: " in o and len(b["list"]) == 1, (r, b, o)
    r, b, o = go(dict(rules=dict(final_uses=0)), fault=[(2, 5)], worn=True)
    assert r == "worn", (r, b, o)
    again()
    row = lambda i, ok, loop=False, stop="eos": dict(id=f"q{i}", kind="maths", ok=ok, loop=loop, stop=stop, text="x")
    mk = lambda f: {i: f(i) for i in range(60)}
    say = lambda P, F, X: judge.verdict(P, F, X, repair.RULES)[0]
    bad, good = mk(lambda i: row(i, i >= 20, i < 20)), mk(lambda i: row(i, True))
    assert say(bad, good, bad) == "better" and say(bad, good, good) == "better" and say(bad, bad, bad) == "uncertain" and say(good, bad, good) == "worse"   # a better file is a better file, even when the other experts would have done
    few = mk(lambda i: row(i, i >= 4, i < 4))   # four stuck replies gone could be luck
    assert say(few, good, few) == "promising"
    kinds = lambda rows: {i: dict(r, kind=f"k{i // 10}") for i, r in rows.items()}
    was = kinds(bad)
    hurt = kinds(mk(lambda i: row(i, i < 50)))   # nothing stuck any more, but one kind is lost
    v = judge.verdict(was, hurt, was, repair.RULES)
    assert v[0] == "held" and v[4]["behind"] == ["k5"], v

    # a won change that is held back: which fix it needs
    p = needs.predict
    assert p("skill")["fix"] == "skill edit" and p("weights")["fix"] == "weight programming" and p("weights", 3, dict(stuck=3))["how"] == "guess"
    assert p("skill", 10, dict(stuck=6))["fix"] == "weight programming" and p("skill", 10, dict(stuck=6))["how"] == "signs"
    t = {"skill edit": .8, "weight programming": .8, "fact": .1}
    assert p("weights", 10, {}, t, .2) == dict(fix="skill edit", how="shown", problem=None, why="it brought back 80% of 10 broken answers, against 20% by asking again")   # equal: the cheaper one
    assert p("weights", 10, {}, t, .6)["fix"] == "training"   # asking again does nearly as well, so no trial showed anything
    assert p("weights", 10, {}, t, .2, ["skill edit"])["fix"] == "weight programming" and p("weights", 10, dict(stuck=9), tried=["weight programming"])["fix"] == "training" and p("weights", tried=["training", "weight programming"])["fix"] is None
    assert p("skill", tried=["skill edit"])["fix"] is None   # nothing shows that training mends a bad text
    assert p("weights", 10, {"clean but wrong": 9})["problem"] == "forgetting after a change to the weights" and p("weights", 10, {"clean but wrong": 9}, {"fact": .9}, .1)["problem"] == "missing fact"
    assert p("weights", 10, {"broken form": 4})["fix"] == "tool grammar"
    r = lambda **k: dict(dict(loop=False, text="x", stop="eos"), **k)
    assert needs.signs([r(loop=True), r(text=" "), r(stop="limit"), r(), r(signs=["broken form"])]) == {"stuck": 2, "out of room": 1, "clean but wrong": 1, "broken form": 1}
    assert {x["sign"] for x in needs.TABLE["problems"] if "sign" in x} == set(needs.TABLE["signs"])
    assert {f for x in needs.TABLE["problems"] for f in x["fixes"]} <= set(needs.FIXES) and all(("sign" in x) != ("changed" in x) and x["source"] for x in needs.TABLE["problems"])
    assert needs.score([dict(said=["fact", "training"], worked="training"), dict(said=["fact"], worked="fact")]) == (1, 2)
    with tempfile.TemporaryDirectory() as d:
        c = world(d)
        b = repair.Book(c["out"], c["lora"], "m")
        for want in ("fixed", "uncertain"):
            for f in ("fix.gguf", "random.gguf"):
                addon.scale(c["lora"], os.path.join(d, f), {})
            n = b.add(os.path.join(d, "fix.gguf"), os.path.join(d, "random.gguf"), dict(fix="turned to 0.5", turned=["layer 1 expert 2"], why=["x"], needs=dict(broken=9, signs=dict(stuck=1), fix="weight programming", said=["weight programming"], tried=[], worked=None)), "held")["n"]
            assert b.x["now"] == 0
            r = b.fixed(n, "weight programming", False)
            assert r["state"] == "held" and r["needs"]["fix"] == "training" and r["needs"]["said"] == ["weight programming", "training"], r
            assert b.fixed(n, "training", want == "fixed")["state"] == want and repair.Book(c["out"], c["lora"], "m").x["list"][n]["state"] == want

    # the numbers printed by compare.py of the report, on its own example
    old = {i: float(i < 60) for i in range(100)}
    new = {**old, **{i: 1.0 for i in range(60, 72)}, **{i: 0.0 for i in range(4)}}
    c = answers.compare(old, new)
    assert (c["fixed"], c["broke"], c["verdict"]) == (12, 4, "can't tell") and abs(c["change"] - .08) < 1e-9 and .07 < c["luck"] < .09, c
    up = {**old, **{i: 1.0 for i in range(60, 75)}}
    assert answers.ahead(answers.compare(old, up)) and not answers.ahead(c)
    assert not answers.ahead(answers.compare(old, up, {i: i // 5 * (60 <= i < 75) or None for i in range(100)})), "15 fixes in 3 groups of near copies are only 3 pieces of evidence"
    # no part worse and one part ahead
    kind = {i: "abcdefghij"[i % 10] for i in range(200)}
    o = {i: float(i % 3 > 0) for i in range(200)}
    n = {i: 1.0 if i % 10 == 2 else x for i, x in o.items()}
    v = answers.judge(o, n, None, kind, "c")
    assert v[0] == "better" and v[3]["ahead"] == ["c"], v
    assert answers.judge(o, {**n, 10: 0.0, 11: 0.0, 13: 0.0, 14: 0.0, 16: 0.0}, None, kind, "d")[0] == "promising"   # a kind it wasn't made for
    assert answers.judge(o, {i: x if i % 10 != 5 else 0.0 for i, x in n.items()}, None, kind, "c")[0] == "held"
    assert answers.judge(o, o, None, kind)[0] == "uncertain"
    assert answers.judge(o, {i: 0.0 for i in o}, None, kind)[0] == "worse"
    assert answers.judge(o, {i: 1.0 if i in (12, 42, 72, 102) else x for i, x in o.items()}, None, kind)[0] == "promising"
    # in steps: a dud stops early, a gain goes on to the harm check, harm stops it
    def ask(gain, harm=0):
        def f(ids, first, rounds):
            out = [], []
            for q in ids:
                for x in range(first, first + rounds):
                    luck = (q * 7919 + x * 104729) % 100
                    up = gain if kind[q] == "c" else -harm if kind[q] == "f" else 0
                    out[0].append(dict(id=f"{q}#{x}", ok=luck < 50))
                    out[1].append(dict(id=f"{q}#{x}", ok=luck < 50 + up))
            return out
        return f
    ks = {str(i): k for i, k in kind.items()}
    kind.update(ks)
    go2 = lambda *a: answers.steps(lambda ids, *b: ask(*a)([int(q) for q in ids], *b), ks, "c")
    assert go2(0)[0] == "uncertain" and go2(0)[2] == 40, go2(0)
    assert go2(40)[0] == "better" and go2(40)[2] >= 40 + 540, go2(40)
    assert go2(40, 45)[0] == "held" and "f got worse" in go2(40, 45)[1][0], go2(40, 45)
    assert go2(-40)[0] == "worse" and go2(-40)[2] == 40, go2(-40)
    # against the very first version: small drops that add up hold a change back, and only when they are clear and large
    slow = lambda drop: answers.steps(lambda ids, *b: ask(40)([int(q) for q in ids], *b), ks, "c", first=lambda ids, a, n: [dict(id=x["id"], ok=x["ok"] or kind[x["id"].split("#")[0]] == "g" and (int(x["id"].split("#")[0]) * 7919 + int(x["id"].split("#")[1]) * 104729) % 100 < 50 + drop) for x in ask(0)([int(q) for q in ids], a, n)[0]])
    assert slow(0)[0] == "better" and slow(5)[0] == "better", slow(5)
    assert slow(40)[0] == "held" and "g is now far below the first version" in slow(40)[1][0], slow(40)
    first = kinds(mk(lambda i: row(i, True)))
    low = kinds(mk(lambda i: row(i, i >= 10, i in range(10, 20))))
    v = judge.verdict(low, kinds(mk(lambda i: row(i, i >= 10))), low, repair.RULES, None, first)
    assert v[0] == "held" and list(v[4]["fallen"]) == ["k0"], v
    # the trend: a fall in one kind at the third of six checkpoints
    dice = random.Random(3)
    h = [{i: sum(dice.random() < (0.4 if kind[str(i)] == "g" and j >= 3 else 0.8) for _ in range(3)) / 3 for i in range(200)} for j in range(6)]
    t = answers.trend(h, {i: kind[str(i)] for i in range(200)})
    assert list(t) == ["g"] and t["g"][0] == 3, t

    assert answers.compare({**old, 1: None}, up)["left_out"] == [1]
    assert answers.shares([dict(id="a#0", ok=True), dict(id="a#1", ok=False), dict(id="b#0", ok=None)]) == {"a": 0.5, "b": None}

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
        n = "blk.0.ffn_down_exps.weight"   # five fixes in a row, each to one expert: the file doesn't grow and the others stay exact
        now = {n: (g.normal(size=(4, 6, 20)).astype(np.float32), g.normal(size=(4, 20, 6)).astype(np.float32))}
        addon.write(f[0], now, ARCH)
        size = os.path.getsize(f[0])
        for _ in range(5):
            fa, fb = g.normal(size=(4, 2, 20)).astype(np.float32), np.zeros((4, 20, 2), np.float32)
            fb[1] = g.normal(size=(20, 2)) * 0.05
            addon.write(f[1], {n: (fa, fb)}, ARCH)
            want = addon.read(f[0])[0][n]
            want = want[1] @ want[0] + fb @ fa
            lost = addon.join(f[0], f[1], f[2])
            a, b = addon.read(f[2])[0][n]
            d = np.linalg.norm(b @ a - want, axis=(1, 2)) / np.linalg.norm(want, axis=(1, 2))
            assert a.shape == (4, 6, 20) and d[[0, 2, 3]].max() < 1e-6 and abs(d[1] - lost) < 1e-3 and 0 < lost < 0.1, (d, lost)
            assert os.path.getsize(f[2]) == size
            f[0], f[2] = f[2], f[0]
    print("All checks passed.")


if __name__ == "__main__":
    main()

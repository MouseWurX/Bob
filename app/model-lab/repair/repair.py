"""The repair loop: find the experts that make a model get stuck, fix their weights in its LoRA, and keep the fix only if it is better.

  python repair.py run CONFIG.json     one round, carries on where a stopped one ended
  python repair.py show CONFIG.json    the checkpoints, their parents and scores

It only repairs. The model file and the parent LoRA are never changed: each fix is a new checkpoint beside its parent."""
import hashlib
import json
import os
import random
import signal
import subprocess
import sys
import time

import addon
import judge
from engine import Engine

RULES = dict(loops_left=0.5, p=0.05, may_lose=3, min_stuck=6, want_stuck=20, tests=60)


def rows(path):
    with open(path, encoding="utf-8") as f:
        return [json.loads(x) for x in f if x.strip()]


def save(path, x):
    with open(path + ".new", "w", encoding="utf-8") as f:
        json.dump(x, f, indent=1)
    os.replace(path + ".new", path)


def sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while b := f.read(1 << 22):
            h.update(b)
    return h.hexdigest()


def name(u):
    return f"layer {u[1]} expert {u[2]}" if u[0] == "expert" else u[1]


class Book:
    """The checkpoints: a folder each, an index, and which one is the parent now. Nothing is ever overwritten or deleted."""

    def __init__(self, out, parent, model):
        self.dir = os.path.join(out, "checkpoints")
        self.f = os.path.join(self.dir, "index.json")
        os.makedirs(self.dir, exist_ok=True)
        if not os.path.exists(self.f):
            save(self.f, dict(model=model, now=0, list=[dict(n=0, lora=os.path.abspath(parent) if parent else None, sha256=sha(parent) if parent else None, parent=None, state="given")]))
        self.x = json.load(open(self.f, encoding="utf-8"))

    def now(self):
        return self.x["list"][self.x["now"]]

    def add(self, lora, record, won):
        n = len(self.x["list"])
        d = os.path.join(self.dir, f"{n:03d}")
        os.makedirs(d, exist_ok=True)
        to = os.path.join(d, "lora.gguf")
        if os.path.abspath(lora) != to:
            os.replace(lora, to)
        r = dict(n=n, lora=to, sha256=sha(to), parent=self.x["now"], parent_sha256=self.now()["sha256"], made=time.strftime("%Y-%m-%d %H:%M"), state="won" if won else "lost", **record)
        save(os.path.join(d, "record.json"), r)
        self.x["list"].append({k: r[k] for k in ("n", "lora", "sha256", "parent", "made", "state", "fix", "turned", "why")})
        if won:
            self.x["now"] = n
        save(self.f, self.x)
        return r


class Round:
    def __init__(self, cfg):
        self.c = cfg
        self.rules = {**RULES, **cfg.get("rules", {})}
        self.out = cfg["out"]
        os.makedirs(self.out, exist_ok=True)
        self.book = Book(self.out, cfg.get("lora"), cfg["model"])
        self.n = self.book.now()["n"]
        h = hashlib.sha256(json.dumps({k: v for k, v in cfg.items() if k not in ("out", "engine", "port", "only_find", "suspects")}, sort_keys=True).encode())
        for k in ("find", "stuck", "practice", "final"):
            if cfg.get(k):
                h.update(sha(cfg[k]).encode())
        self.d = os.path.join(self.out, f"round-from-{self.n:03d}-{h.hexdigest()[:8]}")   # other questions or settings: another round
        os.makedirs(self.d, exist_ok=True)
        self.sf = os.path.join(self.d, "state.json")
        self.s = json.load(open(self.sf, encoding="utf-8")) if os.path.exists(self.sf) else {}
        self.parent = self.book.now()["lora"]
        self.tests = 0

    def keep(self, key, make):
        """A step's result: worked out once, then read back."""
        if key not in self.s:
            self.s[key] = make()
            save(self.sf, self.s)
        return self.s[key]

    def path(self, f):
        return os.path.join(self.d, f)

    def end(self, what, says, **more):
        self.s["end"] = dict(what=what, says=says, **more)
        save(self.sf, self.s)
        print(f"\nEND: {says}", flush=True)
        return self.s["end"]

    # ---- step 1: run jobs, collect the stuck replies
    def collect(self, e):
        if self.c.get("stuck"):   # stuck replies saved earlier: {"id", "ids": all its tokens, "loop": where the loop begins}
            x = rows(self.c["stuck"])
            s = [dict(id=y["id"], kind=y.get("kind", "stuck"), prompt=y["ids"][:max(1, y["loop"] - 24)], begin=max(1, y["loop"] - 1000), at=y["loop"], all=y["ids"][:y["loop"] + 200]) for y in x]
            return dict(asked=len(s), stuck=s[:self.rules["want_stuck"]], found=len(s))
        q = rows(self.c["find"])
        got = {}
        for seed in range(self.c.get("find_seeds", 4)):
            r = [dict(x, id=f"{x['id']}#{seed}", seed=seed, max=x.get("max", 700)) for x in q]
            a = e.write(r, self.parent, self.path("find.jsonl"), f"asking {len(q)} questions, seed {seed}")
            got.update({x["id"]: (x, a[x["id"]]) for x in r})
            if sum(y["loop"] for _, y in got.values()) >= self.rules["want_stuck"]:
                break
        stuck = []
        for i, (x, y) in got.items():
            if not y["loop"]:
                continue
            p = e.tokens(x["prompt"])
            t = e.tokens(y["text"])
            at = judge.loop_start(t)
            back = max(0, at - 24)
            stuck.append(dict(id=i, kind=x["kind"], prompt=p + t[:back], begin=len(p), at=len(p) + at, all=(p + t)[:len(p) + at + 200], max=x["max"], seed=x["seed"]))
        return dict(asked=len(got), stuck=stuck[:self.rules["want_stuck"]], found=len(stuck))

    # ---- restarts: write on from just before the loop, count how many get stuck again
    def again(self, e, stuck, lora, key, enough=None):
        """With `enough`, it stops as soon as more than that many are stuck: the count is then only 'too many'."""
        def go():
            r = [dict(id=f"{key}|{x['id']}|{k}", prompt=x["prompt"], seed=100 + k, max=self.c.get("restart_tokens", 400), kind=x["kind"]) for x in stuck for k in range(self.c.get("restarts", 2))]
            step = len(r) if enough is None else max(e.at_once, 1)
            n = 0
            for i in range(0, len(r), step):
                n += sum(x["loop"] for x in e.write(r[i:i + step], lora, self.path("restarts.jsonl")).values())
                if enough is not None and n > enough:
                    break
            return n
        n = self.keep("again:" + key, go)
        self.tests += 1
        return n

    def off(self, e, stuck, us, factor=0.0, enough=None):
        """How many restarts still loop with these pieces turned to `factor`."""
        key = hashlib.sha256(json.dumps([factor, sorted(map(str, us))]).encode()).hexdigest()[:16]
        if "again:" + key in self.s:
            return self.s["again:" + key]
        f = self.path(f"try-{key}.gguf")
        addon.scale(self.parent, f, {u: factor for u in us})
        n = self.again(e, stuck, f, key, enough)
        e.drop(f)
        os.remove(f)
        return n

    # ---- step 3: the smallest set of pieces whose absence stops the loops
    def search(self, e, stuck, us, enough):
        have = list(us)
        parts = 2
        while len(have) > 1:
            if self.tests >= self.rules["tests"]:
                break
            size = -(-len(have) // parts)
            chunks = [have[i:i + size] for i in range(0, len(have), size)]
            for ch in chunks:
                n = self.off(e, stuck, ch, enough=enough)
                if n <= enough:
                    print(f"   {len(ch)} of {len(have)} pieces are enough ({n} still loop)", flush=True)
                    have, parts = ch, 2
                    break
            else:
                if parts > 2:
                    for ch in chunks:
                        rest = [u for u in have if u not in ch]
                        n = self.off(e, stuck, rest, enough=enough)
                        if n <= enough:
                            print(f"   {len(ch)} pieces play no part, {len(rest)} left ({n} still loop)", flush=True)
                            have, parts = rest, max(parts - 1, 2)
                            break
                    else:
                        if size == 1:
                            break
                        parts = min(parts * 2, len(have))
                else:
                    if size == 1:
                        break
                    parts = min(4, len(have))
        return have

    def score(self, e, lora, which, tag):
        q = rows(self.c[which])
        r = [dict(x, id=f"{x['id']}#{s}", seed=9000 + s, max=x.get("max", 700)) for s in range(self.c.get("seeds", 1)) for x in q]
        return e.write(r, lora, self.path(f"{which}-{tag}.jsonl"), f"{which} jobs, {tag}")

    def run(self):
        if "end" in self.s:
            print("This round is done:", self.s["end"]["says"], "Change the questions or the settings for a new one.")
            return self.s["end"]
        print(f"Parent: checkpoint {self.n} ({self.parent or 'no LoRA'})", flush=True)
        found = rows(self.c.get("stuck") or self.c["find"])
        used = {x["id"] for x in found} | {x.get("prompt", x["id"]) for x in found}
        if any(x["id"] in used or x["prompt"] in used for w in ("practice", "final") if self.c.get(w) or not self.c.get("only_find") for x in rows(self.c[w])):
            raise SystemExit("a practice or final job is also a find job: the test would not be fresh")
        with Engine(self.c, self.path("engine.log")) as e:
            return self.go(e)

    def go(self, e):
        R = self.rules
        print("1. Run jobs and collect stuck replies", flush=True)
        c = self.keep("collect", lambda: self.collect(e))
        stuck = c["stuck"]
        print(f"   {c['found']} of {c['asked']} replies got stuck", flush=True)
        if len(stuck) < R["min_stuck"]:
            return self.end("nothing", f"Only {len(stuck)} stuck replies in {c['asked']}. At least {R['min_stuck']} are needed to judge a fix, so nothing was changed.")
        base = self.again(e, stuck, self.parent, "parent")
        total = len(stuck) * self.c.get("restarts", 2)
        print(f"2. Started again just before the loop, {base} of {total} get stuck again", flush=True)
        if base < R["min_stuck"]:
            return self.end("nothing", f"Started again, only {base} of {total} got stuck, too few to search with. Nothing was changed.")
        plain = self.again(e, stuck, None, "plain") if self.parent else base
        if self.parent:
            print(f"   With the whole LoRA off: {plain}", flush=True)
        if plain > base * R["loops_left"]:
            return self.base_fault(e, stuck, int(base * 0.25))
        enough = max(plain, int(plain + 0.25 * (base - plain)))

        print("3. Find the pieces at fault", flush=True)

        def fired():
            P = {}
            N = 0
            for x in stuck:
                p, N = e.picks(x["all"][:x["at"] + 40], self.parent)
                q, _ = e.picks(x["all"][:x["begin"]], self.parent)
                for k, v in p.items():
                    P[k] = P.get(k, 0) + v - q.get(k, 0)
            return dict(n_expert=N, picks=[[l, x, v] for (l, x), v in P.items() if v > 0])
        fire = self.keep("fired", fired)
        pick = {(l, x): v for l, x, v in fire["picks"]}
        us = addon.units(self.parent)
        cand = [u for u in us if u[0] != "expert" or (u[1], u[2]) in pick]
        print(f"   {len(us)} pieces, {len(cand)} of them at work in these replies", flush=True)
        ex = sorted((u for u in cand if u[0] == "expert"), key=lambda u: (u[1], u[2]))
        parts = [u for u in cand if u[0] != "expert"]

        def find():
            sus = [("expert", l, x) for l, x in self.c.get("suspects", [])]
            for s in [[u] for u in sus] + ([sus] if len(sus) > 1 else []):   # named beforehand: tried first, alone and together
                n = self.off(e, stuck, s)
                print(f"   suspects off, {', '.join(name(u) for u in s)}: {n} of {total} get stuck", flush=True)
                if n <= enough:
                    return [list(u) for u in self.search(e, stuck, s, enough)]
            if ex and self.off(e, stuck, ex, enough=enough) <= enough:
                return [list(u) for u in self.search(e, stuck, ex, enough)]
            if parts and self.off(e, stuck, parts, enough=enough) <= enough:
                return [list(u) for u in self.search(e, stuck, parts, enough)]
            return [list(u) for u in self.search(e, stuck, ex + parts, enough)]
        bad = [tuple(u) for u in self.keep("bad", find)]
        now = self.off(e, stuck, bad)
        print(f"   At fault: {', '.join(name(u) for u in bad[:12])}{' ...' if len(bad) > 12 else ''} (off: {now} of {total} get stuck, was {base})", flush=True)

        def others(k, seed):
            """As many innocent pieces, about as busy as the ones at fault."""
            g = random.Random(seed)
            free = [u for u in cand if u not in bad and (u[0] == "expert") == (bad[0][0] == "expert")]
            if len(free) < len(bad):
                return []
            if bad[0][0] != "expert":
                return g.sample(free, len(bad))
            res = []
            for b in bad:
                near = sorted((u for u in free if u not in res), key=lambda u: (u[1] != b[1], abs(pick[u[1], u[2]] - pick[b[1], b[2]])))[:6]
                res.append(g.choice(near))
            return res
        same = [tuple(u) for u in self.keep("others", lambda: [list(u) for u in others(0, 1)])]
        if not same or len(bad) * 2 > len(cand):
            return self.end("spread", f"The fault is spread over {len(bad)} of {len(cand)} pieces, so there are no single experts to fix. It needs training, not a repair.", bad=[name(u) for u in bad])
        ctl = self.off(e, stuck, same)
        print(f"   Switching off {len(same)} equally busy others instead: {ctl} get stuck", flush=True)
        if ctl <= enough:
            return self.end("unproven", "Switching off other, equally busy experts stops the loops just as well. So these experts are not proven to be the cause, and nothing was changed.", bad=[name(u) for u in bad])

        print("4. Fix, the gentlest first", flush=True)
        if self.c.get("only_find"):
            for f in self.c.get("factors", [0.5, 0.25, 0.0]):
                print(f"   turned to {f:g}: {self.off(e, stuck, bad, f)} of {total} get stuck", flush=True)
            print("\nEND: found. Take only_find out to go on with the practice and final tests.")
            return dict(what="found", bad=[name(u) for u in bad])
        old = self.score(e, self.parent, "practice", "parent")
        tried = []
        pickd = None
        for f in self.c.get("factors", [0.5, 0.25, 0.0]):
            n = self.off(e, stuck, bad, f)
            if n > enough:
                print(f"   turned to {f:g}: {n} still get stuck, not enough", flush=True)
                tried.append(dict(fix="turn", factor=f, stuck=n))
                continue
            lo = self.path(f"turn-{f:g}.gguf")
            addon.scale(self.parent, lo, {u: f for u in bad})
            c = judge.compare(old, self.score(e, lo, "practice", f"turn-{f:g}"))
            bad_kinds = [k for k, v in c.items() if v["lost"] - v["won"] > R["may_lose"]]
            more = sum(v["new"]["loops"] for v in c.values()) > sum(v["old"]["loops"] for v in c.values())
            tried.append(dict(fix="turn", factor=f, stuck=n, practice=c))
            if bad_kinds or more:
                print(f"   turned to {f:g}: stops the loops, but practice got worse ({', '.join(bad_kinds) or 'loops'})", flush=True)
                continue
            print(f"   turned to {f:g}: {n} still get stuck, practice jobs hold", flush=True)
            pickd = (f, lo)
            break
        if not pickd:
            for kind in ("train", "less"):
                pickd = self.outside(e, stuck, bad, same, enough, old, kind, tried)
                if pickd:
                    break
        if not pickd:
            return self.unfixed(stuck, bad, tried)
        return self.final(e, bad, same, pickd, tried)

    def base_fault(self, e, stuck, enough):
        """The fault is in the model file. Turning LoRA pieces can't reach it; a new trained piece on its experts can."""
        if not self.c.get("train"):
            return self.end("base", "The fault is in the model file, not in a LoRA, so there is nothing to turn down. It needs a trained fix, and no training is set up here.")
        print("3. The fault is in the model file, so train the experts that matter most for good replies", flush=True)
        old = self.score(e, self.parent, "practice", "parent")
        tried = []
        got = self.outside(e, stuck, [], [], enough, old, "train", tried)
        f = self.path("train-experts.json")
        x = json.load(open(f, encoding="utf-8")) if os.path.exists(f) else dict(experts=[], others=[])
        bad, same = ([("expert", l, n) for l, n in x[k]] for k in ("experts", "others"))
        if bad:
            print(f"   Trained: {', '.join(name(u) for u in bad)}", flush=True)
            got = got or self.outside(e, stuck, bad, same, enough, old, "less", tried)
        if not got:
            return self.unfixed(stuck, bad, tried)
        return self.final(e, bad, same, got, tried)

    def unfixed(self, stuck, bad, tried):
        return self.end("unfixed", "No weight fix and no way of choosing these experts less stopped the loops without harm. Nothing was changed, and the stuck questions go to the lesson queue.",
                        bad=[name(u) for u in bad], tried=tried, lessons=sorted({x["id"].split("#")[0] for x in stuck}))

    def outside(self, e, stuck, bad, same, enough, old, kind, tried):
        """Fixes B (train these experts) and C (choose them less) are separate programs: they need a card, or a dump of the model's insides."""
        cmd = self.c.get(kind)
        if not cmd or (bad and bad[0][0] != "expert"):
            return None
        job = self.path(f"{kind}.json")
        save(job, dict(model=self.c["model"], parent=self.parent, experts=[[u[1], u[2]] for u in bad], others=[[u[1], u[2]] for u in same], practice=self.c["practice"], good=self.path("practice-parent.jsonl"), out=self.path(kind)))
        e.stop()   # one model at a time
        try:
            subprocess.run([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), kind + ".py"), job, *cmd], check=True)
        finally:
            e.start()
        for f in sorted(x for x in os.listdir(self.d) if x.startswith(kind + "-") and x.endswith(".gguf")):
            lo = self.path(f)
            n = self.again(e, stuck, lo, f)
            t = dict(fix=kind, file=f, stuck=n)
            tried.append(t)
            if n > enough:
                print(f"   {f}: {n} still get stuck, not enough", flush=True)
                continue
            c = t["practice"] = judge.compare(old, self.score(e, lo, "practice", f[:-5]))
            if any(v["lost"] - v["won"] > self.rules["may_lose"] for v in c.values()):
                print(f"   {f}: stops the loops, but practice got worse", flush=True)
                continue
            print(f"   {f}: {n} still get stuck, practice jobs hold", flush=True)
            return (kind, lo)
        return None

    def final(self, e, bad, same, pickd, tried):
        print("5. The final test, on jobs not used before", flush=True)
        how, lo = pickd
        if isinstance(how, float):
            rnd = self.path("random.gguf")
            addon.scale(self.parent, rnd, {u: how for u in same})
        else:   # the program that made the fix also made the same change to other experts
            rnd = self.path("random-" + os.path.basename(lo))
        P = self.score(e, self.parent, "final", "parent")
        F = self.score(e, lo, "final", "fix")
        X = self.score(e, rnd, "final", "random")
        a, b = judge.compare(P, F), judge.compare(X, F)
        won, why = judge.verdict(a, b, self.rules)
        for k, v in a.items():
            print(f"   {k:10} {v['n']} jobs | right {v['old']['right']} -> {v['new']['right']} | stuck {v['old']['loops']} -> {v['new']['loops']} (random {b[k]['old']['loops']}) | to the limit {v['old']['limit']} -> {v['new']['limit']}", flush=True)
        e.drop(lo)
        r = self.book.add(lo, dict(fix="turned to %g" % how if isinstance(how, float) else {"train": "trained", "less": "chosen less"}[how], turned=[name(u) for u in bad], why=why, model=self.c["model"],
                                   stuck_questions=sorted({x["id"].split("#")[0] for x in self.s["collect"]["stuck"]}), final=a, against_random=b, tried=tried), won)
        if won:
            return self.end("won", f"Checkpoint {r['n']} beat its parent, checkpoint {self.n}, and is the parent for the next round. The old one is still there.", checkpoint=r["n"])
        return self.end("lost", f"Checkpoint {r['n']} was saved but did not win: {'; '.join(why)}. Checkpoint {self.n} stays the parent.", checkpoint=r["n"])


def show(cfg):
    b = Book(cfg["out"], cfg.get("lora"), cfg["model"]).x
    for r in b["list"]:
        print(f"{'->' if r['n'] == b['now'] else '  '} {r['n']:3} {r['state']:6} parent {r['parent'] if r['parent'] is not None else '-'}  {r.get('fix', '')} {', '.join(r.get('turned', [])[:4])} {'; '.join(r.get('why', []))}")


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] not in ("run", "show"):
        raise SystemExit(__doc__)
    signal.signal(signal.SIGTERM, lambda *_: sys.exit("stopped"))   # so the engine is stopped too
    cfg = json.load(open(sys.argv[2], encoding="utf-8"))
    show(cfg) if sys.argv[1] == "show" else Round(cfg).run()

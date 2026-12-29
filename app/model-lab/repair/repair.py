"""The repair loop: find the experts that make a model get stuck, fix their weights in its LoRA, and keep the fix only if it is better.

  python repair.py run CONFIG.json     one round, carries on where a stopped one ended
  python repair.py show CONFIG.json    the checkpoints, their parents and scores
  python repair.py back CONFIG.json    make the parent of the active checkpoint active again
  python repair.py again CONFIG.json N ask promising checkpoint N more questions (new final ones)
  python repair.py tried CONFIG.json N FIX passed|failed
                                       a fix was tried on held checkpoint N (a name from fixes.json, such as "weight programming")
  python repair.py look CONFIG.json    look back now: the active checkpoint against the last one proven good

It only repairs. The model file and the parent LoRA are never changed: each fix is a new checkpoint beside its parent."""
import hashlib
import json
import os
import random
import re
import signal
import subprocess
import sys
import time

import addon
import answers
import judge
import needs
from engine import Engine

FACTORS = [0.75, 0.5, 0.25, 0.0, 1.5, 2.0]   # the gentlest first; up only when down has failed
BACK = [0.75, 0.5, 0.25]   # how far from the start of the answer to the loop a restart may begin, when just before the loop is too late
RULES = dict(loops_left=0.5, p=0.05, lean_p=0.2, may_lose=3, min_stuck=6, want_stuck=20, tests=60, final_uses=5, retests=2, look_back=3)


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
    """The checkpoints: a folder each, an index, and which one is the parent now. A better one becomes the active one, held, promising and uncertain ones are saved, a clearly worse one leaves only its record."""

    def __init__(self, out, parent, model):
        self.dir = os.path.join(os.path.abspath(out), "checkpoints")   # the app reads these paths from another folder
        self.f = os.path.join(self.dir, "index.json")
        self.app = os.path.join(out, "lora.json")   # the app's own file: the owner's undo button puts a checkpoint's sha256 in its "undone" list
        os.makedirs(self.dir, exist_ok=True)
        if not os.path.exists(self.f):
            save(self.f, dict(model=model, now=0, list=[dict(n=0, lora=os.path.abspath(parent) if parent else None, sha256=sha(parent) if parent else None, parent=None, state="given")]))
        self.x = json.load(open(self.f, encoding="utf-8"))

    def was_worse(self, fix, turned):
        return any(r["state"] in ("worse", "undone") and r["parent"] == self.x["now"] and r["fix"] == fix and sorted(r["turned"]) == sorted(turned) for r in self.x["list"])

    def used(self, final):
        """How many final tests these questions have been through."""
        return self.x.get("final_uses", {}).get(final, 0)

    def use(self, final):
        self.x.setdefault("final_uses", {})[final] = self.used(final) + 1
        save(self.f, self.x)

    def now(self):
        return self.x["list"][self.x["now"]]

    def add(self, lora, rnd, record, state):
        self.stop_if_undone()
        n = len(self.x["list"])
        d = os.path.join(self.dir, f"{n:03d}")
        os.makedirs(d, exist_ok=True)
        to = None
        code = sha(lora)
        if state == "worse":
            os.remove(lora)
        else:
            to = os.path.join(d, "lora.gguf")
            os.replace(lora, to)
        if state in ("promising", "uncertain"):   # a later test needs the same change to other experts again
            os.replace(rnd, os.path.join(d, "random.gguf"))
        r = dict(n=n, lora=to, sha256=code, parent=self.x["now"], parent_sha256=self.now()["sha256"], made=time.strftime("%Y-%m-%d %H:%M"), state=state, **record)
        save(os.path.join(d, "record.json"), r)
        self.x["list"].append({k: r[k] for k in ("n", "lora", "sha256", "parent", "made", "state", "fix", "turned", "why", "needs") if k in r})
        if state == "better":
            self.live(n)
        save(self.f, self.x)
        self.point()
        return r

    def fixed(self, n, fix, passed):
        """What came of trying a fix on a held checkpoint. It passed: the checkpoint that came from it took the test of its own. It failed: the label moves on to the next best."""
        r = next((x for x in self.x["list"] if x["n"] == n), None)
        if not r or r["state"] != "held":
            raise SystemExit(f"checkpoint {n} is not held back")
        c = r["needs"]
        if fix not in needs.FIXES or fix in c["tried"]:
            raise SystemExit(f"the fix is one of {', '.join(needs.FIXES)}, and not one that failed already")
        if passed:
            r["state"], c["worked"] = "fixed", fix
        else:
            c["tried"].append(fix)
            p = needs.predict("weights", c["broken"], c["signs"], tried=c["tried"])
            c.update(p)
            if p["fix"]:
                c["said"].append(p["fix"])
            else:
                r["state"] = "uncertain"
        f = os.path.join(self.dir, f"{n:03d}", "record.json")
        save(f, {**json.load(open(f, encoding="utf-8")), "state": r["state"], "needs": c})
        save(self.f, self.x)
        return r

    def live(self, n):
        self.x["now"] = n
        self.x["since_look"] = self.x.get("since_look", 0) + 1

    def anchor(self):
        """The last checkpoint proven good: a look back compares with it, and goes back to it."""
        return self.x["list"][self.x.get("anchor", 0)]

    def undo_to(self, n):
        a = self.now()
        while a["n"] != n:
            a["state"] = "undone"
            a = self.x["list"][a["parent"]]
        self.x["now"] = n

    def pressed(self):
        """The earliest checkpoint under the active one that the owner has undone in the app. What was built on it holds its fix too."""
        try:
            with open(self.app, encoding="utf-8-sig") as f:
                gone = json.load(f).get("undone") or []
        except FileNotFoundError:
            return None
        r, found = self.now(), None
        while r:
            found = r if r["sha256"] and r["sha256"] in gone else found
            r = self.x["list"][r["parent"]] if r["parent"] is not None else None
        return found

    def follow(self):
        """Do what the owner's undo in the app asks: go back to before the undone checkpoint."""
        u = self.pressed()
        if not u:
            return
        if u["parent"] is None:
            raise SystemExit("the LoRA everything started from is undone in the app, and there is none before it. Take the undo back there, or start from another LoRA in a new `out` folder")
        self.undo_to(u["parent"])
        if self.x.get("anchor", 0) >= u["n"]:
            self.x["anchor"] = u["parent"]
        self.x["since_look"] = 0
        save(self.f, self.x)
        self.point()
        print(f"Checkpoint {u['n']} was undone in the app, so checkpoint {u['parent']} is active again.", flush=True)

    def stop_if_undone(self):
        if u := self.pressed():
            raise SystemExit(f"checkpoint {u['n']} was undone in the app while this ran, so nothing built on it is saved. Run it again to start from the one before")

    def point(self):
        """active.json: the one LoRA file the app loads, and the one to go back to."""
        a = self.now()
        p = next((r for r in self.x["list"] if r["n"] == a["parent"]), None)
        save(os.path.join(self.dir, "active.json"), dict(model=self.x["model"], active={k: a[k] for k in ("n", "lora", "sha256")}, before={k: p[k] for k in ("n", "lora", "sha256")} if p else None))

    def back(self):
        a = self.now()
        if a["parent"] is None:
            raise SystemExit("the active checkpoint is the one you started from")
        self.undo_to(a["parent"])
        self.x["since_look"] = max(0, self.x.get("since_look", 0) - 1)
        if self.x.get("anchor", 0) == a["n"]:
            self.x["anchor"] = a["parent"]
        save(self.f, self.x)
        self.point()
        return self.now()


class Round:
    def __init__(self, cfg):
        self.c = cfg
        self.rules = {**RULES, **cfg.get("rules", {})}
        self.out = cfg["out"]
        os.makedirs(self.out, exist_ok=True)
        self.book = Book(self.out, cfg.get("lora"), cfg["model"])
        self.book.follow()
        self.n = self.book.now()["n"]
        h = hashlib.sha256(json.dumps({k: v for k, v in cfg.items() if k not in ("out", "engine", "port", "only_find", "suspects", "kld_text")}, sort_keys=True).encode())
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
        if self.c.get("stuck"):   # stuck replies saved earlier: {"id", "ids": all its tokens, "loop": where the loop begins, "start": where the answer begins}
            x = rows(self.c["stuck"])
            for y in x:
                if "start" not in y:   # else the last <think> before the loop, when the config names its token
                    y["start"] = max((i + 1 for i, t in enumerate(y["ids"][:y["loop"]]) if t == self.c.get("think")), default=None)
            s = [dict(id=y["id"], kind=y.get("kind", "stuck"), prompt=y["ids"][:max(1, y["loop"] - 24)], begin=max(1, y["loop"] - 1000), start=y["start"], at=y["loop"], all=y["ids"][:y["loop"] + 200]) for y in x]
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
            stuck.append(dict(id=i, kind=x["kind"], prompt=p + t[:back], begin=len(p), start=len(p), at=len(p) + at, all=(p + t)[:len(p) + at + 200], max=x["max"], seed=x["seed"]))
        return dict(asked=len(got), stuck=stuck[:self.rules["want_stuck"]], found=len(stuck))

    # ---- where to restart: just before the loop the text itself can carry any model on, so nothing there tells a faulty LoRA from a good one
    def where(self, e, stuck):
        """For each stuck reply the latest point from which the LoRA gets stuck again and the model without it doesn't. Returns {id: tokens kept}."""
        times = self.c.get("restarts", 2)
        best, left = {x["id"]: (0, len(x["prompt"])) for x in stuck}, list(stuck)
        for b in [None, *BACK]:
            cut = {x["id"]: len(x["prompt"]) if b is None else x["start"] + int(b * (x["at"] - x["start"])) for x in left if b is None or x.get("start") is not None}
            left = [x for x in left if x["id"] in cut and (b is None or 0 < cut[x["id"]] < len(x["prompt"]))]
            if not left:
                break
            n = {}
            for w, lora in (("on", self.parent), ("off", None)):   # other seeds than the counts that follow, or the pick would flatter them
                q = [dict(id=f"where-{w}|{x['id']}|{b}|{k}", prompt=x["all"][:cut[x["id"]]], seed=50 + k, max=self.reach(x, cut[x["id"]]), kind=x["kind"]) for x in left for k in range(times)]
                a = e.write(q, lora, self.path("restarts.jsonl"))
                n[w] = {x["id"]: sum(a[f"where-{w}|{x['id']}|{b}|{k}"]["loop"] for k in range(times)) for x in left}
            print(f"   from {'just before the loop' if b is None else f'{100 * b:.0f}% of the way'}: {sum(n['on'].values())} of {len(left) * times} get stuck, {sum(n['off'].values())} with the LoRA off", flush=True)
            for x in left:
                i = x["id"]
                best[i] = max(best[i], (n["on"][i] - n["off"][i], cut[i]))   # as clear a difference: the later point, it costs fewer tokens
            left = [x for x in left if best[x["id"]][0] < times]
        return {i: c for i, (_, c) in best.items()}

    def reach(self, x, cut):
        """Room to get to the place where the loop was, and past it."""
        return max(0, x["at"] - cut) + self.c.get("restart_tokens", 400)

    # ---- restarts: write on from that point, count how many get stuck again
    def again(self, e, stuck, lora, key, enough=None):
        """With `enough`, it stops as soon as more than that many are stuck: the count is then only 'too many'."""
        def go():
            r = [dict(id=f"{key}|{x['id']}|{k}", prompt=x["prompt"], seed=100 + k, max=self.reach(x, len(x["prompt"])), kind=x["kind"]) for x in stuck for k in range(self.c.get("restarts", 2))]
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
        if self.book.x.get("since_look", 0) >= self.rules["look_back"] and self.look() == "worse":
            return Round(self.c).run()
        print(f"Parent: checkpoint {self.n} ({self.parent or 'no LoRA'})", flush=True)
        found = rows(self.c.get("stuck") or self.c["find"])
        used = {x["id"] for x in found} | {x.get("prompt", x["id"]) for x in found}
        if any(x["id"] in used or x["prompt"] in used for w in ("practice", "final") if self.c.get(w) or not self.c.get("only_find") for x in rows(self.c[w])):
            raise SystemExit("a practice or final job is also a find job: the test would not be fresh")
        if self.c.get("final") and not self.c.get("only_find") and "final_counted" not in self.s:
            self.fresh()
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
        if self.parent:
            print("2. Find where to start them again", flush=True)
            cut = self.keep("where", lambda: self.where(e, stuck))
            stuck = [dict(x, prompt=x["all"][:cut[x["id"]]]) for x in stuck]
        base = self.again(e, stuck, self.parent, "parent")
        total = len(stuck) * self.c.get("restarts", 2)
        print(f"   Started again from there with new seeds, {base} of {total} get stuck again", flush=True)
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
            up = self.c.get("suspects_up", [])
            sus = [("expert", l, x) for l, x in self.c.get("suspects", [])]
            for s in [[u] for u in sus] + ([sus] if len(sus) > 1 else []):   # named beforehand: tried first, alone and together
                n = self.off(e, stuck, s)
                print(f"   suspects off, {', '.join(name(u) for u in s)}: {n} of {total} get stuck", flush=True)
                if n <= enough:
                    return [list(u) for u in self.search(e, stuck, s, enough)]
                for f in up:
                    print(f"      turned up to {f:g}: {self.off(e, stuck, s, f)}", flush=True)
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
            for f in self.c.get("factors", FACTORS):
                print(f"   turned to {f:g}: {self.off(e, stuck, bad, f)} of {total} get stuck", flush=True)
            print("\nEND: found. Take only_find out to go on with the practice and final tests.")
            return dict(what="found", bad=[name(u) for u in bad])
        old = self.score(e, self.parent, "practice", "parent")
        tried = []
        pickd = None
        for f in self.c.get("factors", FACTORS):
            if self.book.was_worse(f"turned to {f:g}", [name(u) for u in bad]):
                print(f"   turned to {f:g}: tried before and worse, or undone, so left out", flush=True)
                continue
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

    def fresh(self):
        if self.book.used(sha(self.c["final"])) >= self.rules["final_uses"]:
            raise SystemExit(f"these final questions have been used {self.rules['final_uses']} times and are worn out: write new ones")

    def final_test(self, e, lo, rnd, tag="", before=None):
        """The parent, the fix and the same change to other experts on the final jobs, and what the rules make of it."""
        P = self.score(e, self.parent, "final", "parent")
        F = self.score(e, lo, "final", "fix" + tag)
        X = self.score(e, rnd, "final", "random" + tag)
        S = self.score(e, self.book.x["list"][0]["lora"], "final", "first") if self.n else {}
        code = sha(self.c["final"])[:8]   # so that questions of another set can be added later
        group = {f"{code}:{x['id']}": f"{code}:{x['group']}" for x in rows(self.c["final"]) if x.get("group")}
        P, F, X, S = ({f"{code}:{i}": dict(r, id=f"{code}:{i}") for i, r in v.items()} for v in (P, F, X, S))
        if before:   # judged on all the answers together
            P, F, X, S, group = {**before["P"], **P}, {**before["F"], **F}, {**before["X"], **X}, {**before.get("S", {}), **S}, {**before["group"], **group}
        self.answers = dict(P=P, F=F, X=X, S=S, group=group)
        a, b = judge.compare(P, F), judge.compare(X, F)
        state, why, right, stuck, parts = judge.verdict(P, F, X, self.rules, group, S)
        for k, v in a.items():
            print(f"   {k:10} {v['n']} jobs | right {v['old']['right']} -> {v['new']['right']} | stuck {v['old']['loops']} -> {v['new']['loops']} (random {b[k]['old']['loops']}) | to the limit {v['old']['limit']} -> {v['new']['limit']}", flush=True)
        print(f"   Right answers: {answers.say(right)}\n   Stuck replies: {answers.say(stuck, dict(better='more stuck', worse='fewer stuck'))}", flush=True)
        out = {}
        if state == "held":   # the questions of the kinds it hurt that the older one got right and this one didn't
            hurt = {*parts["behind"], *parts.get("fallen", {})} or {r["kind"] for r in P.values()}
            broke = [F[i] for i in F if F[i]["kind"] in hurt and F[i]["ok"] is False and ((S.get(i) if F[i]["kind"] in parts.get("fallen", {}) else P[i]) or P[i])["ok"]]
            c = dict(broken=len(broke), signs=needs.signs(broke))
            p = needs.predict("weights", **c)
            out["needs"] = dict(kinds=sorted(hurt), **c, **p, said=[p["fix"]], tried=[], worked=None)
        return state, dict(**out, why=why, final=a, against_random=b, right=right, stuck=stuck, kinds=parts)

    def retest(self, n):
        """A promising checkpoint gets more questions, and is judged on all its answers together. If the active one has moved on, the same turn is made on that one and tested afresh."""
        r = next((x for x in self.book.x["list"] if x["n"] == n), None)
        if not r or r["state"] != "promising":
            raise SystemExit(f"checkpoint {n} is not a promising one")
        d = os.path.join(self.book.dir, f"{n:03d}")
        f = os.path.join(d, "record.json")
        full = json.load(open(f, encoding="utf-8"))
        old = full.setdefault("retests", [])
        code = sha(self.c["final"])
        if len(old) >= self.rules["retests"]:
            raise SystemExit(f"checkpoint {n} has had {len(old)} extra tests. Asking until it passes would let luck through, so it stays as it is")
        if code in [full.get("final_sha256"), *(x["final_sha256"] for x in old)]:
            raise SystemExit("this checkpoint has already been tested on these final questions: write new ones")
        moved = r["parent"] != self.n
        if moved and not r["fix"].startswith("turned to "):
            raise SystemExit(f"the active checkpoint has moved on, and a {r['fix']} fix has to be made again on it: start a new round")
        tag = f"-{n:03d}"
        if "counted" + tag not in self.s:
            self.fresh()
        lo, rnd, before = r["lora"], os.path.join(d, "random.gguf"), None
        if moved:
            print(f"Checkpoint {n}'s fix, made again on checkpoint {self.n}, the active one", flush=True)
            lo, rnd = self.path(f"redo{tag}.gguf"), self.path(f"redo-random{tag}.gguf")
            for to, us in ((lo, full["units"]), (rnd, full["other_units"])):
                addon.scale(self.parent, to, {tuple(u): float(r["fix"][10:]) for u in us})
        else:
            print(f"Checkpoint {n} against its parent, on more questions", flush=True)
            before = json.load(open(os.path.join(d, "answers.json"), encoding="utf-8"))
        with Engine(self.c, self.path("engine.log")) as e:
            self.keep("counted" + tag, lambda: self.book.use(code) or True)
            state, res = self.final_test(e, lo, rnd, tag, before)
            e.drop(lo)
            e.drop(rnd)
        self.book.stop_if_undone()
        if moved:
            new = self.book.add(lo, rnd, dict({k: full[k] for k in ("fix", "turned", "units", "other_units", "model")}, redone_from=n, final_sha256=code, **res), state)
            self.save_answers(new["n"])
            r["state"] = full["state"] = "redone"
            says = f"checkpoint {n}'s fix on checkpoint {self.n} is checkpoint {new['n']}, {state}"
        else:
            old.append(dict(final_sha256=code, state=state))
            if state == "promising" and len(old) >= self.rules["retests"]:
                state = "uncertain"   # the lead didn't become clear
            r["state"] = full["state"] = state
            r["why"] = res["why"]
            if "needs" in res:
                r["needs"] = res["needs"]
            full.update(res)
            self.save_answers(n)
            if state == "better":
                self.book.live(n)
            if state == "worse":
                os.remove(r["lora"])
                r["lora"] = full["lora"] = None
            says = f"checkpoint {n} is {state}"
        save(f, full)
        save(self.book.f, self.book.x)
        self.book.point()
        print(f"END: {says}{': ' + '; '.join(res['why']) if res['why'] else ''}", flush=True)
        return state

    def save_answers(self, n):
        slim = lambda v: {i: {k: r[k] if k != "text" else r[k][:1] for k in ("id", "kind", "ok", "loop", "stop", "text")} for i, r in v.items()}
        a = self.answers
        save(os.path.join(self.book.dir, f"{n:03d}", "answers.json"), dict(P=slim(a["P"]), F=slim(a["F"]), X=slim(a["X"]), S=slim(a["S"]), group=a["group"]))

    def look(self):
        """The active checkpoint against the last one proven good. It goes back only if it is clearly worse. Small harms that no single test shows add up here."""
        b = self.book
        a = b.anchor()
        if a["n"] == self.n:
            return "nothing to look back at"
        which = "look" if self.c.get("look") else "final"
        code = sha(self.c[which])
        if f"look-{code[:8]}" not in self.s and b.used(code) >= self.rules["final_uses"]:
            raise SystemExit("a look back is due, and these questions are worn out: write new ones")
        print(f"Looking back: checkpoint {self.n} against checkpoint {a['n']}, the last one proven good", flush=True)
        with Engine(self.c, self.path("engine.log")) as e:
            self.keep(f"look-{code[:8]}", lambda: b.use(code) or True)
            P = self.score(e, a["lora"], which, f"look-{a['n']:03d}")
            F = self.score(e, self.parent, which, f"look-{self.n:03d}")
        c = answers.compare(answers.shares(P.values()), answers.shares(F.values()), {x["id"]: x.get("group") for x in rows(self.c[which])})
        state = "worse" if answers.behind(c, self.rules["p"]) else "better" if answers.ahead(c, self.rules["p"]) else "can't tell"
        if state == "worse":
            b.undo_to(a["n"])
        elif state == "better":
            b.x["anchor"] = self.n
        b.x["since_look"] = 0
        b.x.setdefault("looks", []).append(dict(made=time.strftime("%Y-%m-%d %H:%M"), active=self.n, against=a["n"], state=state, **c))
        save(b.f, b.x)
        b.point()
        print(f"   {answers.say(c)}\n   " + {"worse": f"Clearly worse, so checkpoint {a['n']} is active again.", "better": f"Clearly better: checkpoint {self.n} is now the one to look back at.", "can't tell": f"Not clearly worse, so checkpoint {self.n} stays active."}[state], flush=True)
        return state

    def final(self, e, bad, same, pickd, tried):
        print("5. The final test, on jobs not used before", flush=True)
        how, lo = pickd
        if isinstance(how, float):
            rnd = self.path("random.gguf")
            addon.scale(self.parent, rnd, {u: how for u in same})
        else:   # the program that made the fix also made the same change to other experts
            rnd = self.path("random-" + os.path.basename(lo))
        self.keep("final_counted", lambda: self.book.use(sha(self.c["final"])) or True)
        state, res = self.final_test(e, lo, rnd)
        far = self.keep("moved", lambda: self.moved(e, lo)) if self.c.get("kld_text") else None
        if far:
            print(f"   KLD from the parent: {far['mean']:.4f} (how far it moved, not whether it is better)", flush=True)
        e.drop(lo)
        e.drop(rnd)
        r = self.book.add(lo, rnd, dict(fix="turned to %g" % how if isinstance(how, float) else {"train": "trained", "less": "chosen less"}[how], turned=[name(u) for u in bad], units=[list(u) for u in bad], other_units=[list(u) for u in same], model=self.c["model"],
                                   stuck_questions=sorted({x["id"].split("#")[0] for x in self.s["collect"]["stuck"]}), final_sha256=sha(self.c["final"]), kld_from_parent=far, tried=tried, **res), state)
        self.save_answers(r["n"])
        why = "; ".join(res["why"])
        if state == "better":
            return self.end("better", f"Checkpoint {r['n']} beat its parent, checkpoint {self.n}. It is saved and active: the app loads it and the next round builds on it. The old one is still there.", checkpoint=r["n"])
        if state == "promising":
            return self.end("promising", f"Checkpoint {r['n']} is saved as promising: {why}. Checkpoint {self.n} stays active. To settle it, write new final questions and run: repair.py again CONFIG.json {r['n']}", checkpoint=r["n"])
        if state == "held":
            c = r["needs"]
            return self.end("held", f"Checkpoint {r['n']} won, but it hurt another kind of job, so it is saved and not active: {why}. It needs {c['fix']} ({c['how']}: {c['why']}). Checkpoint {self.n} stays active.", checkpoint=r["n"])
        if state == "uncertain":
            return self.end("uncertain", f"Checkpoint {r['n']} is saved as uncertain: {why}. Checkpoint {self.n} stays active.", checkpoint=r["n"])
        return self.end("worse", f"The fix was clearly worse, so only its record is kept, as number {r['n']}: {why}. Checkpoint {self.n} stays active.", checkpoint=r["n"])

    def moved(self, e, lora):
        """KLD between the parent and the fix on an ordinary text. It has no say in the verdict."""
        exe = os.path.join(self.c["engine"], "llama-perplexity" + (".exe" if os.name == "nt" else ""))
        if not os.path.exists(exe):
            print("   No llama-perplexity beside the engine, so KLD was not measured", flush=True)
            return None
        base = self.path("kld-base.bin")
        cmd = [exe, "-m", self.c["model"], "-f", self.c["kld_text"], "-c", "512", *self.c.get("engine_args", [])]
        e.stop()   # one model at a time
        env = {**os.environ, **self.c.get("engine_env", {})}
        try:
            subprocess.run([*cmd, *(["--lora", self.parent] if self.parent else []), "--save-all-logits", base], check=True, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            p = subprocess.run([*cmd, "--lora", lora, "--kl-divergence", "--save-all-logits", base], check=True, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace")
        except subprocess.CalledProcessError as x:
            print(f"   KLD could not be measured (llama-perplexity ended with {x.returncode})", flush=True)
            return None
        finally:
            if os.path.exists(base):
                os.remove(base)
        m = {k: re.search(k + r"\s+KLD:\s+(-?[\d.]+)", p.stdout) for k in ("Mean", "Median")}
        return {k.lower(): float(v[1]) for k, v in m.items() if v} if m["Mean"] else None


def show(cfg):
    b = Book(cfg["out"], cfg.get("lora"), cfg["model"]).x
    for r in b["list"]:
        print(f"{'->' if r['n'] == b['now'] else '  '} {r['n']:3} {'needs ' + r['needs']['fix'] if r['state'] == 'held' else r['state']:9} parent {r['parent'] if r['parent'] is not None else '-'}  {r.get('fix', '')} {', '.join(r.get('turned', [])[:4])} {'; '.join(r.get('why', []))}")


if __name__ == "__main__":
    a = sys.argv[1:]
    if not (len(a) == 2 and a[0] in ("run", "show", "back", "look") or len(a) == 3 and a[0] == "again" and a[2].isdigit() or len(a) == 5 and a[0] == "tried" and a[2].isdigit() and a[4] in ("passed", "failed")):
        raise SystemExit(__doc__)
    signal.signal(signal.SIGTERM, lambda *_: sys.exit("stopped"))   # so the engine is stopped too
    cfg = json.load(open(a[1], encoding="utf-8"))
    if a[0] == "back":
        x = Book(cfg["out"], cfg.get("lora"), cfg["model"]).back()
        raise SystemExit(print(f"Checkpoint {x['n']} is active again."))
    if a[0] == "tried":
        b = Book(cfg["out"], cfg.get("lora"), cfg["model"])
        x = b.fixed(int(a[2]), a[3], a[4] == "passed")
        right, of = needs.score([r["needs"] for r in b.x["list"] if r.get("needs", {}).get("worked")])
        print(f"Checkpoint {x['n']} is {x['state']}" + (f" and now needs {x['needs']['fix']}: {x['needs']['why']}" if x["state"] == "held" else ""))
        raise SystemExit(print(f"First prediction right so far: {right} of {of}"))
    show(cfg) if a[0] == "show" else Round(cfg).look() if a[0] == "look" else Round(cfg).run() if a[0] == "run" else Round(cfg).retest(int(a[2]))

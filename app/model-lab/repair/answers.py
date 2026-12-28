"""Did a change make the answers better or worse? The one answer check for the self-improvement loop and the repair loop.

  python answers.py OLD.jsonl NEW.jsonl     one row for each question and try: id, ok (true, false, or null when the checker itself failed), and if known group and kind

The rules are in ../specs/self-improve/RULES.md. The sums are those of compare.py in "Different is not worse"
(https://huggingface.co/spaces/MouseWurX/Different-is-not-worse, section 3.5) and give the same numbers."""
import collections
import json
import random
import sys

NEAR = 0.05   # "the same" means within this many points
FELL = 0.15   # how far a kind may fall below the very first version before a change is held back


def shares(rows, what="ok"):
    """id -> share of its tries with `what` true. None when any try could not be marked. A try's own number, as in "a1#2", is cut off."""
    d = collections.defaultdict(list)
    for r in rows:
        d[r["id"].split("#")[0]].append(r[what])
    return {q: None if None in v else sum(v) / len(v) for q, v in d.items()}


def compare(old, new, group=None, times=10000):
    """old, new: question -> share of its tries. group: question -> name; questions that share a name are near copies and count as one piece of evidence."""
    if old.keys() != new.keys():
        raise SystemExit(f"{len(old.keys() ^ new.keys())} questions were asked of one version only")
    out = sorted(q for q in old if old[q] is None or new[q] is None)   # the checker failed: left out for both, and listed
    ids = [q for q in old if q not in set(out)]
    sums = {}
    for q in ids:
        s = sums.setdefault((group or {}).get(q) or q, [0, 0])
        s[0] += new[q] - old[q]
        s[1] += 1
    if not sums:
        return dict(questions=0, groups=0, left_out=out, fixed=0, broke=0, net=0, change=0, low=-1, high=1, luck=1, verdict="can't tell")
    groups, n, rng = list(sums.values()), len(ids), random.Random(1)
    net = sum(d for d, _ in groups)
    draws, as_big = [], 0
    for _ in range(times):
        pick = rng.choices(groups, k=len(groups))                      # draw the questions again
        draws.append(sum(d for d, _ in pick) / sum(k for _, k in pick))
        coin = sum(d if rng.random() < .5 else -d for d, _ in groups)  # flip each sign
        as_big += abs(coin) >= abs(net) - 1e-9
    draws.sort()
    low, high = draws[int(.025 * times)], draws[int(.975 * times) - 1]
    return dict(questions=n, groups=len(groups), left_out=out, fixed=sum(new[q] > old[q] for q in ids), broke=sum(new[q] < old[q] for q in ids),
                net=net, change=net / n, low=low, high=high, luck=(as_big + 1) / (times + 1),
                verdict="better" if low > 0 else "worse" if high < 0 else "same, within 5 points" if low > -NEAR and high < NEAR else "can't tell")


def ahead(c, max_p=0.05):
    """Clearly ahead: the whole range is above 0 and it is unlikely to be luck."""
    return c["low"] > 0 and c["luck"] <= max_p


def behind(c, max_p=0.05):
    return c["high"] < 0 and c["luck"] <= max_p


def judge(old, new, group=None, kind=None, aim=None, max_p=0.05, lean_p=0.2, rest_p=0.1):
    """The rule for keeping a change: no part worse, and the part it was made for ahead.
    aim: the kind the change was made for (None: another part, which the caller judges). Another kind that comes out ahead makes the change promising, not better:
    with ten kinds, one looks ahead by luck in 1 test of 6.
    better: the aim, or all questions together, clearly ahead and nothing clearly worse. promising: something leans ahead and nothing is clearly worse.
    held: the aim, or all together, clearly ahead, but something else clearly worse. worse: all questions together clearly worse. uncertain: anything else.
    Returns (state, reasons, the check over all questions, the check for each kind)."""
    kind = kind or {}
    some = lambda ids: compare({q: old[q] for q in ids}, {q: new[q] for q in ids}, group)
    whole = some(list(old))
    parts = {k: some([q for q in old if kind.get(q) == k]) for k in sorted({kind.get(q) for q in old} - {None})}
    rest = some([q for q in old if kind.get(q) != aim]) if aim else whole
    up = [k for k, c in parts.items() if ahead(c, max_p)]
    down = [k for k, c in parts.items() if behind(c, max_p)]
    lean = [k for k, c in parts.items() if c["net"] > 0 and c["luck"] <= lean_p]
    info = dict(parts=parts, rest=rest, ahead=up, leaning=lean, behind=down)
    if behind(whole, max_p):
        return "worse", [f"all together it got worse: {say(whole)}"], whole, info
    why = [f"{k} got worse: {say(parts[k])}" for k in down]
    if rest["net"] < 0 and rest["luck"] <= rest_p:
        why.append(f"the other kinds together got worse: {say(rest)}")
    won = aim in up or ahead(whole, max_p)
    if why:
        return "held" if won else "uncertain", why, whole, info
    if won:
        return "better", [], whole, info
    if lean or whole["net"] > 0 and whole["luck"] <= lean_p:
        return "promising", [f"{', '.join(lean) or 'all together'} leaning ahead, not enough yet"], whole, info
    return "uncertain", [f"no part is ahead: {say(whole)}"], whole, info


STEPS = dict(aim_rounds=[2, 2, 2, 2], win_p=0.03, stop_p=[1, 0.55, 0.25], other_rounds=[1, 2], lean_p=0.2, rest_p=0.1, first_p=0.05, first_fell=FELL, first_rounds=6)


def fallen(first, new, kind, group=None, max_p=0.05, fell=FELL):
    """The kinds that are clearly below the very first version, and by `fell` or more. Many small drops, each too small for the test against the parent, add up here.
    Returns {kind: check}."""
    out = {}
    for k in sorted(set(kind.values())):
        ids = [q for q in new if kind.get(q) == k and q in first]
        c = compare({q: first[q] for q in ids}, {q: new[q] for q in ids}, group)
        if behind(c, max_p) and c["change"] <= -fell:
            out[k] = c
    return out


def trend(history, kind, group=None, max_p=0.005):
    """Did a kind fall somewhere along the checkpoints? history: [question -> share], oldest first, for the same questions. Every place to split them is tried:
    all the checkpoints before it together against all those after it, which is steadier than the newest against the oldest. It is a hint and never decides.
    Returns {kind: (the place in the list where the fall began, check)}."""
    out = {}
    for k in sorted(set(kind.values())):
        ids = [q for q in history[0] if kind.get(q) == k and all(h.get(q) is not None for h in history)]
        best = None
        mean = lambda hs: {q: sum(h[q] for h in hs) / len(hs) for q in ids}
        for i in range(1, len(history)):
            c = compare(mean(history[:i]), mean(history[i:]), group)
            if behind(c, max_p) and (best is None or c["change"] < best[1]["change"]):
                best = (i, c)
        if best:
            out[k] = best
    return out


def steps(ask, kind, aim, group=None, rules=STEPS, first=None):
    """The same rule, asked in small steps so that a change that goes nowhere costs little.
    ask(questions, first round, rounds) -> (old rows, new rows). kind: question -> kind. First only the aimed kind, until it is clearly ahead or hopeless.
    Only then the other kinds, and only to look for harm. first(questions, first round, rounds) -> rows of the very first version, asked once and kept:
    a kind that looks clearly below it gets more rounds, and holds the change back if it is still `first_fell` or more below. Returns (state, reasons, answers asked of the new version, checks)."""
    r = {**STEPS, **rules}
    mine, others = [q for q in kind if kind[q] == aim], [q for q in kind if kind[q] != aim]
    A, B, n, used = [], [], 0, 0
    for i, k in enumerate(r["aim_rounds"]):
        a, b = ask(mine, n, k)
        A, B, n, used = A + a, B + b, n + k, used + len(b)
        c = compare(shares(A), shares(B), group)
        if ahead(c, r["win_p"]):
            break
        if c["net"] <= 0 or i < len(r["stop_p"]) and c["luck"] > r["stop_p"][i]:
            break
    checks = {aim: c}
    if not ahead(c, r["win_p"]):
        if behind(c, r["win_p"]):
            return "worse", [f"{aim} got worse: {say(c)}"], used, checks
        return "promising" if c["net"] > 0 and c["luck"] <= r["lean_p"] else "uncertain", [f"{aim} is not clearly ahead: {say(c)}"], used, checks
    A, B, n = [], [], 0
    for k in r["other_rounds"]:
        a, b = ask(others, n, k)
        A, B, n, used = A + a, B + b, n + k, used + len(b)
        old, new = shares(A), shares(B)
        for x in sorted(set(kind.values()) - {aim}):
            ids = [q for q in others if kind[q] == x]
            checks[x] = compare({q: old[q] for q in ids}, {q: new[q] for q in ids}, group)
        checks["the others together"] = c = compare(old, new, group)
        bad = [x for x in checks if x != aim and checks[x]["net"] < 0 and checks[x]["luck"] <= (r["rest_p"] if x == "the others together" else r["win_p"])]
        if bad:
            return "held", [f"{x} got worse: {say(checks[x])}" for x in bad], used, checks
    if first:
        S = first(others, 0, n)
        low = fallen(shares(S), shares(B), {q: kind[q] for q in others}, group, r["first_p"], 0)
        ids = [q for q in others if kind[q] in low]
        if ids:
            _, b = ask(ids, n, r["first_rounds"])
            used += len(b)
            mine = lambda rows: shares([x for x in rows if kind[x["id"].split("#")[0]] in low])
            old, new = mine(S + first(ids, n, r["first_rounds"])), mine(B + b)
            low = {}
            for x in sorted({kind[q] for q in ids}):
                c = compare({q: old[q] for q in ids if kind[q] == x}, {q: new[q] for q in ids if kind[q] == x}, group)
                if c["change"] <= -r["first_fell"]:
                    low[x] = c
            if low:
                return "held", [f"{x} is now far below the first version: {say(c)}" for x, c in low.items()], used, checks
    return "better", [], used, checks


def say(c, words=None):
    """words: other names for the verdicts, for a count where more is bad."""
    return f"{c['questions']} questions in {c['groups']} groups | {'fixed' if not words else 'more on'} {c['fixed']}, {'broke' if not words else 'fewer on'} {c['broke']} | change {100 * c['change']:+.1f} points ({100 * c['low']:+.1f} to {100 * c['high']:+.1f}), luck {c['luck']:.3f} | {(words or {}).get(c['verdict'], c['verdict'])}" + (f" | {len(c['left_out'])} left out, the checker failed" if c["left_out"] else "")


def main(a, b):
    A, B = ([json.loads(x) for x in open(f, encoding="utf-8") if x.strip()] for f in (a, b))
    name = {r["id"].split("#")[0]: r for r in A}
    g = {q: r.get("group") for q, r in name.items()}
    old, new = shares(A), shares(B)
    print("ALL:", say(compare(old, new, g)))
    for k in sorted({r.get("kind") for r in name.values()} - {None}):
        ids = [q for q in old if name[q].get("kind") == k]
        print(f"{k} (a hint, not a verdict):", say(compare({q: old[q] for q in ids}, {q: new[q] for q in ids if q in new}, g)))


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    main(*sys.argv[1:])

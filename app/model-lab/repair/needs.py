"""A change that won its own part but hurt another kind of job is held back, with the name of the fix most likely to help. No model, no server: only the sums.

What can go wrong, how to tell and what helps is all in fixes.json, so new findings go there and not in this program. Its fixes stand cheapest first, its problems most telling first.
A problem is recognised by a sign (a mark on the broken replies, on at least that share of them) or by what the change was made to.

The prediction rests on questions of the hurt kind that the older version got right and the held one gets wrong ("broken"). They come from practice, never from the hidden set.
Each cheap fix is tried on those questions. The held version answers them again too, because some come right by luck alone."""
import json
import os

TABLE = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixes.json"), encoding="utf-8"))
FIXES = [f["name"] for f in TABLE["fixes"]]
RULES = dict(min_broken=5, brings_back=0.5, over_luck=0.25)


def predict(changed, broken=0, signs=None, trials=None, again=None, tried=(), rules=None, table=TABLE):
    """changed: skill, fact or weights, what the held change was. broken: how many questions broke; signs: {sign: on how many of those replies}.
    trials: {fix: share of the broken questions it brought back}. again: the share the held version got right when asked again. tried: fixes that failed already.
    Returns dict(fix, how, problem, why). how: shown (a trial brought them back), signs (the replies point to it) or guess. fix is None when nothing is left to try."""
    r = {**RULES, **(rules or {})}
    order = [f["name"] for f in table["fixes"]]
    trials = {f: s for f, s in (trials or {}).items() if f not in tried}
    enough = broken >= r["min_broken"]
    known = [p for p in table["problems"] if (enough and (signs or {}).get(p["sign"], 0) >= p["at_least"] * broken if "sign" in p else p["changed"] == changed)]
    problem = known[0]["name"] if known else None
    if order[-1] in tried:
        return dict(fix=None, how="guess", problem=problem, why="every fix has been tried")
    if enough and again is not None:
        good = [f for f in order if trials.get(f, 0) >= max(r["brings_back"], again + r["over_luck"])]
        if good:
            f = max(good, key=lambda x: (trials[x], -order.index(x)))
            return dict(fix=f, how="shown", problem=problem, why=f"it brought back {100 * trials[f]:.0f}% of {broken} broken answers, against {100 * again:.0f}% by asking again")
    for p in known:
        for f in p["fixes"]:
            if f in tried or f in trials and enough:   # it failed, or its trial brought back too little
                continue
            if "sign" in p:
                return dict(fix=f, how="signs", problem=p["name"], why=f"{p['name']}: {signs[p['sign']]} of {broken} broken answers")
            return dict(fix=f, how="guess", problem=p["name"], why=p["name"] + ("" if enough else f", and {broken} broken answers are too few to tell more"))
    return dict(fix=order[-1], how="guess", problem=problem, why="nothing cheaper is left")


def score(cases):
    """How often the first prediction was right. cases: [dict(said=[labels in order], worked=label or None)], finished ones only."""
    return sum(c["said"][0] == c["worked"] for c in cases), len(cases)

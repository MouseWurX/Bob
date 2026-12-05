#!/usr/bin/env python3
"""The heal's text from checked lessons only (Dec 3 2026; the owner asked if the heal "could have learned bad tool
calls": HEAL-WICK healed on whole chats the frame brain wrote for tuning jobs that passed, and a passing job can still
hold a wrong call partway through. Rule since: the heal reads only lessons Bob's scorers passed, plus neutral text).

  heal_lessons.py --tokenizer HF_DIR --lessons A.jsonl[,B.jsonl] --neutral wiki.txt --out calib-heal.txt
                  --check-out calib-heal-check.txt --json heal.json [--neutral-share 0.25] [--check-every 8]

A lesson is one lessons.jsonl line ({job, messages, tools?, passed?}, the Lab's format). A line is left out when it
says it failed ("passed": false or "verdict" other than "pass"), when its job is a held-out one (mail-h-, office-h-,
repo-h-, or "held": true), or when the brain's own chat template refuses it. Every Nth kept lesson (--check-every)
goes to the heal's own held-back check instead. Neutral text (plain wiki) is added up to --neutral-share of the heal
text so the heal does not lean on one kind of writing; it is never the only text.
"""
import argparse, json, sys

HELD = ("mail-h-", "office-h-", "repo-h-")


def bad(l):
    if l.get("held") is True or str(l.get("job") or l.get("id") or "").startswith(HELD): return "held-out"
    if l.get("passed") is False: return "failed"
    if "verdict" in l and l["verdict"] != "pass": return "failed"
    if not isinstance(l.get("messages"), list) or not l["messages"]: return "no messages"
    if l["messages"][-1].get("role") != "assistant": return "no answer"
    return None


def shape(msgs):
    """4 Dec (tree run: 1,122 of 2,669 lessons "template refused"): the shapes Qwen-style templates reject but that
    mean the same chat. Tool-call arguments given as a JSON string become an object; system messages after the first
    turn join the first system message; a tool call missing its "function" wrapper gets one. Nothing else changes"""
    out, sys_extra = [], []
    for i, m in enumerate(msgs):
        m = dict(m)
        if m.get("role") == "system" and i > 0 and out: sys_extra.append(str(m.get("content") or "")); continue
        if m.get("tool_calls"):
            tc = []
            for c in m["tool_calls"]:
                c = dict(c); fn = dict(c.get("function") or {k: c[k] for k in ("name", "arguments") if k in c})
                if isinstance(fn.get("arguments"), str):
                    try: fn["arguments"] = json.loads(fn["arguments"] or "{}")
                    except Exception: pass
                c["function"] = fn; c.setdefault("type", "function"); tc.append(c)
            m["tool_calls"] = tc
        if m.get("content") is None: m["content"] = ""
        out.append(m)
    if sys_extra:
        if out and out[0].get("role") == "system": out[0] = dict(out[0], content="\n\n".join([str(out[0].get("content") or "")] + sys_extra))
        else: out.insert(0, {"role": "system", "content": "\n\n".join(sys_extra)})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tokenizer", required=True); ap.add_argument("--lessons", required=True)
    ap.add_argument("--neutral", default=""); ap.add_argument("--neutral-share", type=float, default=0.25)
    ap.add_argument("--check-every", type=int, default=8)
    ap.add_argument("--out", required=True); ap.add_argument("--check-out", required=True); ap.add_argument("--json", required=True)
    a = ap.parse_args()
    from transformers import AutoTokenizer
    tok = AutoTokenizer.from_pretrained(a.tokenizer, trust_remote_code=__import__("os").environ.get("BOB_TRC_TOK") == "1")  # Dec 4: Qwen 4 ships a custom tokenizer; the model class stays transformers' own
    n = lambda t: len(tok(t, add_special_tokens=False).input_ids)
    kept, check, why = [], [], {}
    for f in a.lessons.split(","):
        for line in open(f, encoding="utf-8").read().replace("\r\n", "\n").split("\n"):
            if not line.strip(): continue
            try: l = json.loads(line)
            except Exception: why["not json"] = why.get("not json", 0) + 1; continue
            r = bad(l)
            if not r:
                try: t = tok.apply_chat_template(shape(l["messages"]), tools=l.get("tools") or None, tokenize=False)
                except Exception as e: r = "template refused: " + (str(e).strip().splitlines() or ["?"])[0][:80]
            if r: why[r] = why.get(r, 0) + 1; continue
            (check if (len(kept) + len(check) + 1) % a.check_every == 0 else kept).append(t)
    if not kept: sys.exit(f"heal_lessons: no lesson kept ({why})")
    lt = sum(n(t) for t in kept)
    neutral, nt = "", 0
    if a.neutral and a.neutral_share > 0:
        want = int(lt * a.neutral_share / (1 - a.neutral_share))
        raw = open(a.neutral, encoding="utf-8").read().replace("\r\n", "\n")
        ids = tok(raw, add_special_tokens=False).input_ids[:want]
        neutral = tok.decode(ids); nt = len(ids)
    open(a.out, "w", encoding="utf-8").write("\n".join(kept) + ("\n" + neutral if neutral else ""))
    open(a.check_out, "w", encoding="utf-8").write("\n".join(check))
    r = {"heal_tokens": lt + nt, "lesson_tokens": lt, "neutral_tokens": nt, "lessons": len(kept), "check_lessons": len(check), "left_out": why}
    json.dump(r, open(a.json, "w"), indent=1)
    print(f"heal_lessons: {len(kept)} lessons ({lt} tokens) + {nt} neutral tokens; {len(check)} held back for the check; left out {why}")


if __name__ == "__main__":
    main()

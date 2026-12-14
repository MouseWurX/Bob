#!/usr/bin/env python3
"""gsq_ask.py PORT TAG LONG_TEXT OUT: one long read (prompt speed) and three 300-token answers (write speed, MTP guesses
kept), temperature 0, thinking off. Prints one JSON line per request; writes each answer to OUT/words-TAG-N.txt.
Thinking off is checked on every reply (reasoning text present = "think_leak": true). 8 Dec 2026. GPL-3.0-or-later."""
import json, sys, time, urllib.request

port, tag, long_path, out = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
PROMPTS = [
    "Write a Python function that returns the n-th Fibonacci number using memoization, with a docstring and two tests.",
    "Explain in plain words why the sky is blue and why sunsets are red.",
    "Summarize the plot of a heist story where a crew of retired thieves steals a painting back from a corrupt museum director.",
]


def ask(content, max_tokens):
    body = {"messages": [{"role": "user", "content": content}], "max_tokens": max_tokens, "temperature": 0, "seed": 1,
            "cache_prompt": False, "reasoning_effort": "off", "chat_template_kwargs": {"enable_thinking": False}}
    t0 = time.time()
    r = json.load(urllib.request.urlopen(urllib.request.Request(
        f"http://localhost:{port}/v1/chat/completions", data=json.dumps(body).encode(),
        headers={"content-type": "application/json"}), timeout=1800))
    m = r["choices"][0]["message"]
    return r.get("timings", {}), m.get("content") or "", m.get("reasoning_content") or "", time.time() - t0


def row(kind, i, t, text, think, wall):
    gen, acc = t.get("draft_n"), t.get("draft_n_accepted")
    return {"tag": tag, "kind": kind, "i": i, "prompt_n": t.get("prompt_n"), "prompt_tps": t.get("prompt_per_second"),
            "predicted_n": t.get("predicted_n"), "write_tps": t.get("predicted_per_second"),
            "draft_n": gen, "draft_accepted": acc, "accept": (acc / gen) if gen else None,
            "think_leak": bool(think.strip()), "wall_s": round(wall, 2), "chars": len(text)}


long_text = open(long_path, encoding="utf-8").read()
t, text, think, wall = ask("Read this text, then name its main topic in one line.\n\n" + long_text, 32)
print(json.dumps(row("read", 0, t, text, think, wall)), flush=True)
for i, p in enumerate(PROMPTS, 1):
    t, text, think, wall = ask(p, 300)
    open(f"{out}/words-{tag}-{i}.txt", "w", encoding="utf-8").write(text)
    print(json.dumps(row("write", i, t, text, think, wall)), flush=True)

#!/usr/bin/env python3
"""The goal jobs' dev split as calibration chats for WickTrim (Dec 21 2026; the owner: use the new jobs "so we can
determine which experts to keep for all those types of tasks").

  goal_chats.py --jobs goal-dev.jsonl --server http://127.0.0.1:PORT --out chats.jsonl [--rounds 2] [--effort off]
                [--plain-out goal.txt]

Only the dev split is read (any other split in the file stops the run: the final split is blind and stays a fair test).
Picture jobs are left out (the served brain has no picture reader here). The served brain answers each prompt itself,
--rounds times at temperature 0.7, top_p 0.8 (the goal-jobs settings), so the statistics see the brain's own words on
every field. Answers are not checked or kept as lessons: this is calibration text for the statistics, never training.
--out: do-jobs' --dump-chats shape ({"id", "chats": [{"messages", "reply"}]}), ids "calib-goal_<field>-<job>-r<n>" so
calib_text.py deals the fields out in turn. --plain-out: the same chats written as text with the server's own chat
template (POST /apply-template), for a brain with no Hugging Face tokenizer. Calls: connect limit only, never a
whole-request limit; /health is checked before calling the server lost."""
import argparse, json, sys, time, urllib.request

SYSTEM = ("You are a careful expert programmer and scientist. Answer the task directly. When code is asked for, give the "
          "complete code in one fenced code block with the language named. When a short answer is asked for, end with "
          "a line \"Answer: <answer>\".")


def post(url, body):
    r = urllib.request.Request(url, json.dumps(body).encode(), {"Content-Type": "application/json"})
    with urllib.request.urlopen(r, timeout=None) as resp:
        return json.load(resp)


def healthy(server):
    try:
        with urllib.request.urlopen(server.rstrip("/") + "/health", timeout=10) as r:
            return r.status == 200
    except Exception:
        return False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--jobs", required=True); ap.add_argument("--server", required=True); ap.add_argument("--out", required=True)
    ap.add_argument("--rounds", type=int, default=2); ap.add_argument("--effort", default="")
    ap.add_argument("--max-tokens", type=int, default=4096); ap.add_argument("--plain-out", default=None)
    ap.add_argument("--parallel", type=int, default=1, help="answers asked at once (the server's --parallel slots); written in order")
    a = ap.parse_args()
    jobs = [json.loads(l) for l in open(a.jobs, encoding="utf-8") if l.strip()]
    bad = sorted({j.get("split") for j in jobs} - {"dev"})
    if bad:
        sys.exit(f"goal_chats: {a.jobs} holds split(s) {bad}; only the dev split may be calibration text")
    jobs = [j for j in jobs if not j.get("image") and j.get("kind") != "vision"]
    s = a.server.rstrip("/")
    n, words, plain = 0, 0, []
    def ask(rj):
        r, j = rj
        msgs = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": j["prompt"]}]
        req = {"messages": msgs, "max_tokens": a.max_tokens, "temperature": 0.7, "top_p": 0.8}
        if a.effort:
            req["reasoning_effort"] = a.effort
        m = None
        for attempt in range(3):
            try:
                m = post(s + "/v1/chat/completions", req)["choices"][0]["message"]; break
            except Exception as e:
                if not healthy(s):
                    time.sleep(30)
                    if not healthy(s):
                        raise SystemExit(f"goal_chats: the server is down ({type(e).__name__}: {e})")
                if attempt == 2:
                    print(f"goal_chats: {j['id']} r{r}: no answer ({type(e).__name__}); left out", file=sys.stderr)
        return r, j, msgs, m
    from concurrent.futures import ThreadPoolExecutor
    todo = [(r, j) for r in range(1, a.rounds + 1) for j in jobs]
    with open(a.out, "a", encoding="utf-8") as out, ThreadPoolExecutor(max(1, a.parallel)) as pool:
        for r, j, msgs, m in pool.map(ask, todo):
                if not m:
                    continue
                reply = {"content": m.get("content") or ""}
                if m.get("reasoning_content"):
                    reply["reasoning_content"] = m["reasoning_content"]
                jid = f"calib-goal_{j['field'].replace('-', '_')}-{j['id']}-r{r}"
                out.write(json.dumps({"id": jid, "chats": [{"messages": msgs, "reply": reply}]}, ensure_ascii=False) + "\n")
                n += 1; words += len((reply["content"] + reply.get("reasoning_content", "")).split())
                if a.plain_out:
                    t = post(s + "/apply-template", {"messages": msgs, "add_generation_prompt": True})["prompt"]
                    plain.append(t + reply.get("reasoning_content", "") + reply["content"])
    if a.plain_out:
        open(a.plain_out, "w", encoding="utf-8").write("\n\n".join(plain))
    fields = sorted({j["field"] for j in jobs})
    print(f"goal_chats: {n} chats from {len(jobs)} dev jobs x {a.rounds} rounds, {len(fields)} fields, {words} words")


if __name__ == "__main__":
    main()

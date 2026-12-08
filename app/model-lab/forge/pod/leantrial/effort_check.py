#!/usr/bin/env python3
"""Prove Qwen 4's reasoning_effort settings take effect before a Lean trial spends anything (7 Dec 2026).
The owner: thinking off for doing steps; planning low or medium; never Qwen 4's default (its maximum).

  python3 -I effort_check.py --url URL off            exit 0 when "off" gives 0 thinking words on every question
  python3 -I effort_check.py --url URL plan low       exit 0 when low thinks at most 2/3 of the default on both hard
                                                      questions; exit 2 when it doesn't (Medius is then skipped)
Prints one line per question and setting (thinking words, tokens) and a final verdict line.
"""
import argparse, json, sys, urllib.request

EASY = ['Is 1001 a prime number? Answer yes or no.']
HARD = ['How many primes are below 500?', 'Find all integer solutions of x^2 - 7y^2 = 1 with 0 < x < 200.']


def ask(url, q, effort):
    body = {'messages': [{'role': 'user', 'content': q}], 'max_tokens': 8000, 'temperature': 0.2}
    if effort:
        body['reasoning_effort'] = effort
    req = urllib.request.Request(url.rstrip('/') + '/v1/chat/completions', json.dumps(body).encode(), {'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=None) as r:
        j = json.load(r)
    m = j['choices'][0]['message']
    return len((m.get('reasoning_content') or '').split()), (j.get('usage') or {}).get('completion_tokens')


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--url', required=True); ap.add_argument('mode', choices=['off', 'plan'])
    ap.add_argument('effort', nargs='?', default='low'); a = ap.parse_args()
    if a.mode == 'off':
        bad = 0
        for q in EASY + HARD[:1]:
            w, t = ask(a.url, q, 'off'); print(f'off: {w} thinking words, {t} tokens: {q}'); bad += w > 0
        print('EFFORT OFF OK: no thinking' if not bad else 'EFFORT OFF FAILED: it still thinks with reasoning_effort off')
        sys.exit(1 if bad else 0)
    ok = True
    for q in HARD:
        d, dt = ask(a.url, q, None); e, et = ask(a.url, q, a.effort); x, xt = ask(a.url, q, 'xhigh')
        print(f'default {d} words ({dt} tok), {a.effort} {e} words ({et} tok), xhigh {x} words ({xt} tok): {q}')
        ok &= d > 0 and e <= d * 2 / 3
    print(f'EFFORT {a.effort.upper()} OK: clearly less thinking than the default' if ok else f'EFFORT {a.effort.upper()} NOT PROVEN: Medius is skipped')
    sys.exit(0 if ok else 2)


if __name__ == '__main__':
    main()

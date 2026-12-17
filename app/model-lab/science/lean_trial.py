#!/usr/bin/env python3
"""See how a brain does on a held-out Lean sample (7 Dec 2026; the owner: "Get my Bob to try to do them").

  python -I lean_trial.py --url http://127.0.0.1:8080 --sample sample.jsonl --out trial [--rounds 3] [--max-tokens 6000]

Needs: a running OpenAI-style chat server for the brain, and LEAN_PROJECT set to a Lake project that has the
formal-papers Mathlib (see PLAN.md); without LEAN_PROJECT the answers are saved but not checked.
For each problem the brain gets the Lean file up to the theorem and is asked for the theorem with its proof.
With --rounds above 1, a failed proof is sent back with Lean's error, as the run_code tool would return it.
Writes trial/answers.jsonl (every reply and check) and trial/RESULT.md (pass rate by bucket, first try and after
feedback). Only the standard library, so it runs on any computer with Python. Nothing here becomes a lesson.
"""
import argparse, json, os, re, sys, time, urllib.request
from collections import Counter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import checkers, sandbox  # noqa: E402
from lean_sample import statement_end  # noqa: E402

SYSTEM = ('You are an expert in Lean 4 and Mathlib. Complete the proof of the last theorem in the file. Keep its '
          'name and statement exactly as given. Do not use sorry, admit, native_decide or new axioms. Reply with the '
          'whole theorem, statement and proof, in one ```lean code block at the end.')
BUCKETS = ('easy', 'medium', 'hard', 'disprove')


def beat():
    """npc job queue: touch the file in NPC_QUEUE_HEARTBEAT so the runner knows the job is alive."""
    f = os.environ.get('NPC_QUEUE_HEARTBEAT')
    if f:
        try:
            with open(f, 'a'):
                os.utime(f, None)
        except OSError:
            pass


CALLS_LOG = None


def ask(url, messages, max_tokens, effort=None):
    beat()
    t0 = time.time()
    # Qwen 4 reads a top-level reasoning_effort (off, low, high, xhigh); Bob's model-family.js does the same.
    # Inside chat_template_kwargs alone the engine answers HTTP 500, so it goes at the top of the request.
    req = {'messages': messages, 'max_tokens': max_tokens, 'temperature': 0.2}
    if effort:
        req['reasoning_effort'] = effort
    body = json.dumps(req).encode()
    req = urllib.request.Request(url.rstrip('/') + '/v1/chat/completions', body, {'Content-Type': 'application/json'})
    # connect time limit only, never a whole-request limit (Lightsmith rule for model servers)
    with urllib.request.urlopen(req, timeout=None) as r:
        j = json.load(r)
    m = j['choices'][0]['message']
    beat()
    if CALLS_LOG:  # one line per brain call: real progress for a pod's quiet-stop watchdog, and the pace record
        tm = j.get('timings') or {}
        with open(CALLS_LOG, 'a', encoding='utf-8') as f:
            f.write(json.dumps({'t': round(time.time(), 1), 'secs': round(time.time() - t0, 1), 'effort': effort,
                                'tokens': (j.get('usage') or {}).get('completion_tokens'),
                                'gen_tok_s': tm.get('predicted_per_second'), 'prompt_tok_s': tm.get('prompt_per_second'),
                                'thinking_words': len((m.get('reasoning_content') or '').split())}) + '\n')
    return m.get('content') or '', m.get('reasoning_content') or ''


def prompt(p):
    task = 'disprove' if p['bucket'] == 'disprove' else 'prove'
    note = ' This theorem says a claim is false: find the counterexample and prove the negation.' if task == 'disprove' else ''
    return f"Here is a Lean 4 file. Finish the last theorem.{note}\n\n```lean\n{p['prefix'].rstrip()}\n\n{p['statement']} := by\n  sorry\n```"


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument('--url', required=True); ap.add_argument('--sample', required=True); ap.add_argument('--out', required=True)
    ap.add_argument('--rounds', type=int, default=3); ap.add_argument('--max-tokens', type=int, default=6000)
    ap.add_argument('--limit', type=int, default=0)
    ap.add_argument('--only', default='', help='comma-separated problem ids to run (others are skipped)')
    ap.add_argument('--level', choices=['minimus', 'medius'], default='minimus',
                    help="Bob's Effort level, as solo-effort.js runs it: minimus = thinking off for every call, no plan step; "
                         "medius = a plan call with thinking on, then thinking off for the doing (writing and fixing)")
    ap.add_argument('--plan-effort', default='low', help="Medius plan call's reasoning_effort (owner, 7 Dec: low or medium, never the default/max)")
    ap.add_argument('--effort', default='off', help="reasoning_effort for doing calls (owner, 7 Dec: off)")
    ap.add_argument('--check-effort', action='store_true', help='before the run, ask one small question with --effort and with xhigh; stop unless --effort thinks clearly less')
    ap.add_argument('--validate', help='refs.jsonl: check each reference proof with Lean first (no brain); writes valid-ids.txt and stops')
    ap.add_argument('--recheck', help="answers.jsonl from a run: check its saved replies again (needs LEAN_PROJECT); writes recheck.jsonl")
    a = ap.parse_args(argv)
    os.makedirs(a.out, exist_ok=True)
    global CALLS_LOG
    CALLS_LOG = os.path.join(a.out, 'calls.jsonl')
    probs = [json.loads(l) for l in open(a.sample, encoding='utf-8') if l.strip()]
    for p in probs:  # older samples kept a pattern-matched proof's arms in the statement (8 Dec); cut them off
        k = statement_end(p['statement'])
        if k >= 0: p['statement'] = p['statement'][:k].rstrip()
    if a.limit: probs = probs[:a.limit]
    if a.only: probs = [p for p in probs if p['id'] in set(a.only.split(','))]
    have_lean = bool(os.environ.get('LEAN_PROJECT'))
    if a.validate:
        refs = {r['id']: r['ref'] for r in map(json.loads, open(a.validate, encoding='utf-8')) if r.get('ref')}
        good = []
        for p in probs:
            ok, why = checkers.check({'kind': 'lean', 'statement': p['statement'], 'preamble': p['prefix']}, f"```lean\n{refs.get(p['id'], '')}\n```", sandbox.run) if p['id'] in refs else (False, 'no reference')
            print(f"{p['bucket']:8} {'ok ' if ok else 'BAD'} {p['name']} {'' if ok else why[:150]}", flush=True)
            if ok: good.append(p['id'])
        open(os.path.join(a.out, 'valid-ids.txt'), 'w').write('\n'.join(good) + '\n')
        print(f'{len(good)} of {len(probs)} reference proofs pass')
        return
    if a.recheck:  # check saved replies again with today's checker (no brain); every try counts, as in the run
        byid = {p['id']: p for p in probs}
        rows = [json.loads(l) for l in open(a.recheck, encoding='utf-8')]
        with open(os.path.join(a.out, 'recheck.jsonl'), 'w', encoding='utf-8') as out:
            for r in rows:
                p = byid[r['id']]; ans = {'kind': 'lean', 'statement': p['statement'], 'preamble': p['prefix']}
                res = [checkers.check(ans, t['reply'], sandbox.run) if 'reply' in t else (False, t.get('error', '')) for t in r['tries']]
                r2 = {'id': r['id'], 'bucket': r['bucket'], 'name': r['name'], 'was_final': r['final'],
                      'first': bool(res and res[0][0]), 'final': any(ok for ok, _ in res), 'why': [w[:200] for _, w in res]}
                out.write(json.dumps(r2, ensure_ascii=False) + '\n'); out.flush()
                print(f"{r['bucket']:8} was={r['final']} now={r2['final']} {r['name']}", flush=True)
        rs = [json.loads(l) for l in open(os.path.join(a.out, 'recheck.jsonl'), encoding='utf-8')]
        for b in BUCKETS:
            x = [r for r in rs if r['bucket'] == b]
            if x: print(f"| {b} | {len(x)} | was {sum(r['was_final'] for r in x)} | now {sum(r['final'] for r in x)} | first try now {sum(r['first'] for r in x)} |")
        return
    if a.check_effort:
        q = [{'role': 'user', 'content': 'Is 1001 a prime number? Answer yes or no.'}]
        words = {e: len(ask(a.url, q, 4000, e or None)[1].split()) for e in (a.effort, a.plan_effort, '', 'xhigh')}
        print('effort check (thinking words): ' + ', '.join(f'{e or "default"} {n}' for e, n in words.items()), flush=True)
        if not (words[a.effort] < words[''] and words[a.plan_effort] < words['']) or (a.effort == 'off' and words['off'] > 0):
            sys.exit('effort check failed: a setting is not taking effect; hold the run')
    valid = os.path.join(a.out, 'valid-ids.txt')
    if os.path.exists(valid):
        keep = set(open(valid).read().split())
        probs = [p for p in probs if p['id'] in keep]
    done = {json.loads(l)['id'] for l in open(os.path.join(a.out, 'answers.jsonl'), encoding='utf-8')} if os.path.exists(os.path.join(a.out, 'answers.jsonl')) else set()
    with open(os.path.join(a.out, 'answers.jsonl'), 'a', encoding='utf-8') as out:
        for i, p in enumerate(probs):
            if p['id'] in done:
                continue
            plan, plan_think = '', ''
            if a.level == 'minimus':  # solo-effort.js Low: thinking off for everything, no effort line
                msgs = [{'role': 'system', 'content': SYSTEM}, {'role': 'user', 'content': prompt(p)}]
            else:  # Medium: soloPrompt line, thinking on to plan, off for the doing
                sysm = SYSTEM + ' Effort is Medium: the user wants a thought-through answer. Plan first, then do the steps.'
                plan_q = [{'role': 'system', 'content': sysm}, {'role': 'user', 'content': prompt(p) + '\n\nFirst, plan only: in at most five short numbered steps, how will you prove it? No Lean code yet.'}]
                try:
                    plan, plan_think = ask(a.url, plan_q, 2000, a.plan_effort or None)
                except Exception:
                    pass
                msgs = plan_q + [{'role': 'assistant', 'content': plan}, {'role': 'user', 'content': 'Now write the whole theorem with its proof in one ```lean block.'}]
            ans = {'kind': 'lean', 'statement': p['statement'], 'preamble': p['prefix']}
            tries = []
            for r in range(a.rounds if have_lean else 1):
                t0 = time.time()
                try:
                    reply, think = ask(a.url, msgs, a.max_tokens, a.effort or None)
                except Exception as e:
                    tries.append({'error': f'{type(e).__name__}: {e}'}); break
                beat()
                ok, why = checkers.check(ans, reply, sandbox.run) if have_lean else (None, 'not checked: no LEAN_PROJECT')
                tries.append({'reply': reply, 'thinking_words': len(think.split()), 'secs': round(time.time() - t0, 1), 'pass': ok, 'why': why})
                if ok or not have_lean:
                    break
                msgs += [{'role': 'assistant', 'content': reply}, {'role': 'user', 'content': f'Lean says: {why}\nFix the proof and reply with the whole theorem in one ```lean block.'}]
            rec = {'plan': plan, 'plan_thinking_words': len(plan_think.split()), 'id': p['id'], 'bucket': p['bucket'], 'paper': f"{p['period']}/{p['paper']}", 'name': p['name'],
                   'ref_lines': p['ref_lines'], 'first': tries[0].get('pass') if tries else None,
                   'final': any(t.get('pass') for t in tries), 'tries': tries}
            out.write(json.dumps(rec, ensure_ascii=False) + '\n'); out.flush()
            print(f"{i + 1}/{len(probs)} {p['bucket']:8} first={rec['first']} final={rec['final']} {p['name']}", flush=True)
    rows = [json.loads(l) for l in open(os.path.join(a.out, 'answers.jsonl'), encoding='utf-8')]
    lines = ['# Lean trial', '', f'Problems: {len(rows)}. Checked with Lean: {"yes" if have_lean else "no"}. Rounds: {a.rounds}. Effort: {a.level.capitalize()} (reasoning_effort {"plan " + (a.plan_effort or "default") + ", " if a.level == "medius" else ""}doing {a.effort or "default"}).', '',
             '| Bucket | Problems | Right first try | Right after Lean feedback |', '|---|---|---|---|']
    for b in BUCKETS:
        rs = [r for r in rows if r['bucket'] == b]
        if rs:
            lines.append(f"| {b} | {len(rs)} | {sum(1 for r in rs if r['first'])} | {sum(1 for r in rs if r['final'])} |")
    why = Counter((r['tries'][-1].get('why') or r['tries'][-1].get('error') or '')[:50] for r in rows if r['tries'] and not r['final'])
    lines += ['', 'Most common last failure:', ''] + [f'- {n} x {w}' for w, n in why.most_common(6)]
    open(os.path.join(a.out, 'RESULT.md'), 'w', encoding='utf-8').write('\n'.join(lines) + '\n')
    print('\n'.join(lines))


if __name__ == '__main__':
    main()

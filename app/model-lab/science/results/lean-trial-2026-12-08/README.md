# Lean trial, 7-8 Dec 2026 (rental, one A40 46 GB, Lamplight e8a2bcb2)

Brain: uncensored Qwen 4 35B-A3B IQ4_XS (sha256 57b1455a9ba1...). 70 held-out problems (heldout-lean-trial.txt;
never lessons), Lean 4.36.0 + Mathlib fc4f59e, 70 of 70 reference proofs pass. Up to 3 tries with Lean's error back.

| Bucket | Problems | Minimus | Medius added | Total |
|---|---|---|---|---|
| easy | 20 | 15 | 2 | 17 |
| medium | 20 | 5 | 7 | 12 |
| hard | 20 | 1 | 1 | 2 |
| disprove | 10 | 5 | 1 | 6 |
| all | 70 | 26 | 11 | 37 |

(After the Lean recheck below. First try alone, Minimus: 19 of 70.)

Minimus: reasoning_effort off on every call (0 thinking words, checked). Medius: plan call at low (proven: 88 and 103
thinking words against the default's 167 and 506), doing off. About 95 tokens a second, 337 brain calls.

Checker fault found after the run: 15 misses (11 Minimus, 4 Medius) were rejected as "changed the statement" only for
a dropped @[simp]/private or lemma written as theorem, and 5 statements held their proof's pattern-match arms. Both
fixed (checkers.lean_sig, lean_sample.statement_end). Recheck with Lean (npc, 8 Dec): Minimus 23 -> 26 (stepCoord_zero,
crossoverPolyESP_apply, mem_foldedHighSums), all three already solved by Medius, so the total stays 37. Medius: no
change. Nothing solved before fails now. Recheck with Lean: `python lean_trial.py --url x --sample sample.jsonl --out OUT --recheck minimus/answers.jsonl`
(and medius), LEAN_PROJECT set.

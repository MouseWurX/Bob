# lessons: a teacher model writes healing lessons, code checks every one

Two kits share the same questions, tools, checkers and row format. Every attempt is saved with its check; only the ones that pass become lessons.

| Kit | Teacher | Where it runs |
|---|---|---|
| `nemolessons-pod.sh` | the full NemoChonk on Lamplight | one A100 80 GB |
| `deeplessons-pod.sh` | DeepSeek V4.1 Flash 1214, paid API | a CPU pod; the key stays on the owner's computer |

- `write.py` asks many questions at once and runs the tool loop. `checks.py` (math, lookups, YARA, Sigma, hardening, puzzles), `sandbox.py` (Python, Lean) and `term.py` (UltraTerminal tasks without Docker, through proot) decide what passes. CVE jobs run the project's own tests, put back as they were.
- `nonet.c` cuts the network from everything the model runs. Jobs run as users of their own and can't read the answers.
- `precheck.py` proves every CVE job, Lean statement and terminal task on the pod first. What can't be judged there is left out.
- `keydoor.py` is the only program that reads the API key. It holds the spending cap, waits out the double-price hours (UTC), and saves every raw reply with its thinking and the 20 likeliest tokens. A repeated call is answered from disk. `doorcheck.py` tests it with a few real calls.
- `build/` picks the questions and drops anything close to a held-out job (`dedupe.py`). `build/mock.py` and `build/fakeseek.py` stand in for the two teachers in a free dry run (`MOCK=1`).

The question files are not in this repository. Sources: DeepMath-103K (MIT), Polaris-53K, NuminaMath-LEAN, reasoning-gym (Apache-2.0), OpenCodeInstruct (CC-BY-4.0), UltraTerminal (licence per task), PyPI releases with GitHub advisories (CC-BY-4.0), MuSiQue (CC-BY-4.0, its passages are Wikipedia, CC BY-SA). Tasks that carry a benchmark canary are left out.

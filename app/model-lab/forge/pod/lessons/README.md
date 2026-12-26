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
- `speed.py` runs before NemoChonk writes: chats that already hold thousands of tokens pick how many run at once. On Dec 23 one memory shared by 48 chats started at about 450 tokens a second and fell to about 120.
- `build/gen_defend.py` and `build/gen_secure.py` make our own security jobs: rules, hardening, log triage, access policies judged by what they let through, and unsafe functions to repair. `build/regrade.py` grades saved answers again after a checker fix (coding too, where the sandbox is set up); `build/test_math.py` holds the right and wrong answers the math check is tested on.
- `build/` picks the questions and drops anything close to a held-out job (`dedupe.py`). `build/mock.py` and `build/fakeseek.py` stand in for the two teachers in a free dry run (`MOCK=1`).

The question files are not in this repository. Sources: DeepMath-103K (MIT), Polaris-53K, NuminaMath-LEAN, reasoning-gym (Apache-2.0), OpenCodeInstruct (CC-BY-4.0), UltraTerminal (licence per task), PyPI releases with GitHub advisories (CC-BY-4.0), MuSiQue (CC-BY-4.0, its passages are Wikipedia, CC BY-SA). Tasks that carry a benchmark canary are left out.

## Running two DeepSeek pods behind one door (Dec 23)

`keydoor.py --at-once N` is how many calls run at the same time for every pod together; writing a number in `OUT/at-once.txt` changes it while it runs. One door with one `OUT` holds the whole spend, so two pods can't pass the cap between them. A pod ends by itself about 10 minutes before the double-price hours and says how many questions still wait; the same commands with the same output folder carry on.

DeepSeek sends an empty thinking field for some steps and refuses the next call when that field is not sent back, so `write.py` always sends it back to DeepSeek.

`build/gen_blue.py` makes ten more kinds of blue-team job (incident timelines, which machine held an address, stolen accounts, patch lists, access reviews, ransomware clean-up). Every answer is exact and compared by code.

Terminal tasks: some checkers call pytest though their image has none, so the kit puts a copy into those images. Files that a task's own setup made under `/usr` or `/opt` can be changed, as in Docker. `IMAGE_MB` skips images over that many MB, and each image is deleted after the last task that needs it.

## Lookup lessons with exact answers (`looks/`, Dec 23)

Our programs make the question, the library entries and the right answer; the teacher only writes the worked answer. Five cases: the library holds it all, holds part, holds nothing, disagrees with itself, or carries a planted instruction.

- `gen_wiki.py` walks Wikipedia's links (fact box to article to fact box, up to four entries). `gen_own.py` invents whole small worlds, so nothing can be known from memory. `gen_docs.py` reads the PostgreSQL and Node.js manuals.
- `looks.py` is the search and the judge: every entry the answer rests on must have been found and named, and the answer line must match. `test_looks.py` holds its known cases and tries right and altered answers on every question.
- `wikidump.py` and `wikidb.py` get Wikipedia, `build.sh` makes the set (about a minute), `join.py` keeps drift-test articles and held-out questions out, `kit.sh` packs the kit without the held-out file.
- `run.py` runs the kit on the owner's own computer, no pod needed. `--first 200` tries a mixed sample.

Sources: English Wikipedia, 13 May 2026, from wikimedia/structured-wikipedia (CC BY-SA 4.0, kept in its own file; each lesson lists titles and revisions), PostgreSQL manuals (PostgreSQL Licence), Node.js 22 docs (MIT), our own made-up facts (CC0).

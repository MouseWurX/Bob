# lessons: a teacher model writes healing lessons, code checks every one

Two kits share the same questions, tools, checkers and row format. Every attempt is saved with its check; only the ones that pass become lessons.

| Kit | Teacher | Where it runs |
|---|---|---|
| `nemolessons-pod.sh` | the full NemoChonk on Lamplight | one A100 80 GB |
| `deeplessons-pod.sh` | DeepSeek V4.1 Flash 1214, paid API | a CPU pod; the key stays on the owner's computer |
| `buglessons-pod.sh` | the same, on real bugs in real projects | CPU pods, one for each part (`SHARD`) |
| `skilllessons-pod.sh` | the same, on terminal jobs made from public agent skills | a CPU pod |
| `nanofix-pod.sh` | real bugs, written by our own WickTrim file on the pod's card and compared with DeepSeek on the same jobs (`compare.py`); the model is a setting, `nanofix-model.json` | one 48 GB card |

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

## Real bug fixes (`buglessons-pod.sh`)

A job is a public project as it was before a bug was fixed, with the tests that came with the fix. `bug.py` proves it on the pod right before its chat: the named tests fail before the project's own fix and pass after it. A job that can't be proven there is left out and no DeepSeek money goes to it (`left-out.tsv`). The model's change is taken out as a diff, without anything it did to tests, and put on a fresh copy, where the tests decide. A change to the build or test setup that the real fix didn't need fails.

Jobs come from SWE-rebench V2.1 and V2 (Nebius, CC-BY-4.0; its scripts MIT). `build/pick_bugs.py` drops repositories and wording found in public tests, our own held-out jobs, unclear reports and licences that aren't permissive. `build/make_bugs.py` writes each job's small folder, `build/prove_bugs.py` proves jobs under Docker, `build/pack_bugs.py` makes the parts, and part 1 is a small pilot. `build/mock_bugs.py` stands in for the teacher in a dry run: one right answer and several wrong or cheating ones.

Limits: no network at all, so projects whose tests or build tools need even local connections are left out (Gradle, .NET's test runner, web servers). Docker Hub gives one address 100 images in 6 hours, so a part holds at most 95 jobs.

The boxes run on proot 5.4 (from Ubuntu's archive, needs 24.04) with `oldcalls.c` in front, and the setup step tests them with `heap.c` before anything else. Three faults came out of the first runs:

- proot 5.1 does not know some newer file calls such as statx, so those looked at the pod's own folders. Node could not find its own files. `oldcalls` answers "not implemented" and programs use the older call.
- proot can say a program's heap grew when the memory is not there. Rust, Swift and PHP crashed in malloc. `oldcalls` refuses that one call, and malloc takes its memory another way.
- proot 5.4's fast mode turned no paths at all when we tried it, so `term.py` sets `PROOT_NO_SECCOMP=1`. Test a box with a root of its own, never with `-r /`, or this doesn't show.

`term.py` uses these when `OLDCALLS` and `PROOT` name the built programs. The other kits don't set them yet.

In the pilot 13 of 13 jobs that could be set up were fixed on the first try, for about one cent each. In the next 269 jobs, 191 could be set up and 175 of those were fixed, for 1.5 cents a good lesson.

Three things to keep when packing more jobs:

- Give the slow languages (Elixir, Julia, Kotlin, Swift) an early `span`, so a long job never runs alone at the end of a rented hour.
- `OWN_BLOBS=1` deletes an image's packed copy once it is unpacked, and `DISK_WAIT` waits for free disk instead of dropping the job. Without them 11 jobs were lost to a full disk.
- `--tail` ends the run once the queue is empty and the machine has stood idle for 15 minutes in all. Before, one or two slow chats held each pod for its last 45 minutes, half the rent.

For the high-value batch: `pick_bugs.py` (once for V2.1, once for V2), then `choose.py` (security, critical, major, regression and performance bugs, by the job list's own labels), `pin.py` (image digests), `mktask.py` and `pack_value.py`. Projects used by public tests are out, Python ones included.

## C and C++ memory bugs (crash.py)

From [ARVO](https://huggingface.co/datasets/n132n132/ARVO) (BSD-2-Clause), which rebuilds bugs that OSS-Fuzz found. The input must crash the project just before its own fix and run clean after it, in our box. The model's change must also hold on up to 150 near inputs, so hiding the one crash is not enough, and it may not touch the fuzz target, the build files or the memory checks. `pick_crash.py` leaves out CyberGym's projects and those of other public tests; `pack_crash.py` packs. MemorySanitizer jobs can't run here: its fixed memory layout clashes with where proot puts programs.

## Fixes from big projects (mined.py)

`mine.py` lists merged fixes that changed source and tests together. The pod clones the project once, makes one Linux with the build tools, puts the project at the commit before the fix with the fix's tests added, and proves the job like any other. A project needs one entry in `mined.R`: packages, build line, test lines and how to read them. There are four now: SQLite, llama.cpp on the processor, llama.cpp with Vulkan on Mesa's software driver (no card needed) and llama.cpp with CUDA (needs an NVIDIA card; not run yet).

## Terminal jobs from agent skills (`skilllessons-pod.sh`)

After [Skill2Env](https://arxiv.org/abs/2612.31936) (NVIDIA; code Apache-2.0): a public agent skill becomes a terminal job with starting files, a checker and a solution. We don't make the jobs, we use NVIDIA's finished ones: the easier set on Harbor Hub, `harbor download skill2env/skill2env-lite` (1,508 jobs). `build/pack_skill.py` picks from it: only jobs whose source skill is MIT or Apache-2.0, an even mix of kinds, one job a skill. The teacher sees the job, not the skill or its rubric.

Licence: NVIDIA's README calls the jobs "open licensed" but names no licence, on the Hub either. Don't publish lessons made from them until it does. NVIDIA says the published set was written with Kimi K3. The 100 jobs in `FineEnvs/repo2rlenv-skill2env` also work in our boxes (98 of 100), but OpenAI models wrote them, so we don't use them.

Their checkers have known gaps ([issue 1](https://github.com/NVlabs/Skill2Env/issues/1)): some trust files the solver can change. The checker is not in the box while the teacher works, and `write.py` turns down a chat that goes near it, but read a sample of the passes by hand.

First real batch (Dec 24, DeepSeek V4.1 Flash 1214): 90 of 110 jobs worked on the pod, 74 were finished, 26 passed. The answers cost $1.36, the pod $0.23. Another $0.63 went to chats that `write.py` threw away once the key program said the cap was near; it now waits inside the chat and starts no job the money left can't finish, and `sum.py` prints any such gap. Playing the saved chats again gave the same verdict on all 65 we could rebuild. Of 41 misses, 33 had at least 60 % of their marks: a pass needs every mark full. Three of the misses we read were refused over something the job doesn't state clearly (a `max-width: 599px` where the text says "below 600 px").

`term.py prep` proves every job on the pod before the door is used. A checker may give several marks; only full marks on all of them pass.

`NET_SETUP=1` runs a job's Dockerfile steps before its first COPY once, with internet, and shares the result between jobs that start the same way. Nothing of the job is in the box at that point, and everything after it has no network. Read those steps before packing a new source, because they run on the pod with internet.

Two limits of this kind of lesson, both from the paper: training on a teacher's runs did not help their models (Qwen3.8 27B went from 49.4 to 45.8 on Terminal-Bench 2.1, Qwen3.5 4B from 18.7 to 3.4), and the gain came from reinforcement learning on the jobs. So test a heal with and without these lessons before making many.

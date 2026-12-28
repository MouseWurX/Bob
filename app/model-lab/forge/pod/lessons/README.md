# lessons: a teacher model writes healing lessons, code checks every one

Two kits share the same questions, tools, checkers and row format. Every attempt is saved with its check; only the ones that pass become lessons.

| Kit | Teacher | Where it runs |
|---|---|---|
| `nemolessons-pod.sh` | the full NemoChonk on Lamplight | one A100 80 GB |
| `deeplessons-pod.sh` | DeepSeek V4.1 Flash 1214, paid API | a CPU pod; the key stays on the owner's computer |
| `buglessons-pod.sh` | the same, on real bugs in real projects | CPU pods, one for each part (`SHARD`) |
| `skilllessons-pod.sh` | the same, on terminal jobs made from public agent skills | a CPU pod |
| `shelllessons-pod.sh` | our own PowerShell and Bash jobs, short to many steps | a CPU pod |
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

## Lookup lessons with exact answers (`looks/`, Dec 23)

Our programs make the question, the library entries and the right answer; the teacher only writes the worked answer. Five cases: the library holds it all, holds part, holds nothing, disagrees with itself, or carries a planted instruction.

- `gen_wiki.py` walks Wikipedia's links (fact box to article to fact box, up to four entries). `gen_own.py` invents whole small worlds, so nothing can be known from memory. `gen_docs.py` reads the PostgreSQL and Node.js manuals.
- `looks.py` is the search and the judge: every entry the answer rests on must have been found and named, and the answer line must match. `test_looks.py` holds its known cases and tries right and altered answers on every question.
- `wikidump.py` and `wikidb.py` get Wikipedia, `build.sh` makes the set (about a minute), `join.py` keeps drift-test articles and held-out questions out, `kit.sh` packs the kit without the held-out file.
- `run.py` runs the kit on the owner's own computer, no pod needed. `--first 200` tries a mixed sample.

Sources: English Wikipedia, 13 May 2026, from wikimedia/structured-wikipedia (CC BY-SA 4.0, kept in its own file; each lesson lists titles and revisions), PostgreSQL manuals (PostgreSQL Licence), Node.js 22 docs (MIT), our own made-up facts (CC0).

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

## Many fixes from one project (hist.py) and planted mistakes (plant.py)

Two cheaper kinds that share one ready-made image, so its set-up is paid for once. `build/pack_hist.py` packs both.

- `hist.py`: the project's own old fixes. The project goes to the commit of the fix, keeps the image's package files, and the fix's source change is taken out again while its tests stay. A job counts only if a test fails without the fix and passes with it, and at least half of the checks hold.
- `plant.py`: one small mistake that we put into real, tested code (a flipped comparison, an off-by-one, a forgotten line). It counts only if a named test notices it and at most three in ten tests break. No two come from the same few lines. These are always labelled as planted in `source` and `planted`.

The writer ends the run with code 6 when the door has not answered for 10 minutes (`--lost`), so a pod that lost its laptop doesn't keep costing money.

## Proving jobs before any lesson is paid for (`proofs-pod.sh`)
Setting a project up costs far more than one more job in it, so `prove.py` sets each project up once and tries many jobs in that one box: old fixes from its history and small planted mistakes. `prove_all.py` does many projects at once. It needs no DeepSeek money, no door and no key.

- A job holds when the same tests fail in all three runs with the bug and pass with the fix. The change must touch the planted file.
- Before that, the healthy code runs three times calmly and 5 to 8 times on two cores kept busy. A test that fails once there is dropped with every job that leaned on it. Three calm runs are not enough: one Clojure project's database test passed 26 of 26 quiet runs and failed 2 of 3 crowded ones, which made the judge refuse right answers.
- Some projects' test names can't be read. If the output says how many tests ran, the whole run counts as the one test, and a mistake counts only while at least half of the tests still run, so a build that breaks is never taken for a caught bug.
- Up to five source files are broken outright first. If no test notices, the tests don't build that source, and the project is dropped at once.
- SWE-rebench V2.1 images hold their packages far more often than V2 ones: take V2.1 where a project is in both.
- `build/pack_proven.py` turns proven jobs into parts for `buglessons-pod.sh`. It leaves out jobs without the crowded runs, fixes a lesson was written for already, anything like our own held-out jobs, and every project in the list given with `--apart`, which is kept back for a held-out test. There the writing kit only makes the box; the first job of an image is run once to see that the image works.
- When the judge refuses a proven job's change it runs the tests again. If a test changes its mind the answer is "random tests, no verdict", never a pass. The test log is kept in `OUT/judge-logs`.
- Ready-made images run out quickly for the thin languages. `build/pack_own.py` packs any project that needs no set-up beyond a base many share: the project comes as a git bundle, the base as `data/own/NAME` (`base.json` names a public image, `files/` is added to it). Lua: Neovim plugins with plenary specs, all on one start file (`build/own/`); about 6 in 10 run as they are. Dart: plain packages, whose packages are fetched once and packed beside the bundle. Each base is built once per rented machine. C and C++: a plain compiler and CMake (`build/own/base-c.json`), for projects whose `make` or `ctest` needs nothing else; `build/read_c.py` reads the test names, and for a program that counts its failures but still ends with 0, the count. Before planting in a file, the prover breaks it outright once, so files the tests never build cost one run, not many.
- C and C++ projects often fetch a test library while they build. `build/own/c-libs.sh` gets twelve of them from their own repositories (their source in `/own/src`, the ones that build also installed in `/own/prefix`), and `build/own/pick_c.py` points CMake at those copies and takes the projects that need nothing else. Most still drop out within a minute because they need something more, so expect jobs from about 1 project in 10.
- Swift: the base holds whole git copies of about 60 packages (`build/own/swift-packages.txt`, `swift-repos.sh`), and git's `insteadOf` sends every GitHub address there, so a project gets whichever version it asks for with no network. `build/read_swift.py` reads XCTest and Swift Testing. Don't pass `--disable-index-store`: without the index, Swift on Linux finds no XCTest tests. A build in our box now and then fails with "invalid access" on a file it may write (seen a few times on a crowded machine, cause not found), so the test command tries again when it sees that.
- Dart: `dart-get.sh` fills one package folder with what all projects ask for, `pick_dart.py` lists the packages that got theirs, and `dart pub get --offline` picks the versions in the box, before every run, because an old commit may ask for others. The packages' own tests, examples and shell scripts are left out of the base. Flutter projects can't run here. When a project's tests sit in one package of several, the prover plants only in that package.
- Elixir and Julia share a base of packages too (`build/own/`: `scan_thin.py` finds projects with real tests and what they need, `pick_*.py` takes those the base covers, `mkbase.sh` and `mkkit.sh` build the base and the kit; `OWN` and `WORK` in them stand for your working folders). Julia: 87 packages from GitHub, compiled once, and each project borrows the base's Manifest. Its compiled packages are only used while the source files keep their time, so `base.json` can set it (`times`). Elixir: 94 packages from GitHub at tags that build on 1.16, plus empty stand-ins for tools the tests never use (credo, dialyxir and the like); projects run with `--no-deps-check` and `--no-prune-code-paths`.
- Settings: `SHARD`, `PROVE_SECS`, `EACH_SECS` (per kind and project), `PLANT` and `OLD` (most jobs per project), `HEALTHY` and `BUSY` (the crowded runs).
- Not yet run on a rented pod. Leaves out projects whose tests take over a minute.

## Fixes from big projects (mined.py)

`mine.py` lists merged fixes that changed source and tests together. The pod clones the project once, makes one Linux with the build tools, puts the project at the commit before the fix with the fix's tests added, and proves the job like any other. A project needs one entry in `mined.R`: packages, build line, test lines and how to read them. There are four now: SQLite, llama.cpp on the processor, llama.cpp with Vulkan on Mesa's software driver (no card needed) and llama.cpp with CUDA (needs an NVIDIA card; not run yet). Some rented machines may not make device files; then plain files stand in while packages are installed, and the boxes still get the pod's real ones. A part that needs a card asks the card for an answer as the model's user, inside a box, before anything big is fetched.

## Outside bug fix jobs (seed.py, not run on a rented pod yet)

`build/pack_seeds.py` packs jobs from the public dataset [bug-fix-jobs](https://huggingface.co/datasets/MouseWurX/bug-fix-jobs) for the same writer. The model gets the report and the project before the fix; the hidden tests and the answer stay in a folder only root can read and go into a fresh copy after the chat. It refuses the dataset's test split and any project on an `--apart` list. 24 jobs were packed and proven in the boxes on our own machine: their hidden tests fail before the fix and pass after it.

- `build/own/base-seed-*.json` name the public images the tool sets are made of; `own` images may now add folders from other images (`also`), leave some out (`drop`) and make links.
- `build/seed_kit.py` puts the kit together: only the programs it uses, and the question it pays for. `kit-common/make-kit-zip.sh` then starts it bare; `build/bare/` holds the pretend DeepSeek for that.
- `FIRST=id,id` writes those chats first. `first_look.py` ends the run there if a chat lacks its thinking, its tool results or its closing answer.
- Programs run under ptrace in the boxes, where the leak checker can't work, so it is off for C and C++. Try the passing fixes again in Docker with it on.

## Our own PowerShell and Bash jobs (`shelllessons-pod.sh`)

We had almost no PowerShell lessons, so these jobs are ours: a prompt, starting files, checks written as data, a solution and wrong tries, one JSON line a job (`shell.py` says how). The jobs themselves are not in this repository.

- PowerShell jobs run in Microsoft's own PowerShell 7.4 image with every Unix tool taken out, so what works there works on Windows. Some checks also refuse syntax that Windows PowerShell 5.1 doesn't know. Not covered: anything only a real Windows has (services, registry, event log, scheduled tasks, permissions). Jobs on those use files exported from them.
- The checks run from outside the box, so nothing in it can answer for them. Scripts are also run on inputs the prompt never showed, in a clean folder.
- `shell.py prove JOBS OUT` keeps a job only if doing nothing fails, our solution passes and every wrong try fails. The kit does that on the pod before the first paid call and stops if fewer than 8 in 10 jobs hold.
- A command that only writes a file is refused, with the words Lightsmith uses, so no lesson shows a command the app would turn down.
- Free dry run at home, with Docker: `DOCKBOX=1 python3 shell.py prove ...` (`build/dockbox.py`), and `build/fakeseek.py` with `build/mock.py` plays DeepSeek.
- Tested with a pretend DeepSeek only. No real model has done these jobs yet, so how hard they are is not known.

## Terminal jobs from agent skills (`skilllessons-pod.sh`)

After [Skill2Env](https://arxiv.org/abs/2612.31936) (NVIDIA; code Apache-2.0): a public agent skill becomes a terminal job with starting files, a checker and a solution. We don't make the jobs, we use NVIDIA's finished ones: the easier set on Harbor Hub, `harbor download skill2env/skill2env-lite` (1,508 jobs). `build/pack_skill.py` picks from it: only jobs whose source skill is MIT or Apache-2.0, an even mix of kinds, one job a skill. The teacher sees the job, not the skill or its rubric.

Licence: NVIDIA's README calls the jobs "open licensed" but names no licence, on the Hub either. Don't publish lessons made from them until it does. NVIDIA says the published set was written with Kimi K3. The 100 jobs in `FineEnvs/repo2rlenv-skill2env` also work in our boxes (98 of 100), but OpenAI models wrote them, so we don't use them.

Their checkers have known gaps ([issue 1](https://github.com/NVlabs/Skill2Env/issues/1)): some trust files the solver can change. The checker is not in the box while the teacher works, and `write.py` turns down a chat that goes near it, but read a sample of the passes by hand.

First real batch (Dec 24, DeepSeek V4.1 Flash 1214): 90 of 110 jobs worked on the pod, 74 were finished, 26 passed. The answers cost $1.36, the pod $0.23. Another $0.63 went to chats that `write.py` threw away once the key program said the cap was near; it now waits inside the chat and starts no job the money left can't finish, and `sum.py` prints any such gap. Playing the saved chats again gave the same verdict on all 65 we could rebuild. Of 41 misses, 33 had at least 60 % of their marks: a pass needs every mark full. Three of the misses we read were refused over something the job doesn't state clearly (a `max-width: 599px` where the text says "below 600 px").

`term.py prep` proves every job on the pod before the door is used. A checker may give several marks; only full marks on all of them pass.

`NET_SETUP=1` runs a job's Dockerfile steps before its first COPY once, with internet, and shares the result between jobs that start the same way. Nothing of the job is in the box at that point, and everything after it has no network. Read those steps before packing a new source, because they run on the pod with internet.

Two limits of this kind of lesson, both from the paper: training on a teacher's runs did not help their models (Qwen3.8 27B went from 49.4 to 45.8 on Terminal-Bench 2.1, Qwen3.5 4B from 18.7 to 3.4), and the gain came from reinforcement learning on the jobs. So test a heal with and without these lessons before making many.

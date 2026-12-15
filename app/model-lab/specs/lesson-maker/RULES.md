# Lesson maker: raw security/code records into checkable lessons

Status: **not ready** (`ready: false`). This is the spec; the Lab program and the sandbox runners are not built yet.
Nothing here runs by default.

## What it is, and where it sits

The lesson maker is a step that runs **before** the [lesson scorer](../lesson-scorer/RULES.md). The scorer judges
lessons we already have; the lesson maker turns raw material into lessons in the first place, and throws away the
material that cannot become one.

Most security and code datasets we find are prose: an essay answer, a methodology walk-through, a retelling of a real
breach. By our rule a training **lesson** needs a **checkable answer** (a compiler, a test, a rule that parses, a proof,
or a record we can look up). Prose has no checkable answer, so it is seed or evaluation material, not a lesson. The
lesson maker is the thing that sorts one from the other, and where a record does carry a checkable artifact, it runs
that artifact's own checker to confirm the reference answer before we ever train on it.

Three outputs:

1. **Lessons** (training-eligible): a task with a checkable answer and a recorded check result, handed to the lesson
   scorer. The scorer's rule R1 (code check) reads the result we attach.
2. **Seed / eval**: records with no checkable answer, kept as evaluation prompts or as topic seeds for generating our
   own tasks. Never fed in as training answers.
3. **Knowledge-library entries**: facts (incident write-ups, CVE descriptions) routed to the lookup, not the weights,
   per the owner's rule that facts are looked up at run time.

## The checkability tiers (how each record is sorted)

Every input record lands in exactly one tier. The tier decides its fate.

| Tier | Test | Example input shapes | Fate |
|---|---|---|---|
| **A - self-checking** | The record carries code plus an analyzer verdict, and both the broken and fixed state can be checked offline with no live target. | Smart-contract vuln (`input` = Solidity + exploit + Slither output; `output` = fix). Detection-rule sets whose rule we only need to *parse/compile* (Sigma, YARA, Snort, Zeek). | **Lesson.** Run the checker (below). Keep only if the reference passes. |
| **B - checkable with a target** | Checkable only once we stand up a disposable target app or service; then "PoC works / fix blocks" is a real gate. | API-vuln records (BOLA, GraphQL introspection) with HTTP traces but no runnable server. | **Lesson** once a target harness exists; otherwise held as seed. |
| **C - seed / eval only** | No checkable answer; a single synthetic voice or a methodology essay. | Prose question/answer sets, API how-to walk-throughs. | **Seed / eval.** Never a training answer. May be mined for question templates. |
| **D - facts** | A retelling of a real event or a record of fact. | Incident analyses, raw CVE/NVD descriptions. | **Knowledge library.** Not weights. Flag for factual drift; verify before storing. |

Rules that make the sort safe:

- **Validity is not efficacy.** A detection rule that *parses* (tier A) is not proven to *catch* the attack. We keep
  the validity gate as the lesson check, and only claim efficacy where a target corpus or range confirms it (tier B).
- **A wrong reference is dropped, not taught.** Pasted rules and fixes are often wrong (a Sigma rule with broken
  aggregation syntax; a web-attack rule keyed on a host process channel). If the record's own checker rejects the
  record's own answer, the record is dropped, never used as a positive.
- **Facts go to lookup.** Anything whose value is "what happened" rather than "what to write" is a tier-D entry, even
  when it is wrapped in an instruction/answer shape.

## What a lesson looks like

A tier-A or tier-B lesson is emitted in our lesson format with the check result attached, so the scorer can read it:

- `task`: the prompt the student sees (for example "this contract has a reentrancy bug; return a fixed version" or
  "write a Sigma rule that detects T1003.001 LSASS access").
- `reference`: the known-good answer, already confirmed by the checker.
- `check`: `{ "kind": "<checker>", "target": "<tier>", "passed": true, "log": "<trimmed checker output>" }`.
- `source`: dataset id and record id, plus a made-date, for the scorer's never-train and provenance guards.
- `category`, `mitre`/`swc`/`owasp` tags carried through for coverage reporting.

The student's own answer at training/eval time is graded by **re-running the same checker** on it, not by string match
to the reference. That is what makes the lesson gradeable more than once.

## Checkers (per artifact type)

Each runs in the sandbox (below). Each returns pass/fail plus a trimmed log.

- **Solidity**: `solc` must compile; `slither` must report the target vulnerability on the broken version and report it
  clean on the fixed version. Optional second gate: a Foundry/Echidna test on a local throwaway EVM showing the exploit
  no longer drains the (fake) funds.
- **YARA**: `yarac` compiles the rule; optional match test against a benign fixture and a marked sample fixture.
- **Sigma**: parse against the Sigma schema (pySigma); optional convert-to-backend check.
- **Snort / Suricata**: the engine loads the rule in test mode without error.
- **Zeek**: `zeek -a` / policy-parse of the script.
- **Generic code**: language compiler/linter plus any unit test shipped with the record; patch-and-test lessons apply
  the diff and run the test.

A record whose artifact has no checker we trust is demoted to tier C.

## Sandbox policy (hard rules)

Checkers run code, so containment is part of the spec, not an afterthought. Three target tiers:

1. **Static (default for most signal).** `solc`, `slither`, `yarac`, Sigma/Snort/Zeek parse. These only read and report;
   no attack executes, no network, nothing persists. Safe anywhere.
2. **Ephemeral container (default for execution).** A throwaway container per run, torn down after. No network egress,
   no credentials, no mounted secrets, no access to the owner's machines. Reproducible; Windows event logs are
   synthesized or replayed rather than run on real Windows.
3. **Isolated hardware (optional).** A dedicated single-board target (such as a Raspberry Pi) for the few tasks that
   want real metal and real Linux behaviour (auth-log brute-force detection, a honeypot sink, hosting a disposable
   vulnerable app). Condition: its own isolated network segment with **no route to the LAN or the internet**, reimaged
   to a known snapshot between runs. ARM Linux, so none of the Windows- or x86-only material runs here; it is a
   supplement, never the main checker.

Network rule for any task that assumes connectivity: **mock, record, or drop**, in that order.

- **Mock**: point the record's placeholder hostnames at a local responder on loopback; the task sees a live server, the
  firewall still blocks the real world. Disposable vulnerable apps run on `127.0.0.1`.
- **Record**: where a specific external response is needed, capture it once and replay it offline (VCR-style), so every
  run is identical and air-gapped.
- **Drop**: if a task's success genuinely depends on a real, changing external service, it is a bad lesson
  (non-reproducible) and is dropped.

No task ever reaches a real external address. Any live URL in a record is scrubbed or redirected before a run.

## Defensive framing

- **Train the defensive side.** The gradeable answer is always a defence: a fix, a detection rule, a hardening diff, an
  analysis that identifies the flaw. The attacker/exploit text is kept only as context for the task, trimmed to what the
  defence needs.
- **Never execute offensive scripts.** Brute-force loops, port scans, credential-dumping, ransomware steps and the like
  are not run. For those records we only validate the *detection* artifact.
- **Scope.** Textbook, named-tool attacker context (the kind already in public security training) is in scope as
  context. Novel weaponization, working malware, and evasion tooling are out of scope and are not emitted as lessons.
- **Publishing.** A model trained this way should be publishable; the defensive framing and the no-execute rule keep it
  so. A change to this scope is its own decision, not the lesson maker's to make.

## Guards (shared with the lesson scorer)

- **Never-train / made-date**: carried from the scorer; a record from a poisoned or held-out set is dropped at intake.
- **Overlap**: tasks are hashed and checked against the held-out test sets and the 65 held-out jobs before training.
- **Dedup**: near-duplicate records (same CWE/SWC, same template) are collapsed so one template does not dominate.
- **License**: each source's licence is recorded at intake; a record is training-eligible only if its licence allows
  it. Permission granted directly by an author is recorded with its evidence.

## Input adapters

An adapter maps a dataset's own field names onto the tier test and the checker. One adapter per shape; new shapes add a
new adapter, not new core logic. Shapes seen so far, with their tier:

- `{scenario, instruction, input (Solidity+exploit+Slither), output (fix), metadata{swc}}` -> tier A (Solidity checker).
- `{attack_pattern, how_to_detect, detection_rules{sigma,yara,snort,zeek,...}, mitre_attack}` -> tier A (rule-parse
  checkers), detect side only.
- `{scenario, input (HTTP traces/schema), output (PoC+remediation), metadata{owasp_api}}` -> tier B (needs target app).
- `{system, user, assistant}` single-voice prose, and `{Instruction, Input, Output}` how-to -> tier C.
- `{scenario, input (incident facts), output (summary+MITRE)}` and raw CVE/NVD records -> tier D (knowledge library).

## What Lightsmith builds, what Models provides

- **Models (this folder)**: the tier rules, the checker list and their pass/fail contracts, the adapters, the lesson
  output format, the sandbox and network policy.
- **Lightsmith**: the Lab screen and job that run the adapters and checkers, the ephemeral-container runner, and the
  optional isolated-hardware target. Follows the recipe contract like the other specs.

## Open items

- A reference adapter + checker for tier A (Solidity and one rule type) to prove the pass/fail contract on a tiny set.
- The ephemeral-container runner contract (image, no-egress enforcement, teardown).
- The tier-B target-harness pattern (how a disposable vulnerable app is described and spun up on loopback).
- The knowledge-library ingest format for tier-D facts.
- A first coverage report (lessons per MITRE/CWE/SWC) once a real set runs through.

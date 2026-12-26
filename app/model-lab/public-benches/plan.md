# Public agent benchmarks: DeepSWE v1.1 + Terminal-Bench 2.1 (plan, Dec 2 evening)

the owner asked for both, and wants them as REGULAR tests next to the 65-job suite (not only for the launch video).

## Facts checked
- Terminal-Bench 2.1: 89 tasks (shell/devops/coding), Harbor CLI (`uv tool install harbor`, v0.27.0), Docker task containers,
  mostly 1 CPU / 2-8 GB each, internet needed, official per-task agent timeouts 15 min to 3+ h.
  Official harness Terminus 2. Leaderboard: 5 trials per task; community submissions CLOSED (maintainer runs only), so ours = self-run, unverified.
  Archived on Vals/Snorkel, superseded by Terminal-Bench 4.0.
  Reference: Qwen 3.8 27B 58.4% (Vals, Terminus 2, ~1.1M tokens and ~15 min per task). Top ~87-88%.
- DeepSWE v1.1 (Datacurve, Apache-2.0): 113 long-horizon tasks, 91 repos (TS 35, Go 34, Py 34, JS 5, Rust 5).
  Runner `pier` (Harbor fork): `pier run -p deep-swe/tasks --agent mini-swe-agent --model ...`, subsets via `--n-tasks N --sample-seed 0`.
  Official harness mini-swe-agent. Submission by email to Datacurve.
  Reference: Qwen3.8-27B 42.2%, Qwen3.6-27B 13.3% (unverified). Top ~74% (official board).
- Local brain: Harbor takes `--base-url http://<host>:8080/v1 --skip-model-parsing-and-provider-mapping --api-format openai_chat_completions`.
  Our own harness plugs in as a Harbor custom agent (`-a module:Class`, BaseInstalledAgent).

## Tried in the cloud container (Dec 2 evening)
- Harbor installs, Docker runs, oracle (reference answers) on 3 TB tasks: 0/3 because task containers here
  cannot reach the internet (proxy CA + no DNS). So this container is NOT a valid place for task containers. Cleaned up.

## Plan
1. Where: task containers need a normal Docker host. Regular runs: the test PC (Docker Desktop + WSL2, brain on 5070 Ti, $0, overnight).
   Rentals: brain on RunPod + task containers on Daytona or Modal (needs an account/key; RunPod pods cannot run Docker).
2. Two arms per brain: official harness (Terminus 2 / mini-swe-agent) = comparable to leaderboards; our harness (Lightsmith/Bob agent adapter) = "our stack".
3. Regular: TB 2.1 all 89 x 1 trial; DeepSWE fixed 30-task subset (seed 0). Launch video: TB x5 trials, DeepSWE all 113.
4. Brains first: stock Qwen3.6 35B (default), Heretic Qwen3.8 27B (has public reference scores), then WickTrim/Hexalisk builds.
5. Keep OFFICIAL timeouts for these two (else not comparable) - exception to our no-time-limit kit rule, flagged to the owner.
6. Oracle pass first on the run host (must be ~100%) before any brain run.

## Rough cost (guesses, unproven)
- Rental: TB one pass ~ $10-15 (H100/L40S ~4 h + sandboxes), DeepSWE 30-task ~ $10-20, full 113 ~ $30-50.
- the test PC: $0; TB one pass ~ 12-20 h at 2-3 parallel (two nights), DeepSWE 30 ~ one night.

## Our-harness adapter (design, Dec 2 evening)
- The Lab harness (bob app/model-lab do-jobs.mjs + bob-kit.mjs at ced02c1c) is built for Windows-style job worlds:
  paths neutralised to C:\Users\you, run_command boxed to node/git. Not usable as-is in a Linux task container.
- Most faithful: run real Bob headless INSIDE the task container (Harbor BaseInstalledAgent): copy a Node runtime +
  Bob's brain source in, Run hand fully on, cwd = task folder (/app), brain URL = host llama-server, one-shot entry
  (new: bob-term --once "<instruction>" or a small bench-agent.mjs that drives one Bob turn loop to its end).
- Harbor side: python class `lightsmith_agent:LightsmithAgent` passed as `-a`; logs Bob's full run as the trajectory.
- Check first on a no-internet toy task here (this container), with a tiny CPU brain, so wiring is proven at $0.

# Handoff: DeepSWE v1.1 + Terminal-Bench 2.1 as regular tests (Dec 3)

the owner (Dec 2): use both benchmarks, as regular tests next to the 65 held-out jobs, and for the launch video.
Where (the owner): brains that fit the test PC run on the test PC ($0); bigger brains on rentals, each with a cost card first.

## Done
- Research and plan: plan.md (task counts, harnesses, reference scores, costs).
- Bob adapter: bob_harbor_agent.py + bench-agent.mjs. Bob runs inside each task container (Files + Run hands,
  "work without asking", hard limits as shipped). Checked in a cloud container: toytask/ with mock-brain.py, reward 1.0.
- Cloud Claude containers can't host task containers (no internet inside them; oracle 0/3).

## Not done (next steps, in order)
1. the test PC has NO WSL2 and NO Docker Desktop (checked Dec 2 by the engine-speed work). install-docker-testpc.cmd installs both
   (one UAC prompt, then a restart) and needs the owner at the PC. It was not copied to the test PC yet (folder grant pending).
2. On the test PC: Harbor (`uv tool install harbor`), clone harbor-framework/terminal-bench-2-1, oracle pass on all 89 (must be ~100%).
   Use the device guard (the device guard folder: check.ps1 -Clean first and last). Tell the engine-speed work
   when a run starts and ends (they share the GPU).
3. Canary: 10 TB tasks, stock Qwen3.6 35B on Lamplight, two arms: terminus-2 (official) and bob_harbor_agent:BobAgent.
4. Full TB pass x1; DeepSWE 30-task subset (`pier run -p deep-swe/tasks --agent mini-swe-agent --n-tasks 30 --sample-seed 0`);
   Bob arm through pier still untested.
5. Known gap: Bob's run_command has no shell; TB tasks lean on shell pipelines. Measure in the canary.
Keep official per-task timeouts (else not comparable to the leaderboards).

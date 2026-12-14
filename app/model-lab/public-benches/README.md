# Bob on Terminal-Bench 2.1 / DeepSWE v1.1 (kit, Dec 2 evening)

Bob runs INSIDE each task's container (his own turn loop, Files + Run hands on for the task folder, "work without
asking" on, hard limits as shipped). The brain is any OpenAI-style server (Lamplight llama-server) the container can reach.

Files: bench-agent.mjs (Bob's loop on one instruction, logs every step/tool to /logs/agent/bob-run.jsonl),
bob_harbor_agent.py (Harbor agent class), toytask/ (no-internet check task), mock-brain.py (fake brain for wiring checks).

Build the kit folder on the run host (Linux or WSL2 with Docker):
  KIT=~/bob-bench; mkdir -p $KIT/bob/public
  Node 22 linux-x64 -> $KIT/node (bin/node)
  cp -r <bob>/app/src $KIT/bob/src; cp <bob>/app/public/*.js $KIT/bob/public/; cp <bob>/app/package.json $KIT/bob/
  cp bench-agent.mjs bob_harbor_agent.py $KIT/
Run (official timeouts kept):
  cd $KIT && PYTHONPATH=$KIT harbor run -p <tb21>/tasks -a bob_harbor_agent:BobAgent \
     --ae BOB_BRAIN_URL=http://<brain host>:8080 --ae BOB_EFFORT=medium -n 2 -o jobs-bob
Official-harness arm (comparable to leaderboards):
  harbor run -p <tb21>/tasks -a terminus-2 -m <name> --sm --base-url http://<brain host>:8080/v1 --api-key-name <VAR> -n 2

Checked Dec 2 in the cloud container: toy task, Bob + mock brain, reward 1.0 (Bob's run_command ran in the container).
Not yet checked: a real brain; any real TB task (cloud container's task containers have no internet); pier/DeepSWE.
Known gap to watch: Bob's run_command has no shell (program + args), while TB tasks lean on shell pipelines.

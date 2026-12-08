# Forward tune results

Results of [../fwtune.md](../fwtune.md) runs go here (report.json and a short note per run).

- Dec 8 2026: program checked end to end on a tiny made-up Qwen 3.5 dense model (Lamplight's test-llama-archs, Q2_K,
  processor only): probe, two rounds (second dropped by the paired check), final measure, PRE arm. Block-scale edits
  match the asked gain row by row to f16 rounding (0.13% worst row). Says nothing about real models.
- Next: the 4B proof on npc (`../../fwtune/run-npc.ps1`, through the npc job queue).

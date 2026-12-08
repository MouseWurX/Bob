# Qwen 4 run (6 December 2026)
Qwen 4 35B A3B (unsloth UD-Q4_K_XL) on one 16 GB RTX 5070 Ti through Lamplight llama-server, Qwen 4 thinking settings (temp 1.0, top_p 0.95, top_k 20), thinking on, first run capped at 16,000 tokens, one try each, about 95 tokens/s.
Same object briefs and kit description for both methods (exact prompts: Appendix A of the paper).

| object | method | answer? | tokens | seconds | outcome |
|---|---|---|---|---|---|
| bracket | blend | yes | 3558 | 38.9 | exact (60x40x50, holes 6.00, slot 20x6, walls 4) |
| bracket | mesh | yes | 5589 | 60.3 | exact, 304 faces |
| tree | blend | yes | 6441 | 69.2 | canopy one big blob, root mound looks like a stand |
| tree | mesh | yes | 12466 | 132.9 | best tree: leaves, twigs, roots |
| dog | blend | yes | 14827 | 156.8 | clearly a dog, smooth joints; ears/eyes faint |
| dog | mesh | no (16k cap) / yes rerun | 16000 / 8087 | 170.0 / 87.5 | cut off by my 16k cap; rerun answered but crashed: 3x3 times 4x4 matrix when tilting the ears (renders/dog_mesh_crash.txt) |
| head | blend | no (16k cap) / yes rerun | 16000 / 70482 | 166.4 / 907.7 | rerun with no limit: real face (nose, eyes, lips, ears); best head |
| head | mesh | no (16k cap) / yes rerun | 16000 / 97374 | 165.0 / 1334.5 | rerun with no limit: big lips, no real nose or eyes |

All 5 answers ran with no errors. Kit change needed: the tree's fine grid (50M points) ran out of memory, so sdf.py now works in slabs (no change to Qwen's script).

The first run's 16,000-token cap was a mistake (it cut off 3 answers mid-thinking). Reruns (same day): dog mesh at 32k (finished on its own at 8k), heads with no limit, ctx 131072.

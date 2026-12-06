# Qwen 4 run (6 December 2026)
Qwen 4 35B A3B (unsloth UD-Q4_K_XL) on one 16 GB RTX 5070 Ti through Lamplight llama-server, Qwen 4 thinking settings (temp 1.0, top_p 0.95, top_k 20), thinking on, max 16,000 tokens, one try each, about 95 tokens/s.
Same object briefs and kit description for both methods (exact prompts: Appendix A of the paper and the run notes).

| object | method | answer? | tokens | seconds | outcome |
|---|---|---|---|---|---|
| bracket | blend | yes | 3558 | 38.9 | exact (60x40x50, holes 6.00, slot 20x6, walls 4) |
| bracket | mesh | yes | 5589 | 60.3 | exact, 304 faces |
| tree | blend | yes | 6441 | 69.2 | canopy one big blob, root mound looks like a stand |
| tree | mesh | yes | 12466 | 132.9 | best tree: leaves, twigs, roots |
| dog | blend | yes | 14827 | 156.8 | clearly a dog, smooth joints; ears/eyes faint |
| dog | mesh | no | 16000 | 170.0 | ran out of room while thinking |
| head | blend | no | 16000 | 166.4 | ran out of room while thinking |
| head | mesh | no | 16000 | 165.0 | ran out of room while thinking |

All 5 answers ran with no errors. Kit change needed: the tree's fine grid (50M points) ran out of memory, so sdf.py now works in slabs (no change to Qwen's script).

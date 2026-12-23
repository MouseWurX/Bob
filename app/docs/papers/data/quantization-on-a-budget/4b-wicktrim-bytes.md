# where the bytes go: quant-IQ2_XXS.log + report-codes-wick-2.tsv
file (tensor data): 1454.02 MiB; coded set: 703.25 MiB (48.4%); outside it: 750.77 MiB (51.6%)

| where | tensor kind | count | MiB | share of file | types |
|---|---|---|---|---|---|
| coded | ffn_up.weight | 32 | 201.13 | 13.8% | TRL2 x24, TRL3 x6, TRL4 x1, TRL1 x1 |
| coded | ffn_down.weight | 32 | 184.29 | 12.7% | TRL2 x14, TRL1 x10, TRL3 x5, TRL4 x3 |
| coded | ffn_gate.weight | 32 | 170.20 | 11.7% | TRL2 x14, TRL1 x11, TRL3 x7 |
| coded | ssm_out.weight | 24 | 60.62 | 4.2% | TRL2 x9, TRL1 x9, TRL4 x3, TRL3 x3 |
| coded | attn_q.weight | 8 | 47.83 | 3.3% | TRL2 x6, TRL4 x1, TRL3 x1 |
| coded | attn_output.weight | 8 | 23.96 | 1.6% | TRL2 x6, TRL4 x1, TRL3 x1 |
| coded | attn_k.weight | 8 | 7.92 | 0.5% | TRL3 x5, TRL4 x2, TRL2 x1 |
| coded | attn_v.weight | 8 | 7.30 | 0.5% | TRL3 x5, TRL2 x2, TRL4 x1 |
| outside | attn_qkv_gate.weight | 24 | 405.12 | 27.9% | q4_K x24 |
| outside | token_embd.weight | 1 | 341.02 | 23.5% | q4_K x1 |
| outside | ssm_conv1d.weight | 24 | 3.00 | 0.2% | f32 x24 |
| either | 9 kinds under 1.0 MiB | | 1.63 | 0.1% | |

Outside the coded set and 5% or more of the file (planned by nothing): token_embd.weight 341 MiB (23%); attn_qkv_gate.weight 405 MiB (28%)

# WickBook speed plan (Dec 8 2026)

The owner's bar: WickBook must be clearly faster than stock, not just close. Speed is the point of a low-bit file.

## Where it stands (A40, Qwen3.5-4B, IQ2_XXS size, Lamplight f37a4c46)

| | stock IQ2_XXS | WickBook (WB-R) | ratio |
|---|---|---|---|
| prompt pp512, best path (MM=mmq) | 7338 +-210 t/s | 7047 +-145 | 0.96x |
| write tg128 | 191.7 | 108.4 | 0.57x |
| one-token product 17408x5120, us | 61.8 (371 GB/s) | 99.9 (219 GB/s, MV=v1) | 0.62x |

WickBook reads 4% fewer weight bytes than stock at this size, so the gap is the kernel, not the format's size.

## Why it can be faster than stock (the math)

- Per 4 weights, stock IQ2_XXS decodes: an 8-weight grid entry, a 7-bit sign index into a sign table, a 4-bit scale.
  WickBook d4b8 decodes: **one byte -> one int32 book entry (4 int8) -> one dp4a** against the int8 input. Signs and
  the rotation sit on the input (once per token), not on the weights. Less work per byte than stock.
- A d4b8 row is K/4 contiguous bytes (FORMAT.md: rows in order inside a 128-row tile), so a warp reads 16 bytes a lane
  in one coalesced load. The book is 1 KB per 128 rows: shared memory, loaded once per block.
- So a d4b8 one-token product is bandwidth-bound like q4_0, not ALU-bound like iq2_xxs. Ceiling on A40 (696 GB/s):
  at 500-550 GB/s it takes about 40-44 us on 17408x5120 against stock's 62 us.

## The plan

1. **Fast width set (format side, ours).** Files that use only 8-bit indices: d4b8 (2 bits a weight) and d2b8
   (4 bits). One kernel template, no bit-unpacking, no 12-bit or 6-bit paths. Quality known today: all-d4b8 (WB-U2)
   wiki median KLD 0.192 at 2.007 bits vs stock 0.349; aligned widths (WB-A, 91% d4b8) 0.168. WB-F (d4b8 + d2b8)
   should land between them: unproven in our lab, as we have yet to test.
2. **Shared signs (format side, ours).** `lab_wickbook.py --shared-signs true` gives every part that reads the same
   input (attn q/k/v/qkv/gate; ffn gate/up) the same sign vector. Then the engine rotates and quantizes each input
   **once**, and can run q/k/v (or gate/up) in one launch. Today every part has its own signs, so every part redoes the
   rotation. Quality effect should be nil (the signs are random either way): unproven in our lab, as we have yet to test.
3. **Kernel (Lamplight, handoffs #4/#5).** Specialised d4b8/d2b8 one-token kernel: fused sign + H128 + q8 quantize of
   the input per shared-sign group; 16-byte index loads; book in shared memory (try 2-4 copies against bank
   conflicts); dp4a; book scale per tile and row scale applied once per row; gate+up and q/k/v fused. Prompt path:
   same book lookup straight into the int8 tiles of the existing mmq, made default (it already beats default by 20%).

## Predicted speed (A40, 4B, IQ2_XXS size): estimates, unproven in our lab, as we have yet to test

| step | write | prompt |
|---|---|---|
| now | 0.57x | 0.96x (mmq) |
| d4b8 kernel at stock's bandwidth (371 GB/s) | 0.98-1.03x | 1.0x |
| d4b8 kernel at 500-550 GB/s + shared signs + fused launches | 1.15-1.3x | 1.05-1.15x |

The write ceiling is bounded by the uncoded parts (token table, norms, attention), which WickBook doesn't touch; on
bigger models (27B, 35B) the coded parts are a larger share, so the gain moves toward the per-product gain.

The bigger lever is size: WB-U2 at 2.0 bits (KLD 0.192) is better than stock IQ2_S at 2.40 bits (0.213). Against the
stock file of the same quality, WickBook reads 17% fewer weight bytes.

## Test

Rental: `wickbook-pod.sh` with `SHARED_SIGNS=true JOBS_ONLY='WB-(U2|F|A)-IQ2_XXS'`, then `wickbook-speed-pod.sh` on
each file once Lamplight's kernel lands. Judge write and prompt against stock IQ2_XXS and IQ2_S on the same card.

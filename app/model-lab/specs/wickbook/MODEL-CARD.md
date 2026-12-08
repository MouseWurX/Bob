# WickBook model card template

Used for every WickBook file put on Hugging Face. Fill the `{...}` parts. The Lab's writer and the release steps copy it.
Private builds use it too; the porting block only becomes public with WickBook's public release.

---

## {Model}-WickBook-GGUF

{Model} squeezed with WickBook, the Models project's code-book quantization: learned int8 code books per weight part,
a code width per 128-row tile, picked under an exact size budget.

**Size:** this is a **{params, from the source model, e.g. 4.2B}-parameter** model. Hugging Face may show a smaller
number because it counts the packed index bytes of the coded weights as parameters (about 4 weights a byte).

| File | Bits a weight (coded parts) | Wiki KLD median vs BF16 | Stock file of the same size |
|---|---|---|---|
| {name}.wb.gguf | {bits} | {kld} | {stock name} {stock kld} |

**Running it:** needs an engine with WickBook support. Lamplight (MouseWurX/lamplight) has it. Stock llama.cpp refuses
the file ("tensor not found") because coded parts have no `.weight` tensor.

**Adding WickBook to your engine:** paste the block below into your coding agent.

{the fenced block from PORTING.md, "Copy this into your coding agent", unchanged}

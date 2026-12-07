# GPTQ and trellis for the Lab (Lightsmith's Lab gaps 9 and 10; gap 2 in ../tutorials/gaps.md)

Two squeeze methods as Lab recipes, following Lightsmith's contract (`docs/lab-recipes.md`): a spec JSON, a program
that prints `step` and `progress` lines and writes a report JSON, exit 0 when done.

| Recipe | Spec | Program | Output |
|---|---|---|---|
| GPTQ | [gptq.json](gptq.json) | [squeeze/lab_gptq.py](squeeze/lab_gptq.py) | A stock-type GGUF (Q2_0 or Q4_0 parts), same size as stock, loads on any llama.cpp |
| Trellis | [trellis.json](trellis.json) | [squeeze/lab_trellis.py](squeeze/lab_trellis.py) | A GGUF with NariQ trellis parts (TRL2, TRL3 or TRL4), loads on Lamplight only |

Copy `gptq.json`, `trellis.json` and the whole `squeeze/` folder into Lightsmith's `brain/specs/` (the programs import
their neighbours in `squeeze/`). Both say `"ready": true`: each ran end to end in the cloud (below).

## Inputs and settings

- **Model**: the full-size model, a BF16, F16 or F32 GGUF, or a Hugging Face folder (`config.json` and
  `.safetensors`). An already squeezed GGUF is refused with a clear message. A GGUF is read into PyTorch by
  transformers' GGUF reader, which knows the common dense families (Llama, Qwen 2/3, Mistral, Gemma, Phi 3 and more);
  for any other family the program says to start from the Hugging Face folder.
- **Lesson set**: its `lessons.jsonl`, used as calibration text (each part is rounded to change its output on this
  text as little as possible). Lines with `messages` go through the model's chat template; lines with `text` are used
  as they are. Held-out jobs (`mail-h-`, `office-h-`, `repo-h-`, `web-h-`, or `held: true`) and failed lessons are
  left out, and the report counts them. Please refuse never-train sets here as for a heal (call `lesson_file` with
  `training` true): the rounding is fitted to this text.
- **Settings** (one plain field each): GPTQ: squeezed type (Q2_0, Q4_0), parts (feed-forward down, all feed-forward,
  attention and feed-forward), type for the rest (Q8_0, Q6_K, Q4_K_M), lesson text read (chunks of 512 tokens).
  Trellis: bits (2, 3, 4), parts, type for the rest, lesson text read.

## Fields the Lab gives (new: `quantize`, `llamacpp`)

| Field | What |
|---|---|
| `model` | The chosen model: its GGUF, or its Hugging Face folder |
| `lessons` | The lesson set's `lessons.jsonl` |
| `quantize` | **New.** `llama-quantize` from the Lab's engine folder (the same one the Lab's own squeeze uses) |
| `llamacpp` | **New, optional.** The teaching kit's `llama.cpp` folder (`convert_hf_to_gguf.py` and `gguf-py`). Needed for a Hugging Face folder; also puts gguf-py on the path when the kit's Python has no `gguf` package |
| `out` | The GGUF to write, for example `<lab models>/gptq/<slug>.gguf` |
| `report` | The report JSON |
| `work` | A folder for the in-between files (the full-size GGUF made from a folder, the base file, the measurements). Emptied at the end unless `--keep-work true` |
| `name` | The job's name (not used by the programs yet) |

`"with": "python"` must be the teaching kit's Python (it needs torch, numpy, transformers, safetensors and accelerate,
which that kit installs). On a card, the trellis program builds its fast search with nvcc the first time; without
nvcc it says so in the log and uses a slower PyTorch search on the card.

## What the programs print and write

Steps, in order: `Read the model and the lesson text`, `Get the full-size GGUF`, `Make the base file (...)`,
`Measure each part on the lesson text`, `Round N parts with GPTQ` or `Trellis-code N parts at K bits`,
`Write the GGUF`. Progress runs 0 to 1 over the whole job. Everything else goes to the log (standard error).

The report: `summary` (3 or 4 lines for the job card), `table` with one row per part: GPTQ: part, shape, stock loss,
GPTQ loss, how many times closer, kept (GPTQ, or stock when GPTQ was not closer); trellis: part, shape, bits a weight
with the scales, stock K-quant loss at the same bits, trellis loss, how many times closer. "Loss" is the share of the
part's output on the lesson text that the rounding loses. Also kept: `file`, `bytes`, `sizeGB`, `lessons` (counts by
reason), `skipped` (parts left at the base type), `credits`, `seconds`, and for trellis `bitsPerWeight` and
`lamplightOnly: true`. Drift (KLD) and jobs are the Lab's own tests afterwards, as for a heal.

## What each does

- **GPTQ**: llama-quantize makes the base file (the chosen parts at the stock type, the rest at the type for the rest);
  the model reads the lesson text once per few layers and each part's input statistics are kept; each part's scales
  are searched per group, then GPTQ's column sweep picks every code with error feedback; the codes are written over the
  base file's in a copy. Same header, same size, same speed as stock. Math from our GSQ/GPTQ kit (Bob PR 365).
- **Trellis**: the same first steps, with the parts at the stock K-quant of the same bits in the base file (so the
  report can compare); each part is coded with random signs and Hadamard sides, a tail-biting Viterbi on Nari's grid and
  LDLQ error feedback; the coded parts become TRL tensors with their scale vectors (`trellis.version` 1, Lamplight
  0139). The coder files (`trl_quant.py`, `trl_codec.py`, `trl_cuda.py`) are the trellis kit's, unchanged.

## Not in this version

- Mixture-of-experts expert tensors keep the type for the rest (both programs). They need each expert's own
  statistics; our kit recorded them with a llama.cpp tool (`x_dump`, Bob PR 365) that is not in the engine folder.
- YAQA rounding for trellis (it needs a backward pass over the lesson text and only beat LDLQ with enough text).
- Bits by part and WickTrim's planner: that is the WickTrim recipe.

## Tested (7 Dec 2026, cloud processor, no graphics card)

A tiny Qwen3 (2 layers, 256 wide, trained a few minutes on Python's own documentation so its weights have structure),
from its Hugging Face folder and from its BF16 GGUF, on a 120-lesson test set (plus one held-out and one failed
lesson, both left out). Drift measured with Lamplight's `llama-perplexity --kl-divergence` against the BF16 file on
text the lessons did not contain (40 chunks of 256 tokens).

| File | Size | Mean KLD | Same top word |
|---|---|---|---|
| Stock Q2_0 (attention + feed-forward), Q8_0 rest | 924,448 bytes | 0.277 | 71.5% |
| GPTQ Q2_0, same parts | 924,448 bytes | 0.020 | 91.9% |
| Stock Q4_0 (feed-forward), Q6_K rest, from the GGUF | 1,230,624 bytes | 0.00090 | 97.9% |
| GPTQ Q4_0, same parts | 1,230,624 bytes | 0.00039 | 98.5% |
| Stock Q2_K (attention + feed-forward), Q8_0 rest | 979,744 bytes | 0.019 | not kept |
| Trellis TRL2 (2.23 bits a weight), same parts | 924,416 bytes | 0.0074 | 95.0% |

Lamplight (version 48, processor build) loaded and ran every file. The trellis coding took 9 minutes on 4 processor
cores for this tiny model, so on the processor it suits only small models. On a graphics card, on real models, the
speed of either program, and whether these gains hold: unproven in our lab, as we have yet to test. A tiny model
proves the mechanics, not the gains (Bob AGENTS.md, section 8).

How to repeat: build the tiny model with the trellis kit's `tiny_hf.py` (Bob PR 365), write a `lessons.jsonl`, and run
each program with `--keep-work true`; compare `<work>/base-*.gguf` with the output by `llama-perplexity
--kl-divergence`. The tiny model's own tokenizer is unknown to `convert_hf_to_gguf.py`, so that test used a small
wrapper that names its pre-tokenizer `qwen2`; real models need nothing like it.

## WickBook (7 Dec 2026, preview)

| Recipe | Spec | Program | Output |
|---|---|---|---|
| WickBook | [wickbook.json](wickbook.json) | [squeeze/lab_wickbook.py](squeeze/lab_wickbook.py) | `<out>`: a full-size preview (coded parts decoded to BF16, any llama.cpp), and `<out>.wb.gguf`: the packed WickBook file (Lamplight only, once it has the kernel) |

Same inputs, fields and contract as above; settings: bits a weight (1.75, 2.06, 2.5, 3), width per 128-row tile or per
part, parts, type for the rest, lesson text read. Steps: `Read the model and the lesson text`, `Get the full-size
GGUF`, `Make the base file (...)`, `Measure each part on the lesson text`, `Code N parts at every width`, `Plan a
width ...`, `Write the WickBook file and its preview`. Report: `summary`, `table` (part, shape, bits a weight, widths
used, layer loss), `realBytes` / `realSizeGB` (the packed file), `bitsPerWeight`, `widthShare`, `preview: true`.

The coder (`wickbook_quant.py`, `bits_pick.py`) is our npc study kit's (Bob PR 452, `forge/pod/trellis/book/`) with two
additions: `code_tensor_parts` (returns the books and indices the packed file stores, row scales rounded to fp16
before the last pass) and a k-means start for parts with fewer vectors than book entries. `wb_format.py` packs,
writes, reads and decodes the file ([wickbook/FORMAT.md](wickbook/FORMAT.md)).

Differences from the study kit: the Lab records only input Hessians, so every output row weighs the same in the plan
(the kit also weighs rows by the output-side Hessian on the model's own words). The input signs are charged to the
budget.

`ready` is false: tested end to end only on a tiny random 2-layer model (cloud processor, 7 Dec: 14 parts, 2.058 bits
a weight at a 2.0625 budget, 41 s; the packed file's product matches its decode to 6e-8; the preview loads and runs on
Lamplight's CPU build). A random model says nothing about quality. Quality on a real model: unproven in our lab, as we
have yet to test (the 4B study on npc is queued).

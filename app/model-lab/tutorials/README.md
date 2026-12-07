# Model work, step by step

Click-by-click guides for doing model work by hand in the apps: Bob's Lab today, and the same tools in Lightsmith's
Lab page. No scripts. Each guide fits a phone screen: one step, one picture.

How to read the pictures: the yellow ring is where to click or look. Numbers show the order. Everything else is
darkened.

The pictures are the real Bob 1.5.256 Lab and the real Lightsmith Lab page, run in a test box with two stand-in
models (a "Qwen3 30B-A3B" and a "Qwen3 4B" with empty weights). Sizes and times on screen are Bob's own guesses for
those stand-ins. On your computer you see your own models.

| # | Guide | What you get |
|---|---|---|
| 0 | [Open the Lab](00-open-the-lab.md) | Where the Lab is, the tabs, and the two modes |
| 1 | [Quantize a model](01-quantize.md) | Q8 to Q3 files, and the six-size ladder |
| 2 | [Cut experts](02-cut-experts.md) | A smaller mixture-of-experts model that keeps what your work uses |
| 3 | [Make and filter lessons](03-lessons.md) | A lesson set, cleaned, with right-vs-wrong pairs |
| 4 | [Train or heal a model](04-train-and-heal.md) | Teach it here, or write a Forge plan for a rented card |
| 5 | [Check the results](05-check-results.md) | Scores, size ladders, side-by-side taste tests |
| 6 | [Ask Bob to help](06-ask-bob.md) | What Bob can do from the chat today, and what he can't |

What the tools can't do yet is listed in each guide as **Not in the tools yet**, and all together in
[gaps.md](gaps.md), ready to pass to the Lightsmith project (the Lab's code lives there now).

## Rules that apply to every guide

- **One GPU job at a time.** Before you start a job, check that nothing else is using the graphics card. Bob asks
  before he unloads his own chat model, and Lab jobs wait while Gaming mode is on.
- **Lesson filter.** A lesson is used only if its tool calls are clean, the job was done well, and the answer is
  right. The Nov 8 to 14 lesson sets are poisoned: never pick them in any lesson list.
- **Held-out jobs are never lessons.** Don't add a test set, or answers to it, to a lesson set.
- **Money.** Nothing rents without the owner's own go. Forge plans start with caps of 0 and can't start until you
  type the hours and dollars yourself. Rental starts only from the purchase card's own button.
- **Private until finished.** Models made along the way stay private on Hugging Face.
- **Untested claims** read "unproven in our lab, as we have yet to test".

## Words

| Bob says | Standard term |
|---|---|
| brain | model |
| make it smaller, running files | quantization, GGUF files |
| cut experts | MoE expert pruning |
| lessons, lesson set | training data, dataset |
| teach it | fine-tune (LoRA or QLoRA) |
| teach a cut brain back | distillation (healing) |
| Surprise | perplexity |
| card, replicant matrix | graphics card, this computer |

Switch the Lab to **Professional** (top left) to see the standard terms on screen.

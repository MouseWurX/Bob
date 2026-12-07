# 1. Quantize a model

You need the model's **full-size file** (F16 or BF16 GGUF). Bob's downloads are already squeezed, so bring the
full-size file in first (part C).

## A. Make running files (Make it smaller)

**1.** Open the Lab, tab **Make a brain**. Press the card **Make it smaller**.

![Make it smaller card](img/01-q-job.png)

**2.** Under **Which brain do you want to start from?**, tick the full-size model.

![Pick the model](img/01-q-pick.png)

**3.** Type a **Name for the new brain** (for example "Qwen3 30B Q4"). Press **Next**.

![Name it, then Next](img/01-q-name.png)

**4.** Tick the sizes you want. **Q4 (recommended)** is the everyday pick. Each line shows the file size it makes.

![Tick Q4](img/01-q-types.png)

Our rule: models under 35B stay at Q4. 35B and up may go lower only after a quality check (guide 5).

**Measure before making the running files** (importance matrix) makes smaller files lose less. It needs lessons,
so it only shows in jobs with a Lessons step (use **Everything, step by step** and pick a lesson set in step 2).

**5.** Press **Next**. Check the box that says **Ready**, and the table **What it takes** (time, disk space, cost:
free here). Leave **Test ... too, to compare** ticked so the original is scored beside the new one. Press **Start**.

![Ready line and Start](img/01-q-start.png)

If Bob's chat model is loaded, the Lab asks before unloading it. Press **Unload it and start**.

**6.** Watch it run under **Lab jobs** at the bottom of the tab. When it's done, press **Use in Bob** to put it
in Bob's model list.

## B. Find how small it can go (the size ladder)

The ladder makes one model in six sizes (Q8, Q6, Q5, Q4, Q3, Q2) and tests each for size, speed, score and
Surprise (perplexity). It's for small models: the full-size file must be 9 GB or less.

**1.** Tab **Test**, then **Smaller**.

![Test, then Smaller](img/01-l-tab.png)

**2.** Tick the model, check the **Ready** line (disk space it needs), press **Make the ladder**. Or press
**Add to the queue** to run it after the current job.

![Pick the model, Make the ladder](img/01-l-go.png)

**3.** Read the table when it's done: guide 5, part B.

## C. Bring in a full-size file

**1.** On **Test > Smaller** (or on the Forge tab), open **Bring in a full-size brain**.

![Bring in a full-size brain](img/01-l-bring.png)

**2.** Paste a Hugging Face name (like `Qwen/Qwen3-4B` or an `owner/name-GGUF` repo), a link to a `.gguf` file, or
press **Pick a file here** for one on this computer. Press **Look**, then follow its button to fetch it.

![Paste a name, Look, or Pick a file here](img/01-l-bring2.png)

## In Lightsmith

Lab page, **Build > Model builder > Quantization** (the same five steps), and **Evaluate > Quantization ladder**
for the six sizes. **Build > Full-size import** brings in a full-size file.

![Lightsmith: Model builder, Quantization](img/ls-01-build.png)

![Lightsmith: Quantization ladder](img/ls-01-ladder.png)

## Not in the tools yet

- **WickTrim** (our WQH files: one byte budget, bits per part and expert cuts picked by drift). Only in the rental
  kits.
- Better rounding at the same size (GPTQ, trellis codes), bits by part, the busy/rare expert split, Q2_0 for odd
  shapes. The Lab makes stock llama.cpp types only (Q8_0 to Q3_K_M; Q2_K on the ladder).
- **KLD** (drift from the full-size model) on the ladder. The ladder shows Surprise (perplexity), not KLD or
  "same top word".
- Making running files on a rented card from the Lab (started in draft PR #450, the Lab Workbench, not yet tried on
  a real card).

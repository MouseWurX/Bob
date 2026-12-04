#!/usr/bin/env python3
"""README.md for a Qwen 4 Bob repo (Dec 4 2026). Same shape as the 35Bob / 28Bob / 20Bob cards, for Qwen 4.
  write_card.py --who bobert|riker|bill --n 35 --kept 256 --of 256 --base Qwen/Qwen4-35B-A3B --license apache-2.0
                --files DIR --train train-report.json --out README.md [--license-name NAME]
No owner name, path or host goes in a card. Nothing here claims a score: the home tests come later.
"""
import argparse, glob, json, os
ap = argparse.ArgumentParser()
for k in ("who", "n", "kept", "of", "base", "license", "files", "train", "out"): ap.add_argument("--" + k, required=True)
ap.add_argument("--license-name", default=""); ap.add_argument("--commit", default="")
a = ap.parse_args()
nick = {"bobert": "Bobert", "riker": "Riker", "bill": "Bill"}[a.who]
name = f"{a.n}Bob"
tr = json.load(open(a.train)) if os.path.exists(a.train) else {}
lc = tr.get("lessons_check", {})
files = sorted(glob.glob(os.path.join(a.files, "*.gguf")))
rows = "\n".join(f"| `{os.path.basename(f)}` | {os.path.getsize(f) / 1e9:.1f} GB |" for f in files) or "| (uploading) | |"
what = {
    "bobert": f"the full {a.base.split('/')[-1]}, all {a.of} experts in every layer, given a short round of Bob's lessons. "
              "He is the parent the other two are cut from.",
    "riker": f"{a.base.split('/')[-1]} after a short round of Bob's lessons, cut to {a.kept} of its {a.of} experts in every "
             "layer: the everyday brain, sized for a 16 GB card.",
    "bill": f"{a.base.split('/')[-1]} after a short round of Bob's lessons, cut to {a.kept} of its {a.of} experts in every "
            "layer: the small one, sized to sit wholly on a 16 GB card with room for long chats.",
}[a.who]
cut = "" if a.who == "bobert" else f"""
## How he was cut

REAP (Router-weighted Expert Activation Pruning, [arXiv 2510.13999](https://arxiv.org/abs/2510.13999)): the trained model
read the same lessons it learned from, and every expert got a score, the router's weight for it times the size of what it
wrote, averaged over the words that picked it. In each layer the {a.kept} highest scores were kept. The router rows, expert
weights and expert biases of the others were taken out of the file; nothing else changed. The keep list is in this repo
(`keep-{a.kept}.json`), so the cut can be checked or remade from Bobert.
"""
lic = a.license_name or a.license
md = f"""---
license: {a.license}
base_model: {a.base}
tags: [bob, gguf, mixture-of-experts, tool-use, qwen4]
---

# {name} {nick} (Qwen 4)

{nick} is {what}

Made for [Bob](https://github.com/MouseWurX/Bob), a desktop assistant that runs on your own computer, from
[{a.base}](https://huggingface.co/{a.base}) by Alibaba's Qwen team ({a.kept} of {a.of} experts kept per layer, about {a.n} B
parameters in the main layers; the n-gram table and the speed-up (MTP) layer come on top and are not counted in the name).

**Status: first build, not healed yet.** This is the short-training, cut-straight-away version. Healing (more training on
lessons this build has never seen, so the cut brain learns to do without the experts it lost) comes next and will be
uploaded here as a new version. Until Bob's home tests are in, how well it works is unproven in our lab, as we have yet to test.

## Files

| File | Size |
|---|---|
{rows}

Each file holds the n-gram table and the MTP layer. Qwen 4 files need an engine that knows the `qwen4exp` architecture
(Lamplight, Bob's own engine, or a llama.cpp new enough for Qwen 4). The n-gram table is large and read rarely; keep it in
RAM or on an SSD rather than on the card, for example `-ot per_layer_token_embd=CPU`. Quantized with Unsloth's importance
matrix for Qwen 4 35B-A3B (cut to the kept experts for the cut models) where it covered the weights, else one made from
the training lessons; the run log in this repo says which.

## How it was trained

A short LoRA round (rank {tr.get('r', 16)}, learning rate {tr.get('lr', '1e-4')}) on the attention, linear-attention and
shared-expert projections of the stock model, over {tr.get('lessons_trained', '?')} of Bob's checked lessons
({lc.get('answer_tokens', 0) / 1e6:.1f}M of Bob's own words: answers, thinking and tool calls). The routed experts and the router were not trained, so the cut reads them as they ship. The
lessons are one third of Bob's clean set; the other two thirds are kept back for the heal. Held-out test jobs are never
lessons. The adapter is in Bobert's repo (`bob-adapter.pt`).
{cut}
## Settings

Qwen's own: thinking on, temperature 1.0, top-p 0.95, top-k 20; thinking off, temperature 0.7, top-p 0.8, top-k 20,
presence penalty 1.5.

## Licence and credit

{lic}, as the base model (Alibaba's Qwen team); modified (trained and{' not' if a.who == 'bobert' else ''} cut) for Bob.
The lessons are Bob's own (CC BY-SA 4.0). The Bob names are a tribute to Dennis E. Taylor's novels; the project is not
affiliated with the author. Made by Bob's Forge{(' at ' + a.commit[:12]) if a.commit else ''}.
"""
open(a.out, "w", encoding="utf-8").write(md)
print("card", a.out, len(md), "chars")

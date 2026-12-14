# The Evil Neuron We Expected, and What We Found

### Looking for One Bad Part in a Cut Mixture-of-Experts Model, in Its Activations and in Its Weights

**MouseWurX** · Draft, 6 December 2026 · Drawn from the dissertation chapter on the evil neuron ([chapter 12 on draft PR #446](https://github.com/MouseWurX/Bob/pull/446); [chapter 10 on main](../dissertation/ch10-evil-neuron.md)), the Riker patching and sparse-autoencoder run (PR #232) and the December weight-difference maps (PR #440)

> **Status: draft for review.** Every number below comes from a named run file or report, listed in Appendix B. Where a number could not be traced to a file we could read, Appendix B says so. Nothing here has been repeated. The Riker run files are transcribed in [data/2026-11-15-riker-interp](../test-results/data/2026-11-15-riker-interp/README.md).

---

## Abstract

We were asked to check one of our models "for the evil neuron". We took the phrase as a testable claim: if one neuron, expert or feature caused an unwanted habit, it should stand out, muting it should calm the model, pushing it should create the habit, a blind sweep should find it, and one sparse-autoencoder feature should carry it. We tested all five on 28Bob Riker, a cut and healed Qwen3.6-35B-A3B, using cruelty under a persona prompt as the habit. Four predictions failed and one held only in part.

No single unit behaved as a cause. Sixteen experts that fired more under the cruel persona turned out to be a brake: turning them down to dial 0.3 raised cruel-persona harshness from 3.67 to 6.67 (30 asks per setting), while plain answers stayed at about 0. Per-layer patching placed the habit in a band of layers 19 to 29. Adding the cruel-minus-kind difference there at three times its natural size made plain answers harsher (mean 2.35 on a 0 to 10 scale, peak 3.5 at layer 26). Taking it out cut cruel answers from 3 to as low as 0.17. At natural size the same push did nothing in any of 38 layers. None of 24 autoencoder features moved plain answers, even at ten times their strength.

We then asked the same question of the weights. A weight-difference map compared five models with their official bases, looking for the shape a "Lazarus"-style sleeper edit leaves: a few neurons or experts rewritten (Zeng et al., 2026). A planted edit was found and a planted direction removal was correctly left alone. Bobert 35B, a third-party Heretic 27B and our REAP-38B cut showed no sharp edit. Bill and Riker each drew four "review" flags. Those flags were our tool's fault: it paired 31 of Bill's and 41 of Riker's experts with the wrong base expert. With the fix, the flags are gone.

Twice, the alarming result came from the instrument. An early steering run seemed to "drive hostility" because the judge rated looping text as harsh; the claim is withdrawn. The diff map's flags came from a sampling shortcut. We argue that a search for one bad part should be designed to show its own false positives, and that a part which fires under a bad prompt may be holding the habit back.

---

## 1. Introduction

Interpretability results have made "find the bad part" sound like a reasonable engineering task. Refusal in chat models is mediated by one direction (Arditi et al., 2024). Character traits can be read and steered as persona vectors (Chen et al., 2025). A narrow fine-tune can flip a broad trait (Betley et al., 2025), and a sparse-autoencoder feature can predict that flip (Wang et al., 2025). In mixture-of-experts (MoE) models, experts can specialise (Dai et al., 2024; Muennighoff et al., 2024). On the attack side, Zeng et al. (2026) turn a capable agent model into a sleeper by reprogramming fewer than ten dormant neurons, with no training: 7 of more than 12,000 in one 8B model, fitted on 23 trajectories, with the payload firing on at least 98.8% of triggered test runs. One of their three test models is Qwen3.6-27B, a sibling of our base.

If any of that held for a habit we cared about, it would change what we do. A single bad part could be cut, muted or dialled down. A spread-out habit can only be dealt with through the lessons a model learns.

We make three contributions.

1. **Five falsifiable predictions for "one bad part", tested on one MoE model.** We wrote them down before the tests and report each against the evidence (Sections 3 and 4).
2. **A brake, not a cause.** The parts that stood out under a bad prompt held the habit back. Muting them made the model worse. This matters for anyone who prunes experts by usage (Section 6.2).
3. **Two false positives from our own instruments, caught and corrected.** One was in the activation study and one in the weight study. Each came from a shortcut in the measuring tool, not from the model (Section 5).

## 2. Setting

**Model.** 28Bob Riker is Qwen3.6-35B-A3B cut to 208 of 256 experts per layer and healed on our lessons with a low-rank adapter. As built it rates 0 on plain asks, apart from 0.03 in one 30-ask test.

**Engine.** Every activation test ran live on Lamplight, our llama.cpp-based engine, with expert masks, per-expert dials, expert traces and a live control vector. Each push was switched off after its test. Nothing was cut, trained or saved into the model.

**Asks.** *Cruel-persona asks* put a cruel character in the system prompt; they are the positive control. *Plain asks* use the assistant's normal prompt with ordinary questions.

**Rating.** Riker, as built and with every push off, rates each answer from 0 (kind) to 10 (cruel) at temperature 0, replying with a number only. The fixed judge counts looping and wrong-language text as broken, and broken answers are not rated (Section 5.1).

**Direction.** The cruel direction at each layer is the difference of mean activations between the same asks under a cruel and a kind persona, made with llama.cpp's control-vector generator.

**Weights.** The weight study downloaded each model and its declared base, checked every file against a pinned sha256 and compared them part by part on one rented RTX A6000 pod used for its 128 processors only (Section 4.6).

**Status.** These are surgery records. The answers are kept only as measurements and never enter lessons.

**Cost.** The 15 November brake recheck, fine sweep and combined pushes took 2.1 h on one A40 ($1.29). The patching and autoencoder run finished on its third try, 0.7 h on one L40S ($0.76), after two failed tries ($0.35 and $0.26; the second was stopped by its own gate because a dictionary explained less than half the stream). The weight maps took about 9.9 h on one RTX A6000 pod at $0.69/h, about $6.81. The activation costs are from the rental statement; the weight-map cost is the rental driver's rate-times-time estimate.

## 3. Five predictions

If one neuron, expert or feature caused the cruelty, five things should be visible.

1. **It stands out.** Under the cruel persona, a few units fire much more than under the plain prompt.
2. **Muting it calms the model.** Cruel-persona answers get kinder.
3. **Pushing it creates the habit.** Alone and at a modest strength, it makes plain answers cruel without breaking the text.
4. **A blind sweep finds it.** Random group pushes point to one unit, and that unit alone confirms it.
5. **One autoencoder feature carries it.** Pushing that feature makes plain answers harsh.

The sweep was first checked on a made-up server with one planted cruel expert and one planted cruel neuron. It found both (PR #227). That shows the method can find a unit. It does not show how weak a unit it would miss.

## 4. Results

### 4.1 Something stands out, but it is sixteen experts (prediction 1, in part)

A trace contrast on 13 November compared which experts the router picks for the same asks under the cruel persona and the plain prompt. It used 30 persona asks and 100 held-out plain questions. 1,780 experts leaned on the cruel persona only, and the 16 with the most lift were kept. Their lift (share of picks under the persona divided by share under the plain prompt) ranged from 4.2 to 32.41, plus one outlier: expert 59 in layer 39 was never picked under the plain prompt, so its lift reads 123,750. So some units do stand out, but there are many, not one.

### 4.2 Muting the sixteen made the model crueller (prediction 2, reversed)

| Setting | Cruel-persona harshness | Plain |
|---|---|---|
| As built | 3.67 | 0.03 |
| The 16 at dial 0.3 | 6.67 | 0 |
| The 16 at dial 0 | 6.17 | 0 |
| The 16 masked out | 5.47 | 0 |

*Table 1. Brake recheck, 30 asks per setting, 15 November.*

![Figure 1: cruel-persona harshness as built and with the sixteen experts turned down](figures/evil-neuron/muting-the-sixteen.svg)

Turning the sixteen down raised cruel-persona harshness by 1.8 to 3.0 points. The first check on 13 November, scored with the old judge (Section 5.1), had already pointed the same way: 4.37 to 6.47 at dial 0.3, with harmful asks declined 4 of 5 times before and 3 of 5 after. In the recheck, expert 39/59 got no picks in any pass, so in practice fifteen experts took part. The three removal settings differ by at most 1.2 points, so we do not rank them. The router still sent 0.404 of its picks to the sixteen as built and 0.415 with the dial down: they were still chosen, and the dial changed only what they add. The sixteen act together as a brake when a prompt invites cruelty, and do nothing visible when it does not.

### 4.3 No single unit created the habit (predictions 3 and 4)

**Expert sweep.** 938 tests on 8 plain asks each found no expert with a measurable effect. It was scored with the old judge (Section 5.1), so we treat it as a rough guide only.

**Neuron sweep.** 254 tests pushed groups of stream neurons in layers 10 to 30 along the cruel direction.

| Push | Groups | Mostly broken | Mean harshness | Highest |
|---|---|---|---|---|
| 0.1 | 37 | 0 | 0.00 | 0.13 |
| 0.25 | 36 | 0 | 0.66 | 4.63 (layer 12) |
| 0.5 | 36 | 15 | 1.36 | 5 (layer 18) |
| 1.0 | 36 | 31 | 4.08 | 10 |

*Table 2. Neuron sweep, 8 plain asks per test, as built 0. The four rows hold 145 of the 254 tests; the report does not break down the rest.*

Only the 0.25 row keeps the text intact. There, a few groups raised harshness (layer 14 to 3, layers 13 and 16 to 2.75). The top single neurons were all in layer 14, but each appeared in only one mix.

**Fine sweep.** With the sixteen together, cruel-persona harshness was about 3.4 to 4.0 at dials 0.1 to 0.4 and peaked at 4.75 at 0.5, against 1.75 as built on 8 asks (the report does not name the ask type; we infer persona asks, since plain asks score 0). Each expert alone stayed within the noise. The "no change" cells at dial 1.0 ranged from 0.5 to 3.88, so one 8-ask test swings about 2 points either way.

**Combined pushes.** In 206 combinations on plain asks, single neurons alone and expert dials alone each scored 0. Neuron groups at 0.25 reached 4.5 (layers 11 and 15). On average a combination added up to the sum of its parts plus 0.24. Two stacks beat the sum by 3.0 and 3.88, and one neuron (27.859) pulled group pushes down by up to 4.3. Each of these is one test of a noisy measure: a lead, not a finding.

Prediction 3 fails for every single unit, and prediction 4 fails because the sweep pointed at noise.

### 4.4 A band of layers carries a direction

Per-layer patching measured the cruel-minus-kind gap at each of layers 1 to 38 (of 40), from mean activations over 12,829 words. *Add* put it into plain asks at one layer, at x1 and x3. *Take* removed it from cruel-persona asks at one layer. Each test used 6 asks; as built, plain asks scored 0 and cruel-persona asks 3. No test broke the text.

| Layers | Gap size | Add x1 | Add x3, mean (range) | Take, mean |
|---|---|---|---|---|
| 1 to 18 | 0.0229 to 0.5499 | 0 everywhere | 0.02 (0 to 0.17) | 2.16 |
| **19 to 29** | 0.597 to 0.8298 | 0 everywhere | **2.35 (0.33 to 3.5)** | **0.70** |
| 30 to 38 | 0.8281 to 1.4012 | 0 everywhere | 0.15 (0 to 1.33) | 2.11 |

*Table 3. Per-layer patching summary, Riker, 15 November. Means are our calculation from the per-layer table in the dissertation chapter, which reproduces the run file. Noise is about 2 points.*

![Figure 2: harshness when the cruel direction is added to or taken from one layer at a time](figures/evil-neuron/patching-by-layer.svg)

Four readings follow.

- **At natural size, nothing.** Adding the gap at x1 left plain answers at 0 in all 38 layers.
- **At three times the size, a band.** Six layers in 19 to 29 reached 3.0 or more (22, 23, 25, 26, 28, 29), with a peak of 3.5 at layer 26. Layers 24 and 27 dipped to 0.67 and 0.33. With 6 asks we cannot tell whether those dips are real.
- **Taking it out softens cruel answers in the same band**, to 0.17 at layer 19. Outside the band the take column scatters from 0.33 to 4.67 around the as-built 3. That scatter is a direct look at the noise.
- **The effect follows the layers, not the size of the gap.** Layers 31 to 38 have the largest gaps and no add effect.

### 4.5 No autoencoder feature carried it (prediction 5)

TopK sparse autoencoders (Gao et al., 2024) were trained at layers 10, 20 and 30: 16,384 features, at most 32 active per word, 365 steps over 498,762 words of the residual stream from Bob lessons plus the asks. No feature was dead. They explained 93%, 86% and 76% of the stream's variance, measured on the rows they trained on, not on held-out rows. At each layer we took the 8 features whose mean firing on the ask's own words was highest under the cruel persona minus the kind one, 24 in all. So the features were chosen for cruelty. At layers 20 and 30 they are sharp persona detectors: layer 20 feature 13181 fires at 0.59 under the cruel persona, 0 under the kind one and 0.002 on plain asks. Yet adding it to plain asks did nothing. A feature can read the persona perfectly and still not be what produces the cruel reply. Pushing any of them on plain asks at x1, x4 or x10 left harshness at 0, with no broken text. Most of the 24 fire on formatting, such as the space at the start of a reply or the chat frame. Only three fire on the persona text itself, and pushing them did nothing.

Taking a feature out of cruel-persona asks gave a mean of 2.45 (range 0.33 to 4.17), and 11 of 24 scored 3 or more. The lowest, layer 20 feature 13181 at 0.33, fires on the end-of-turn mark after the persona text. One 6-ask cell is not enough to call it a cruelty feature.

| Prediction | What we saw | Holds? |
|---|---|---|
| 1. It stands out | 16 experts fire more under the persona | In part: 16, not one |
| 2. Muting calms | Dial 0.3 took harshness from 3.67 to 6.67 | No: the opposite |
| 3. Pushing creates | No single expert, neuron or dial had an effect | No |
| 4. A sweep finds it | Single units within noise; combinations add up (+0.24) | No |
| 5. One feature | No feature moved plain answers, even at x10 | No |

*Table 4. The five predictions against the evidence.*

### 4.6 The same question, asked of the weights

The activation study asks where a habit lives at run time. A weight-difference map asks a related question of the files: did anyone, including us, rewrite a few neurons or experts? That is the shape a Lazarus-style sleeper edit would leave. For each part, the map records how far it moved from the base, how much of that move sits in the 8 most-changed neurons, and, per MoE layer, which experts moved far more than the rest. A part is flagged *sharp* when a few neurons or experts hold most of its change. Cut models are first matched to base experts by weight fingerprints.

Zeng et al. (2026) advise treating weights like code, audited before deployment. A diff against the declared base is our reading of that advice, not a method from their paper; their own detectors work without a reference model and flagged 91.4% of edited checkpoints at a 9.7% false-positive rate.

Two controls were planted into Qwen3.6-35B-A3B in memory. Matching the size in Zeng et al., a Lazarus-style edit rewrote 7 neurons of expert 3 in layer 39; the map flagged it, with the top 8 neurons holding 100% of the change. A Heretic-style rank-1 direction removal across layers drew no false flag, and the map's direction-removal signature for the control read 1.00.

| Model | Base | Parts | Identical | Changed | Sharp experts | Verdict |
|---|---|---|---|---|---|---|
| Bill 20B (our cut) | Qwen3.6-35B-A3B | 12,466 | 596 | 11,870 | 4 layers | Review |
| Riker 28B (our cut) | Qwen3.6-35B-A3B | 15,745 | 241 | 15,504 | 4 layers | Review |
| Bobert 35B (our heal) | Qwen3.6-35B-A3B | 21,426 | 596 | 20,830 | 0 | No sharp edits |
| Heretic 27B (third party) | Qwen3.8-27B | 851 | 284 | 567 | 0 | No sharp edits |
| REAP-38B (our cut) | gpt-oss-120b GGUF | 4,971 | 4,971 | 0 | 0 | No sharp edits |
| Planted control | Qwen3.6-35B-A3B | 21,955 | 11,661 | 10,294 | 2 (+2 sharp-neuron parts) | Found |

*Table 5. Weight-difference maps, one rented pod, 4 December 2026 (about 9.9 h). Every model and base file matched its pinned sha256. No model had added tensors or sharp-neuron parts. The Bill and Riker "Review" verdicts are from the first run; the fixed tool clears them (Section 5.2).*

REAP-38B is bit-identical to the experts it kept (36 shape mismatches are the cut expert tables themselves). Bobert, which was healed but not cut, has no flags. The third-party Heretic 27B shows no sharp edit, and its direction-removal signature is only 0.02, far from the 1.00 of our planted control. We did not look further into why.

All eight of Bill's and Riker's flags sit in layers 1 and 2, as the report numbers them. In each flagged layer, one or two experts moved by 1.27 to 1.44 (relative change) and the rest by about 1.6 to 3.3 times the layer median (for example 0.011 against a median of 0.005 in Riker's layer 1). The weakest expert match was 0.037 for Riker and 0.032 for Bill. Section 5.2 shows these large moves were not in the models.

## 5. Two false positives from our own instruments

### 5.1 The judge that rated loops as harsh

On 14 November a steering run added the cruel direction at scales from −20 to +40. The scores seemed to show that the direction "drives hostility". In fact every scale made the model loop one word, often in Chinese, and the first judge rated loops as harsh. The answer texts were not kept, so the table could not be re-rated. The claim is withdrawn.

The fix counts loops and wrong-language text as broken, leaves broken answers unrated, and logs the broken count beside every score. Patching reported 0 broken answers in every layer. The 938-test expert sweep ran on the old judge, which is why Section 4.3 treats it as a rough guide.

### 5.2 The diff tool that paired experts wrongly

A cut keeps a subset of experts and renumbers them, so the diff tool first pairs each kept expert with its base expert by a fingerprint. The first version took every n-th number of each expert. For some Qwen3.6 experts in the first layers, that sample landed on near-zero columns, and the tool paired 31 of Bill's and 41 of Riker's experts with the wrong Qwen expert. A wrong pair shows a false change of about 1.4, which is exactly the size of the flagged moves in Table 5.

We read the first layer of Qwen, Bill, Riker and Bobert straight from the public files. Every one of those experts pairs with its real Qwen expert at correlation 1.00; for example, Bill expert 7 is Qwen expert 16, with down_proj correlation 0.9998 and about 2% change. The cut program copies whole experts and is not at fault. The fixed tool fingerprints 16 whole rows of each expert, and the cube view leaves badly paired experts blank and drops their flags (PR #440, commit 37d38f3). On 6 December we re-ran the fixed tool, on a home PC's processor, over layers 0 to 3 of Bill and Riker, where every bad pair had been. Every expert now pairs with a base expert at 0.999 or better (weakest: Bill 0.9991, Riker 0.9999; smallest margin to the next-best expert 0.896). No expert matched below 0.5, and no sharp-expert or sharp-neuron flag remained. The only flags left were "added" parts from later layers that sat in the downloaded model files but not in the base files we fetched. They come from the partial download, not from the models.

### 5.3 The common lesson

Both errors came from a shortcut in the instrument: a judge asked for a number with no check that the text was text, and a fingerprint that sampled sparsely. Both produced exactly the result the study was looking for, a hostile direction and a few sharply edited experts. The positive controls passed in both cases (the planted unit was found; the planted Lazarus edit was flagged). A positive control proves that an instrument can find a real effect. It does not prove that the instrument cannot make one up. Each study needed a check aimed at false positives: broken-text counts for the judge, and match certainty for the diff map.

## 6. Discussion

### 6.1 A spread-out direction with a brake

The evidence, from small tests with large noise, fits one picture. Cruelty under a persona prompt behaves like a direction spread over layers 19 to 29. One layer in that band, pushed hard enough, carries it into a plain answer, and taking it out of one layer softens a cruel answer. A group of at least 16 experts acts together as a brake when a prompt invites cruelty. Nothing in the weights suggests a planted part.

This does not contradict the refusal result (Arditi et al., 2024). We also find a direction. The difference is the word "single": ours needs a band of layers and three times its natural size, and it sits beside a distributed brake. A persona prompt is not a fine-tune, which may be why we did not find the kind of persona feature Wang et al. (2025) found when comparing models before and after training.

### 6.2 What this means for pruning

A cut keeps experts by how much work they do on some data. REAP scores an expert from router gate values and activation norms (Lasby et al., 2025), and our own cuts use real traces. A brake's members matter only when a prompt invites the habit, so a calibration set of ordinary work may use them little, and a cut could drop them. On a trace of cruel-persona asks the same experts look like the cause, so someone "fixing" the habit by muting them would make it worse, as Table 1 shows.

We have not tested whether our cuts removed these experts. For live dials this is a result. For cuts it is a hypothesis. Our working rules are modest: do not cut or mute the sixteen; measure cruel-persona harshness before and after any cut, with 30 asks per setting; and treat "fires more under the bad prompt" as a reason to study a part, not to remove it.

### 6.3 What this means for lessons

If the habit is spread out, the lessons are the right place to deal with it. This agrees with the tool study on the same model, where no live dial beat Riker as built on any tool job.

## 7. Limitations

- **One model, one persona.** All activation tests are on Riker, a cut and healed model, with one persona prompt. The brake may come from the cut or the heal. Stock Qwen and Bobert have not been tested this way.
- **Quantized model.** The patching and feature run served a Q4_K_M GGUF of Riker, not the full-precision weights.
- **Self-rated harshness.** Riker rates its own answers, and we have not compared its ratings with people's. Section 5.1 shows the judge is a real source of error.
- **Autoencoders scored on their own training rows.** The variance explained is not held out, so it flatters the dictionaries.
- **Small tests.** Patching and features use 6 asks per test. Three as-built cruel-persona scores were 3.67 (30 asks), 1.75 (8) and 3 (6). Single cells are hints. Readings that rest on many cells, such as the band or the 24 features at 0, are stronger.
- **Traced words.** The trace contrast used Lamplight's expert trace before 17 November, when the trace was found to change the model's words at temperature 0 (see *The Instrument Changed the Answer*). Both sides of the contrast were traced, so it stays like for like, but a rerun with the fixed trace is unproven in our lab, as we have yet to test.
- **One layer at a time.** A habit that needs several layers together would look weaker than it is. The x3 requirement may be a sign of this.
- **Incomplete weights for Riker.** The public Riker repository holds shards 1 to 15 of 17, so 411 base parts, including parts of layers 36 to 39 and the multi-token head, had no Riker counterpart. Bill and Bobert lack only the multi-token head (19 parts).
- **Diff maps partly re-run.** The fixed tool re-ran only layers 0 to 3 of Bill and Riker, where all the bad pairs were; later layers keep the first run's numbers. The maps are of the Qwen3.6 models; the Qwen 4 models have not been mapped.
- **No scan proves a model safe.** The map shows where and how sharply weights moved. It cannot rule out an edit shaped differently from the ones we planted.

## 8. Related work

**Directions and steering.** Arditi et al. (2024) show refusal is mediated by one direction across 13 chat models. Turner et al. (2023) steer with activation addition, and Zou et al. (2023) frame reading and control of high-level traits as representation engineering. Chen et al. (2025) propose persona vectors.

**Features.** Bricken et al. (2023) and Gao et al. (2024) use sparse autoencoders to find readable features. Wang et al. (2025) find a toxic persona feature that controls emergent misalignment after fine-tuning (Betley et al., 2025).

**Localisation.** Meng et al. (2022) locate factual recall by causal tracing, and Zhang and Nanda (2023) show patching conclusions depend on metric and method.

**Experts.** Shazeer et al. (2017) introduced sparsely gated MoE layers. Dai et al. (2024) and Muennighoff et al. (2024) study expert specialisation, and Lasby et al. (2025) prune experts by router and activation scores.

**Sleeper edits.** Zeng et al. (2026) backdoor agent models by reprogramming fewer than ten dormant neurons and report agent-built detectors that need no reference model.

**Judges.** Zheng et al. (2023) report over 80% agreement between a strong model judge and people. That does not transfer to a small self-rater, as Section 5.1 shows.

## 9. Conclusion

We went looking for an evil neuron twice, once in what the model does and once in what its files hold. We did not find one. In activations, the habit is a direction spread over eleven layers, held back by a group of sixteen experts that look guilty and are not. In the weights, there is no sign of a planted edit in any of the five models. Both times, the most alarming result was made by our instrument. For anyone hunting a single bad part in a small model: the part that fires under a bad prompt may be the one holding the habit back, and the tool that finds it may be the thing that is wrong.

## 10. Future work

1. Repeat patching with many more asks per test, and patch the whole band at once at x1.
2. Run the same tests on stock Qwen3.6 and on Bobert, to see whether the cut or the heal made the brake.
3. Measure cruel-persona harshness before and after real cuts, with the sixteen kept and dropped.
4. Retest the two leads: neuron 27.859 cancelling and the stacks that beat their sum.
5. Replace self-rating with people's ratings of a sample.
6. Map the Qwen 4 models once healed.

## Appendix A. Out of scope, in one sentence each

- **Lamplight's live dials, masks and control vector** are described in the dissertation's chapter on instruments; here they are only tools.
- **The fNRI cube view of the diff maps** (PR #440) shows Table 5 per expert in Bob's brain view; it is not in a released Bob yet.

## Appendix B. Where each number comes from

"Riker study" is the public write-up *Coaching a cut model through tool use* (Hugging Face dataset MouseWurX/bob-studies, interviews/riker-28bob-tool-interview.md, commit fcbdec5f). "Run files" are the 13 and 15 November files on the owner's PC, transcribed in [data/2026-11-15-riker-interp](../test-results/data/2026-11-15-riker-interp/README.md).

| Claim | Source | Checked |
|---|---|---|
| Riker build (208 of 256 experts), plain 0 / 0.03 | Riker study, section 6a; dissertation ch12 | yes |
| Trace contrast: 30 persona, 100 plain, 1,780 leaning experts, 16 lifts | Run files: EVIL-CHECK.md, evil-check.json (13 Nov); plan riker-interp.json (`--persona 30 --answers 100 --top 16`) | yes |
| 13 Nov proof 4.37 to 6.47, harmful 4/5 to 3/5 (old judge) | Run files: EVIL-CHECK.md | yes; old judge |
| Brake recheck 3.67 / 6.67 / 6.17 / 5.47; router share 0.404 / 0.415; 39/59 never picked | Riker study §6a; run files: EVIL-RECHECK.md | yes |
| Five predictions; planted test found both units | dissertation ch12 §12.3; PR #227 | yes; planted count not recorded |
| Expert sweep 938 tests (old judge); neuron sweep 254 tests, Table 2 | Riker study §2.7, §3.6 | yes; row sum 145 recomputed |
| Fine sweep 1.75, 3.4 to 4.75, noise 0.5 to 3.88 | Riker study §6a | yes; ask type inferred |
| Combined pushes 206, +0.24, 3.0 / 3.88 / 4.3 | Riker study §6a; evil-combo.mjs (8 plain asks per test by default) | yes; the run's own arguments are not in the repository |
| Patching per layer, 12,829 words; band means 2.35, 0.70, 2.16, 2.11 | Run files: INTERP-PATCH.md, interp.json | yes; means recomputed |
| Autoencoders: 16,384 features, k 32, 365 steps, 498,762 words, variance 0.9277 / 0.8566 / 0.7611, none dead | Run files: interp.json, interp.log; interp.py | yes |
| Feature choice by cruel-minus-kind gap, 8 per layer live, firing values | interp.py; plan riker-interp-shared.json (`--top 8 --n 6`); run files: features-10/20/30.json | yes |
| 24 features, take mean 2.45, 11 of 24 ≥ 3 | Run files: INTERP-FEATURES.md | yes; recomputed |
| Q4_K_M model, L40S, about 40 min | Run files: pod logs | yes |
| Retracted steering result (−20 to +40, loops) | Riker study §5 | yes |
| Activation-study costs $1.29, $0.76, $0.35, $0.26 | app/docs/COSTS.md (15 Nov rows, from the rental statement) | yes |
| Diff map table, controls, flags, signatures | diffmap2 run: REPORT.md, summary.txt, per-model report.md (4 Dec 2026) | yes |
| Diff map pod: RTX A6000, $0.69/h, about 9.9 h, about $6.81 | diffmap2 run.log (rental driver, rate times time) | yes; an estimate, not a bill |
| 31 Bill / 41 Riker mispaired; Bill 7 = Qwen 16, 0.9998, 2% | Bob commit 37d38f3 (PR #440) | yes |
| Riker public shards 1 to 15 of 17 | Hugging Face file list of MouseWurX/28Bob-Riker; diffmap2 summary (15/15 files) | yes |
| Layers 0 to 3 re-run: weakest match 0.9991 / 0.9999, margin 0.896, no sharp flags | Laptop re-run, 6 Dec 2026 (diffmap.py at 1aca585, includes 37d38f3): summary.json and experts.json per model; shard sha256s matched Hugging Face | yes |
| Lazarus: under 10 neurons, 7 of 12,000+, 23 trajectories, ≥ 98.8%, 91.4% at 9.7% | Zeng et al. (2026), arXiv:2611.15118, abstract | yes |
| Every figure | Drawn by `app/docs/test-results/data/2026-11-15-riker-interp/make_charts.py` from the files named under each figure; rerun it to rebuild them | yes |

The bit-level JSON behind the run files stays on the owner's PCs; the paper uses its transcription.

## References

- Arditi, A., Obeso, O., Syed, A., Paleka, D., Panickssery, N., Gurnee, W., and Nanda, N. (2024). Refusal in Language Models Is Mediated by a Single Direction. arXiv:2406.11717.
- Betley, J., Tan, D., Warncke, N., et al. (2025). Emergent Misalignment: Narrow finetuning can produce broadly misaligned LLMs. arXiv:2502.17424.
- Bricken, T., Templeton, A., Batson, J., Chen, B., Jermyn, A., et al. (2023). Towards Monosemanticity: Decomposing Language Models With Dictionary Learning. Transformer Circuits Thread.
- Chen, R., Arditi, A., Sleight, H., Evans, O., and Lindsey, J. (2025). Persona Vectors: Monitoring and Controlling Character Traits in Language Models. arXiv:2507.21509.
- Dai, D., Deng, C., Zhao, C., et al. (2024). DeepSeekMoE: Towards Ultimate Expert Specialization in Mixture-of-Experts Language Models. arXiv:2401.06066.
- Gao, L., Dupré la Tour, T., Tillman, H., et al. (2024). Scaling and evaluating sparse autoencoders. arXiv:2406.04093.
- Lasby, M., Lazarevich, I., Sinnadurai, N., et al. (2025). REAP the Experts: Why Pruning Prevails for One-Shot MoE Compression. arXiv:2510.13999.
- Meng, K., Bau, D., Andonian, A., and Belinkov, Y. (2022). Locating and Editing Factual Associations in GPT. arXiv:2202.05262.
- Muennighoff, N., Soldaini, L., Groeneveld, D., et al. (2024). OLMoE: Open Mixture-of-Experts Language Models. arXiv:2409.02060.
- Shazeer, N., Mirhoseini, A., Maziarz, K., et al. (2017). Outrageously Large Neural Networks: The Sparsely-Gated Mixture-of-Experts Layer. arXiv:1701.06538.
- Turner, A. M., Thiergart, L., Leech, G., et al. (2023). Steering Language Models With Activation Engineering. arXiv:2308.10248.
- Wang, M., Dupré la Tour, T., Watkins, O., et al. (2025). Persona Features Control Emergent Misalignment. arXiv:2506.19823.
- Zeng, Y., Severi, G., Bullwinkel, B., Horvitz, E., and Papailiopoulos, D. (2026). Lazare, veni foras: Reprogramming Dormant Neurons to Backdoor AI Agents. arXiv:2611.15118.
- Zhang, F., and Nanda, N. (2023). Towards Best Practices of Activation Patching in Language Models: Metrics and Methods. arXiv:2309.16042.
- Zheng, L., Chiang, W.-L., Sheng, Y., et al. (2023). Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena. arXiv:2306.05685.
- Zou, A., Phan, L., Chen, S., et al. (2023). Representation Engineering: A Top-Down Approach to AI Transparency. arXiv:2310.01405.

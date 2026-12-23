# Appendix A. Concepts and ideas we explored

This appendix lists the ideas tried or designed while building Bob, Lamplight and Lightsmith, in plain words, with where each one stands on 23 December 2026 (rows added or changed on 20 December cite sections 5.12, 6.13 and 13.7.15 to 13.7.18; on 23 December, sections 6.14 and 13.7.19). "Tested" means measured in our lab; "built" means the code exists but has not yet shown a gain; "designed" means planned only. Every result here is in the chapter named; nothing new is claimed. Ideas still unproven are unproven in our lab, as we have yet to test.

## A.1 Running brains fast

| Idea | In plain words | Where it stands | Section |
|---|---|---|---|
| Settings before engine | Tune the reading step, flash attention, fit margin and chat-memory type first | Tested: most of the gain over stock | 5.3 |
| Expert copy cache | Keep the hottest experts of a MoE brain on the card | Tested: +25 to 45% writing on Qwen 4 35B; reading drops | 5.4, 5.11 |
| Borrowing (lending experts to long reads) | Use the copy cache to speed up reading long prompts | Tested: helps reading, failed Gate 1 on 22 November | 5.4.3 |
| Stand-ins | Use a cheaper expert when the right one is not on the card | Tested: 16 to 23% faster, words change; Turbo only | 5.4.1 |
| 3-bit chat memory | Store the chat memory in 3 bits | Tested: allowed for long chats | 5.4.1 |
| Progressive chat memory | Mixed 3/4/8 bits by age | Tested: failed on speed | 5.4.1 |
| Look-ahead | Load the next experts early | Tested: opt-in for long contexts | 5.4.1 |
| FP4 experts | 4-bit float experts on new cards | Tested: failed the quality gate | 5.4.4 |
| GUPPI per-PC fitting | Measure each PC and fit the brain to it | Tested; one-try rule for small brains | 5.5 |
| GUPPI counts the MTP head | Plan the head and its chat memory, and replan a load that comes out over the card | Tested on the home PC: 64K chat, no spill; release 51 | 5.12.4 |
| Chat memory to 4 bits before cutting | When a load would spill, step chat memory q8_0 to q4_0 before shortening the chat or moving experts | Default since 17 December (MouseWurX) | 5.12.4 |
| Experts home behind hand-set overrides | Keep whole expert layers on the card from the last layer down; MTP off when under half the experts fit | Tested: 93% of the hand-set writing speed with 45% more chat; merged | 5.12.4 |
| Pinned upload on Vulkan | Copy experts from locked RAM so the card does not wait | Tested: writes after a long read 7 to 13 to 55.6 to 81.1 | 5.12.4 |
| MTP head fingerprint | Tell Qwen 4's old and new guessing heads apart from four small tensors | Built and used | 5.12.2 |
| Whole on the card | Load every layer on the card when it fits, not `--fit` | Built and merged (PR #416); proven on a rented card only | 5.9 |
| GUPPI inside the engine (live guard) | The engine steps down on heat or low memory by itself | Built (0175, off); tied Bob's GUPPI on the laptop | – |
| Gears (start gentle, work up) | Raise the reading step in tiles of 128 while memory allows | Built (off); laptop run had no room to climb | – |
| Live dials | Change context, step, cache and guesser without reloading | Built (0171) | – |
| RAM guard ladder | Free memory step by step, then pause and ask, never kill | Built (Lamplight 0200, 0201, 0278; Lightsmith ladder, off) | – |
| Engine decides word-table placement | The engine, not Windows, decides RAM or drive for Qwen 4's word-pair table | Asked for 4 December; the table stays in RAM as a lookup and is never counted for the card | 5.12.4 |
| Keep the prompt start stable | Same opening bytes each message so chat memory is reused | Tested: keeps 97 to 99.8% | 5.6 |
| Guessing ahead (MTP, DSpark, DFlash2) | A small head or drafter guesses words, the brain checks | Tested: pays whenever most experts sit on the card (Qwen 4 IQ3_XXS 140 to 168 t/s); loses with experts in RAM | 5.7, 5.10, 5.11, 5.12 |
| Guess depth as a dial | Guess deeper as confidence rises, shallower as it falls | Engine side built (off); wiring to the conductor asked | 5.10 |
| 1-bit "sign" draft head | A tiny copy of the output head for drafting | Tested: +7%; default with an MTP head | 5.10 |
| Guess trees | Check several guesses at once | Tested: slower than a chain on the 27B | 5.10 |
| Suffix guesses | Guess from earlier chats' text | Built (0153, off); replay 1.99 to 2.61 words a step | – |
| FLYX's loop on the card | One graph a round, no host syncs | Measured as the main gap (40 to 50%); not yet ported | 5.10 |
| Kernel fusion | Fewer, bigger kernels | Measured: about 75% of the smaller plain gap | 5.10 |
| Vulkan for everything | Every feature on AMD and Intel too | Tested on NVIDIA through Vulkan and software Vulkan | 5.8, 5.10 |

## A.2 Squeezing brains

| Idea | In plain words | Where it stands | Section |
|---|---|---|---|
| Better rounding (GPTQ, GSQ) | Round weights with the error spread out | Tested: biggest lever at the same size | 6.5 |
| Trellis codes (LDLQ, YAQA) | Code runs of weights as a path | Tested: about 4 times closer than llama.cpp's IQ2_XXS (importance matrix, same size) at 0.6B; 40% closer than IQ2_XXS at 4B | 6.6, 6.11 |
| Bits by part and by word | More bits where drift is high | Tested: closer, but not better on jobs | 6.7 |
| Healing | Short training after squeezing | Tested: small gains, inside the noise | 6.8 |
| WickTrim | Pick a standard type per tensor to an exact byte budget, by a job-weighted price, then re-round; expert cuts as the 0-bit rung | Tested: on Qwen 4 35B 29% to 59% less drift than stock and about level with GSQ-RCO; trellis dropped 21 December; job scores still to run | 6.10, 6.11, 6.14 |
| A cut is a 0-bit squeeze | One solver gives experts 0, 2, 3 or 4 bits | Built in the planner | 6.10 |
| One file, many sizes | A 2-bit base plus layers GUPPI adds or drops | Designed only | – |
| Training while squeezed (QAT) | What Ternary Bonsai likely does | Designed only | 6.10 |
| MouseWurX's I/K rule | I-quants for sensitive parts, K-quants for speed | Tested on a dense 4B: lost to trellis; MoE untested | 6.11 |
| WickBook | Our own code-book format | Tested on a 4B: 39% less drift than stock at 2 bits, loses from 3 bits up, writing 0.84 times stock; research only | 6.12, 6.13.1 |
| Folding cut experts into twins | Merge each cut expert into its closest kept one | Tested: worse than a plain cut at every width; out | 6.13.2 |
| Every expert at fewer bits | Keep all experts at 2 bits instead of half at 4 | Tested: about a third of the cut's drift at the same bytes | 6.13.2 |
| GSQ-RCO as the default | IST's exact-budget planner plus learned rounding, written as stock types | Default since 8 December; same-size test against stock still to run | 6.13.3 |
| Checking the price on real layers | Squeeze a few single layers for real and rescale the estimate before planning | Tested: fixed Glimmer, where the estimate was off by up to 702 times | 6.14 |
| Keeping the joining matrices at 8 bits | Small tensors every layer passes through, kept at Q8_0 or BF16 | Tested: 10% to 32% less drift in our files, 8% to 11% in stock's | 6.14 |
| Hide never-read word-table rows | Skip the hash-table rows Latin text never reads | Tested: 54% hidden, no jobs lost | 6.13.4 |
| Train only the word table | Teach the rows the lessons read; or give a small brain its own small taught table | Built in the Lab; no finished run | 6.13.4 |

## A.3 Making and teaching brains

| Idea | In plain words | Where it stands | Section |
|---|---|---|---|
| Clean lessons over more lessons | Read every lesson, keep only clean ones | The thesis claim; decisive retrain not run | 1, 13 |
| Held-out jobs never taught | Test jobs never become lessons | Rule, enforced | 4 |
| Heal on the brain's own passing jobs | Heal data is its own successful work in its own tool shape | Rule from 30 November | 6.10 |
| REAP expert cuts | Remove the least-used experts | Tested at every keep level | 13.7.8 |
| The brake, not an evil neuron | Unwanted habits are a direction held back by a group of experts | Studied | 12 |
| Looping brains | Run some layers more than once, with per-pass adapters | Built (0176, off); rehearsal waits for a card | 15.7 |
| Self-drafting loops | One pass guesses, the full loop checks | Designed only | – |
| Hexalisk | Our own small brain, smaller than Ternary Bonsai at 57 of 65 or better | Waits for Qwen 4 27B | 6.10 |
| Lightsmith | Bob's brain rewritten in Rust | Under way | – |
| Facts packs from books | Cut a book into passages by its layout, extract facts, look them up in chat | Tested: 33 to 52 of 58 on one textbook; just short of the bar | 13.7.16 |
| A test for every pack | Each pack is tested A/B against the brain alone before use | Rule from 9 December | 13.7.16 |
| Magnus and Maximus from GVS5H | A paper's manager, worker and finisher loop, with a judge from another family | Built; first run waits | 13.7.17 |
| A reviewer on another computer | A second brain on the laptop reviews Bob's diffs | Built; 2 of 5 reviews caught a real bug | 13.7.17 |
| Refusal dial | Remove a brain's refusal direction while it runs, no new file | Tested with a real direction: refusals 38 to 0 of 40, but 15 fewer code passes of 180; thresholds keep shut replies stock; "latch" designed, not built | 13.7.17, 13.7.19 |
| Smooth blend for 3D | Build objects from blended smooth shapes instead of mesh code | Tested in a pilot: better on organic objects; Bob's default for Blender | 13.7.18 |

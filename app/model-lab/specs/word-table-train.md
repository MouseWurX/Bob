# Spec: model 1, train only Qwen 4's word-pair table (backbone frozen)

From the Models project, 13 December 2026. Handoffs #48 Phase 1 and #50 Stage 1, cut down to what the owner decided
on 13 Dec: the first two models are not cut; model 1 changes only word-table rows; changed words are fine, only worse
answers count; no 5.5B-token teacher set. Nothing here has run yet: every number below is unproven in our lab, as we
have yet to test.

Recipe for the Lab: [word-table-train.json](word-table-train.json) (`"ready": false` until Lightsmith builds the
program, see "What the Lab must add").

## The one fact that shapes the plan

The word-pair table (`per_layer_token_embd`, 160,003,584 rows x 128, 20.5B weights) is a **hash table**, not one row
per token. Each token reads several rows picked by hashing the last 2 to n tokens
(`mixed = t0*m0 ^ t1*m1 ^ ...; row = mixed % head_vocab + head_offset`, Lamplight `src/models/qwen4exp.cpp`,
`llm_graph_input_qwen4exp_ple::set_input`). So a row has no script. Chinese and English n-grams land in the same rows.

What follows from that:

1. "Non-Latin rows" can only mean rows that Latin and code text rarely or never reads. Our count (word-table.md, run 1)
   saw 10 MB of Latin text read 10.7% of rows, and new Latin text kept reading rows the count had not seen.
2. Training those rows on English and code lessons does almost nothing: the lessons do not read them, so they get no
   gradient. Zeroing them first frees no room that Latin text can reach.
3. To give Latin text the freed room, the lookup itself must change (#48's `gate_distill * proj(distill_ngram)`: a
   second hash into the freed rows plus new tensors). That is engine work in Lamplight, and the file then runs only on
   Lamplight. It is parked as model 1b, below.

So model 1 does the part that works on any llama.cpp: **train the rows the lessons actually read, and stop caring what
happens to non-Latin text** (the owner's rule). A row shared by an English n-gram and a Chinese one is ours to change.
The guard is Latin quality only.

## Model 1 in one paragraph

Base: our own uncensored Qwen 4 35B-A3B (public GGUFs at `MouseWurX/Qwen4-35B-A3B-Uncensored-GGUF`, BF16 to
Q3_K_M). Training needs the BF16 safetensors those files were made from (pre-launch check: find and pin them; if only
the BF16 GGUF is left, convert it back to safetensors on the pod first). The stock file for every check is our own
Q4_K_M from that repo, and the trained file is the same Q4_K_M with only the table swapped.
Freeze every weight except `per_layer_token_embd` (MTP head too). Train only the rows the lesson text reads, with
sparse Adam, on about 300 verified Ergo bug-fix traces turned into Bob's tool format, plus 15% plain text anchored to
the stock model. Write the new table into the same GGUF the stock file uses (every other tensor copied byte for byte,
as the table-bits kit did). Turning the change off = the stock file, which we already have, so rollback is exact by
construction and needs no gate tensor.

## Lessons

Source: HF `inference-optimization/Ergo-MXFP4-agentic-traces`, 700 full-Ergo SWE-smith Python bug fixes (Dec 8-9).
Scored 13 Dec by Bob's lesson scorer: 307 are clean and passed their last test run once rule D4 is relaxed for
teacher data; 65 pass with D4 as is.

1. **Pin** the dataset by commit and sha256.
2. **Convert** each trace to Qwen 4 ChatML with Bob's tool names and call format (the shell, read, edit and search
   tools of Bob's coding set), so the n-grams the table learns are the ones Bob's own jobs read. SWE-agent tool names
   left as they are would teach the table n-grams Bob never says.
3. **Score** with `app/model-lab/lesson-scorer.mjs` and the never-train list. Teacher-data change: D4 (short thinking)
   becomes a warning, not a fail, because Ergo's long thinking is the teacher's style, not a mistake. Every other rule
   stands (clean tool calls, job done, right answer, no held-out overlap).
4. **Verify patches.** Keep only traces whose final patch passes the task's SWE-smith tests. Re-running those tests
   needs each repo's SWE-smith environment (Docker images), which our cloud CPU box cannot pull; the pilot trusts the
   trace's own final test run, and the report says so. A real re-run belongs on the laptop runner later, if wanted.
5. **Split** 90/10 by task (about 277 train, 30 validation). The validation traces are only for early stopping.
6. Never: the 65 held-out jobs or anything close to them (heldout-jobs-pack.md), the poisoned Nov 8-14 sets.

Size: unknown until converted; SWE-smith agent runs are long, so expect a few million tokens. The report prints it.

## Training recipe

| Setting | Value | Why |
|---|---|---|
| Trained weights | `per_layer_token_embd` rows read by the train text only | sparse, the rest stays byte-identical |
| Frozen | everything else, including the MTP head and the router | model 1 = table only (#50 Stage 1 also trains the router; we don't, to keep rollback to one tensor) |
| Optimizer | sparse Adam on touched rows, lr 1e-3, no weight decay, 1 epoch, warmup 50 steps | #50's table rate |
| Pull to start | L2 toward each row's stock value, 1e-4 | rows hit by only one or two n-grams otherwise memorise them |
| Anchor | 15% of batches are wikitext-2 train + clean Nov 16 lessons, loss = KL to the stock model's next-word odds (precomputed once, top 64) | keeps Latin text the same where lessons don't speak |
| Loss on lessons | assistant tokens only (thinking, calls, answers), not tool results | |
| Length | up to 16K tokens a sample, longer ones cut at a turn edge | fits the card |
| Stop | validation loss stops falling for 2 checks (every 10% of the epoch) | |
| Precision | backbone frozen in FP8 on the card, table in BF16 in CPU RAM, touched rows copied in per step | the whole model in BF16 (114 GB) does not fit an 80 GB card |

Output: `table.safetensors` (only the trained tensor) plus the GGUF with the table rewritten at the stock file's table
type. Report: rows touched, tokens, train and validation loss, anchor KL, rows changed by more than 1%.

## Checks (all on the same rental, after training)

Judged against the stock file, same settings, same seed.

1. **Same file elsewhere.** Every tensor but the table byte-identical to stock (sha256 per tensor).
2. **Drift on plain text** (quick check, kld.md): KLD vs stock on wikitext-2 test and held-back lessons. Bar: wiki
   KLD under 0.05. Bigger drift on plain text means the anchor failed; stop there.
3. **Held-out jobs**: all 65, three rounds (heldout-jobs-pack.md), Effort medium, reasoning set by the Effort level,
   checked before the jobs start. Pass if the score is at least stock's, within the 5-a-round swing.
4. **Bad tool calls**: share of calls that fail the format check, or need a retry turn, over the same runs. Reported
   beside stock; the #48 aim is 30% fewer. Model 1 passes on "no worse answers" (the owner's rule); 30% fewer bad calls
   is the bar to move on to model 1b or Phase 2.
5. **Speed**: llama-bench writing and prompt speed, must match stock (same tensors, same types).

Dropped from #48 for model 1: the gate-selectivity test (no gate tensor), bit-identical gate-off logits (gate off is
the stock file), and the 200-task suite (we use the 65 held-out jobs until a 200-task suite exists).

## Cost card (not launched; RunPod is $7.66, under the $10 floor)

One A100 80 GB, RunPod, about $1.19 to $1.39 an hour (check the live price at launch).

| Step | Time | Cost |
|---|---|---|
| Fit check (load, one 16K step, stop) | 10 min | $0.20 |
| Download base BF16 (~114 GB) + traces, convert, score | 25 min | $0.55 |
| Train, 1 epoch, a few M tokens (guess: 3 to 5K tokens a second) | 30 to 45 min | $0.70-1.00 |
| Rewrite the table into the GGUF, tensor check | 15 min | $0.35 |
| Drift + 65 jobs x 3 rounds, stock and trained | 60 min | $1.30 |
| **Total** | **about 2.5 h** | **about $3.10-3.40, cap $4.00** |

The fit check runs first and stops the pod if FP8 backbone + 16K does not fit; the fallback is a 141 GB H200 at
about three times the hourly price, which breaks the $4 cap and needs the owner's go. Inside the standing approval
($4 each) once RunPod is back above $14. The A100 is #48's pick; the older rule "big models on fast cards only (H200 class)" (AGENTS.md section 3) would put the run near $9 and outside the standing approval, so the card type is the owner's call (so the run cannot take it to $10 or less). kit-common safety: dollar cap only,
stall watchdog, live pack.

## What the Lab must add (Lightsmith)

1. Forge: Qwen4-35B-A3B (qwen4exp) training, BF16 safetensors in, backbone frozen, **train one named tensor** with
   sparse row updates (table in CPU RAM), FP8 frozen backbone.
2. Lessons: import a foreign trace set (SWE-agent style) with a tool-name map into Bob's tools, then the lesson scorer
   with a "teacher data" switch that turns D4 into a warning.
3. Export: write one trained tensor into an existing GGUF, copying the rest byte for byte, at the source tensor's type.
4. Test: held-out jobs stock vs trained, plus the bad-tool-call rate, in one report.

Until those land, model 1 cannot run "through the Lab" as the project rules want.

## Model 1b (parked): the freed rows for real

#48's version: zero the rows only non-Latin text reads (count with Lamplight `LLAMA_TABLE_COUNT`, PR 83, on a Latin
and a non-Latin text), then add a second hash head that sends Latin n-grams into those rows, mixed in by
`gate_distill * proj(...)` starting at 0. Needs: Lamplight new tensors + lookup, the converter, and Lightsmith
training for it. Lamplight-only file. Worth it only if model 1 shows the table can learn tool habits at all.

Lamplight PR 83 (row mask A11, read counts A11b, hot rows A13) is still a draft: card-tested for exact words with all
rows kept, a re-run after the 4 GiB fix pending. Model 1 does not need it (no rows masked); 1b does.

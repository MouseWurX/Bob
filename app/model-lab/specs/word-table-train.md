# Spec: model 1, train only Qwen 4's word-pair table (backbone frozen)

From the Models project, 13 December 2026. Handoffs #48 Phase 1 and #50 Stage 1, cut down to what the owner decided
on 13 Dec: the first two models are not cut; model 1 changes only word-table rows; changed words are fine, only worse
answers count; no 5.5B-token teacher set. Nothing here has run yet: every number below is unproven in our lab, as we
have yet to test.

Recipes for the Lab: [word-table-train.json](word-table-train.json) (model 1) and [word-table-1b.json](word-table-1b.json)
(model 1b). Status 16 Dec: Lightsmith built both (model 1: Lightsmith PR 121, Lab job "Train word table"; 1b: PR 124,
merged). Model 1 has not run on a card; 1b has had smoke runs on npc only.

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
   Lamplight. That is model 1b, below; it ended up with its own small table instead (section 1c).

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
2. **Drift on plain text** (quick check, kld.md): KLD vs stock on wikitext-2 test and held-back lessons. Logged
   only: drift is expected and is never used to call a result good or bad (owner, 16 Dec).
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
($4 each) once RunPod is back above $14, so the run cannot take it to $10 or less. The A100 is #48's pick; the older
rule "big models on fast cards only (H200 class)" (AGENTS.md section 3) would put the run near $9 and outside the
standing approval, so the card type is the owner's call. kit-common safety: dollar cap only, stall watchdog, live pack.

## What the Lab must add (Lightsmith)

1. Forge: Qwen4-35B-A3B (qwen4exp) training, BF16 safetensors in, backbone frozen, **train one named tensor** with
   sparse row updates (table in CPU RAM), FP8 frozen backbone.
2. Lessons: import a foreign trace set (SWE-agent style) with a tool-name map into Bob's tools, then the lesson scorer
   with a "teacher data" switch that turns D4 into a warning.
3. Export: write one trained tensor into an existing GGUF, copying the rest byte for byte, at the source tensor's type.
4. Test: held-out jobs stock vs trained, plus the bad-tool-call rate, in one report.

Built by Lightsmith (PR 121): `table_train.py`, `table_lessons.py`, `gguf_swap.py` and the held-out compare. Still
missing: a tool-job runner that fills `jobs[].calls` and `jobs[].retries`, so the bad-call rate shows "not measured".

## Test method for model 1 and 1b (owner, 17 Dec)

Fixes for six weak points found after the 17 Dec jobs check. They apply to every arm from now on.

1. **Effort is set, never left to default.** Bob's do-jobs now sends an explicit Qwen 4 effort on every step (Bob PR
   503: Minimus off/off, Medius low/off, Magnus high/low, Maximus xhigh/high; never max). Every run logs the effort its
   first request got, and a run without that line doesn't count. Past runs: the 17 Dec IQ3_XXS arms ran at low
   (set by hand); the first IQ1_S arm A and any do-jobs run before Bob PR 503 ran at high (the template's default).
2. **All 65 jobs run.** LibreOffice is installed for the 6 office jobs before any verdict run. A run with jobs missing
   is reported, but it is not a verdict.
3. **Paired, per job.** Each arm runs the same 65 jobs with the same seeds. The report shows each job's passes out of 3
   for both arms, the jobs fixed and lost, and a sign test on the jobs that differ. If that test is unclear (p over
   0.2), run 2 more rounds of both arms before calling it.
4. **A top baseline.** UD-Q4_K_XL of the same model runs all 65 jobs once, at the same settings, so we know how much
   IQ3_XXS and IQ1_S/IQ2 already lose.
5. **Tuning jobs apart from the verdict jobs.** Choices between arms (gate scale, slots, pairs vs triples) use a
   separate dev set: 20 jobs from the same seeded writers (mail, office, repo, web) with new seeds, checked against the
   65's hashes. The 65 are used only for final verdicts.
6. **Pick by jobs, not KLD.** The 1b gate scale is picked by dev-set passes (alphas 0, 0.5, 1; ties go to the smaller
   one). KLD stays logged only.

## Model 1b: a second word table taught by a bigger file, on the owner's own devices (handoffs #59, #60, #65)

Owner's ask (via Lightsmith #60): win back what experts lose when they drop bits. Student = an IQ1_S file, teacher = an
IQ3 file of the same model, both on his own devices (the teacher may load over Bob Net). Recipe for the Lab:
[word-table-1b.json](word-table-1b.json), program `table_1b.py` (Lightsmith PR 124, merged).
Lamplight, all in lamplight-next: 0305 row count (PR 127), 0331 ple2 (PR 128), 0332 act-dump `--act-at in` (PR 129),
0333 `ple2.layers` (PR 130), 0334 ple2's own table (PR 131); CPU tests only, nothing on a card yet. The Lab writes the
ple2 keys and tensors straight into the student GGUF (gate F32 and mask I8, never quantized); no HF checkpoint step.
Every number here is unproven in our lab, as we have yet to test.

**Files.** Base = an uncensored Qwen 4 35B-A3B. Teacher = the abliterated GSQ-RCO IQ3_XXS on npc (the file the 17 Dec
jobs check used). The student must be made from the same abliterated base, so teacher and student differ only in bits.
Student (18 Dec): SC117's abliterated GSQ-RCO IQ2_S shard 1 with the same ISTA ngram shard 2 the teacher uses (the
teacher is exactly SC117's intended pair, checked on HF). The IQ2_XXS requant is a side arm; its stock floor was
5/64, 5/65, 6/63 (3 jobs not run). MTP patch off for all held-out and 1b runs. Student = an **IQ2_XXS** of
the same base (17 Dec: IQ1_S gives almost no answers, so it can't show a gain; IQ1_S stays as a side arm), made by our default quant path (GSQ-RCO) with the same imatrix. Same tokenizer, so per-token comparison is
fine here (unlike Ergo or Kimi).

### 1. Latin tokens, and freed rows (freed-row mode only)

- Latin tokens (both modes): a token whose text uses only U+0000-U+024F (Latin and code), U+2000-U+27BF
  (punctuation, arrows, math operators and symbols) and whitespace. This is `ple2_token_mask` (1 = Latin).
- The rest of this section is for the freed-row mode, now an option (`--table freed`); the default is ple2's own
  table (section 1c).
- Count rows with Lamplight `LLAMA_TABLE_COUNT` (PR 83, 0305) on **Latin counting text of at least 200 MB**: Bob
  tuning jobs, wikitext-103 train, code (Python, C++, Rust, JS, PowerShell), Lean and math. Never the 65 held-out jobs.
  Run 1 showed 10 MB is far too little (new Latin text kept reading unseen rows).
- **Freed = rows the Latin counting text never read.** Everything it read stays as stock. Non-Latin use is ignored
  (owner's rule).
- Check before training: zero the freed rows (LLAMA_TABLE_KEEP = read rows) and measure drift against stock on
  held-back Latin text (wikitext-2 test, held-back lessons). Logged only (drift is expected). The pass or fail is the held-out jobs test in 1c. The report prints rows freed, as a share and in GB.

### 1b. Where ple2 adds (finding, 15 Dec)

Lightsmith's npc smoke run found that Qwen 4 35B's file has `qwen4exp.ple.layers = [1]`: the word table feeds only
layer 1. If ple2 followed it, the fit could only fix the gap left by the word lookup and layer 0, and expert losses in
layers 2 to 39 would never reach it. So ple2 gets its own layer list, `qwen4exp.ple2.layers` (Lamplight ask), set
to **every layer 1 to 39** (not the MTP layer). The rows are looked up once a token and shared; each layer has its own
proj and gate. Extra work a token: about 40 small projections (128 x n_heads by n_embd), under 1% of the active
weights; to be measured. Blocks: 4 blocks of about 10 layers.

### 1c. Freed rows: drift measured (npc runs, 16 Dec)

Lightsmith's runs (IQ1_S student, 260 MB count text): hiding the 86M rows the count text never read raised drift
(KLD vs the same file) by 0.179, with 3.75% of held lookups landing on them. Hiding a random 2M of them: 0.050. Under
a 0.02 drift bar only about 600K rows (0.4% of the table) could be taken.

**Drift is not answer quality.** KLD is measured and reported, never used to judge a result: drift is expected (owner, 16 Dec). The owner's rule for this work is that changed words are fine and only worse answers
count. No answers have been measured yet. So the free bar is now the jobs, not KLD:

- Test (queued with Lightsmith, npc, $0): the 65 held-out jobs, 3 rounds, IQ1_S stock vs IQ1_S with all 86M
  never-read rows hidden (`LLAMA_TABLE_KEEP`). Also jobs fixed, jobs lost and tool calls attempted.
- If hidden is no worse (inside the 5-a-round swing), the freed-row mode is fine at full size and becomes the default
  again (#48's plan, no extra file size). If it is worse, the own table (Lamplight 0334, 2 heads x 1M slots, about
  0.27 GB at Q8_0, gate 0 = exactly the student) stays the default.
- Until then both modes stay in the Lab. KLD is measured and logged, never a bar (owner, 16 Dec: drift is expected).

### 1d. Answer check result (Lightsmith, npc, 17 Dec): freed rows are the default again

65 held-out jobs (59 runnable; 6 LibreOffice jobs not set up), 3 rounds, reasoning effort low, 128K a job:

| File | Round 1 | Round 2 | Round 3 |
|---|---|---|---|
| IQ3_XXS stock | 46 | 46 | 49 |
| IQ3_XXS, all 86M never-read rows hidden | 46 | 47 | 50 |

No worse (inside the swing), despite the 0.179 KLD. So **freed-row mode is the 1b default again, at full size**: ple2
takes all the rows the 260 MB count text never read (about 86M rows, 54% of the table), no extra file size, as #48
planned. ple2's own table (0334) stays as an option. The recipe now passes `--table freed --slots 0`.

IQ1_S stock mostly gave no answer (web 0/11, mail 0/25; thinking ran on, and that arm ran at high effort). So the 1b
student is now IQ2_XXS, with IQ1_S as a side arm ("answers where it gave none").

### 1e. Baselines on all 65 jobs (npc, 18 Dec, effort low, MTP off)

| File | Passes (of 65) | Notes |
|---|---|---|
| Q: UD-Q4_K_XL, SC117 abliterated | 58 (1 round) | 1 slot at 43K context (RAM), C/D/F used 131K |
| C: abliterated IQ3_XXS, stock table | 52 / 52 / 55 | |
| D: C with 86M never-read rows hidden | 52 / 53 / 56 | no worse than C |
| F: IQ2_XXS requant, stock | 5-6 a round | side arm; main student is now IQ2_S |

IQ3_XXS sits about 3 to 6 jobs a round under Q4 (context differs, Q4 is one round).

### 2. The loss: layer-local least squares (Lightsmith option b)

We pick option (b). It needs no backward pass, so it fits a 16 GB card. (a), ggml backward passes, only if (b) falls
short of the bar below. (c) doesn't fit.

- Text: about 2M tokens, teacher-forced (no generation): the scored Ergo lessons in Bob's format (the model 1 set),
  Bob tuning jobs and wikitext-103. 10% is held back for judging. Never the held-out jobs.
- Dump (`llama-act-dump`, stream mode): for every layer il, the **hc mean of the stream entering layer il**
  (`t_layer_inp`, = hc mean of `l_last-<il-1>`; for the first layer, the stream after the token embedding), n_embd
  wide, F16, from teacher and student on the same tokens. ple2 adds one vector to every hc stream, so the best
  single vector for a gap across hc streams is their mean: n_embd wide is exact, and hc times less disk.
- Gap `G_il = teacher - student` at that point. Target for layer il's ple2: the **new** gap since the last PLE layer,
  `r_il = G_il - G_prev` (the first PLE layer takes `G_il` itself). The targets add up to the whole gap, so layers in
  one block don't all chase the same gap. The block re-dump then measures what is really left.
- Model: `r_l ~ gate_l * proj_l(sum over ple2 heads of row[slot(n-gram)])`, only on tokens whose whole n-gram
  window is Latin. Other tokens add nothing.
- Fit by alternating ridge solves, 3 rounds: (i) proj fixed, solve each ple2 row from its own normal equations (sparse:
  a row sees only the tokens that hash to it; ridge 1e-2 toward 0 in the first block, toward the rows already solved
  in later blocks, since the rows feed every listed layer); (ii) rows fixed, solve each `proj_l` (dense,
  ridge 1e-3). Start proj at a random orthogonal matrix scaled 0.02, rows at 0.
- Layers 1 to 39 in 4 blocks of about 10. After each block is fitted, dump the student again with that block's ple2 on, so later
  blocks see the earlier fixes (errors don't stack up unseen).
- Stream the dumps in chunks of 64K tokens and add them to the normal equations. Delete each chunk after use, so disk
  stays small. Keeping a full 2M-token dump of both files would take hundreds of GB.
- Anchor: there's no separate anchor loss. The gate sweep (below) and the plain-text bar do that job, and the word
  table itself is never touched (own-table mode) or only its unread rows are (freed-row mode).

### 3. The gate

- `ple2_gate` starts at 0 everywhere, so the file is exactly the student.
- During the fit the gate is 1 inside the model, so the rows and proj take the whole scale.
- After the fit, one scalar `alpha` multiplies every layer's gate: try 0, 0.5 and 1 and keep the alpha with the most
  passes on the dev job set (test method 5 and 6; ties go to the smaller alpha). KLD to the teacher at each alpha is
  logged only. Write `gate_l = alpha` (F32, never quantized). With alpha 0, the
  file is the student, byte for byte.

### 4. Judge

1. Logged: KLD student-to-teacher on the judging half of the held-back text, gate at the picked alpha vs
   0. A guide to how far the fit moved the student, not a pass or fail.
2. Logged: wikitext-2 KLD to the teacher.
3. **The verdict**: 65 held-out jobs, 3 rounds: student 1b vs student, and vs teacher. Pass on "no worse answers"
   (owner's rule). The
   gain we want is closing part of the gap to the teacher.
4. Speed on the owner's PC: writing at most 5% slower than the student (one more lookup a token and a small
   projection at each of 39 layers).
5. Bad tool calls: once the Lab's runner fills `jobs[].calls` and `jobs[].retries`. Until then, "not measured".

### 4b. Outside input (HF forum reply, 16 Dec) folded in

A reply on the owner's HF forum post pointed at ENGRAFT (a removable overlay on Qwen3.8-Flash-Next's hashed n-gram
table, backbone frozen, tested in llama.cpp) and ngram-knowledge-injector (C++ checks, reversible GGUF patch). It also
found repurposed rows still read on fresh text, as our npc runs did, and suggested a small independent table, which
is our own-table default (1c). Added to the plan:

- **Judge, more counts** (model 1 and 1b): held-out jobs fixed vs stock, jobs stock solved but now lost, tool calls
  attempted, and time per solved job, beside the pass score. Fewer bad calls can just mean fewer calls.
- **Did the key arrive in time?** On stock's failed jobs, find the first wrong token and check whether a ple2 key
  (an all-Latin pair or triple) was read at that position or earlier. Report fixes and losses split by that. A key
  that only appears after the mistake can't prevent it.
- **Pairs vs triples**: the reply's address count (Qwen 4 tokenizer, 186K positions) found the top 8K pairs from
  training text reappear at 28% of held-out code and tool positions, triples at 11%; pairs also hit English at 20%.
  Our ple2 uses both (ngram 3). If jobs get worse, try triples only.
- **Later arm, not now: keys by membership.** Only selected keys (frequent pairs and triples at assistant decisions)
  read ple2; a miss adds nothing. Needs an exact-key check in Lamplight. Worth it only if the hashed version shows a
  gain on some jobs and losses on others.
- **Rights**: check the Ergo traces dataset's licence and the teacher endpoint's terms before counting fixes.

### 5. Cost and time

$0: local devices. Estimated npc time: about 2M tokens through the teacher (IQ3_XXS spills into RAM, prompt reading
only) and through the student 4 times, plus the fits. Several hours, so it goes through the npc job queue at night,
in steps that each finish in under 2 hours.

Model 1 (table-only training on a rental) and 1b don't depend on each other. Either can run first.

## How WickTrim made these files, and why

Watch the whole method explained step by step: **[WickTrim explained (video)]({VIDEO})**.

WickTrim is MouseWurX's way of squeezing a model to an exact file size and spending every bit where it hurts the least.
Each step below says what we did and why we chose it.

1. **Drift is the currency.** Every choice is judged by how far the squeezed model's next-word guesses move away from
   the full BF16 model's (KL divergence, "KLD"), not by how close the stored numbers look. Two weights can be equally
   wrong and still matter very differently to the answer, and only the answer counts.
2. **Calibration text from real work, written by the model itself.** The model wrote its own replies to: our agent
   chats from Bob (tool calls, web lookups, Blender), the open practice split of our goal jobs (21 kinds of work,
   including Python, C++, CUDA, Java, JavaScript, HTML, Rust, repo-from-spec, refactors, shell, office sums, CVE fixes and
   tests, detection rules, medicine, graduate science, Lean proofs, research math and puzzles), and 60 tasks from
   [UltraTerminal](https://huggingface.co/datasets/harness-hub/UltraTerminal) (terminal coding, cyber, knowledge work and
   hard tasks; only permissively licensed rows). Our blind test split was never used. We use the model's own words
   because the rounding should protect what this model actually says, not what some other text looks like.
3. **Two-sided statistics, masked to the work (YAQA).** For every coded weight we collect both sides of its Hessian:
   what goes into the layer, and how much each output row matters to the model's own next words (a Fisher estimate).
   The output side only counts the tokens of the answers, so system prompts and pasted tool output don't steer the
   rounding. We also tally, for each kind of job, how much each expert is used, so a later trimmed build can keep the
   experts a given kind of work needs.
4. **One exact byte budget.** Each WickTrim file gets the same coded bytes as the standard llama.cpp file it is
   compared with, so the comparison is fair: same size, which one drifts less? Every part we don't code is kept exactly
   as in that standard file.
5. **A ladder of roundings.** Every coded tensor is rounded at 2, 3 and 4 bits into trellis codes (16x16 tiles, each
   a short bit stream, with random Hadamard rotations on both sides), using YAQA's two-sided error feedback.
6. **The plan.** A planner picks, for every tensor, the rung that costs the least drift for its bytes, until the
   budget is spent exactly. No experts were cut from these files: every expert is kept. The cost of cutting each expert
   was measured and saved for a later trimmed build.
7. **Size check and gate.** Each file is checked against its budget, then measured against the full model on
   wikitext-2 (KLD and same-top-word rate) and, where shown, on the model's own answers in held-back tool work. A file is published only if it drifts less than
   the standard file of the same size, or is smaller than it; the table above shows both numbers either way.
8. **Not done yet.** No healing pass (it needs checked lessons), and job-level scores for these files: unproven in our
   lab, as we have yet to test them.

Measured before this run: on Qwen3.5 4B at the 2-bit size, WickTrim's file drifted about half as much as the standard
file of the same size (median KLD 0.172 against 0.348).
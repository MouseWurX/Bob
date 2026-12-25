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
4. **One exact byte budget.** Each WickTrim file gets the same bytes, on the parts we choose types for, as the standard
   llama.cpp file it is compared with. That keeps the comparison fair: at the same size, which one drifts less? Every
   part we don't plan is kept exactly as in that standard file.
5. **Every tensor priced at every type.** Each planned tensor is written by llama-quantize, with the same importance
   matrix, at each standard type in the running (for example IQ2_XXS up to Q8_0). We then work out how far each version
   would move the model's answers, using the two-sided statistics from step 3. Where a type doesn't fit a tensor's row
   width, llama-quantize's own fallback is what gets priced.
6. **The plan.** A planner picks one standard type for every tensor, the mix with the least total drift that fits the
   budget exactly. The idea of choosing types under an exact budget comes from ISTA-DASLab's RCO work; the drift we
   choose with is our own, masked to the model's own answers and weighted by kind of job. No experts were cut: every
   expert is kept. The cost of cutting each expert was measured and saved for a later trimmed build, with HOPE's
   statistics on which experts work together (MoE models only).
7. **Plain files.** llama-quantize writes the final file from the BF16 weights with the plan's type for each tensor.
   Every type in it is a standard llama.cpp type, so llama.cpp and the apps built on it should load the file at normal
   speed with no patches, once they support the model (unproven in our lab, as we have yet to test outside Lamplight).
8. **Size check and gate.** Each file is checked against its budget, then measured against the full model on
   wikitext-2 (KLD and same-top-word rate) and, where shown, on the model's own answers in held-back tool work. A file
   is published only if it drifts less than the standard file of the same size, or is smaller than it. The table above
   shows both numbers either way.
9. **Not done yet.** No healing pass (it needs checked lessons), and no job-level scores for these files: unproven in
   our lab, as we have yet to test them.

Measured before, with an earlier form of WickTrim that wrote trellis codes instead of standard types: on Qwen3.5 4B at
the 2-bit size, its file drifted about half as much as the standard file of the same size (median KLD 0.172 against
0.348). Whether the plain-type form keeps that gain is what the table above measures.

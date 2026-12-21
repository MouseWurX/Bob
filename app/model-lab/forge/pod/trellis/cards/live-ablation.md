## Live ablation: turn refusals down on a running model, without changing the file

Many models refuse some requests along one direction in their hidden state (Arditi et al., 2024). "Abliterated" models
have that direction cut out of their weights for good. Lamplight can instead do it **live**: a refusal dial on the
running server projects the direction out of the hidden state as each word is made, at a strength you choose, and can be
turned up, down or off between requests, with no reload and the file left as it was. Strength 0 or off gives plain
decoding exactly.

How to do it with these files:

1. Build Lamplight (below) with `llama-server` and `llama-cvector-generator`.
2. Write two prompt lists, one prompt a line, each already in the model's chat format: requests the model refuses
   (`harmful.txt`, for example from AdvBench) and ordinary requests (`harmless.txt`). A hundred or so of each is enough.
3. Find the direction, one per layer:

       ./build/bin/llama-cvector-generator -m {FIRST_FILE} --positive-file harmful.txt --negative-file harmless.txt \
           --method mean -o refusal-dir.gguf

4. Start the server with the dial, then turn it on (and off) whenever you like:

       ./build/bin/llama-server -m {FIRST_FILE} --jinja --refusal-dial ...
       curl -s localhost:8080/context -d '{"refusal": {"direction": "refusal-dir.gguf", "strength": 0.5, "mode": "project", "gate": true}}'
       curl -s localhost:8080/context -d '{"refusal": {"off": true}}'

   `GET /props` answers `refusal_dial: true` when the server has it. The answer to each set lists every place the dial
   went. Start low: on the censored Qwen 4 35B-A3B (ISTA-DASLab's GSQ-RCO IQ3_XXS file) we measured strength 0.5 cutting
   refusals of 40 held-out harmful requests from 38 to 0, with 0 of 40 ordinary requests refused. It is not free: on our
   held-out goal jobs the same model scored 112 of 180 on code with the dial on against 127 with it off, and 52-55 of 67
   against 58 on answer-only jobs. That is why it is a dial and not a new file: use it when you need it.

The dial is Lamplight patches 0329 and 0330 (the refusal dial) with 0336 and 0347 (direction finding on Qwen 4's wide
residual). It works on every backend (CUDA, Vulkan, the processor). You are responsible for how you use a model with
fewer refusals, and for following its licence.
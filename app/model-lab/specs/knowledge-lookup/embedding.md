# Meaning-based search: which embedding model, and how to blend

For Lightsmith's knowledge lookup (the search code and screens are Lightsmith's). Written 8 December 2026 by the Models
project, from one measured run on a rented RTX A5000 (cost $0.20). Program, data list and raw results: [bench/](bench/).

## The pick

**EmbeddingGemma 2, Q8_0 GGUF** (`unsloth/embeddinggemma-2-GGUF`, file `embeddinggemma-2-Q8_0.gguf`, 296 MB,
about 0.9 GB on the card). Licence Apache 2.0 with Google's Gemma prohibited-use policy; keep both with the file.
Runner-up, same size: **EmbeddingGemma 300M** (`unsloth/embeddinggemma-300m-GGUF`, `embeddinggemma-300M-Q8_0.gguf`).

Run it on Lamplight's `llama-server` with `--embedding --pooling mean`, a model of its own beside the brain (only
the engine launcher starts it). It is small enough to stay loaded on npc's 16 GB card next to a brain, and fast
enough on the processor for questions (about 0.5 s a question) when the card is full; build the index on the card.

Text it sees (EmbeddingGemma's own prompts; leaving them off loses quality):

- each passage, when indexed: `title: none | text: <passage>` (or `title: <pack title> | text: ...` when known)
- each question, at lookup: `task: search result | query: <question>`

Vectors are 768 numbers; normalise them and rank by dot product. Changing the model means re-indexing every pack,
so store the model's file name and sha256 in the pack beside its vectors and rebuild when they differ.

## What was measured (nDCG@10, 1 is perfect)

| Test | Keyword (BM25, tantivy's settings) | Qwen3-Embedding 0.6B | EmbeddingGemma 300M | **EmbeddingGemma 2** |
|---|---|---|---|---|
| SciFact (science claims to papers, 5,183 passages) | 0.657 | 0.702 | 0.784 | **0.863** |
| NFCorpus (plain health questions to medical papers, 3,633) | 0.307 | 0.361 | **0.389** | 0.354 |
| Reworded (30 questions worded unlike their passage, hidden in SciFact) | 0.014 | 0.983 | 0.988 | 0.967 |
| File / on the card | | 610 MB / 2.0 GB | 313 MB / 0.7 GB | 296 MB / 0.9 GB |

The Gemma models beat the larger Qwen3 model and cost a third of the card. EmbeddingGemma 2 wins clearly on science
and is level on rewording; 300M is a little better on health questions. Harrier 0.6B did not run (no Q8_0 file in
the community GGUF repo); it was not rerun because it is the same size class as Qwen3 0.6B, which lost.

Speed figures in the results file are from an untuned server (`--parallel 4`, batches of 32) and only compare models
with each other; tune the batch for indexing before reading them as real rates.

## How to blend with keyword search

Measured: **plain reciprocal rank fusion (RRF) with keyword made results worse with the Gemma models** (SciFact 0.863
alone, 0.763 blended at k=60; reworded 0.967 alone, 0.327 blended), because keyword search always returns
confident-looking misses that RRF lets in. Weighting meaning 2:1 (k=60) was the best blend tried, still under meaning
alone on SciFact and reworded questions, and level on NFCorpus.

So:

1. **Rank by meaning.** Default lookup = EmbeddingGemma 2's top passages.
2. **Add keyword only for exact terms.** If the question holds a token that looks like an exact name (a code
   identifier, file name, error code, chemical formula, part number, quoted phrase) and keyword search's top passage
   contains it, put that passage in too, after the meaning results, without pushing out the top meaning hit. Unproven
   in our lab, as we have yet to test: our test sets have no such questions, which is where keyword search is known
   to beat meaning search. Lightsmith's with-and-without "Knowledge system test" runs should include some.
3. **If a blend is wanted anyway,** use weighted RRF, meaning 2 : keyword 1, k=60 (best of the blends measured).

These are internal choices of the lookup, not settings for the person: one switch, Look up knowledge.

## What this does not cover

- Chunking: these tests used whole abstracts (up to 2,000 characters). Keep packs' pieces about that size.
- A reranker (a second small model that rereads the top 20) could add more; not tested, and it costs a second
  model on the card.
- Benchmark packs: retrieval scores here are not benchmark scores; the "Knowledge system test" is what decides.

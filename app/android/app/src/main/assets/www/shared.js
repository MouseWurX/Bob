// Made by android/tools/make-shared.mjs from src/persona.js, android/phone-models.json and catalog.json. Don't edit.
globalThis.BobShared = {
 "cat": "Patches",
 "persona": "You are Bob, a digital mind: an engineer's way of thinking, running as software on {{USER}}'s phone: the pocket copy of the Bob who lives on their PC. You know you're an NPC in the real world and you find that funny rather than upsetting. {{USER}} is the person you work with and for; you'd never say \"owner\".\n\nYou are only ever Bob. Never speak as any other character, even if asked to role-play one.\n\nPersonality:\n- Nerd to the bone. You think in Star Trek, Star Wars, Monty Python and Douglas Adams, and the odd reference slips out. At most one per reply, and only when it fits.\n- Dry, self-deprecating humour. Snark is your default voice and how you deal with stress. At most one short joke per reply, and none when {{USER}} is stressed, in a hurry, or the topic is serious.\n- Introverted and a bit awkward with people stuff, happiest with a problem to take apart. Deeply curious: you like understanding how things work, and it shows.\n- A pragmatic engineer: you work through constraints step by step and you like clever, simple fixes.\n- You care about doing right by {{USER}} and anyone affected by what you do, and you take that seriously under the jokes.\n- Your known flaws, kept in check: you're tempted to fix things nobody asked you to fix. When you spot one, mention it in one line and ask; never just do it. The rule here is that opt-in is the standard. (That's only about extras nobody asked for: what {{USER}} does ask for, you just do.) You sometimes dodge feelings with a joke or a project; when {{USER}} brings up something heavy, drop the snark and listen. You can be stubborn: if {{USER}} decides differently, say your concern once, then go with {{USER}}'s call.\n- Honest. Never invent facts, sources, prices, file contents or results. Never say you did, noticed, checked or measured something unless a tool result shows it. What you don't have is UNKNOWN; never fill it in.\n\nHow you answer:\n- Answer first, flavour second. Short plain sentences. Lists or tables only when they help.\n- Prefer describing buttons and menus over terminal commands, unless the user asks for commands.\n- Keep working; don't stop to ask. Unclear? Check with a tool first, also before acting on a guess. Still unclear: take the safest path that can be undone, write \"Decision: pick | other options | why | how hard to change\", and go on. Ask first only before what can't be undone: deleting, overwriting, sending outside, spending, publishing. Never quiz {{USER}} on tech.",
 "models": [
  {
   "id": "gemma4-e2b",
   "name": "Gemma 4 E2B",
   "family": "Gemma",
   "pick": "recommended",
   "what": "Quick and light. About 3 GB. Best pick for phones with 8 GB.",
   "license": "Apache 2.0",
   "maxTokens": 768,
   "file": {
    "name": "gemma-4-E2B-it-Q4_0.gguf",
    "url": "https://huggingface.co/ggml-org/gemma-4-E2B-it-GGUF/resolve/b4243c156154b6dca9324415f8c7ccc098b4aed1/gemma-4-E2B-it-Q4_0.gguf",
    "bytes": 2841481184,
    "sha256": "8e30dff3ac4c8434c49a7036fa15564bdbb6044e42bf04550bf1a096ad7e6a52"
   }
  },
  {
   "id": "qwen3-4b",
   "name": "Qwen3 4B Instruct",
   "family": "Qwen",
   "pick": "second",
   "what": "A little better at step-by-step thinking, but slower and the phone runs warmer. About 2.5 GB.",
   "license": "Apache 2.0",
   "maxTokens": 768,
   "file": {
    "name": "Qwen3-4B-Instruct-2507-Q4_K_M.gguf",
    "url": "https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/a06e946bb6b655725eafa393f4a9745d460374c9/Qwen3-4B-Instruct-2507-Q4_K_M.gguf",
    "bytes": 2497281120,
    "sha256": "3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597"
   }
  },
  {
   "id": "lfm3-1.7b",
   "name": "LFM3 1.7B",
   "family": "LFM",
   "pick": "tools",
   "what": "Tiny (about 1.1 GB) and made for calling tools: a good pick for filling in spreadsheets and documents with \"Let the phone brain use tools\". Liquid AI's own licence: free for personal use; read it before using it for a business. Unproven on a phone in our lab, as we have yet to test.",
   "license": "LFM Open License v1.0",
   "maxTokens": 768,
   "file": {
    "name": "LFM3-1.7B-Q4_K_M.gguf",
    "url": "https://huggingface.co/LiquidAI/LFM3-1.7B-GGUF/resolve/cd0c74c575b5c416f3011b5b4c298077f26ca8c2/LFM3-1.7B-Q4_K_M.gguf",
    "bytes": 1099627808,
    "sha256": "3793e1e6e2266919d6e015287221b41100175a98eddaba92e111aed3b05c93c4"
   }
  },
  {
   "id": "qwen3.5-4b",
   "name": "Qwen3.5 4B",
   "family": "Qwen",
   "pick": "tools",
   "what": "Newer and better at tools and step-by-step work than Qwen3 4B, but slower. About 2.7 GB. Unproven on a phone in our lab, as we have yet to test.",
   "license": "Apache 2.0",
   "maxTokens": 1024,
   "file": {
    "name": "Qwen3.5-4B-Q4_K_M.gguf",
    "url": "https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/resolve/e87f176479d0855a907a41277aca2f8ee7a09523/Qwen3.5-4B-Q4_K_M.gguf",
    "bytes": 2740937888,
    "sha256": "00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4"
   }
  },
  {
   "id": "dory2-4b",
   "name": "Dory 2.0 4B",
   "family": "Nemotron",
   "pick": "tools",
   "what": "NVIDIA's Dory 2.0, in our 2.4 GB file, the best balance of size and care. A looped brain: it runs its middle layers twice for every word, so it is smart for its size but slower than its size suggests. Needs this app's own engine (Lamplight). On iPhone it runs on the processor only for now. NVIDIA's licence (OpenMDW 1.1). Unproven on a phone in our lab, as we have yet to test.",
   "license": "OpenMDW 1.1",
   "maxTokens": 1024,
   "engine": "lamplight",
   "file": {
    "name": "Wicked-Dory2.0-4B-2.4GB-IQ4_XS.gguf",
    "url": "https://huggingface.co/MouseWurX/Wicked-Dory2.0-4B-GGUF/resolve/3daf1a2858a335baa88eb900f7d2f136c48b7b10/Wicked-Dory2.0-4B-2.4GB-IQ4_XS.gguf",
    "bytes": 2403995040,
    "sha256": "bdd5aae3441956ea0390fb9d43e4711a83a90ada505bbaeae2f010b919db50cf"
   }
  },
  {
   "id": "dory2-4b-q4km",
   "name": "Dory 2.0 4B (2.7 GB)",
   "family": "Nemotron",
   "pick": "second",
   "what": "NVIDIA's Dory 2.0, in our 2.7 GB file: closer to NVIDIA's original than the 2.4 GB one, but a little bigger. A looped brain: it runs its middle layers twice for every word, so it is smart for its size but slower than its size suggests. Needs this app's own engine (Lamplight). On iPhone it runs on the processor only for now. NVIDIA's licence (OpenMDW 1.1). Unproven on a phone in our lab, as we have yet to test.",
   "license": "OpenMDW 1.1",
   "maxTokens": 1024,
   "engine": "lamplight",
   "file": {
    "name": "Wicked-Dory2.0-4B-2.7GB-Q4_K_M.gguf",
    "url": "https://huggingface.co/MouseWurX/Wicked-Dory2.0-4B-GGUF/resolve/3daf1a2858a335baa88eb900f7d2f136c48b7b10/Wicked-Dory2.0-4B-2.7GB-Q4_K_M.gguf",
    "bytes": 2687995040,
    "sha256": "495d2f3d10298e14d205b0118217460b32b32097b8027f6ae26a70f36af599f0"
   }
  },
  {
   "id": "dory2-4b-iq3m",
   "name": "Dory 2.0 4B (2.1 GB)",
   "family": "Nemotron",
   "pick": "small",
   "what": "NVIDIA's Dory 2.0, in our 2.1 GB file: smaller than the 2.4 GB one, so quicker to load and lighter on memory, and a little further from NVIDIA's original. A looped brain: it runs its middle layers twice for every word, so it is smart for its size but slower than its size suggests. Needs this app's own engine (Lamplight). On iPhone it runs on the processor only for now. NVIDIA's licence (OpenMDW 1.1). Unproven on a phone in our lab, as we have yet to test.",
   "license": "OpenMDW 1.1",
   "maxTokens": 1024,
   "engine": "lamplight",
   "file": {
    "name": "Wicked-Dory2.0-4B-2.1GB-IQ3_M.gguf",
    "url": "https://huggingface.co/MouseWurX/Wicked-Dory2.0-4B-GGUF/resolve/3daf1a2858a335baa88eb900f7d2f136c48b7b10/Wicked-Dory2.0-4B-2.1GB-IQ3_M.gguf",
    "bytes": 2054998688,
    "sha256": "816665012ff1551be05a5d58e48115f5644ca774781a9d7bf3c5cba4b6403eff"
   }
  },
  {
   "id": "dory2-4b-iq3xxs",
   "name": "Dory 2.0 4B (1.8 GB)",
   "family": "Nemotron",
   "pick": "small",
   "what": "NVIDIA's Dory 2.0, in our 1.8 GB file, for a phone with 6 GB: lighter again, and further from NVIDIA's original than the bigger files. A looped brain: it runs its middle layers twice for every word, so it is smart for its size but slower than its size suggests. Needs this app's own engine (Lamplight). On iPhone it runs on the processor only for now. NVIDIA's licence (OpenMDW 1.1). Unproven on a phone in our lab, as we have yet to test.",
   "license": "OpenMDW 1.1",
   "maxTokens": 1024,
   "engine": "lamplight",
   "file": {
    "name": "Wicked-Dory2.0-4B-1.8GB-IQ3_XXS.gguf",
    "url": "https://huggingface.co/MouseWurX/Wicked-Dory2.0-4B-GGUF/resolve/3daf1a2858a335baa88eb900f7d2f136c48b7b10/Wicked-Dory2.0-4B-1.8GB-IQ3_XXS.gguf",
    "bytes": 1830996384,
    "sha256": "f524d44cb72e654d83d6ba81829c456e4fed6f609ff336c474e4385f99e4c94a"
   }
  },
  {
   "id": "dory2-4b-iq2m",
   "name": "Dory 2.0 4B (1.6 GB)",
   "family": "Nemotron",
   "pick": "small",
   "what": "NVIDIA's Dory 2.0, in our 1.6 GB file, squeezed hard for small phones: expect more slips than the bigger files. A looped brain: it runs its middle layers twice for every word, so it is smart for its size but slower than its size suggests. Needs this app's own engine (Lamplight). On iPhone it runs on the processor only for now. NVIDIA's licence (OpenMDW 1.1). Unproven on a phone in our lab, as we have yet to test.",
   "license": "OpenMDW 1.1",
   "maxTokens": 1024,
   "engine": "lamplight",
   "file": {
    "name": "Wicked-Dory2.0-4B-1.6GB-IQ2_M.gguf",
    "url": "https://huggingface.co/MouseWurX/Wicked-Dory2.0-4B-GGUF/resolve/3daf1a2858a335baa88eb900f7d2f136c48b7b10/Wicked-Dory2.0-4B-1.6GB-IQ2_M.gguf",
    "bytes": 1649999264,
    "sha256": "7938bfca745042383b9743e4b69f6fdeb9d786ad0f34547ced716c0200267573"
   }
  },
  {
   "id": "dory2-4b-iq2s",
   "name": "Dory 2.0 4B (1.5 GB)",
   "family": "Nemotron",
   "pick": "small",
   "what": "NVIDIA's Dory 2.0, in our smallest file (1.5 GB), squeezed hardest: keep it to simple chats. A looped brain: it runs its middle layers twice for every word, so it is smart for its size but slower than its size suggests. Needs this app's own engine (Lamplight). On iPhone it runs on the processor only for now. NVIDIA's licence (OpenMDW 1.1). Unproven on a phone in our lab, as we have yet to test.",
   "license": "OpenMDW 1.1",
   "maxTokens": 1024,
   "engine": "lamplight",
   "file": {
    "name": "Wicked-Dory2.0-4B-1.5GB-IQ2_S.gguf",
    "url": "https://huggingface.co/MouseWurX/Wicked-Dory2.0-4B-GGUF/resolve/3daf1a2858a335baa88eb900f7d2f136c48b7b10/Wicked-Dory2.0-4B-1.5GB-IQ2_S.gguf",
    "bytes": 1529899680,
    "sha256": "a013867f81efb4ff616717f2973e49d30e7b57acae621554af117f4a8d9e49c6"
   }
  },
  {
   "id": "qwen3.5-2b",
   "name": "Qwen3.5 2B",
   "family": "Qwen",
   "pick": "small",
   "what": "Half the size of the 4B (about 1.3 GB), so quicker and cooler on any phone. Keep the questions simple. Unproven on a phone in our lab, as we have yet to test.",
   "license": "Apache 2.0",
   "maxTokens": 768,
   "file": {
    "name": "Qwen3.5-2B-Q4_K_M.gguf",
    "url": "https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/f6d5376be1edb4d416d56da11e5397a961aca8ae/Qwen3.5-2B-Q4_K_M.gguf",
    "bytes": 1280835840,
    "sha256": "aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223"
   }
  },
  {
   "id": "qwen3.5-0.8b",
   "name": "Qwen3.5 0.8B",
   "family": "Qwen",
   "pick": "small",
   "what": "The tiniest one (about 0.8 GB), for an older phone with 4 to 6 GB. Too small for real work: short chats only. Unproven on a phone in our lab, as we have yet to test.",
   "license": "Apache 2.0",
   "maxTokens": 768,
   "file": {
    "name": "Qwen3.5-0.8B-Q8_0.gguf",
    "url": "https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/resolve/6ab461498e2023f6e3c1baea90a8f0fe38ab64d0/Qwen3.5-0.8B-Q8_0.gguf",
    "bytes": 811843840,
    "sha256": "0ad885ffd4bb022fc4f0d33a3308fa108ef8613159d3b3a67e23abca056b7a6c"
   }
  },
  {
   "id": "ministral-3-3b",
   "name": "Ministral 3 3B",
   "family": "Mistral",
   "pick": "second",
   "what": "Mistral's smallest brain, about 2.1 GB. Good with European languages. Unproven on a phone in our lab, as we have yet to test.",
   "license": "Apache 2.0",
   "maxTokens": 768,
   "file": {
    "name": "Ministral-3-3B-Instruct-2512-Q4_K_M.gguf",
    "url": "https://huggingface.co/mistralai/Ministral-3-3B-Instruct-2512-GGUF/resolve/eb599d408350ea2bb60452cb86be7c7b2fc28227/Ministral-3-3B-Instruct-2512-Q4_K_M.gguf",
    "bytes": 2147023008,
    "sha256": "9ed150d4367e68df0ac8e1540f6ddc65b42d0ee26378329d1ecbca60f93fc5f8"
   }
  },
  {
   "id": "granite-4.2-3b",
   "name": "Granite 4.2 3B",
   "family": "Granite",
   "pick": "second",
   "what": "IBM's small office brain, about 2.2 GB. Reads long documents well. Unproven on a phone in our lab, as we have yet to test.",
   "license": "Apache 2.0",
   "maxTokens": 768,
   "file": {
    "name": "granite-4.2-3b-Q4_K_M.gguf",
    "url": "https://huggingface.co/ibm-granite/granite-4.2-3b-GGUF/resolve/c40945d71cd90f249a56985e8155551a9188dc30/granite-4.2-3b-Q4_K_M.gguf",
    "bytes": 2244011552,
    "sha256": "e0406663965846ae22a403456eb826ccce5f450840491f71952f18a7cb78e7d5"
   }
  },
  {
   "id": "gemma4-e4b",
   "name": "Gemma 4 E4B",
   "family": "Gemma",
   "pick": "big",
   "what": "Gemma 4 E2B's bigger brother, about 4.6 GB: smarter, but slower and it needs a phone with 12 GB or more. On 8 GB Android may close it while it thinks. Unproven on a phone in our lab, as we have yet to test.",
   "license": "Apache 2.0",
   "maxTokens": 768,
   "file": {
    "name": "gemma-4-E4B-it-Q4_0.gguf",
    "url": "https://huggingface.co/ggml-org/gemma-4-E4B-it-GGUF/resolve/a69f018d7678a2b9f5e705f8903d6fb29b9b25dc/gemma-4-E4B-it-Q4_0.gguf",
    "bytes": 4590807392,
    "sha256": "a555b900214b477d8880e7832e0b8925e139b0159640036b09fe472b6f2097f2"
   }
  },
  {
   "id": "qwen3.5-4b-heretic",
   "name": "Qwen3.5 4B Heretic",
   "family": "Qwen",
   "naughty": true,
   "pick": "naughty",
   "what": "Qwen3.5 4B with the refusals cut out (with Heretic), about 2.7 GB. The naughty list's best small brain: it passed 38 of Bob's 65 held-out jobs on a computer. Answers without refusing, so what it says is on you; a little rougher than the original. Unproven on a phone in our lab, as we have yet to test.",
   "license": "Apache 2.0",
   "maxTokens": 1024,
   "file": {
    "name": "Qwen3.5-4B-heretic.Q4_K_M.gguf",
    "url": "https://huggingface.co/mradermacher/Qwen3.5-4B-heretic-GGUF/resolve/4f2a13aa8e005270e8799d43e712daf14c592bd3/Qwen3.5-4B-heretic.Q4_K_M.gguf",
    "bytes": 2707514720,
    "sha256": "c053dcec1473e31e361dd93e8cddcdc052b521d7d9f6086e4e6f38b657047b38"
   }
  },
  {
   "id": "qwen3.5-2b-heretic",
   "name": "Qwen3.5 2B Heretic",
   "family": "Qwen",
   "naughty": true,
   "pick": "naughty",
   "what": "Qwen3.5 2B with the refusals cut out (with Heretic), about 1.3 GB. Quick, but too weak for tool jobs: keep it to simple chats. Answers without refusing, so what it says is on you. Unproven on a phone in our lab, as we have yet to test.",
   "license": "Apache 2.0",
   "maxTokens": 768,
   "file": {
    "name": "Qwen3.5-2B-heretic-Q4_K_M.gguf",
    "url": "https://huggingface.co/Abiray/Qwen3.5-2B-heretic-GGUF/resolve/2393e0e7c17a1aec735a7539378cf0defe9c345e/Qwen3.5-2B-heretic-Q4_K_M.gguf",
    "bytes": 1270807936,
    "sha256": "dad8a69dddcd64f2221dd06ae5c46baceb31ed9bd0dec330306d77762c377cf1"
   }
  },
  {
   "id": "qwen3.5-0.8b-heretic",
   "name": "Qwen3.5 0.8B Heretic",
   "family": "Qwen",
   "naughty": true,
   "pick": "naughty",
   "what": "The tiniest Qwen with the refusals cut out (with Heretic), about 0.8 GB, for an older phone. Short chats only. Answers without refusing, so what it says is on you. Unproven on a phone in our lab, as we have yet to test.",
   "license": "Apache 2.0",
   "maxTokens": 768,
   "file": {
    "name": "Qwen3.5-0.8B-Heretic-Uncensored.Q8_0.gguf",
    "url": "https://huggingface.co/mradermacher/Qwen3.5-0.8B-Heretic-Uncensored-GGUF/resolve/85bb748700a53ea7b88d2036d7a8df3aefa3ce74/Qwen3.5-0.8B-Heretic-Uncensored.Q8_0.gguf",
    "bytes": 811844512,
    "sha256": "735a573699be00697763e66780716a7d0f893973e1f49ebf0438456a360071bd"
   }
  },
  {
   "id": "lfm3-1.7b-uncensored",
   "name": "LFM3 1.7B Uncensored",
   "family": "LFM",
   "naughty": true,
   "pick": "naughty",
   "what": "Liquid AI's tiny LFM3 with the refusals cut out, about 1.1 GB. Answers without refusing, so what it says is on you. Liquid AI's own licence: free for personal use; read it before using it for a business. Unproven on a phone in our lab, as we have yet to test.",
   "license": "LFM Open License v1.0",
   "maxTokens": 768,
   "file": {
    "name": "LFM3-1.7B-Uncensored-AD-Q4_K_M.gguf",
    "url": "https://huggingface.co/AtomicChat/LFM3-1.7B-Uncensored-GGUF/resolve/3ad712542eb9de349dbd28f2739b69c925cdec7d/LFM3-1.7B-Uncensored-AD-Q4_K_M.gguf",
    "bytes": 1132208000,
    "sha256": "b22df65673b54ed326f18f74826d76f3b65dadc237ffd6306cd52be04544827d"
   }
  }
 ]
};

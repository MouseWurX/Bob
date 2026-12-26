#!/usr/bin/env python3
"""pack_mined.py RECIPE MINED.jsonl OUT.jsonl: job rows from mine.py's list. The commit's message is kept for the record, not shown to the model"""
import json, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')); import mined
W = {'sqlite': ('sqlite/sqlite', 'c', 'blessing (public domain)', 'databases'), 'llama': ('ggml-org/llama.cpp', 'c++', 'MIT', 'AI engines'), 'llama-cuda': ('ggml-org/llama.cpp', 'cuda', 'MIT', 'graphics cards'), 'llama-vulkan': ('ggml-org/llama.cpp', 'vulkan', 'MIT', 'graphics cards')}
k = sys.argv[1]; repo, lang, lic, kind = W[k]
with open(sys.argv[3], 'w', encoding='utf-8') as f:
    for l in open(sys.argv[2], encoding='utf-8'):
        r = json.loads(l); q = f"{k}-{r['fix'][:10]}"
        f.write(json.dumps({'id': 'bug-' + q, 'key': q, 'type': 'bug', 'mined': k, 'level': lang, 'software': kind, 'repo': repo, 'cwd': '/src/' + repo.split('/')[1].replace('.', '-'), 'parent': r['parent'], 'fix': r['fix'], 'date': r['date'], 'tests': r['tests'], 'image': mined.R[k].get('base', mined.BASE), 'value': ['merged_fix'], 'issue': '', 'target': [], 'keep': [], 'source': f"github.com/{repo} at {r['parent']}, fixed in {r['fix']}: {r['title'][:200]}", 'licence': lic, 'check': {'type': 'tests'}}, ensure_ascii=False) + '\n')

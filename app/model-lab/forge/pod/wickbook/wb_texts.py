#!/usr/bin/env python3
"""wb_texts.py CALIB WIKI_DIR W: the texts of wickbook-pod.sh. The brain's own tool work (CALIB) is cut at the first
chat start after 85%: the front goes into the Hessians and the imatrix (half and half with wikitext train), the back is
held back as the "tools" KLD text, never seen by the coding. Writes W/lessons.jsonl, W/imatrix-text.txt,
W/tools-test.txt, W/wiki-test.txt. GPL-3.0-or-later."""
import json, os, sys

calib, wiki, w = sys.argv[1:4]
t = open(calib, encoding="utf-8").read()
cut = int(len(t) * 0.85); s = t.find("<|im_start|>system", cut); cut = s if s > 0 else cut
train = open(os.path.join(wiki, "wiki.train.raw"), encoding="utf-8").read()
test = open(os.path.join(wiki, "wiki.test.raw"), encoding="utf-8").read()
open(os.path.join(w, "tools-test.txt"), "w", encoding="utf-8").write(t[cut:])
open(os.path.join(w, "wiki-test.txt"), "w", encoding="utf-8").write(test)
with open(os.path.join(w, "lessons.jsonl"), "w", encoding="utf-8") as f:
    f.write(json.dumps({"text": t[:cut]}) + "\n"); f.write(json.dumps({"text": train[:cut]}) + "\n")
open(os.path.join(w, "imatrix-text.txt"), "w", encoding="utf-8").write(t[:cut] + "\n" + train[:cut])
print(f"tool work: {cut} characters for the Hessians, {len(t) - cut} held back; wiki test {len(test)}")

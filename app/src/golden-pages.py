# Dec 13 2026 (handoffs #47): pictures of the printed pages for Bob's golden-set fidelity check (knowledge-build.js).
# Reads JSON from stdin: {"rows": [{"n": 1, "pdf": "...", "passage": "...", "png": "..."}]}. For each row it finds the
# page whose text best matches the passage's words, renders that page to `png` with pypdfium2, and prints
# [{"n": 1, "page": 12}] ("page": null when the PDF or a match isn't found). Runs fully locally.
import json
import re
import sys

WORD = re.compile(r"[A-Za-z]{4,}")


def words(s):
    return [w.lower() for w in WORD.findall(s or "")]


def main() -> int:
    import pypdfium2 as pdfium

    rows = json.loads(sys.stdin.read() or "{}").get("rows", [])
    out, docs = [], {}
    for r in rows:
        page = None
        try:
            pdf = r.get("pdf") or ""
            if pdf not in docs:
                d = pdfium.PdfDocument(pdf)
                texts = []
                for i in range(len(d)):
                    tp = d[i].get_textpage()
                    texts.append(set(words(tp.get_text_range())))
                    tp.close()
                docs[pdf] = (d, texts)
            d, texts = docs[pdf]
            want = words(r.get("passage", ""))[:80]
            if want:
                best, score = None, 0
                for i, t in enumerate(texts):
                    s = sum(1 for w in want if w in t)
                    if s > score:
                        best, score = i, s
                if best is not None and score >= max(3, len(want) // 4):
                    img = d[best].render(scale=2).to_pil()
                    img.save(r["png"])
                    page = best + 1
        except Exception as e:  # one bad PDF never stops the rest
            print(f"row {r.get('n')}: {e}", file=sys.stderr)
        out.append({"n": r.get("n"), "page": page})
    sys.stdout.write(json.dumps(out))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

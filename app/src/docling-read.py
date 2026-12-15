# Dec 10 2026: local PDF layout reader for Bob's "Digest into knowledge" (src/knowledge-build.js).
# Uses Docling (MIT) for tables, matrices, overlines, big bars and formulas (box-targeted, not full-page OCR).
# To-Do #3: targeted Vision/OCR only on equation, table and figure boxes, plus pages that fail a garbled-text check.
# Figures get a short text description (caption + cropped figure OCR labels, or local vision endpoint if --vision-url).
# Runs fully locally; sends logs to stderr and prints one JSON object to stdout:
#   {"title": "...", "markdown": "...", "pageCount": N, "ocrPages": [...], "figures": M}
import os

# Dec 10 2026: with CUDA PyTorch, transformers fetches "hub kernels" (liger-kernels) for the formula model, which need
# Triton; Windows has none, and the whole read failed. Plain PyTorch kernels are fine for this. Also: no downloads of
# code from the Hub at read time, and no usage reports (Bob sends nothing out).
os.environ.setdefault("USE_HUB_KERNELS", "NO")
os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
os.environ.setdefault("DO_NOT_TRACK", "1")

import argparse
import base64
import io
import json
import logging
import re
import sys
import urllib.request
import warnings

logging.basicConfig(stream=sys.stderr, level=logging.WARNING)
warnings.filterwarnings("ignore")

GARBLE_RE = re.compile(r"[\ufffd\ue000-\uf8ff\x00-\x08\x0b\x0c\x0e-\x1f]")
READABLE_RE = re.compile(r"[A-Za-z0-9]")


def is_garbled(text: str) -> bool:
    """Fast deterministic check: True if page text is empty or has too many garbled/unmapped glyphs."""
    s = (text or "").strip()
    if not s:
        return True
    non_ws = re.sub(r"\s+", "", s)
    if not non_ws:
        return True
    bad = len(GARBLE_RE.findall(non_ws))
    if bad >= 3 and (bad / len(non_ws)) > 0.05:
        return True
    readable = len(READABLE_RE.findall(non_ws))
    if len(non_ws) >= 20 and (readable / len(non_ws)) < 0.25:
        return True
    return False


# Dec 13 2026 (handoffs #47): is_garbled() only catches unreadable pages. The damage found on Dec 11 reads cleanly but
# is wrong: a formula the sentence talks about that isn't there, superscripts run together, a sentence cut off by a
# heading. A page that shows any of these is read again by OCR. knowledge-worker.js has the same checks (passageQuality).
MATH_HINT = re.compile(
    r"\b(formula|equation|theorem|lemma|where|then|hence|thus|given by|shown|follows|since|so that)\b", re.I)
MATH_MARK = re.compile(
    r"\$\$|\\\[|<math|\\(?:frac|sum|sqrt|int|prod|lim|cdot|leq?|geq?|in|mathbb|mathrm|alpha|beta|pi)\b"
    r"|[=∫∑∏√≤≥≠≈≡∈∉⊂⊆⊃∪∩→↦∀∃∞±×÷∂∇^_]")


def stripped_math(text: str) -> bool:
    """Prose that talks about maths but holds none: the formula was likely dropped by extraction."""
    s = (text or "").strip()
    if len(s) < 200 or MATH_MARK.search(s):
        return False
    return len(MATH_HINT.findall(s)) >= 3


def orphan_fragment(text: str) -> bool:
    """A line that stops mid-sentence right before a heading: a fragment moved away from its place."""
    lines = [l.strip() for l in (text or "").splitlines() if l.strip()]
    if len(lines) < 3:
        return False
    for i, l in enumerate(lines[:-1]):
        if l[-1] not in ".;:?!)]|" and not l.startswith("#") and lines[i + 1].startswith("#"):
            return True
    return False


# Two or more superscript digits in a row is transposition damage, except a power of ten written out (10⁻¹², 10²³).
SUP_ARTEFACT = re.compile(r"(?<!10)(?<!10⁻)[⁻⁰¹²³⁴⁵⁶⁷⁸⁹]{2,}")


def superscript_soup(text: str) -> bool:
    return bool(SUP_ARTEFACT.search(text or ""))


def needs_ocr(text: str) -> bool:
    return is_garbled(text) or stripped_math(text) or orphan_fragment(text) or superscript_soup(text)


def passage_quality(text: str, ocr_applied: bool) -> float:
    score = 1.0
    if is_garbled(text):
        score -= 0.6
    if stripped_math(text):
        score -= 0.3
    if orphan_fragment(text):
        score -= 0.3
    if superscript_soup(text):
        score -= 0.2
    if not ocr_applied and needs_ocr(text):
        score -= 0.2  # left as read on a page that looks damaged
    return max(0.0, round(score, 2))


# Dec 13 2026 (handoffs #47): Docling's maths and table output changes between releases, so the reader is pinned
# (docling-requirements.txt beside this file). A different version still reads, and says so.
def _versions() -> dict:
    out = {}
    try:
        from importlib.metadata import version
    except Exception:
        return out
    for name in ("docling", "pypdfium2", "rapidocr"):
        try:
            out[name] = version(name)
        except Exception:
            out[name] = ""
    return out


def _pinned() -> dict:
    pins = {}
    try:
        here = os.path.dirname(os.path.abspath(__file__))
        with open(os.path.join(here, "docling-requirements.txt"), encoding="utf-8") as f:
            for line in f:
                m = re.match(r"\s*([A-Za-z0-9_.-]+)\s*==\s*([^\s#]+)", line)
                if m:
                    pins[m.group(1).lower()] = m.group(2)
    except Exception:
        pass
    return pins


def _get_ocr():
    try:
        from rapidocr import RapidOCR
        return RapidOCR()
    except Exception:
        return None


def _ocr_image(ocr, img) -> str:
    if ocr is None or img is None:
        return ""
    try:
        res = ocr(img)
        txts = getattr(res, "txts", None)
        if txts:
            return " ".join(str(t).strip() for t in txts if str(t).strip())
        if isinstance(res, tuple) and res[0]:
            return " ".join(str(row[1]).strip() for row in res[0] if len(row) > 1 and str(row[1]).strip())
    except Exception:
        pass
    return ""


def _vision_describe(vision_url: str, img, caption: str = "") -> str:
    """Optional local-only vision call (127.0.0.1 OpenAI-compatible endpoint) for a short figure description."""
    if not vision_url or not vision_url.startswith(("http://127.0.0.1", "http://localhost")):
        return ""
    try:
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")
        prompt = "Describe this figure in one short factual sentence (axes, labels, key values, or diagram structure)."
        if caption:
            prompt += f" Caption: {caption}"
        body = json.dumps({
            "messages": [{
                "role": "user",
                "content": [
                    {"type": "text", "text": prompt},
                    {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{b64}"}},
                ],
            }],
            "temperature": 0,
            "stream": False,
        }).encode("utf-8")
        req = urllib.request.Request(
            f"{vision_url.rstrip('/')}/v1/chat/completions",
            data=body,
            headers={"content-type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=60) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            txt = str(data.get("choices", [{}])[0].get("message", {}).get("content", "")).strip()
            return re.sub(r"<think>[\s\S]*?</think>", "", txt).strip()
    except Exception:
        return ""


def _render_page(pdf_path: str, page_no: int, scale: float = 2.0):
    try:
        import pypdfium2 as pdfium
        pdf = pdfium.PdfDocument(pdf_path)
        if page_no < 1 or page_no > len(pdf):
            return None
        page = pdf[page_no - 1]
        bmp = page.render(scale=scale)
        return bmp.to_pil()
    except Exception:
        return None


# Dec 15 2026 (the owner's test): PaddleOCR-VL reads each formula box Docling found, in its own Python
# (src/formula-paddle.py). Docling's own reading is kept beside it in "formulas", so the two can be compared, and is used
# for any formula PaddleOCR-VL couldn't read.
def _paddle_formulas(doc, pdf_path: str, python: str, model: str, why: list) -> list:
    import subprocess
    import tempfile
    items = [it for it in (getattr(doc, "texts", None) or [])
             if str(getattr(getattr(it, "label", ""), "value", getattr(it, "label", ""))) == "formula"]
    if not items:
        return []
    scale, pad = 2.0, 4.0
    rendered, boxes = {}, []
    tmp = tempfile.mkdtemp(prefix="bob-formulas-")
    try:
        for n, it in enumerate(items):
            prov = (getattr(it, "prov", None) or [None])[0]
            pno = getattr(prov, "page_no", None)
            page = (getattr(doc, "pages", None) or {}).get(pno)
            if prov is None or page is None:
                continue
            if pno not in rendered:
                rendered[pno] = _render_page(pdf_path, pno, scale)
            img = rendered[pno]
            if img is None:
                continue
            bb = prov.bbox.to_top_left_origin(page_height=page.size.height)
            box = (max(0, int((bb.l - pad) * scale)), max(0, int((bb.t - pad) * scale)),
                   min(img.width, int((bb.r + pad) * scale)), min(img.height, int((bb.b + pad) * scale)))
            if box[2] - box[0] < 4 or box[3] - box[1] < 4:
                continue
            f = os.path.join(tmp, f"f{n:05d}.png")
            img.crop(box).save(f)
            boxes.append((it, pno, f))
        if not boxes:
            return []
        req = json.dumps({"images": [b[2] for b in boxes], "model": model}).encode("utf-8")
        try:
            r = subprocess.run([python, os.path.join(os.path.dirname(os.path.abspath(__file__)), "formula-paddle.py")],
                               input=req, capture_output=True)
            got = json.loads(r.stdout.decode("utf-8") or "[]") if r.returncode == 0 else []
            if r.returncode != 0:
                why.append("PaddleOCR-VL stopped: " + (r.stderr.decode("utf-8", "replace").strip().splitlines() or ["?"])[-1][:200])
        except Exception as e:
            got = []
            why.append(f"PaddleOCR-VL couldn't start: {str(e)[:200]}")
        rows = []
        for (it, pno, _f), g in zip(boxes, got + [{}] * (len(boxes) - len(got))):
            old = str(getattr(it, "text", "") or "")
            new = str((g or {}).get("latex", "") or "").strip()
            new = re.sub(r"^\$\$|\$\$$", "", re.sub(r"^\\\[|\\\]$", "", new)).strip()
            used = bool(new) and not (g or {}).get("cut")
            if used:
                it.text = new
            rows.append({"page": pno, "docling": old, "paddle": new, "used": "paddle" if used else "docling",
                         **({"error": g["error"]} if (g or {}).get("error") else {}), **({"cut": True} if (g or {}).get("cut") else {})})
        return rows
    finally:
        import shutil
        shutil.rmtree(tmp, ignore_errors=True)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("pdf_path")
    ap.add_argument("--vision-url", default="", help="Optional local 127.0.0.1 vision server URL for figure descriptions")
    ap.add_argument("--formula-python", default="", help="Python with PaddleOCR-VL set up; it reads the formulas")
    ap.add_argument("--formula-model", default="", help="PaddleOCR-VL's Hugging Face name or folder")
    args = ap.parse_args()

    versions, pins = _versions(), _pinned()
    unpinned = sorted(f"{k} {versions.get(k) or 'missing'} (tested: {v})" for k, v in pins.items() if versions.get(k) != v)
    if unpinned:
        print("Not the tested versions: " + ", ".join(unpinned), file=sys.stderr)

    from docling.datamodel.base_models import InputFormat
    from docling.datamodel.pipeline_options import PdfPipelineOptions
    from docling.document_converter import DocumentConverter, PdfFormatOption

    opts = PdfPipelineOptions()
    opts.do_ocr = False  # Never OCR every page (too slow); only garbled pages + figure boxes below.
    opts.do_table_structure = True
    if hasattr(opts, "do_formula_enrichment"):
        opts.do_formula_enrichment = True
    if hasattr(opts, "generate_picture_images"):
        opts.generate_picture_images = True

    converter = DocumentConverter(
        format_options={InputFormat.PDF: PdfFormatOption(pipeline_options=opts)}
    )
    result = converter.convert(args.pdf_path)
    doc = result.document
    formula_why = []
    formulas = _paddle_formulas(doc, args.pdf_path, args.formula_python, args.formula_model, formula_why) if args.formula_python else []
    for w in formula_why:
        print(w, file=sys.stderr)
    markdown = doc.export_to_markdown()
    pages = getattr(doc, "pages", None) or {}
    page_count = len(pages)
    title = str(getattr(doc, "name", "") or "").strip()

    ocr = None
    ocr_pages = []
    figures_described = 0

    # 1. Targeted figure descriptions: replace Docling's <!-- image --> placeholders with short text descriptions.
    pictures = list(getattr(doc, "pictures", None) or [])
    if pictures:
        descs = []
        for pic in pictures:
            cap = ""
            try:
                cap = pic.caption_text(doc).strip() if hasattr(pic, "caption_text") else ""
            except Exception:
                cap = ""
            img = None
            try:
                img = pic.get_image(doc) if hasattr(pic, "get_image") else None
            except Exception:
                img = None
            desc = _vision_describe(args.vision_url, img, cap) if (args.vision_url and img is not None) else ""
            if not desc and img is not None:
                if ocr is None:
                    ocr = _get_ocr()
                labels = _ocr_image(ocr, img)
                if cap and labels:
                    desc = f"{cap} (labels: {labels[:300]})"
                elif cap:
                    desc = cap
                elif labels:
                    desc = f"diagram/chart with labels: {labels[:300]}"
            elif not desc and cap:
                desc = cap
            if desc:
                figures_described += 1
                descs.append(f"[Figure: {re.sub(r'\\s+', ' ', desc).strip()}]")
            else:
                descs.append("")
        idx = 0
        def _repl(_m):
            nonlocal idx
            d = descs[idx] if idx < len(descs) else ""
            idx += 1
            return d
        markdown = re.sub(r"<!--\s*image\s*-->", _repl, markdown)

    # 2. Targeted page OCR: only pages whose text is empty, garbled, or damaged (needs_ocr, Dec 13 2026).
    page_texts = {p: [] for p in range(1, page_count + 1)}
    for item in getattr(doc, "texts", None) or []:
        t = str(getattr(item, "text", "") or "").strip()
        if not t:
            continue
        for prov in getattr(item, "prov", None) or []:
            pno = getattr(prov, "page_no", None)
            if pno in page_texts:
                page_texts[pno].append(t)

    extra_ocr = []
    page_quality = {}
    for pno in range(1, page_count + 1):
        joined = "\n".join(page_texts[pno])
        sent = False
        if needs_ocr(joined):
            img = _render_page(args.pdf_path, pno)
            if img is not None:
                if ocr is None:
                    ocr = _get_ocr()
                ocr_txt = _ocr_image(ocr, img).strip()
                if ocr_txt:
                    ocr_pages.append(pno)
                    sent = True
                    extra_ocr.append(f"\n\n## Page {pno} (OCR)\n\n{ocr_txt}")
        q = passage_quality(joined, sent)
        if q < 1.0:
            page_quality[pno] = q

    if extra_ocr:
        markdown = markdown.rstrip() + "".join(extra_ocr)

    sys.stdout.reconfigure(encoding="utf-8")
    sys.stdout.write(json.dumps({
        "title": title,
        "markdown": markdown,
        "pageCount": page_count,
        "ocrPages": ocr_pages,
        "figures": figures_described,
        "pageQuality": page_quality,
        "versions": versions,
        "unpinned": unpinned,
        "formulaReader": "paddleocr-vl" if args.formula_python else "docling",
        "formulas": formulas,
        "formulaProblems": formula_why,
    }, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

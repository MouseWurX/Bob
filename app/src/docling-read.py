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


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("pdf_path")
    ap.add_argument("--vision-url", default="", help="Optional local 127.0.0.1 vision server URL for figure descriptions")
    args = ap.parse_args()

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

    # 2. Targeted page OCR: only pages whose extracted text is empty or fails is_garbled().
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
    for pno in range(1, page_count + 1):
        joined = " ".join(page_texts[pno])
        if is_garbled(joined):
            img = _render_page(args.pdf_path, pno)
            if img is not None:
                if ocr is None:
                    ocr = _get_ocr()
                ocr_txt = _ocr_image(ocr, img).strip()
                if ocr_txt:
                    ocr_pages.append(pno)
                    extra_ocr.append(f"\n\n## Page {pno} (OCR)\n\n{ocr_txt}")

    if extra_ocr:
        markdown = markdown.rstrip() + "".join(extra_ocr)

    sys.stdout.reconfigure(encoding="utf-8")
    sys.stdout.write(json.dumps({
        "title": title,
        "markdown": markdown,
        "pageCount": page_count,
        "ocrPages": ocr_pages,
        "figures": figures_described,
    }, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

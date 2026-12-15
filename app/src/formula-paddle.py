# Dec 15 2026: PaddleOCR-VL (Apache 2.0, about 1B) reads formulas for Bob's "Digest into knowledge" (the owner's test:
# does it keep more facts from a maths book than Docling's own formula model?). docling-read.py finds the formula boxes and
# sends their pictures here; this prints one LaTeX string for each.
# Runs with its own Python (it needs a newer transformers than Docling's): see docs/KNOWLEDGE-BUILD.md.
# Everything stays on this computer. The model is fetched once from Hugging Face, then read from its cache.
# stdin:  {"images": ["C:\\...\\f0001.png", ...], "model": "PaddlePaddle/PaddleOCR-VL-1.8" or a folder}
# stdout: [{"latex": "...", "cut": false, "error": ""}, ...]  (same order)
import os

os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
os.environ.setdefault("DO_NOT_TRACK", "1")
os.environ.setdefault("USE_HUB_KERNELS", "NO")

import json
import sys

DEFAULT_MODEL = "PaddlePaddle/PaddleOCR-VL-1.8"
# Room for the longest formula on a page. Not a limit on what's kept: a formula that fills it is marked "cut",
# and docling-read.py keeps Docling's own reading for it instead.
ROOM = 8192


def main() -> int:
    req = json.loads(sys.stdin.buffer.read().decode("utf-8") or "{}")
    images = [str(p) for p in req.get("images") or []]
    model_path = os.environ.get("PADDLEOCR_VL_MODEL") or req.get("model") or DEFAULT_MODEL
    out = []
    if images:
        import torch
        from PIL import Image
        from transformers import AutoModelForImageTextToText, AutoProcessor

        cuda = torch.cuda.is_available()
        device = "cuda" if cuda else "cpu"
        dtype = torch.bfloat16 if cuda and torch.cuda.is_bf16_supported() else torch.float32
        print(f"PaddleOCR-VL on {device} ({dtype})", file=sys.stderr)
        processor = AutoProcessor.from_pretrained(model_path)
        model = AutoModelForImageTextToText.from_pretrained(model_path, dtype=dtype).to(device).eval()
        for i, p in enumerate(images):
            try:
                image = Image.open(p).convert("RGB")
                messages = [{"role": "user", "content": [
                    {"type": "image", "image": image},
                    {"type": "text", "text": "Formula Recognition:"},
                ]}]
                inputs = processor.apply_chat_template(
                    messages, add_generation_prompt=True, tokenize=True, return_dict=True, return_tensors="pt"
                ).to(device)
                with torch.inference_mode():
                    ids = model.generate(**inputs, max_new_tokens=ROOM, do_sample=False)
                new = ids[0][inputs["input_ids"].shape[-1]:]
                text = processor.decode(new, skip_special_tokens=True).strip()
                out.append({"latex": text, "cut": len(new) >= ROOM, "error": ""})
            except Exception as e:  # one bad picture never stops the book
                out.append({"latex": "", "cut": False, "error": str(e)[:200]})
            if (i + 1) % 50 == 0:
                print(f"PaddleOCR-VL: {i + 1} of {len(images)} formulas", file=sys.stderr)
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stdout.write(json.dumps(out, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

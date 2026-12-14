"""The readable forms of one upload (T018; `STEP2.md` section 7), made in a process of its own:

    python -I -m stc_studio.uploads_convert <original file> <out folder>

so that a malformed file can neither hang nor crash the server (the server stops it after its time limit). The kind
comes from the original's extension (`original.<ext>`, the server named it after checking the bytes):

- a picture (png, jpg, webp, gif): `image.png` (Pillow: the orientation applied, every metadata dropped, a GIF's first
  frame, long side at most 2000 px);
- a PDF: `text.md` (the text per page under page headings, at most 200 pages and 400 000 characters, cut with a note)
  and `pages/p001.png` ... (the first 20 pages at 110 dpi, long side at most 2000 px), with PyMuPDF;
- a text (txt, md, csv, json; UTF-8): `text.md`.

The result is `result.json` in the out folder: `{ok, kind, pages, text_chars, files, problems}`. Nothing else is read or
written.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

PICTURES = ("png", "jpg", "webp", "gif")
TEXTS = ("txt", "md", "csv", "json")
LONG_PX = 2000
MAX_PAGES_TEXT = 200
MAX_CHARS = 400_000
MAX_PAGES_PICTURES = 20
DPI = 110


def _picture(src: Path, out: Path) -> dict:
    from PIL import Image, ImageOps
    with Image.open(src) as im:
        im.seek(0)
        im = ImageOps.exif_transpose(im)
        im = im.convert("RGBA" if ("A" in im.getbands() or im.mode == "P") else "RGB")
        im.thumbnail((LONG_PX, LONG_PX))
        clean = Image.new(im.mode, im.size)
        clean.paste(im)                       # a new image: no metadata travels with it
        clean.save(out / "image.png", format="PNG")
        w, h = clean.size
    return {"pages": None, "text_chars": 0, "files": ["image.png"], "size_px": [w, h]}


def _pdf(src: Path, out: Path) -> dict:
    import fitz   # PyMuPDF
    problems, parts, n_chars = [], [], 0
    files = ["text.md"]
    with fitz.open(src) as doc:
        n = doc.page_count
        cut = False
        for i in range(min(n, MAX_PAGES_TEXT)):
            t = doc.load_page(i).get_text("text").strip()
            block = f"## Page {i + 1}\n\n{t}\n" if t else f"## Page {i + 1}\n\n(no text on this page)\n"
            if n_chars + len(block) > MAX_CHARS:
                parts.append(block[: max(0, MAX_CHARS - n_chars)])
                cut = True
                break
            parts.append(block)
            n_chars += len(block)
        if cut or n > MAX_PAGES_TEXT:
            note = (f"\n(The text is cut here: the document has {n} pages; at most {MAX_PAGES_TEXT} pages and "
                    f"{MAX_CHARS} characters are given.)\n")
            parts.append(note)
            problems.append(note.strip().strip("()"))
        (out / "pages").mkdir(exist_ok=True)
        for i in range(min(n, MAX_PAGES_PICTURES)):
            page = doc.load_page(i)
            r = page.rect
            zoom = DPI / 72.0
            longest = max(r.width, r.height) * zoom
            if longest > LONG_PX:
                zoom *= LONG_PX / longest
            pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False)
            name = f"pages/p{i + 1:03d}.png"
            pix.save(str(out / name))
            files.append(name)
    text = "".join(parts)
    (out / "text.md").write_bytes(text.encode("utf-8"))
    return {"pages": n, "text_chars": len(text), "files": files, "problems": problems}


def _text(src: Path, out: Path) -> dict:
    data = src.read_bytes()
    try:
        t = data.decode("utf-8-sig")
    except UnicodeDecodeError as e:
        raise ValueError(f"the text is not UTF-8 ({e}); save it as UTF-8 or as PDF")
    t = t.replace("\r\n", "\n")
    problems = []
    if len(t) > MAX_CHARS:
        t = t[:MAX_CHARS] + f"\n\n(The text is cut here: at most {MAX_CHARS} characters are given.)\n"
        problems.append(f"the text is cut after {MAX_CHARS} characters")
    (out / "text.md").write_bytes(t.encode("utf-8"))
    return {"pages": None, "text_chars": len(t), "files": ["text.md"], "problems": problems}


def convert(src, out) -> dict:
    src, out = Path(src), Path(out)
    out.mkdir(parents=True, exist_ok=True)
    ext = src.suffix.lower().lstrip(".")
    try:
        if ext in PICTURES:
            r = dict(_picture(src, out), kind="picture")
        elif ext == "pdf":
            r = dict(_pdf(src, out), kind="pdf")
        elif ext in TEXTS:
            r = dict(_text(src, out), kind="text")
        else:
            raise ValueError(f"no readable form for .{ext}")
        r = dict({"problems": []}, **r, ok=True)
    except Exception as e:   # noqa: BLE001  (a broken file is a failed upload, never a crash)
        r = {"ok": False, "kind": None, "pages": None, "text_chars": 0, "files": [], "problems": [f"{type(e).__name__}: {e}"]}
    (out / "result.json").write_bytes((json.dumps(r, indent=1) + "\n").encode("utf-8"))
    return r


def main(argv=None) -> int:
    a = list(sys.argv[1:] if argv is None else argv)
    if len(a) != 2:
        print("usage: python -I -m stc_studio.uploads_convert <original file> <out folder>")
        return 2
    return 0 if convert(a[0], a[1])["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())

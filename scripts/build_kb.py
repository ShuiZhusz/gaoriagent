"""Build the retrieval corpus for 高日·读 from local course materials.

Inputs:
  data/raw/*.docx                     教案 + 教学大纲 (already converted)
  <KB_ROOT>/.../课件/*.pptx           课件

Output:
  data/corpus.json   [{id, lesson, kind, source, text}]
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

from docx import Document
from docx.table import Table
from docx.text.paragraph import Paragraph
from pptx import Presentation

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
OUT = ROOT / "data" / "corpus.json"
KB_ROOT = Path(r"C:\Users\shuizhu\Desktop\高日\雨课堂\高日1")
PPT_DIR = KB_ROOT / "新经典日本语高级教程第一册（第三版）课件"

MAX_CHARS = 420
MIN_CHARS = 60

CLEAN_RE = re.compile(r"[\u200b\ufeff\xa0]")


def lesson_of(name: str) -> int:
    m = re.search(r"第\s*(\d+)\s*[课課]", name)
    return int(m.group(1)) if m else 0


def clean(text: str) -> str:
    text = CLEAN_RE.sub(" ", text)
    text = re.sub(r"[ \t]+", " ", text)
    return text.strip()


# ---------- 教材 OCR（扫描件识别文本）清洗 ----------
JP_RE = re.compile(r"[\u3040-\u30ff\u4e00-\u9fff]")
JUNK_RE = re.compile(r"[|｜_~=<>\\/*^`´`'\"”“]|(?:\b[a-zA-Z]{1,2}\b){2,}")


def jp_ratio(line: str) -> float:
    if not line:
        return 0.0
    return len(JP_RE.findall(line)) / len(line)


def is_clean_line(line: str) -> bool:
    if len(line) < 8:
        return False
    if jp_ratio(line) < 0.55:
        return False
    if len(JUNK_RE.findall(line)) > 2:
        return False
    # 连续拉丁字母成串一般是被识别坏的注音/装饰
    if re.search(r"[a-zA-Z]{4,}", line):
        return False
    return True


def load_book_ocr(path: Path):
    """把 pdftoppm+tesseract 的输出按页切开，逐行过滤后按页分块。"""
    raw = path.read_text(encoding="utf-8", errors="ignore")
    pages = [p for p in raw.split("\f") if p.strip()]
    out = []
    for idx, page in enumerate(pages, start=1):
        buf, kept = [], 0
        for line in page.splitlines():
            line = clean(line)
            if not is_clean_line(line):
                continue
            buf.append(line)
            kept += 1
            if sum(len(x) for x in buf) >= 500:
                out.append(("\n".join(buf), idx))
                buf = []
        if buf and kept:
            out.append(("\n".join(buf), idx))
    return out



def docx_blocks(path: Path):
    doc = Document(str(path))
    body = doc.element.body
    for child in body.iterchildren():
        tag = child.tag.split("}")[-1]
        if tag == "p":
            yield "p", Paragraph(child, doc).text
        elif tag == "tbl":
            table = Table(child, doc)
            for row in table.rows:
                cells = [c.text.replace("\n", " ").strip() for c in row.cells]
                yield "t", " ｜ ".join([c for c in cells if c])


def pptx_blocks(path: Path):
    prs = Presentation(str(path))
    for idx, slide in enumerate(prs.slides, start=1):
        buf: list[str] = []
        for shape in slide.shapes:
            if shape.has_text_frame:
                for para in shape.text_frame.paragraphs:
                    t = clean(para.text)
                    if t:
                        buf.append(t)
            if getattr(shape, "has_table", False):
                for row in shape.table.rows:
                    cells = [clean(c.text) for c in row.cells]
                    line = " ｜ ".join([c for c in cells if c])
                    if line:
                        buf.append(line)
        if slide.has_notes_slide:
            notes = clean(slide.notes_slide.notes_text_frame.text)
            if notes:
                buf.append("[讲稿] " + notes)
        for line in buf:
            yield "s", f"P{idx}　{line}"


def chunk(it, source: str, lesson: int, kind: str):
    buf: list[str] = []
    size = 0
    for _, line in it:
        line = clean(line)
        if not line:
            continue
        if len(line) < 3 and not buf:
            continue
        buf.append(line)
        size += len(line)
        if size >= MAX_CHARS:
            text = "\n".join(buf)
            if len(text) >= MIN_CHARS:
                yield text
            # keep a 1-line overlap so a sentence split across chunks stays findable
            buf = [line] if len(line) < 120 else []
            size = len(buf[0]) if buf else 0
    text = "\n".join(buf)
    if len(text) >= MIN_CHARS:
        yield text


def main() -> int:
    items: list[dict] = []
    n = 0

    for path in sorted(RAW.glob("*.docx")):
        lesson = lesson_of(path.name)
        kind = "大纲" if "大纲" in path.name else "教案"
        source = path.name.replace(".docx", "")
        for text in chunk(docx_blocks(path), source, lesson, kind):
            n += 1
            items.append(
                {
                    "id": f"{kind}-{lesson}-{n}",
                    "lesson": lesson,
                    "kind": kind,
                    "source": source,
                    "text": text,
                }
            )

    for path in sorted(PPT_DIR.glob("*.pptx")):
        lesson = lesson_of(path.name)
        source = f"第{lesson}课课件" if lesson else path.stem
        for text in chunk(pptx_blocks(path), source, lesson, "课件"):
            n += 1
            items.append(
                {
                    "id": f"课件-{lesson}-{n}",
                    "lesson": lesson,
                    "kind": "课件",
                    "source": source,
                    "text": text,
                }
            )

    # 教材扫描件 OCR（可选）：data/raw/book.txt
    book_txt = RAW / "book.txt"
    if book_txt.exists():
        kept = 0
        for text, page in load_book_ocr(book_txt):
            m = re.search(r"第\s*(\d+)\s*[課课]", text)
            lesson = int(m.group(1)) if m else 0
            n += 1
            kept += 1
            items.append(
                {
                    "id": f"教材-{page}-{n}",
                    "lesson": lesson,
                    "kind": "教材",
                    "source": f"教材·OCR p{page}",
                    "text": text,
                }
            )
        print(f"教材 OCR：{kept} 个片段")

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(
        json.dumps({"built_from": str(KB_ROOT), "count": len(items), "items": items},
                   ensure_ascii=False, indent=1),
        encoding="utf-8",
    )

    total_chars = sum(len(i["text"]) for i in items)
    by_kind: dict[str, int] = {}
    for i in items:
        by_kind[i["kind"]] = by_kind.get(i["kind"], 0) + 1
    print(f"chunks={len(items)} chars={total_chars} kinds={by_kind}")
    print(f"written: {OUT}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

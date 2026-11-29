"""Document processing service - text extraction, structure preservation, and optional OCR."""
import re
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

FILE_SIGNATURES = {
    "pdf": [b"%PDF"],
    "docx": [b"PK\x03\x04", b"PK\x05\x06", b"PK\x07\x08"],
    "txt": [],
}


def validate_file_magic(file_bytes: bytes, expected_type: str) -> bool:
    """Validate file content matches expected type using magic bytes and structure checks."""
    if not file_bytes:
        return False

    if expected_type == "txt":
        # Reject binary files disguised as .txt
        if b"\x00" in file_bytes[:4096]:
            return False
        try:
            file_bytes[:4096].decode("utf-8")
            return True
        except (UnicodeDecodeError, ValueError):
            try:
                file_bytes[:4096].decode("latin-1")
                return True
            except Exception:
                return False

    signatures = FILE_SIGNATURES.get(expected_type, [])
    if not any(file_bytes[: len(sig)] == sig for sig in signatures):
        return False

    if expected_type == "docx":
        # Ensure the ZIP actually contains Word document structure and guards against zip bombs
        import io
        try:
            with zipfile.ZipFile(io.BytesIO(file_bytes)) as zf:
                infos = zf.infolist()
                total_uncompressed = sum(info.file_size for info in infos)
                if total_uncompressed > 200 * 1024 * 1024:
                    return False
                names = {info.filename for info in infos}
                return "word/document.xml" in names
        except Exception:
            return False

    return True


def _ocr_available() -> bool:
    """Check if both pytesseract and the tesseract binary are available."""
    try:
        import pytesseract
        pytesseract.get_tesseract_version()
        return True
    except Exception:
        return False


def _detect_equations_and_refs(text: str) -> Dict[str, Any]:
    """Extract lightweight structural counts (headings, equations, references)."""
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    headings = []
    for ln in lines:
        if ln.startswith("#") or re.match(
            r"^(ABSTRACT|INTRODUCTION|METHODOLOGY|METHODS|RESULTS|DISCUSSION|CONCLUSION|REFERENCES|BIBLIOGRAPHY|[IVX]+\.\s+[A-Z].{2,60})$",
            ln,
        ):
            headings.append(ln.lstrip("# ").strip())

    equation_matches = re.findall(r"\$[^$]+\$|\\\[.*?\\\]|[A-Za-z]\s*=\s*[-+*/()\w\s.^]{2,}", text)
    has_references = bool(re.search(r"(?im)^\s*(references|bibliography)\s*$", text))
    return {
        "headings": headings[:40],
        "heading_count": len(headings),
        "equation_markers": len(equation_matches),
        "has_references_section": has_references,
    }


def extract_text_from_pdf(file_path: str) -> Dict[str, Any]:
    """Extract text from PDF using PyMuPDF, preserving blocks/headings and using OCR fallback if available."""
    import fitz

    text_parts: List[str] = []
    warnings: List[str] = []
    used_ocr = False
    scanned_pages = 0
    unreadable_pages = 0
    page_count = 0
    ocr_ready = _ocr_available()

    doc = None
    try:
        doc = fitz.open(file_path)
        page_count = len(doc)

        for idx, page in enumerate(doc, start=1):
            blocks = page.get_text("blocks")
            # Sort blocks top-to-bottom, left-to-right
            blocks_sorted = sorted(blocks, key=lambda b: (round(b[1], 1), round(b[0], 1)))
            page_blocks: List[str] = []
            for b in blocks_sorted:
                if len(b) >= 7 and b[6] == 0:  # text block
                    cleaned = re.sub(r"[ \t]+", " ", b[4]).strip()
                    if cleaned:
                        page_blocks.append(cleaned)

            page_text = "\n\n".join(page_blocks).strip()
            images = page.get_images(full=True)

            # Heuristic for scanned / image-based page
            if len(page_text) < 40 and images:
                scanned_pages += 1
                if ocr_ready:
                    try:
                        import io
                        from PIL import Image
                        import pytesseract

                        pix = page.get_pixmap(dpi=200)
                        img = Image.open(io.BytesIO(pix.tobytes("png")))
                        ocr_text = pytesseract.image_to_string(img).strip()
                        if ocr_text:
                            page_text = ocr_text
                            used_ocr = True
                        else:
                            unreadable_pages += 1
                    except Exception:
                        unreadable_pages += 1
                else:
                    unreadable_pages += 1

            if page_text:
                text_parts.append(page_text)
    except Exception as e:
        raise ValueError(f"Failed to extract text from PDF: {str(e)}")
    finally:
        if doc is not None:
            doc.close()

    full_text = "\n\n".join(text_parts).strip()

    if scanned_pages > 0 and not ocr_ready:
        warnings.append(
            f"{scanned_pages} page(s) appear to be scanned or image-based, and Tesseract OCR is not installed on this server."
        )
    elif used_ocr:
        warnings.append(
            f"OCR was applied to {scanned_pages} image-based page(s). Please verify mathematical equations and tables."
        )

    if not full_text:
        quality = "poor"
        warnings.append("No extractable text was found in this PDF.")
    elif unreadable_pages > 0 or len(full_text.split()) < max(15, page_count * 10):
        quality = "warning"
    else:
        quality = "good"

    meta = _detect_equations_and_refs(full_text)
    meta["scanned_pages"] = scanned_pages
    meta["table_count"] = 0

    return {
        "text": full_text,
        "page_count": max(page_count, 1),
        "extraction_quality": quality,
        "extraction_warnings": warnings,
        "used_ocr": used_ocr,
        "structure_metadata": meta,
    }


def extract_text_from_docx(file_path: str) -> Dict[str, Any]:
    """Extract text from DOCX using python-docx, preserving headings, tables, and footnotes."""
    from docx import Document as DocxDocument

    text_parts: List[str] = []
    warnings: List[str] = []
    table_count = 0

    try:
        doc = DocxDocument(file_path)

        # Iterate body elements in document order (paragraphs + tables)
        from docx.document import Document as _DocType
        from docx.oxml.text.paragraph import CT_P
        from docx.oxml.table import CT_Tbl
        from docx.table import Table
        from docx.text.paragraph import Paragraph

        body = doc.element.body
        for child in body.iterchildren():
            if isinstance(child, CT_P):
                para = Paragraph(child, doc)
                content = para.text.strip()
                if not content:
                    continue
                style_name = (para.style.name or "").lower() if para.style else ""
                if style_name.startswith("heading"):
                    level_match = re.search(r"(\d+)", style_name)
                    level = min(int(level_match.group(1)), 4) if level_match else 1
                    text_parts.append(f"{'#' * level} {content}")
                else:
                    text_parts.append(content)
            elif isinstance(child, CT_Tbl):
                table = Table(child, doc)
                table_rows = []
                for row in table.rows:
                    cells = [c.text.strip().replace("\n", " ") for c in row.cells]
                    if any(cells):
                        table_rows.append("| " + " | ".join(cells) + " |")
                if table_rows:
                    table_count += 1
                    text_parts.append("\n".join(table_rows))

        # Extract footnotes if present in DOCX archive
        footnotes = []
        try:
            with zipfile.ZipFile(file_path) as zf:
                if "word/footnotes.xml" in zf.namelist():
                    root = ET.fromstring(zf.read("word/footnotes.xml"))
                    ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
                    for fn in root.findall(".//w:footnote", ns):
                        fn_type = fn.attrib.get(f"{{{ns['w']}}}type", "")
                        if fn_type in ("separator", "continuationSeparator"):
                            continue
                        texts = [t.text for t in fn.findall(".//w:t", ns) if t.text]
                        joined = "".join(texts).strip()
                        if joined:
                            footnotes.append(joined)
        except Exception:
            pass

        if footnotes:
            text_parts.append("## Footnotes\n" + "\n".join(f"[{i+1}] {fn}" for i, fn in enumerate(footnotes)))

    except Exception as e:
        raise ValueError(f"Failed to extract text from DOCX: {str(e)}")

    full_text = "\n\n".join(text_parts).strip()
    word_count = len(full_text.split())
    page_count = max(1, word_count // 250)

    quality = "good" if full_text else "poor"
    if not full_text:
        warnings.append("No extractable paragraph or table text found in DOCX file.")

    meta = _detect_equations_and_refs(full_text)
    meta["table_count"] = table_count

    return {
        "text": full_text,
        "page_count": page_count,
        "extraction_quality": quality,
        "extraction_warnings": warnings,
        "used_ocr": False,
        "structure_metadata": meta,
    }


def extract_text_from_txt(file_path: str) -> Dict[str, Any]:
    """Extract text from plain text file."""
    try:
        with open(file_path, "r", encoding="utf-8") as f:
            text = f.read()
    except UnicodeDecodeError:
        with open(file_path, "r", encoding="latin-1") as f:
            text = f.read()
    except Exception as e:
        raise ValueError(f"Failed to read text file: {str(e)}")

    text = text.replace("\r\n", "\n").replace("\r", "\n").strip()
    word_count = len(text.split())
    page_count = max(1, word_count // 250)
    warnings = [] if text else ["Uploaded text file is empty."]
    meta = _detect_equations_and_refs(text)
    meta["table_count"] = 0

    return {
        "text": text,
        "page_count": page_count,
        "extraction_quality": "good" if text else "poor",
        "extraction_warnings": warnings,
        "used_ocr": False,
        "structure_metadata": meta,
    }


def extract_document_content(file_path: str, file_type: str) -> Dict[str, Any]:
    """Extract document text + structural/quality metadata."""
    extractors = {
        "pdf": extract_text_from_pdf,
        "docx": extract_text_from_docx,
        "txt": extract_text_from_txt,
    }
    extractor = extractors.get(file_type)
    if not extractor:
        raise ValueError(f"Unsupported file type: {file_type}")

    result = extractor(file_path)
    result["word_count"] = len(result["text"].split())
    return result


def extract_text(file_path: str, file_type: str) -> Tuple[str, int, int]:
    """Backward-compatible wrapper returning (text, word_count, page_count)."""
    res = extract_document_content(file_path, file_type)
    return res["text"], res["word_count"], res["page_count"]


def get_file_extension(filename: str) -> Optional[str]:
    """Get normalized file extension."""
    ext = Path(filename).suffix.lower().lstrip(".")
    if ext in ("pdf", "docx", "txt"):
        return ext
    return None

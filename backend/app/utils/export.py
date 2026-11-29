"""Document export utility - TXT, DOCX, PDF, Plagiarism Report PDF, and structured diffs."""
import io
import os
import re
from difflib import SequenceMatcher, unified_diff
from typing import Any, Dict, List, Optional, Tuple
from xml.sax.saxutils import escape

_PDF_FONT_CACHE: Optional[Tuple[str, str]] = None


def _get_pdf_fonts() -> Tuple[str, str]:
    """Register Unicode-capable TTF fonts when available on host OS, with Helvetica fallback."""
    global _PDF_FONT_CACHE
    if _PDF_FONT_CACHE is not None:
        return _PDF_FONT_CACHE

    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont

    candidates = [
        # Linux / Docker (fonts-dejavu-core)
        (
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
            "SGUnicode",
        ),
        (
            "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
            "SGLibSans",
        ),
        # Windows Unicode fonts (Nirmala/Segoe/Arial)
        ("C:/Windows/Fonts/arial.ttf", "C:/Windows/Fonts/arialbd.ttf", "SGArial"),
        ("C:/Windows/Fonts/segoeui.ttf", "C:/Windows/Fonts/segoeuib.ttf", "SGSegoe"),
    ]
    for reg_path, bold_path, family in candidates:
        if os.path.exists(reg_path):
            try:
                pdfmetrics.registerFont(TTFont(family, reg_path))
                bold_name = f"{family}-Bold"
                if os.path.exists(bold_path):
                    pdfmetrics.registerFont(TTFont(bold_name, bold_path))
                else:
                    bold_name = family
                pdfmetrics.registerFontFamily(family, normal=family, bold=bold_name)
                _PDF_FONT_CACHE = (family, bold_name)
                return _PDF_FONT_CACHE
            except Exception:
                continue

    _PDF_FONT_CACHE = ("Helvetica", "Helvetica-Bold")
    return _PDF_FONT_CACHE


def sanitize_filename(filename: str) -> str:
    cleaned = re.sub(r'[^\w\s.\-()]', "_", filename).strip()
    return cleaned[:150] or "document"


def export_to_txt(text: str, summary_data: Optional[Dict[str, Any]] = None) -> bytes:
    """Export text (and optional analysis summary) as UTF-8 TXT bytes."""
    output = text
    if summary_data:
        output += "\n\n" + "=" * 60 + "\nANALYSIS SUMMARY\n" + "=" * 60 + "\n"
        for k, v in summary_data.items():
            output += f"{k}: {v}\n"
    return output.encode("utf-8")


def _parse_blocks(text: str) -> List[Dict[str, Any]]:
    """Split text into headings, markdown pipe tables, and paragraphs."""
    blocks: List[Dict[str, Any]] = []
    raw_chunks = re.split(r"\n\s*\n", text.strip()) if text.strip() else []
    for chunk in raw_chunks:
        lines = [ln.rstrip() for ln in chunk.splitlines() if ln.strip()]
        if not lines:
            continue
        if all(ln.strip().startswith("|") and ln.strip().endswith("|") for ln in lines):
            rows = []
            for ln in lines:
                cells = [c.strip() for c in ln.strip().strip("|").split("|")]
                if not all(re.match(r"^-+$", c) for c in cells):
                    rows.append(cells)
            if rows:
                blocks.append({"type": "table", "rows": rows})
                continue

        if len(lines) == 1 and (
            lines[0].startswith("#")
            or re.match(
                r"^(ABSTRACT|INTRODUCTION|METHODOLOGY|METHODS|RESULTS|DISCUSSION|CONCLUSION|REFERENCES|BIBLIOGRAPHY|[IVX]+\.\s+[A-Z].{2,60})$",
                lines[0].strip(),
            )
        ):
            m = re.match(r"^(#{1,4})\s+(.*)", lines[0])
            level = len(m.group(1)) if m else 1
            heading_text = m.group(2) if m else lines[0].strip()
            blocks.append({"type": "heading", "level": level, "text": heading_text})
        else:
            blocks.append({"type": "paragraph", "text": "\n".join(lines)})
    return blocks


def export_to_docx(
    text: str,
    title: str = "Document",
    summary_data: Optional[Dict[str, Any]] = None,
) -> bytes:
    """Export text as DOCX preserving headings, paragraphs, tables, and optional summary."""
    from docx import Document

    doc = Document()
    doc.add_heading(title, level=0)

    for blk in _parse_blocks(text):
        if blk["type"] == "heading":
            doc.add_heading(blk["text"], level=min(blk["level"], 4))
        elif blk["type"] == "table":
            rows = blk["rows"]
            cols = max(len(r) for r in rows)
            table = doc.add_table(rows=len(rows), cols=cols)
            table.style = "Table Grid"
            for r_i, row in enumerate(rows):
                for c_i in range(cols):
                    table.cell(r_i, c_i).text = row[c_i] if c_i < len(row) else ""
        else:
            doc.add_paragraph(blk["text"])

    if summary_data:
        doc.add_page_break()
        doc.add_heading("Analysis Summary", level=1)
        for k, v in summary_data.items():
            doc.add_paragraph(f"{k}: {v}")

    buffer = io.BytesIO()
    doc.save(buffer)
    buffer.seek(0)
    return buffer.read()


def export_to_pdf(
    text: str,
    title: str = "Document",
    summary_data: Optional[Dict[str, Any]] = None,
) -> bytes:
    """Export text as formatted PDF using ReportLab with Unicode fonts and wrapped tables."""
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import LETTER
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    font_reg, font_bold = _get_pdf_fonts()
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=LETTER,
        rightMargin=54,
        leftMargin=54,
        topMargin=54,
        bottomMargin=54,
        title=title,
    )
    usable_width = LETTER[0] - 108
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "SGTitle",
        parent=styles["Heading1"],
        fontName=font_bold,
        fontSize=17,
        spaceAfter=14,
        textColor=colors.HexColor("#1e1b4b"),
    )
    h_style = ParagraphStyle(
        "SGHeading",
        parent=styles["Heading2"],
        fontName=font_bold,
        fontSize=12.5,
        spaceBefore=10,
        spaceAfter=6,
        textColor=colors.HexColor("#312e81"),
    )
    body_style = ParagraphStyle(
        "SGBody",
        parent=styles["Normal"],
        fontName=font_reg,
        fontSize=10.5,
        leading=15,
        spaceAfter=8,
    )
    cell_style = ParagraphStyle(
        "SGCell",
        parent=styles["Normal"],
        fontName=font_reg,
        fontSize=8.5,
        leading=11.5,
    )

    story: List[Any] = [Paragraph(escape(title), title_style), Spacer(1, 8)]

    for blk in _parse_blocks(text):
        if blk["type"] == "heading":
            story.append(Paragraph(escape(blk["text"]), h_style))
        elif blk["type"] == "table":
            cols = max(len(r) for r in blk["rows"])
            col_w = usable_width / max(cols, 1)
            rows = []
            for r_i, row in enumerate(blk["rows"]):
                padded = list(row) + [""] * (cols - len(row))
                rows.append([
                    Paragraph(f"<b>{escape(c)}</b>" if r_i == 0 else escape(c), cell_style)
                    for c in padded
                ])
            tbl = Table(rows, colWidths=[col_w] * cols, repeatRows=1)
            tbl.setStyle(
                TableStyle([
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e0e7ff")),
                    ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("PADDING", (0, 0), (-1, -1), 5),
                ])
            )
            story.extend([tbl, Spacer(1, 8)])
        else:
            para_html = escape(blk["text"]).replace("\n", "<br/>")
            story.append(Paragraph(para_html, body_style))

    if summary_data:
        story.append(PageBreak())
        story.append(Paragraph("ScribeGuard AI — Analysis Summary", h_style))
        for k, v in summary_data.items():
            story.append(Paragraph(f"<b>{escape(str(k))}:</b> {escape(str(v))}", body_style))

    doc.build(story)
    buffer.seek(0)
    return buffer.read()


def export_report_to_pdf(report_data: Dict[str, Any], document_name: str) -> bytes:
    """Generate a downloadable PDF Plagiarism & Similarity Analysis Report."""
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import LETTER
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    font_reg, font_bold = _get_pdf_fonts()
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=LETTER, rightMargin=50, leftMargin=50, topMargin=50, bottomMargin=50)
    usable_width = LETTER[0] - 100
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "RTitle",
        parent=styles["Heading1"],
        fontName=font_bold,
        fontSize=16,
        textColor=colors.HexColor("#1e1b4b"),
    )
    h_style = ParagraphStyle("RH2", parent=styles["Heading2"], fontName=font_bold, fontSize=12, spaceBefore=10, spaceAfter=6)
    body = ParagraphStyle("RBody", parent=styles["Normal"], fontName=font_reg, fontSize=10, leading=14, spaceAfter=6)
    cell_style = ParagraphStyle("RCell", parent=styles["Normal"], fontName=font_reg, fontSize=8.5, leading=11)

    story: List[Any] = [
        Paragraph(f"ScribeGuard AI — Similarity Report: {escape(document_name)}", title_style),
        Spacer(1, 6),
        Paragraph(
            f"<b>Analysis Mode:</b> {escape(str(report_data.get('analysis_mode', 'local')))} "
            f"({'Demo / Local Overlap Check' if report_data.get('is_demo') else 'External Provider API'})",
            body,
        ),
        Paragraph(f"<b>Overall Similarity Score:</b> {report_data.get('similarity_score', 0)}%", body),
        Paragraph(f"<b>Created At:</b> {escape(str(report_data.get('created_at', '')))}", body),
        Spacer(1, 6),
    ]

    disclaimer = (report_data.get("report_data") or {}).get("disclaimer", "")
    if disclaimer:
        story.append(Paragraph(f"<i>Notice: {escape(disclaimer)}</i>", body))

    sources = report_data.get("matched_sources") or []
    story.append(Paragraph("Matched Sources", h_style))
    if sources:
        rows = [[Paragraph("<b>Source</b>", cell_style), Paragraph("<b>Type</b>", cell_style), Paragraph("<b>Contribution</b>", cell_style)]]
        for s in sources[:20]:
            rows.append([
                Paragraph(escape(str(s.get("name", "Unknown"))), cell_style),
                Paragraph(escape(str(s.get("type", "corpus"))), cell_style),
                Paragraph(f"{s.get('similarity_contribution', 0)}%", cell_style),
            ])
        tbl = Table(rows, colWidths=[usable_width * 0.62, usable_width * 0.22, usable_width * 0.16], repeatRows=1)
        tbl.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#ede9fe")),
            ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("PADDING", (0, 0), (-1, -1), 5),
        ]))
        story.append(tbl)
    else:
        story.append(Paragraph("No external matched sources recorded.", body))

    passages = report_data.get("matched_passages") or []
    story.append(Paragraph("Flagged & Annotated Passages", h_style))
    if passages:
        for idx, p in enumerate(passages[:40], start=1):
            story.append(
                Paragraph(
                    f"<b>#{idx} [{escape(str(p.get('match_type', 'match')))} — {p.get('similarity', 0)}%]</b> "
                    f"Source: {escape(str(p.get('source', 'N/A')))}<br/>"
                    f"{escape(str(p.get('text', ''))[:450])}",
                    body,
                )
            )
    else:
        story.append(Paragraph("No overlapping passages flagged.", body))

    doc.build(story)
    buffer.seek(0)
    return buffer.read()


def generate_diff(original: str, revised: str) -> List[str]:
    """Generate unified diff lines."""
    original_lines = original.splitlines(keepends=True)
    revised_lines = revised.splitlines(keepends=True)
    return list(unified_diff(original_lines, revised_lines, fromfile="Original", tofile="Revised"))


def generate_word_diff(original: str, revised: str) -> List[Dict[str, str]]:
    """Generate structured word-level diff segments for Before-and-After UI highlighting."""
    orig_tokens = re.findall(r"\S+|\s+", original)
    rev_tokens = re.findall(r"\S+|\s+", revised)
    matcher = SequenceMatcher(None, orig_tokens, rev_tokens)
    chunks: List[Dict[str, str]] = []
    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag == "equal":
            chunks.append({"type": "equal", "text": "".join(orig_tokens[i1:i2])})
        elif tag == "delete":
            chunks.append({"type": "delete", "text": "".join(orig_tokens[i1:i2])})
        elif tag == "insert":
            chunks.append({"type": "insert", "text": "".join(rev_tokens[j1:j2])})
        elif tag == "replace":
            chunks.append({"type": "delete", "text": "".join(orig_tokens[i1:i2])})
            chunks.append({"type": "insert", "text": "".join(rev_tokens[j1:j2])})
    return chunks

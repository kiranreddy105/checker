"""Document export (PDF, DOCX, TXT) and version diff API routes."""
import io
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.document import Document
from app.models.plagiarism_report import PlagiarismReport
from app.models.revised_document import RevisedDocument
from app.models.user import User
from app.services.writing_service import analyze_writing_quality
from app.utils.export import (
    export_to_docx,
    export_to_pdf,
    export_to_txt,
    generate_diff,
    generate_word_diff,
    sanitize_filename,
)

router = APIRouter(prefix="/api/export", tags=["Export"])


@router.get("/document/{document_id}")
def export_document(
    document_id: int,
    format: str = Query("docx", pattern="^(txt|docx|pdf)$"),
    version_id: Optional[int] = None,
    include_summary: bool = False,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Export original or revised document as PDF, DOCX, or TXT with optional analysis summary."""
    doc = db.query(Document).filter(
        Document.id == document_id,
        Document.user_id == current_user.id,
    ).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    base_title = doc.document_name.rsplit(".", 1)[0] if "." in doc.document_name else doc.document_name
    if version_id is not None:
        version = db.query(RevisedDocument).filter(
            RevisedDocument.id == version_id,
            RevisedDocument.document_id == document_id,
            RevisedDocument.user_id == current_user.id,
        ).first()
        if not version:
            raise HTTPException(status_code=404, detail="Version not found")
        text = version.revised_text
        filename = sanitize_filename(f"{base_title}_v{version.version_number}")
        title = f"{base_title} (v{version.version_number} — {version.rewriting_mode})"
    else:
        text = doc.extracted_text or ""
        filename = sanitize_filename(f"{base_title}_original")
        title = base_title

    if not text.strip():
        raise HTTPException(status_code=400, detail="No text content to export")

    summary_data = None
    if include_summary:
        quality = analyze_writing_quality(text)
        latest_report = (
            db.query(PlagiarismReport)
            .filter(
                PlagiarismReport.document_id == doc.id,
                PlagiarismReport.user_id == current_user.id,
                PlagiarismReport.processing_status == "completed",
            )
            .order_by(PlagiarismReport.created_at.desc())
            .first()
        )
        summary_data = {
            "Document": doc.document_name,
            "Word Count": quality["word_count"],
            "Writing Quality Score": f"{quality['overall_score']}/100 (separate from similarity)",
            "Readability Score": f"{quality['readability_score']}/100",
            "Grammar Score": f"{quality['grammar_score']}/100 ({quality['grammar_issue_count']} issues)",
            "Latest Plagiarism Similarity": (
                f"{latest_report.similarity_score}% ({'Local/Demo' if latest_report.is_demo else 'External API'})"
                if latest_report
                else "Not analyzed"
            ),
        }

    if format == "docx":
        content = export_to_docx(text, title=title, summary_data=summary_data)
        media_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        filename += ".docx"
    elif format == "pdf":
        content = export_to_pdf(text, title=title, summary_data=summary_data)
        media_type = "application/pdf"
        filename += ".pdf"
    else:
        content = export_to_txt(text, summary_data=summary_data)
        media_type = "text/plain; charset=utf-8"
        filename += ".txt"

    return StreamingResponse(
        io.BytesIO(content),
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/diff/{document_id}")
def get_diff(
    document_id: int,
    version_id: Optional[int] = None,
    from_version_id: Optional[int] = None,
    to_version_id: Optional[int] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Compare original vs a version, OR compare any two document versions."""
    doc = db.query(Document).filter(
        Document.id == document_id,
        Document.user_id == current_user.id,
    ).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    target_id = to_version_id or version_id
    if not target_id:
        raise HTTPException(status_code=400, detail="Provide version_id or to_version_id")

    to_ver = db.query(RevisedDocument).filter(
        RevisedDocument.id == target_id,
        RevisedDocument.document_id == document_id,
        RevisedDocument.user_id == current_user.id,
    ).first()
    if not to_ver:
        raise HTTPException(status_code=404, detail="Target version not found")

    if from_version_id:
        from_ver = db.query(RevisedDocument).filter(
            RevisedDocument.id == from_version_id,
            RevisedDocument.document_id == document_id,
            RevisedDocument.user_id == current_user.id,
        ).first()
        if not from_ver:
            raise HTTPException(status_code=404, detail="Source version not found")
        source_text = from_ver.revised_text
        from_label = f"v{from_ver.version_number}"
    else:
        source_text = doc.extracted_text or to_ver.original_text
        from_label = "original"

    diff = generate_diff(source_text, to_ver.revised_text)
    word_diff = generate_word_diff(source_text, to_ver.revised_text)

    return {
        "from_label": from_label,
        "to_label": f"v{to_ver.version_number}",
        "from_text": source_text,
        "to_text": to_ver.revised_text,
        "original_length": len(source_text),
        "revised_length": len(to_ver.revised_text),
        "diff": diff,
        "word_diff": word_diff,
    }

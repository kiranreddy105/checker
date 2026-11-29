"""AI Writing Assistant, Interactive Editor, and Version Control API routes."""
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.activity import UserActivity
from app.models.document import Document
from app.models.revised_document import RevisedDocument
from app.models.user import User
from app.schemas.writing import (
    GrammarCheckRequest,
    GrammarCheckResponse,
    HumanizeRequest,
    ImprovePassageRequest,
    RewriteRequest,
    RewriteResponse,
    SaveVersionRequest,
    WritingQualityResponse,
)
from app.services.writing_service import (
    analyze_writing_quality,
    check_grammar,
    humanize_text,
    improve_passage,
    rewrite_text,
)

router = APIRouter(prefix="/api/writing", tags=["Writing Assistant"])


def _next_version_number(db: Session, document_id: int) -> int:
    max_ver = (
        db.query(func.max(RevisedDocument.version_number))
        .filter(RevisedDocument.document_id == document_id)
        .scalar()
        or 0
    )
    return max_ver + 1


@router.post("/rewrite", response_model=RewriteResponse)
async def rewrite_document(
    request: RewriteRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Rewrite document or passage in specified academic/plain mode and create a new revision."""
    doc = db.query(Document).filter(
        Document.id == request.document_id,
        Document.user_id == current_user.id,
    ).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    text = request.text if request.text is not None else doc.extracted_text
    if not text or not text.strip():
        raise HTTPException(status_code=400, detail="No text to rewrite")

    result = await rewrite_text(
        text=text,
        mode=request.mode,
        formality_level=request.formality_level,
        sentence_complexity=request.sentence_complexity,
        vocabulary_level=request.vocabulary_level,
        conciseness=request.conciseness,
        preserve_tone=request.preserve_tone,
        allow_external_llm=bool(current_user.ai_processing_consent),
    )

    next_ver = _next_version_number(db, doc.id)
    revision = RevisedDocument(
        user_id=current_user.id,
        document_id=doc.id,
        original_text=doc.extracted_text or text,
        revised_text=result["revised_text"],
        rewriting_mode=request.mode,
        version_number=next_ver,
        changes_summary=result.get("changes_summary"),
    )
    db.add(revision)
    db.add(UserActivity(
        user_id=current_user.id,
        activity_type="rewrite",
        description=f"Rewrote document ({request.mode} mode) v{next_ver}: {doc.document_name}",
    ))
    db.commit()
    db.refresh(revision)

    return RewriteResponse(
        id=revision.id,
        original_text=text,
        revised_text=result["revised_text"],
        mode=request.mode,
        version_number=next_ver,
        changes_summary=result.get("changes_summary"),
        is_demo=result.get("is_demo", False),
    )


@router.post("/improve-passage")
async def improve_flagged_passage(
    request: ImprovePassageRequest,
    current_user: User = Depends(get_current_user),
):
    """Provide targeted AI rewrite, similarity explanation, and citation guidance for a passage."""
    if not request.passage.strip():
        raise HTTPException(status_code=400, detail="Passage cannot be empty")
    return await improve_passage(
        passage=request.passage,
        matching_passage=request.matching_passage,
        source_name=request.source_name,
        mode=request.mode,
        preserve_citations=request.preserve_citations,
        allow_external_llm=bool(current_user.ai_processing_consent),
    )


@router.post("/humanize")
async def humanize_document_text(
    request: HumanizeRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Refine text for clarity, natural flow, and readability."""
    if not request.text.strip():
        raise HTTPException(status_code=400, detail="No text provided")

    result = await humanize_text(
        text=request.text,
        style=request.style,
        formality_level=request.formality_level,
        sentence_complexity=request.sentence_complexity,
        vocabulary_level=request.vocabulary_level,
        conciseness=request.conciseness,
        preserve_tone=request.preserve_tone,
        allow_external_llm=bool(current_user.ai_processing_consent),
    )

    db.add(UserActivity(
        user_id=current_user.id,
        activity_type="humanize",
        description=f"Refined text in {request.style} style",
    ))
    db.commit()
    return result


@router.post("/grammar-check", response_model=GrammarCheckResponse)
async def check_text_grammar(
    request: GrammarCheckRequest,
    current_user: User = Depends(get_current_user),
):
    """Check grammar and return detected issues + corrected text."""
    if not request.text.strip():
        raise HTTPException(status_code=400, detail="No text provided")

    result = await check_grammar(
        request.text,
        allow_external_llm=bool(current_user.ai_processing_consent),
    )
    return GrammarCheckResponse(**result)


@router.post("/quality-analysis", response_model=WritingQualityResponse)
def analyze_quality(
    request: GrammarCheckRequest,
    current_user: User = Depends(get_current_user),
):
    """Evaluate 8 independent writing quality metrics (separate from plagiarism similarity)."""
    if not request.text.strip():
        raise HTTPException(status_code=400, detail="No text provided")

    result = analyze_writing_quality(request.text)
    return WritingQualityResponse(**result)


@router.post("/versions/{document_id}", status_code=201)
def save_manual_version(
    document_id: int,
    request: SaveVersionRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Save a manual edit or autosaved snapshot as a new version without overwriting the original."""
    doc = db.query(Document).filter(
        Document.id == document_id,
        Document.user_id == current_user.id,
    ).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    if not request.revised_text.strip():
        raise HTTPException(status_code=400, detail="Revised text cannot be empty")

    # If autosave, update latest autosave if it is the newest version; otherwise create new version
    latest = (
        db.query(RevisedDocument)
        .filter(RevisedDocument.document_id == doc.id, RevisedDocument.user_id == current_user.id)
        .order_by(RevisedDocument.version_number.desc())
        .first()
    )
    if request.is_autosaved and latest and latest.is_autosaved:
        latest.revised_text = request.revised_text
        latest.changes_summary = request.changes_summary or "Autosaved draft"
        db.commit()
        db.refresh(latest)
        return {
            "id": latest.id,
            "document_id": latest.document_id,
            "version_number": latest.version_number,
            "rewriting_mode": latest.rewriting_mode,
            "changes_summary": latest.changes_summary,
            "is_autosaved": latest.is_autosaved,
            "created_at": latest.created_at.isoformat(),
        }

    next_ver = _next_version_number(db, doc.id)
    revision = RevisedDocument(
        user_id=current_user.id,
        document_id=doc.id,
        original_text=doc.extracted_text or "",
        revised_text=request.revised_text,
        rewriting_mode=request.rewriting_mode,
        version_number=next_ver,
        changes_summary=request.changes_summary or ("Autosaved draft" if request.is_autosaved else "Manual editor revision"),
        is_autosaved=request.is_autosaved,
    )
    db.add(revision)
    if not request.is_autosaved:
        db.add(UserActivity(
            user_id=current_user.id,
            activity_type="save_version",
            description=f"Saved v{next_ver} for {doc.document_name}",
        ))
    db.commit()
    db.refresh(revision)
    return {
        "id": revision.id,
        "document_id": revision.document_id,
        "version_number": revision.version_number,
        "rewriting_mode": revision.rewriting_mode,
        "changes_summary": revision.changes_summary,
        "is_autosaved": revision.is_autosaved,
        "created_at": revision.created_at.isoformat(),
    }


@router.post("/versions/{document_id}/{version_id}/restore")
def restore_version(
    document_id: int,
    version_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Restore an earlier version by appending a new head revision (preserves full history)."""
    doc = db.query(Document).filter(
        Document.id == document_id,
        Document.user_id == current_user.id,
    ).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    target = db.query(RevisedDocument).filter(
        RevisedDocument.id == version_id,
        RevisedDocument.document_id == document_id,
        RevisedDocument.user_id == current_user.id,
    ).first()
    if not target:
        raise HTTPException(status_code=404, detail="Version not found")

    next_ver = _next_version_number(db, doc.id)
    restored = RevisedDocument(
        user_id=current_user.id,
        document_id=doc.id,
        original_text=doc.extracted_text or "",
        revised_text=target.revised_text,
        rewriting_mode="restored",
        version_number=next_ver,
        changes_summary=f"Restored from version v{target.version_number}",
        is_autosaved=False,
    )
    db.add(restored)
    db.add(UserActivity(
        user_id=current_user.id,
        activity_type="restore_version",
        description=f"Restored v{target.version_number} as v{next_ver} on {doc.document_name}",
    ))
    db.commit()
    db.refresh(restored)

    return {
        "id": restored.id,
        "document_id": restored.document_id,
        "version_number": restored.version_number,
        "revised_text": restored.revised_text,
        "rewriting_mode": restored.rewriting_mode,
        "changes_summary": restored.changes_summary,
        "created_at": restored.created_at.isoformat(),
    }


@router.get("/versions/{document_id}")
def list_versions(
    document_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """List all saved revisions of a document (newest first)."""
    doc = db.query(Document).filter(
        Document.id == document_id,
        Document.user_id == current_user.id,
    ).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    versions = (
        db.query(RevisedDocument)
        .filter(RevisedDocument.document_id == document_id, RevisedDocument.user_id == current_user.id)
        .order_by(RevisedDocument.version_number.desc())
        .all()
    )

    return [
        {
            "id": v.id,
            "document_id": v.document_id,
            "version_number": v.version_number,
            "rewriting_mode": v.rewriting_mode,
            "changes_summary": v.changes_summary,
            "is_autosaved": bool(v.is_autosaved),
            "word_count": len((v.revised_text or "").split()),
            "created_at": v.created_at.isoformat(),
        }
        for v in versions
    ]


@router.get("/versions/{document_id}/{version_id}")
def get_version(
    document_id: int,
    version_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Get full text of a specific document revision."""
    version = db.query(RevisedDocument).filter(
        RevisedDocument.id == version_id,
        RevisedDocument.document_id == document_id,
        RevisedDocument.user_id == current_user.id,
    ).first()
    if not version:
        raise HTTPException(status_code=404, detail="Version not found")

    return {
        "id": version.id,
        "document_id": version.document_id,
        "version_number": version.version_number,
        "original_text": version.original_text,
        "revised_text": version.revised_text,
        "rewriting_mode": version.rewriting_mode,
        "changes_summary": version.changes_summary,
        "is_autosaved": bool(version.is_autosaved),
        "created_at": version.created_at.isoformat(),
    }

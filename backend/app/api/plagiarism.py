"""Plagiarism analysis API routes with multi-stage tracking, private corpus comparison, and report export."""
import io
import json
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.logging_config import logger
from app.core.security import get_current_user
from app.models.activity import UserActivity
from app.models.document import Document
from app.models.plagiarism_report import PlagiarismReport
from app.models.user import User
from app.schemas.plagiarism import PlagiarismAnalysisRequest, PlagiarismReportResponse
from app.services.plagiarism_service import get_provider, get_similarity_category
from app.services.queue_service import (
    acquire_job_lock,
    enqueue_background_task,
    publish_job_progress,
    release_job_lock,
)
from app.services.writing_service import analyze_writing_quality
from app.utils.export import export_report_to_pdf, sanitize_filename

router = APIRouter(prefix="/api/plagiarism", tags=["Plagiarism Detection"])


async def _run_analysis(
    report_id: int,
    text: str,
    corpus_docs: List[Dict[str, Any]],
    exclude_quotes: bool,
    exclude_references: bool,
    exclude_common_phrases: bool,
    user_ai_consent: bool,
):
    """Background task executing real multi-stage plagiarism & writing quality analysis."""
    from app.core.database import SessionLocal

    lock_key = f"plag_report:{report_id}"
    if not acquire_job_lock(lock_key, ttl_seconds=300):
        logger.info("Skipping duplicate plagiarism analysis execution", extra={"report_id": report_id})
        return

    db = None
    try:
        db = SessionLocal()
        report = db.query(PlagiarismReport).filter(PlagiarismReport.id == report_id).first()
        if not report or report.processing_status in ("completed", "failed"):
            return

        report.processing_status = "processing"
        report.processing_stage = "preprocessing"
        report.processing_progress = 25
        db.commit()
        publish_job_progress(f"report:{report_id}", {"stage": "preprocessing", "progress": 25})

        try:
            report.processing_stage = "similarity_analysis"
            report.processing_progress = 55
            db.commit()
            publish_job_progress(f"report:{report_id}", {"stage": "similarity_analysis", "progress": 55})

            provider = get_provider(user_ai_consent=user_ai_consent)
            result = await provider.check(
                text=text,
                corpus_docs=corpus_docs,
                exclude_quotes=exclude_quotes,
                exclude_references=exclude_references,
                exclude_common_phrases=exclude_common_phrases,
            )

            report.processing_stage = "quality_analysis"
            report.processing_progress = 80
            db.commit()
            publish_job_progress(f"report:{report_id}", {"stage": "quality_analysis", "progress": 80})

            writing_quality = analyze_writing_quality(text)

            report.processing_stage = "report_generation"
            report.processing_progress = 95
            db.commit()
            publish_job_progress(f"report:{report_id}", {"stage": "report_generation", "progress": 95})

            report.similarity_score = result["similarity_score"]
            report.matched_sources = result.get("matched_sources", [])
            report.matched_passages = result.get("matched_passages", [])
            report.analysis_mode = result.get("analysis_mode", "local")
            report.is_demo = 1 if result.get("is_demo", True) else 0
            report.writing_quality_data = writing_quality
            report.report_data = {
                "category": get_similarity_category(result["similarity_score"]),
                "matched_text_percentage": result.get("matched_text_percentage", result["similarity_score"]),
                "paragraph_scores": result.get("paragraph_scores", []),
                "repeated_phrases": result.get("repeated_phrases", []),
                "stats": result.get("stats", {}),
                "disclaimer": result.get("disclaimer", ""),
            }
            report.processing_stage = "completed"
            report.processing_progress = 100
            report.processing_status = "completed"
            publish_job_progress(f"report:{report_id}", {"stage": "completed", "progress": 100})
        except Exception as exc:
            db.rollback()
            report = db.query(PlagiarismReport).filter(PlagiarismReport.id == report_id).first()
            if report:
                report.processing_status = "failed"
                report.processing_stage = "failed"
                report.processing_progress = 0
                report.report_data = {"error": str(exc)[:500]}
            publish_job_progress(f"report:{report_id}", {"stage": "failed", "progress": 0})
            logger.error("Plagiarism analysis failed", extra={"report_id": report_id})

        db.commit()
    finally:
        release_job_lock(lock_key)
        if db is not None:
            db.close()


def _find_active_job(
    db: Session,
    user_id: int,
    doc_id: int,
    request: PlagiarismAnalysisRequest,
) -> Optional[PlagiarismReport]:
    return (
        db.query(PlagiarismReport)
        .filter(
            PlagiarismReport.user_id == user_id,
            PlagiarismReport.document_id == doc_id,
            PlagiarismReport.processing_status.in_(["pending", "processing"]),
            PlagiarismReport.exclude_quotes == request.exclude_quotes,
            PlagiarismReport.exclude_references == request.exclude_references,
            PlagiarismReport.exclude_common_phrases == request.exclude_common_phrases,
        )
        .first()
    )


@router.post("/analyze", response_model=PlagiarismReportResponse, status_code=201)
async def analyze_document(
    request: PlagiarismAnalysisRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Submit document for plagiarism analysis (duplicate concurrent jobs prevented)."""
    doc = db.query(Document).filter(
        Document.id == request.document_id,
        Document.user_id == current_user.id,
    ).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    if doc.processing_status != "completed":
        raise HTTPException(status_code=400, detail="Document text extraction not complete")

    if not doc.extracted_text or not doc.extracted_text.strip():
        raise HTTPException(status_code=400, detail="No text content in document")

    plan_limits = current_user.plan_limits
    doc_words = len(doc.extracted_text.split())
    if doc_words > plan_limits["max_words"]:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Document has {doc_words:,} words, exceeding your {current_user.plan} plan limit "
                f"of {plan_limits['max_words']:,} words per analysis."
            ),
        )

    # Duplicate job prevention for active pending/processing job
    active_job = _find_active_job(db, current_user.id, doc.id, request)
    if active_job:
        return PlagiarismReportResponse.model_validate(active_job)

    doc_lock = (
        f"doc_scan:{current_user.id}:{doc.id}:{request.exclude_quotes}:"
        f"{request.exclude_references}:{request.exclude_common_phrases}"
    )
    if not acquire_job_lock(doc_lock, ttl_seconds=120):
        db.expire_all()
        concurrent_job = _find_active_job(db, current_user.id, doc.id, request)
        if concurrent_job:
            return PlagiarismReportResponse.model_validate(concurrent_job)
        raise HTTPException(
            status_code=409,
            detail="Plagiarism analysis for this document is already in progress. Please wait.",
        )

    try:
        # Re-check active job inside lock to prevent concurrent race submissions
        active_job = _find_active_job(db, current_user.id, doc.id, request)
        if active_job:
            return PlagiarismReportResponse.model_validate(active_job)

        # Fetch user's OTHER completed documents as strictly private corpus
        other_docs = (
            db.query(Document)
            .filter(
                Document.user_id == current_user.id,
                Document.id != doc.id,
                Document.processing_status == "completed",
                Document.extracted_text.isnot(None),
            )
            .order_by(Document.uploaded_at.desc())
            .limit(20)
            .all()
        )
        corpus_docs = [
            {"id": od.id, "document_name": od.document_name, "text": od.extracted_text}
            for od in other_docs
            if od.extracted_text
        ]

        report = PlagiarismReport(
            user_id=current_user.id,
            document_id=doc.id,
            exclude_quotes=request.exclude_quotes,
            exclude_references=request.exclude_references,
            exclude_common_phrases=request.exclude_common_phrases,
            processing_status="pending",
            processing_stage="validating",
            processing_progress=10,
        )
        db.add(report)
        db.add(UserActivity(
            user_id=current_user.id,
            activity_type="plagiarism_check",
            description=f"Plagiarism check on: {doc.document_name}",
        ))
        db.commit()
        db.refresh(report)

        enqueue_background_task(
            background_tasks,
            _run_analysis,
            report.id,
            doc.extracted_text,
            corpus_docs,
            request.exclude_quotes,
            request.exclude_references,
            request.exclude_common_phrases,
            bool(current_user.ai_processing_consent),
            job_name=f"report:{report.id}",
        )

        return PlagiarismReportResponse.model_validate(report)
    finally:
        release_job_lock(doc_lock)


@router.get("/reports")
def list_reports(
    sort_by: str = Query("date_desc", pattern="^(date_desc|date_asc|score_desc|score_asc)$"),
    search: Optional[str] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """List user's plagiarism reports with document metadata and sorting."""
    query = (
        db.query(PlagiarismReport, Document.document_name)
        .join(Document, Document.id == PlagiarismReport.document_id)
        .filter(PlagiarismReport.user_id == current_user.id)
    )
    if search:
        query = query.filter(Document.document_name.ilike(f"%{search.strip()}%"))

    order_map = {
        "date_desc": PlagiarismReport.created_at.desc(),
        "date_asc": PlagiarismReport.created_at.asc(),
        "score_desc": PlagiarismReport.similarity_score.desc(),
        "score_asc": PlagiarismReport.similarity_score.asc(),
    }
    rows = query.order_by(order_map[sort_by]).all()

    results = []
    for r, doc_name in rows:
        item = PlagiarismReportResponse.model_validate(r).model_dump()
        item["document_name"] = doc_name
        results.append(item)
    return results


@router.get("/reports/{report_id}")
def get_report(
    report_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Get a specific plagiarism report (ownership enforced)."""
    row = (
        db.query(PlagiarismReport, Document.document_name)
        .join(Document, Document.id == PlagiarismReport.document_id)
        .filter(
            PlagiarismReport.id == report_id,
            PlagiarismReport.user_id == current_user.id,
        )
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Report not found")
    report, doc_name = row
    data = PlagiarismReportResponse.model_validate(report).model_dump()
    data["document_name"] = doc_name
    return data


@router.delete("/reports/{report_id}")
def delete_report(
    report_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Delete a plagiarism report (ownership enforced)."""
    report = db.query(PlagiarismReport).filter(
        PlagiarismReport.id == report_id,
        PlagiarismReport.user_id == current_user.id,
    ).first()
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    db.delete(report)
    db.add(UserActivity(
        user_id=current_user.id,
        activity_type="delete_report",
        description=f"Deleted plagiarism report #{report_id}",
    ))
    db.commit()
    return {"message": "Report deleted successfully"}


@router.get("/reports/{report_id}/status")
def get_report_status(
    report_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Check real-time analysis stage and progress."""
    report = db.query(PlagiarismReport).filter(
        PlagiarismReport.id == report_id,
        PlagiarismReport.user_id == current_user.id,
    ).first()
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    return {
        "id": report.id,
        "status": report.processing_status,
        "stage": report.processing_stage,
        "progress": report.processing_progress,
        "similarity_score": report.similarity_score if report.processing_status == "completed" else None,
        "error": (report.report_data or {}).get("error") if report.processing_status == "failed" else None,
    }


@router.get("/reports/{report_id}/download")
def download_report(
    report_id: int,
    format: str = Query("pdf", pattern="^(pdf|json|txt)$"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Download plagiarism analysis report in PDF, JSON, or TXT format."""
    row = (
        db.query(PlagiarismReport, Document.document_name)
        .join(Document, Document.id == PlagiarismReport.document_id)
        .filter(
            PlagiarismReport.id == report_id,
            PlagiarismReport.user_id == current_user.id,
        )
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Report not found")
    report, doc_name = row

    safe_name = sanitize_filename(f"{doc_name}_similarity_report")
    report_dict = PlagiarismReportResponse.model_validate(report).model_dump(mode="json")

    if format == "pdf":
        content = export_report_to_pdf(report_dict, doc_name)
        media_type = "application/pdf"
        filename = f"{safe_name}.pdf"
    elif format == "json":
        content = json.dumps(report_dict, indent=2).encode("utf-8")
        media_type = "application/json"
        filename = f"{safe_name}.json"
    else:
        lines = [
            f"ScribeGuard AI Similarity Report — {doc_name}",
            f"Similarity Score: {report.similarity_score}%",
            f"Mode: {report.analysis_mode} ({'Demo/Local' if report.is_demo else 'External API'})",
            f"Created: {report.created_at}",
            "",
            f"Notice: {(report.report_data or {}).get('disclaimer', '')}",
            "",
            f"Matched Passages ({len(report.matched_passages or [])}):",
        ]
        for idx, p in enumerate(report.matched_passages or [], start=1):
            lines.append(
                f"{idx}. [{p.get('match_type', 'match')} - {p.get('similarity', 0)}%] {p.get('source', '')}: {p.get('text', '')}"
            )
        content = "\n".join(lines).encode("utf-8")
        media_type = "text/plain"
        filename = f"{safe_name}.txt"

    return StreamingResponse(
        io.BytesIO(content),
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )

"""Dashboard and user stats API routes."""
from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.security import get_current_user, sync_user_usage_window
from app.models.activity import UserActivity
from app.models.document import Document
from app.models.plagiarism_report import PlagiarismReport
from app.models.revised_document import RevisedDocument
from app.models.user import User

router = APIRouter(prefix="/api/dashboard", tags=["Dashboard"])


@router.get("/stats")
def get_dashboard_stats(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Get user dashboard statistics from actual database records."""
    sync_user_usage_window(current_user, db)
    total_docs = db.query(func.count(Document.id)).filter(Document.user_id == current_user.id).scalar() or 0
    total_words = db.query(func.sum(Document.word_count)).filter(Document.user_id == current_user.id).scalar() or 0
    total_analyses = db.query(func.count(PlagiarismReport.id)).filter(PlagiarismReport.user_id == current_user.id).scalar() or 0
    total_revisions = db.query(func.count(RevisedDocument.id)).filter(RevisedDocument.user_id == current_user.id).scalar() or 0
    documents_improved = (
        db.query(func.count(func.distinct(RevisedDocument.document_id)))
        .filter(RevisedDocument.user_id == current_user.id)
        .scalar()
        or 0
    )

    avg_similarity = (
        db.query(func.avg(PlagiarismReport.similarity_score))
        .filter(
            PlagiarismReport.user_id == current_user.id,
            PlagiarismReport.processing_status == "completed",
        )
        .scalar()
        or 0.0
    )

    plan_limits = current_user.plan_limits

    return {
        "total_documents": total_docs,
        "total_words_analyzed": total_words,
        "total_analyses": total_analyses,
        "total_revisions": total_revisions,
        "documents_improved": documents_improved,
        "average_similarity": round(float(avg_similarity), 1),
        "usage_count": current_user.usage_count,
        "plan": current_user.plan,
        "plan_limits": plan_limits,
        "remaining_documents": max(0, plan_limits["documents_per_month"] - current_user.usage_count),
        "usage_reset_date": current_user.usage_reset_date.isoformat() if current_user.usage_reset_date else None,
    }


@router.get("/recent-activity")
def get_recent_activity(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Get recent user activity."""
    activities = (
        db.query(UserActivity)
        .filter(UserActivity.user_id == current_user.id)
        .order_by(UserActivity.timestamp.desc())
        .limit(20)
        .all()
    )

    return [
        {
            "id": a.id,
            "type": a.activity_type,
            "description": a.description,
            "timestamp": a.timestamp.isoformat(),
        }
        for a in activities
    ]


@router.get("/recent-documents")
def get_recent_documents(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Get recently uploaded documents."""
    docs = (
        db.query(Document)
        .filter(Document.user_id == current_user.id)
        .order_by(Document.uploaded_at.desc())
        .limit(10)
        .all()
    )

    return [
        {
            "id": d.id,
            "document_name": d.document_name,
            "file_type": d.file_type,
            "word_count": d.word_count,
            "processing_status": d.processing_status,
            "uploaded_at": d.uploaded_at.isoformat(),
        }
        for d in docs
    ]

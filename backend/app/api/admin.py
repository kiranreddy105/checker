"""Admin panel API routes (role-guarded; never exposes private document contents or API secrets)."""
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, text
from sqlalchemy.orm import Session
from app.core.config import settings
from app.core.database import get_db
from app.core.security import get_admin_user
from app.models.activity import UserActivity
from app.models.document import Document
from app.models.plagiarism_report import PlagiarismReport
from app.models.revised_document import RevisedDocument
from app.models.user import User
from app.services.queue_service import check_redis_health

router = APIRouter(prefix="/api/admin", tags=["Admin"])


@router.get("/stats")
def get_admin_stats(
    admin: User = Depends(get_admin_user),
    db: Session = Depends(get_db),
):
    """Get aggregate system statistics and provider integration status (no private content or secrets)."""
    total_users = db.query(func.count(User.id)).scalar() or 0
    active_users = db.query(func.count(User.id)).filter(User.is_active == True).scalar() or 0
    total_docs = db.query(func.count(Document.id)).scalar() or 0
    total_analyses = db.query(func.count(PlagiarismReport.id)).scalar() or 0
    total_revisions = db.query(func.count(RevisedDocument.id)).scalar() or 0

    week_ago = datetime.now(timezone.utc) - timedelta(days=7)
    recent_users = db.query(func.count(User.id)).filter(User.created_at >= week_ago).scalar() or 0
    recent_docs = db.query(func.count(Document.id)).filter(Document.uploaded_at >= week_ago).scalar() or 0

    failed_analyses = (
        db.query(func.count(PlagiarismReport.id))
        .filter(PlagiarismReport.processing_status == "failed")
        .scalar()
        or 0
    )
    failed_docs = (
        db.query(func.count(Document.id))
        .filter(Document.processing_status == "failed")
        .scalar()
        or 0
    )
    api_analyses = (
        db.query(func.count(PlagiarismReport.id))
        .filter(PlagiarismReport.analysis_mode == "api")
        .scalar()
        or 0
    )
    ai_usage_events = (
        db.query(func.count(UserActivity.id))
        .filter(UserActivity.activity_type.in_(["rewrite", "humanize"]))
        .scalar()
        or 0
    )
    total_storage = db.query(func.sum(Document.file_size)).scalar() or 0

    db_ok = True
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        db_ok = False

    return {
        "total_users": total_users,
        "active_users": active_users,
        "total_documents": total_docs,
        "total_analyses": total_analyses,
        "total_revisions": total_revisions,
        "recent_users_7d": recent_users,
        "recent_documents_7d": recent_docs,
        "failed_analyses": failed_analyses,
        "failed_documents": failed_docs,
        "external_plagiarism_api_calls": api_analyses,
        "ai_writing_requests": ai_usage_events,
        "total_storage_bytes": total_storage,
        "total_storage_mb": round(total_storage / (1024 * 1024), 2),
        "system_health": {
            "database": "healthy" if db_ok else "degraded",
            "storage_writable": settings.upload_path.exists(),
            "redis": check_redis_health(),
        },
        "provider_status": {
            "llm_configured": settings.has_llm,
            "llm_model": settings.LLM_MODEL if settings.has_llm else "local-fallback",
            "plagiarism_api_configured": not settings.is_demo_mode,
            "google_oauth_configured": settings.has_google_oauth,
            "smtp_configured": settings.has_smtp,
            "redis_configured": settings.has_redis,
        },
    }


@router.get("/users")
def list_users(
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=100),
    search: str | None = None,
    admin: User = Depends(get_admin_user),
    db: Session = Depends(get_db),
):
    """List users (admin only). Never exposes passwords or private document texts."""
    query = db.query(User)
    if search:
        s = f"%{search.strip()}%"
        query = query.filter((User.email.ilike(s)) | (User.full_name.ilike(s)))

    total = query.count()
    users = query.order_by(User.created_at.desc()).offset((page - 1) * per_page).limit(per_page).all()

    return {
        "users": [
            {
                "id": u.id,
                "full_name": u.full_name,
                "email": u.email,
                "role": u.role,
                "plan": u.plan,
                "is_active": u.is_active,
                "is_verified": u.is_verified,
                "usage_count": u.usage_count,
                "custom_doc_limit": u.custom_doc_limit,
                "effective_doc_limit": u.plan_limits["documents_per_month"],
                "created_at": u.created_at.isoformat() if u.created_at else None,
            }
            for u in users
        ],
        "total": total,
        "page": page,
        "per_page": per_page,
    }


@router.put("/users/{user_id}/suspend")
def suspend_user(
    user_id: int,
    admin: User = Depends(get_admin_user),
    db: Session = Depends(get_db),
):
    if user_id == admin.id:
        raise HTTPException(status_code=400, detail="Cannot suspend yourself")

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    user.is_active = False
    user.token_version = (user.token_version or 0) + 1
    db.add(UserActivity(
        user_id=admin.id,
        activity_type="admin_suspend",
        description=f"Suspended user #{user.id} ({user.email})",
    ))
    db.commit()
    return {"message": f"User {user.email} suspended"}


@router.put("/users/{user_id}/activate")
def activate_user(
    user_id: int,
    admin: User = Depends(get_admin_user),
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    user.is_active = True
    db.add(UserActivity(
        user_id=admin.id,
        activity_type="admin_activate",
        description=f"Activated user #{user.id} ({user.email})",
    ))
    db.commit()
    return {"message": f"User {user.email} activated"}


@router.put("/users/{user_id}/plan")
def update_user_plan(
    user_id: int,
    plan: str = Query(..., pattern="^(free|pro|research)$"),
    admin: User = Depends(get_admin_user),
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    user.plan = plan
    db.add(UserActivity(
        user_id=admin.id,
        activity_type="admin_plan_change",
        description=f"Changed plan for {user.email} to {plan}",
    ))
    db.commit()
    return {"message": f"User plan updated to {plan}"}


@router.put("/users/{user_id}/limits")
def update_user_limits(
    user_id: int,
    custom_doc_limit: int = Query(..., ge=0, le=10000),
    reset_usage: bool = False,
    admin: User = Depends(get_admin_user),
    db: Session = Depends(get_db),
):
    """Configure custom monthly document usage limit or reset usage count."""
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    user.custom_doc_limit = custom_doc_limit
    if reset_usage:
        user.usage_count = 0

    db.add(UserActivity(
        user_id=admin.id,
        activity_type="admin_limit_change",
        description=f"Set monthly limit for {user.email} to {custom_doc_limit}" + (" and reset usage" if reset_usage else ""),
    ))
    db.commit()
    return {
        "message": "Usage limit updated",
        "custom_doc_limit": user.custom_doc_limit,
        "usage_count": user.usage_count,
    }


@router.get("/audit-logs")
def get_admin_audit_logs(
    limit: int = Query(50, ge=1, le=200),
    admin: User = Depends(get_admin_user),
    db: Session = Depends(get_db),
):
    """List administrative actions audit log."""
    logs = (
        db.query(UserActivity)
        .filter(UserActivity.activity_type.like("admin_%"))
        .order_by(UserActivity.timestamp.desc())
        .limit(limit)
        .all()
    )
    return [
        {
            "id": l.id,
            "admin_user_id": l.user_id,
            "action": l.activity_type,
            "description": l.description,
            "timestamp": l.timestamp.isoformat(),
        }
        for l in logs
    ]

"""User account management API routes (/api/users/*)."""
import os
import shutil
import uuid
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy import func
from sqlalchemy.orm import Session
from app.core.config import settings
from app.core.database import get_db
from app.core.security import (
    clear_auth_cookies,
    get_current_user,
    hash_password,
    sync_user_usage_window,
    verify_password,
)
from app.models.activity import UserActivity
from app.models.document import Document
from app.models.plagiarism_report import PlagiarismReport
from app.models.revised_document import RevisedDocument
from app.models.user import User
from app.schemas.document import DocumentListResponse, DocumentResponse
from app.schemas.user import PasswordChange, UserResponse, UserUpdate

router = APIRouter(prefix="/api/users", tags=["User Account"])

MAX_AVATAR_BYTES = 5 * 1024 * 1024
ALLOWED_AVATAR_MAGIC = {
    "png": b"\x89PNG\r\n\x1a\n",
    "jpg": b"\xff\xd8\xff",
    "webp": b"RIFF",
}


@router.get("/profile", response_model=UserResponse)
def get_profile(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Get authenticated user's profile."""
    sync_user_usage_window(current_user, db)
    return UserResponse.model_validate(current_user)


@router.put("/profile", response_model=UserResponse)
def update_profile(
    data: UserUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Update authenticated user's profile and account preferences."""
    if data.full_name is not None:
        current_user.full_name = data.full_name
    if data.language is not None:
        current_user.language = data.language
    if data.email_preferences is not None:
        current_user.email_preferences = data.email_preferences
    if data.privacy_settings is not None:
        current_user.privacy_settings = data.privacy_settings
    if data.ai_processing_consent is not None:
        current_user.ai_processing_consent = data.ai_processing_consent
    if data.retention_days is not None:
        current_user.retention_days = data.retention_days

    current_user.updated_at = datetime.now(timezone.utc)
    db.add(UserActivity(
        user_id=current_user.id,
        activity_type="profile_update",
        description="Updated profile and account preferences",
    ))
    db.commit()
    db.refresh(current_user)
    return UserResponse.model_validate(current_user)


@router.post("/profile/avatar", response_model=UserResponse)
async def upload_avatar(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Upload or replace user profile avatar (PNG/JPG/WEBP <= 5MB)."""
    content = await file.read()
    if len(content) > MAX_AVATAR_BYTES:
        raise HTTPException(status_code=400, detail="Avatar image exceeds 5MB limit")

    ext = None
    for fmt, sig in ALLOWED_AVATAR_MAGIC.items():
        if content.startswith(sig):
            if fmt == "webp" and content[8:12] != b"WEBP":
                continue
            ext = fmt
            break

    if not ext:
        raise HTTPException(status_code=400, detail="Unsupported image format. Use PNG, JPG, or WEBP.")

    # Delete old avatar if stored locally
    if current_user.profile_image and current_user.profile_image.startswith("/api/users/avatar/"):
        old_name = current_user.profile_image.rsplit("/", 1)[-1]
        old_path = settings.avatar_path / old_name
        if old_path.exists():
            try:
                old_path.unlink()
            except OSError:
                pass

    filename = f"user_{current_user.id}_{uuid.uuid4().hex[:12]}.{ext}"
    dest = settings.avatar_path / filename
    with open(dest, "wb") as f:
        f.write(content)

    current_user.profile_image = f"/api/users/avatar/{filename}"
    current_user.updated_at = datetime.now(timezone.utc)
    db.add(UserActivity(
        user_id=current_user.id,
        activity_type="avatar_update",
        description="Updated profile picture",
    ))
    db.commit()
    db.refresh(current_user)
    return UserResponse.model_validate(current_user)


@router.get("/avatar/{filename}")
def get_avatar(filename: str):
    """Serve uploaded avatar image safely."""
    safe_name = os.path.basename(filename)
    if safe_name != filename or ".." in filename:
        raise HTTPException(status_code=400, detail="Invalid avatar filename")
    base_dir = settings.avatar_path.resolve()
    path = (base_dir / safe_name).resolve()
    if path.parent != base_dir or not path.exists():
        raise HTTPException(status_code=404, detail="Avatar not found")
    return FileResponse(path, headers={"X-Content-Type-Options": "nosniff"})


@router.put("/change-password")
def change_password(
    response: Response,
    data: PasswordChange,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Change authenticated user's password, revoke prior tokens, and clear stale cookies."""
    if not verify_password(data.current_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect")

    current_user.password_hash = hash_password(data.new_password)
    current_user.token_version = (current_user.token_version or 0) + 1
    current_user.updated_at = datetime.now(timezone.utc)
    db.add(UserActivity(
        user_id=current_user.id,
        activity_type="password_change",
        description="Changed account password",
    ))
    db.commit()
    clear_auth_cookies(response)
    return {"message": "Password changed successfully"}


@router.delete("/account")
def delete_account(
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Delete user account, files on disk, avatar, and all owned data."""
    docs = db.query(Document).filter(Document.user_id == current_user.id).all()
    for d in docs:
        try:
            if d.file_path and os.path.exists(d.file_path):
                os.remove(d.file_path)
        except OSError:
            pass

    if current_user.profile_image and current_user.profile_image.startswith("/api/users/avatar/"):
        avatar_file = settings.avatar_path / os.path.basename(current_user.profile_image)
        try:
            if avatar_file.exists():
                avatar_file.unlink()
        except OSError:
            pass

    user_upload_dir = settings.upload_path / str(current_user.id)
    if user_upload_dir.exists():
        shutil.rmtree(user_upload_dir, ignore_errors=True)

    db.delete(current_user)
    db.commit()
    clear_auth_cookies(response)
    return {"message": "Account deleted successfully"}


@router.get("/dashboard")
def get_user_dashboard(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Get comprehensive personal dashboard statistics and recent workspace items."""
    sync_user_usage_window(current_user, db)
    total_docs = db.query(func.count(Document.id)).filter(Document.user_id == current_user.id).scalar() or 0
    total_words = db.query(func.sum(Document.word_count)).filter(Document.user_id == current_user.id).scalar() or 0
    total_analyses = db.query(func.count(PlagiarismReport.id)).filter(PlagiarismReport.user_id == current_user.id).scalar() or 0
    total_revisions = db.query(func.count(RevisedDocument.id)).filter(RevisedDocument.user_id == current_user.id).scalar() or 0
    improved_docs_count = (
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

    recent_docs = (
        db.query(Document)
        .filter(Document.user_id == current_user.id)
        .order_by(Document.uploaded_at.desc())
        .limit(6)
        .all()
    )
    recent_reports = (
        db.query(PlagiarismReport, Document.document_name)
        .join(Document, Document.id == PlagiarismReport.document_id)
        .filter(PlagiarismReport.user_id == current_user.id)
        .order_by(PlagiarismReport.created_at.desc())
        .limit(6)
        .all()
    )
    recent_revisions = (
        db.query(RevisedDocument, Document.document_name)
        .join(Document, Document.id == RevisedDocument.document_id)
        .filter(RevisedDocument.user_id == current_user.id)
        .order_by(RevisedDocument.created_at.desc())
        .limit(6)
        .all()
    )

    plan_limits = current_user.plan_limits

    return {
        "total_documents": total_docs,
        "total_words_analyzed": total_words,
        "total_analyses": total_analyses,
        "total_revisions": total_revisions,
        "documents_improved": improved_docs_count,
        "average_similarity": round(float(avg_similarity), 1),
        "usage_count": current_user.usage_count,
        "plan": current_user.plan,
        "plan_limits": plan_limits,
        "remaining_documents": max(0, plan_limits["documents_per_month"] - current_user.usage_count),
        "usage_reset_date": current_user.usage_reset_date.isoformat() if current_user.usage_reset_date else None,
        "recent_documents": [
            {
                "id": d.id,
                "document_name": d.document_name,
                "file_type": d.file_type,
                "word_count": d.word_count,
                "processing_status": d.processing_status,
                "uploaded_at": d.uploaded_at.isoformat(),
            }
            for d in recent_docs
        ],
        "recent_reports": [
            {
                "id": r.id,
                "document_id": r.document_id,
                "document_name": doc_name,
                "similarity_score": r.similarity_score,
                "is_demo": bool(r.is_demo),
                "processing_status": r.processing_status,
                "created_at": r.created_at.isoformat(),
            }
            for r, doc_name in recent_reports
        ],
        "recent_revisions": [
            {
                "id": rv.id,
                "document_id": rv.document_id,
                "document_name": doc_name,
                "version_number": rv.version_number,
                "rewriting_mode": rv.rewriting_mode,
                "created_at": rv.created_at.isoformat(),
            }
            for rv, doc_name in recent_revisions
        ],
    }


@router.get("/activity")
def get_user_activity(
    limit: int = Query(30, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Get authenticated user's personal activity history."""
    activities = (
        db.query(UserActivity)
        .filter(UserActivity.user_id == current_user.id)
        .order_by(UserActivity.timestamp.desc())
        .limit(limit)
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


@router.get("/documents", response_model=DocumentListResponse)
def get_user_documents(
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=100),
    search: str | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """List documents owned by the authenticated user."""
    query = db.query(Document).filter(Document.user_id == current_user.id)
    if search:
        query = query.filter(Document.document_name.ilike(f"%{search.strip()}%"))
    total = query.count()
    docs = (
        query.order_by(Document.uploaded_at.desc())
        .offset((page - 1) * per_page)
        .limit(per_page)
        .all()
    )
    return DocumentListResponse(
        documents=[DocumentResponse.model_validate(d) for d in docs],
        total=total,
        page=page,
        per_page=per_page,
    )


@router.get("/export-data")
def export_personal_data(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Export all personal account data as downloadable JSON."""
    docs = db.query(Document).filter(Document.user_id == current_user.id).all()
    reports = db.query(PlagiarismReport).filter(PlagiarismReport.user_id == current_user.id).all()
    revisions = db.query(RevisedDocument).filter(RevisedDocument.user_id == current_user.id).all()
    activities = db.query(UserActivity).filter(UserActivity.user_id == current_user.id).all()

    payload = {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "user": UserResponse.model_validate(current_user).model_dump(mode="json"),
        "documents": [
            {
                "id": d.id,
                "document_name": d.document_name,
                "file_type": d.file_type,
                "file_size": d.file_size,
                "word_count": d.word_count,
                "page_count": d.page_count,
                "extracted_text": d.extracted_text,
                "uploaded_at": d.uploaded_at.isoformat() if d.uploaded_at else None,
            }
            for d in docs
        ],
        "plagiarism_reports": [
            {
                "id": r.id,
                "document_id": r.document_id,
                "similarity_score": r.similarity_score,
                "analysis_mode": r.analysis_mode,
                "matched_sources": r.matched_sources,
                "matched_passages": r.matched_passages,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in reports
        ],
        "revised_documents": [
            {
                "id": rv.id,
                "document_id": rv.document_id,
                "version_number": rv.version_number,
                "rewriting_mode": rv.rewriting_mode,
                "revised_text": rv.revised_text,
                "created_at": rv.created_at.isoformat() if rv.created_at else None,
            }
            for rv in revisions
        ],
        "activities": [
            {
                "id": a.id,
                "activity_type": a.activity_type,
                "description": a.description,
                "timestamp": a.timestamp.isoformat() if a.timestamp else None,
            }
            for a in activities
        ],
    }

    return JSONResponse(
        content=payload,
        headers={
            "Content-Disposition": f'attachment; filename="scribeguard_personal_data_{current_user.id}.json"'
        },
    )

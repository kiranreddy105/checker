"""Document management API routes."""
import os
import uuid
from typing import Optional
from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, Query, UploadFile
from sqlalchemy.orm import Session
from app.core.config import settings
from app.core.database import get_db
from app.core.logging_config import logger
from app.core.security import get_current_user, sync_user_usage_window
from app.models.activity import UserActivity
from app.models.document import Document
from app.models.user import User
from app.schemas.document import (
    DocumentDetail,
    DocumentListResponse,
    DocumentRenameRequest,
    DocumentResponse,
)
from app.services.document_processor import (
    extract_document_content,
    get_file_extension,
    validate_file_magic,
)
from app.services.queue_service import enqueue_background_task, publish_job_progress

router = APIRouter(prefix="/api/documents", tags=["Documents"])

MAX_SIZE = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024


def _process_document(document_id: int, file_path: str, file_type: str):
    """Background task to extract text & metadata with real stage tracking."""
    from app.core.database import SessionLocal

    db = SessionLocal()
    try:
        doc = db.query(Document).filter(Document.id == document_id).first()
        if not doc:
            return

        doc.processing_status = "processing"
        doc.processing_stage = "validating"
        doc.processing_progress = 20
        db.commit()
        publish_job_progress(f"doc:{document_id}", {"stage": "validating", "progress": 20})

        try:
            doc.processing_stage = "extracting"
            doc.processing_progress = 55
            db.commit()
            publish_job_progress(f"doc:{document_id}", {"stage": "extracting", "progress": 55})

            result = extract_document_content(file_path, file_type)

            doc.processing_stage = "preprocessing"
            doc.processing_progress = 85
            db.commit()
            publish_job_progress(f"doc:{document_id}", {"stage": "preprocessing", "progress": 85})

            doc.extracted_text = result["text"]
            doc.word_count = result["word_count"]
            doc.page_count = result["page_count"]
            doc.extraction_quality = result["extraction_quality"]
            doc.extraction_warnings = result["extraction_warnings"]
            doc.used_ocr = result["used_ocr"]
            doc.structure_metadata = result["structure_metadata"]
            doc.processing_stage = "completed"
            doc.processing_progress = 100
            doc.processing_status = "completed"
            publish_job_progress(f"doc:{document_id}", {"stage": "completed", "progress": 100})
        except Exception as e:
            db.rollback()
            doc = db.query(Document).filter(Document.id == document_id).first()
            if doc:
                doc.processing_status = "failed"
                doc.processing_stage = "failed"
                doc.processing_progress = 0
                doc.processing_error = str(e)[:500]
                owner = db.query(User).filter(User.id == doc.user_id).first()
                if owner and owner.usage_count > 0:
                    owner.usage_count = max(0, owner.usage_count - 1)
            publish_job_progress(f"doc:{document_id}", {"stage": "failed", "progress": 0})
            logger.error("Document extraction failed", extra={"document_id": document_id})

        db.commit()
    finally:
        db.close()


@router.post("/upload", response_model=DocumentResponse, status_code=201)
async def upload_document(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Upload a PDF, DOCX, or TXT document (max 50MB) for text extraction and analysis."""
    original_name = os.path.basename(file.filename or "document")
    file_ext = get_file_extension(original_name)
    if not file_ext:
        raise HTTPException(status_code=400, detail="Unsupported file type. Allowed: PDF, DOCX, TXT")

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")

    if len(content) > MAX_SIZE:
        raise HTTPException(status_code=400, detail=f"File exceeds {settings.MAX_UPLOAD_SIZE_MB}MB limit")

    if not validate_file_magic(content, file_ext):
        raise HTTPException(status_code=400, detail=f"File content does not match {file_ext.upper()} format")

    sync_user_usage_window(current_user, db)
    plan_limits = current_user.plan_limits
    if current_user.usage_count >= plan_limits["documents_per_month"]:
        raise HTTPException(status_code=429, detail="Monthly document limit reached. Upgrade your plan.")

    # Store safely outside web root
    upload_dir = settings.upload_path / str(current_user.id)
    upload_dir.mkdir(parents=True, exist_ok=True)
    unique_name = f"{uuid.uuid4().hex}.{file_ext}"
    file_path = upload_dir / unique_name

    with open(file_path, "wb") as f:
        f.write(content)

    doc = Document(
        user_id=current_user.id,
        document_name=original_name,
        file_path=str(file_path),
        file_type=file_ext,
        file_size=len(content),
        processing_status="pending",
        processing_stage="validating",
        processing_progress=10,
    )
    db.add(doc)
    current_user.usage_count += 1
    db.add(UserActivity(
        user_id=current_user.id,
        activity_type="upload",
        description=f"Uploaded document: {original_name}",
    ))
    db.commit()
    db.refresh(doc)

    enqueue_background_task(
        background_tasks,
        _process_document,
        doc.id,
        str(file_path),
        file_ext,
        job_name=f"doc:{doc.id}",
    )
    return DocumentResponse.model_validate(doc)


@router.get("", response_model=DocumentListResponse)
def list_documents(
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=100),
    search: Optional[str] = None,
    file_type: Optional[str] = None,
    status: Optional[str] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """List current user's private documents with optional search and filters."""
    query = db.query(Document).filter(Document.user_id == current_user.id)
    if search:
        query = query.filter(Document.document_name.ilike(f"%{search.strip()}%"))
    if file_type and file_type in ("pdf", "docx", "txt"):
        query = query.filter(Document.file_type == file_type)
    if status and status in ("pending", "processing", "completed", "failed"):
        query = query.filter(Document.processing_status == status)

    total = query.count()
    documents = (
        query.order_by(Document.uploaded_at.desc())
        .offset((page - 1) * per_page)
        .limit(per_page)
        .all()
    )

    return DocumentListResponse(
        documents=[DocumentResponse.model_validate(d) for d in documents],
        total=total,
        page=page,
        per_page=per_page,
    )


@router.get("/{document_id}", response_model=DocumentDetail)
def get_document(
    document_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Get document details with extracted text (ownership enforced)."""
    doc = db.query(Document).filter(
        Document.id == document_id,
        Document.user_id == current_user.id,
    ).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    return DocumentDetail.model_validate(doc)


@router.put("/{document_id}", response_model=DocumentResponse)
def rename_document(
    document_id: int,
    body: DocumentRenameRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Rename an owned document."""
    doc = db.query(Document).filter(
        Document.id == document_id,
        Document.user_id == current_user.id,
    ).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    old_name = doc.document_name
    doc.document_name = body.document_name
    db.add(UserActivity(
        user_id=current_user.id,
        activity_type="rename",
        description=f"Renamed '{old_name}' to '{body.document_name}'",
    ))
    db.commit()
    db.refresh(doc)
    return DocumentResponse.model_validate(doc)


@router.delete("/{document_id}")
def delete_document(
    document_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Securely delete a document and its disk file (ownership enforced)."""
    doc = db.query(Document).filter(
        Document.id == document_id,
        Document.user_id == current_user.id,
    ).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    try:
        if doc.file_path and os.path.exists(doc.file_path):
            os.remove(doc.file_path)
    except OSError:
        pass

    doc_name = doc.document_name
    db.delete(doc)
    db.add(UserActivity(
        user_id=current_user.id,
        activity_type="delete",
        description=f"Deleted document: {doc_name}",
    ))
    db.commit()
    return {"message": "Document deleted successfully"}


@router.get("/{document_id}/status")
def get_processing_status(
    document_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Check real-time document extraction stage and progress."""
    doc = db.query(Document).filter(
        Document.id == document_id,
        Document.user_id == current_user.id,
    ).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    return {
        "id": doc.id,
        "status": doc.processing_status,
        "stage": doc.processing_stage,
        "progress": doc.processing_progress,
        "error": doc.processing_error,
        "word_count": doc.word_count,
        "page_count": doc.page_count,
        "extraction_quality": doc.extraction_quality,
        "extraction_warnings": doc.extraction_warnings or [],
        "used_ocr": doc.used_ocr,
    }

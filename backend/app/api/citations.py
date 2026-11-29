"""Citation Assistant API routes."""
from typing import List
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.activity import UserActivity
from app.models.citation import CitationSuggestion
from app.models.document import Document
from app.models.user import User
from app.schemas.citation import (
    CitationRequest,
    CitationSuggestionResponse,
    CitationUpdateRequest,
    FormatCitationRequest,
    VerifyDoiRequest,
)
from app.services.citation_service import (
    check_citation_consistency,
    detect_passages_needing_citations,
    format_citation,
    verify_doi_metadata,
)

router = APIRouter(prefix="/api/citations", tags=["Citation Assistant"])


@router.post("/analyze", response_model=List[CitationSuggestionResponse])
def analyze_citations(
    request: CitationRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Analyze document for uncited claims and citation opportunities."""
    doc = db.query(Document).filter(
        Document.id == request.document_id,
        Document.user_id == current_user.id,
    ).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    if not doc.extracted_text:
        raise HTTPException(status_code=400, detail="No text content in document")

    # Replace previous pending suggestions on re-scan while keeping accepted/rejected
    db.query(CitationSuggestion).filter(
        CitationSuggestion.document_id == doc.id,
        CitationSuggestion.status == "pending",
    ).delete()

    passages = detect_passages_needing_citations(doc.extracted_text)
    suggestions = []
    for p in passages:
        citation = CitationSuggestion(
            document_id=doc.id,
            passage=p["passage"],
            reason=p.get("reason"),
            suggested_citation=p.get("suggested_citation"),
            citation_style=request.citation_style,
            status="pending",
            is_verified=0,
        )
        db.add(citation)
        suggestions.append(citation)

    db.add(UserActivity(
        user_id=current_user.id,
        activity_type="citation_analysis",
        description=f"Citation analysis ({request.citation_style.upper()}) on: {doc.document_name}",
    ))
    db.commit()

    for s in suggestions:
        db.refresh(s)

    return [CitationSuggestionResponse.model_validate(s) for s in suggestions]


@router.get("/document/{document_id}", response_model=List[CitationSuggestionResponse])
def get_document_citations(
    document_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Get citation suggestions for an owned document."""
    doc = db.query(Document).filter(
        Document.id == document_id,
        Document.user_id == current_user.id,
    ).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    suggestions = (
        db.query(CitationSuggestion)
        .filter(CitationSuggestion.document_id == document_id)
        .order_by(CitationSuggestion.id.asc())
        .all()
    )
    return [CitationSuggestionResponse.model_validate(s) for s in suggestions]


@router.put("/suggestions/{suggestion_id}")
def update_citation(
    suggestion_id: int,
    request: CitationUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Accept or reject a citation suggestion (ownership enforced)."""
    suggestion = db.query(CitationSuggestion).filter(CitationSuggestion.id == suggestion_id).first()
    if not suggestion:
        raise HTTPException(status_code=404, detail="Citation suggestion not found")

    doc = db.query(Document).filter(
        Document.id == suggestion.document_id,
        Document.user_id == current_user.id,
    ).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Not authorized")

    suggestion.status = request.status
    db.commit()
    return {"message": f"Citation suggestion {request.status}", "status": request.status}


@router.get("/consistency/{document_id}")
def check_consistency(
    document_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Check IEEE and APA citation-to-reference-list consistency within document."""
    doc = db.query(Document).filter(
        Document.id == document_id,
        Document.user_id == current_user.id,
    ).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    if not doc.extracted_text:
        raise HTTPException(status_code=400, detail="No text content in document")

    return check_citation_consistency(doc.extracted_text)


@router.post("/format")
def format_reference_entry(
    request: FormatCitationRequest,
    current_user: User = Depends(get_current_user),
):
    """Format bibliographic metadata into IEEE, APA7, MLA, or Chicago without fabricating missing fields."""
    return format_citation(
        style=request.style,
        author=request.author,
        title=request.title,
        journal=request.journal,
        volume=request.volume,
        issue=request.issue,
        pages=request.pages,
        year=request.year,
        doi=request.doi,
        number=request.number,
    )


@router.post("/verify-doi")
async def verify_doi(
    request: VerifyDoiRequest,
    current_user: User = Depends(get_current_user),
):
    """Verify a DOI against Crossref public metadata API and format it."""
    return await verify_doi_metadata(request.doi, style=request.style)

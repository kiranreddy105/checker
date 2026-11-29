"""Citation schemas."""
from datetime import datetime
from typing import Optional
from pydantic import BaseModel, ConfigDict, field_validator


class CitationRequest(BaseModel):
    document_id: int
    citation_style: str = "ieee"

    @field_validator("citation_style")
    @classmethod
    def validate_style(cls, v: str) -> str:
        if v not in ("ieee", "apa7", "mla", "chicago"):
            raise ValueError("Citation style must be one of: ieee, apa7, mla, chicago")
        return v


class CitationSuggestionResponse(BaseModel):
    id: int
    document_id: int
    passage: str
    reason: Optional[str] = None
    suggested_citation: Optional[str] = None
    citation_style: str
    status: str
    is_verified: bool
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class CitationUpdateRequest(BaseModel):
    status: str

    @field_validator("status")
    @classmethod
    def validate_status(cls, v: str) -> str:
        if v not in ("pending", "accepted", "rejected"):
            raise ValueError("Status must be pending, accepted, or rejected")
        return v


class FormatCitationRequest(BaseModel):
    style: str = "ieee"
    author: Optional[str] = None
    title: Optional[str] = None
    journal: Optional[str] = None
    volume: Optional[str] = None
    issue: Optional[str] = None
    pages: Optional[str] = None
    year: Optional[str] = None
    doi: Optional[str] = None
    number: Optional[str] = "1"


class VerifyDoiRequest(BaseModel):
    doi: str
    style: str = "ieee"

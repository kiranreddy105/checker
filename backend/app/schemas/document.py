"""Document schemas."""
from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, ConfigDict, field_validator


class DocumentResponse(BaseModel):
    id: int
    user_id: int
    document_name: str
    file_type: str
    file_size: int
    word_count: int
    page_count: int
    processing_status: str
    processing_stage: str = "pending"
    processing_progress: int = 0
    processing_error: Optional[str] = None
    extraction_quality: str = "good"
    extraction_warnings: Optional[List[str]] = []
    used_ocr: bool = False
    structure_metadata: Optional[Dict[str, Any]] = {}
    uploaded_at: datetime

    model_config = ConfigDict(from_attributes=True)


class DocumentDetail(DocumentResponse):
    extracted_text: Optional[str] = None


class DocumentListResponse(BaseModel):
    documents: List[DocumentResponse]
    total: int
    page: int
    per_page: int


class DocumentRenameRequest(BaseModel):
    document_name: str

    @field_validator("document_name")
    @classmethod
    def validate_doc_name(cls, v: str) -> str:
        cleaned = v.strip().replace("/", "_").replace("\\", "_")
        if not cleaned:
            raise ValueError("Document name cannot be empty")
        if len(cleaned) > 255:
            raise ValueError("Document name must not exceed 255 characters")
        return cleaned

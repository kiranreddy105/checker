"""Plagiarism report schemas."""
from datetime import datetime
from typing import Any, List, Optional
from pydantic import BaseModel, ConfigDict


class PlagiarismReportResponse(BaseModel):
    id: int
    document_id: int
    similarity_score: float
    matched_sources: List[Any]
    matched_passages: List[Any]
    report_data: Any
    writing_quality_data: Optional[Any] = None
    analysis_mode: str
    is_demo: bool
    exclude_quotes: bool = False
    exclude_references: bool = False
    exclude_common_phrases: bool = True
    processing_status: str
    processing_stage: str = "pending"
    processing_progress: int = 0
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class PlagiarismAnalysisRequest(BaseModel):
    document_id: int
    exclude_quotes: bool = False
    exclude_references: bool = False
    exclude_common_phrases: bool = True


class MatchedPassage(BaseModel):
    text: str
    similarity: float
    source: Optional[str] = None
    source_url: Optional[str] = None
    is_citation: bool = False


class SimilarityCategory(BaseModel):
    label: str  # Low, Moderate, High, Very High
    color: str
    min_score: float
    max_score: float

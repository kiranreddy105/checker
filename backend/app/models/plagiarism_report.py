"""Plagiarism report model."""
from datetime import datetime, timezone
from sqlalchemy import Column, Integer, String, Float, DateTime, ForeignKey, JSON, Boolean
from sqlalchemy.orm import relationship
from app.core.database import Base


class PlagiarismReport(Base):
    __tablename__ = "plagiarism_reports"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    document_id = Column(Integer, ForeignKey("documents.id", ondelete="CASCADE"), nullable=False, index=True)
    similarity_score = Column(Float, default=0.0)
    matched_sources = Column(JSON, default=list)
    matched_passages = Column(JSON, default=list)
    report_data = Column(JSON, default=dict)
    writing_quality_data = Column(JSON, nullable=True)
    analysis_mode = Column(String(50), default="local")  # local, api
    is_demo = Column(Integer, default=1)  # 1 = demo/local, 0 = full API
    exclude_quotes = Column(Boolean, default=False)
    exclude_references = Column(Boolean, default=False)
    exclude_common_phrases = Column(Boolean, default=True)
    processing_status = Column(String(50), default="pending")  # pending, processing, completed, failed
    processing_stage = Column(String(50), default="pending")
    processing_progress = Column(Integer, default=0)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))

    # Relationships
    user = relationship("User", back_populates="plagiarism_reports")
    document = relationship("Document", back_populates="plagiarism_reports")

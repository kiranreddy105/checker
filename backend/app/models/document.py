"""Document model."""
from datetime import datetime, timezone
from sqlalchemy import Column, Integer, String, DateTime, Text, ForeignKey, BigInteger, Boolean, JSON
from sqlalchemy.orm import relationship
from app.core.database import Base


class Document(Base):
    __tablename__ = "documents"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    document_name = Column(String(500), nullable=False)
    file_path = Column(String(1000), nullable=False)
    file_type = Column(String(20), nullable=False)  # pdf, docx, txt
    file_size = Column(BigInteger, nullable=False)
    extracted_text = Column(Text, nullable=True)
    word_count = Column(Integer, default=0)
    page_count = Column(Integer, default=0)
    processing_status = Column(String(50), default="pending")  # pending, processing, completed, failed
    processing_stage = Column(String(50), default="pending")  # validating, extracting, preprocessing, completed, failed
    processing_progress = Column(Integer, default=0)
    processing_error = Column(Text, nullable=True)
    extraction_quality = Column(String(20), default="good")  # good, warning, poor
    extraction_warnings = Column(JSON, default=list)
    used_ocr = Column(Boolean, default=False)
    structure_metadata = Column(JSON, default=dict)
    uploaded_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))

    # Relationships
    owner = relationship("User", back_populates="documents")
    plagiarism_reports = relationship("PlagiarismReport", back_populates="document", cascade="all, delete-orphan")
    revised_documents = relationship("RevisedDocument", back_populates="document", cascade="all, delete-orphan")
    citations = relationship("CitationSuggestion", back_populates="document", cascade="all, delete-orphan")

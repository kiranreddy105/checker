"""Revised document model for version control."""
from datetime import datetime, timezone
from sqlalchemy import Column, Integer, String, DateTime, Text, ForeignKey, Boolean
from sqlalchemy.orm import relationship
from app.core.database import Base


class RevisedDocument(Base):
    __tablename__ = "revised_documents"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    document_id = Column(Integer, ForeignKey("documents.id", ondelete="CASCADE"), nullable=False, index=True)
    original_text = Column(Text, nullable=False)
    revised_text = Column(Text, nullable=False)
    rewriting_mode = Column(String(50), nullable=False)  # academic, simple, professional, ieee, journal, thesis, technical, natural, manual, restored
    version_number = Column(Integer, default=1)
    changes_summary = Column(Text, nullable=True)
    is_autosaved = Column(Boolean, default=False)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))

    # Relationships
    user = relationship("User", back_populates="revised_documents")
    document = relationship("Document", back_populates="revised_documents")

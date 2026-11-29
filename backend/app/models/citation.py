"""Citation suggestion model."""
from datetime import datetime, timezone
from sqlalchemy import Column, Integer, String, DateTime, Text, ForeignKey
from sqlalchemy.orm import relationship
from app.core.database import Base


class CitationSuggestion(Base):
    __tablename__ = "citation_suggestions"

    id = Column(Integer, primary_key=True, index=True)
    document_id = Column(Integer, ForeignKey("documents.id", ondelete="CASCADE"), nullable=False, index=True)
    passage = Column(Text, nullable=False)
    reason = Column(Text, nullable=True)
    suggested_citation = Column(Text, nullable=True)
    citation_style = Column(String(20), default="ieee")  # ieee, apa7, mla, chicago
    status = Column(String(20), default="pending")  # pending, accepted, rejected
    is_verified = Column(Integer, default=0)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))

    # Relationships
    document = relationship("Document", back_populates="citations")

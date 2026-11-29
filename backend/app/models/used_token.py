"""Used single-use purpose token tracking (password reset & email verification)."""
from datetime import datetime, timezone
from sqlalchemy import Column, DateTime, Integer, String
from app.core.database import Base


class UsedPurposeToken(Base):
    __tablename__ = "used_purpose_tokens"

    id = Column(Integer, primary_key=True, index=True)
    jti = Column(String(64), unique=True, index=True, nullable=False)
    purpose = Column(String(50), nullable=False)
    user_id = Column(Integer, nullable=True, index=True)
    used_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)

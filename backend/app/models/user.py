"""User model."""
from datetime import datetime, timezone
from sqlalchemy import Column, Integer, String, Boolean, DateTime, JSON
from sqlalchemy.orm import relationship
from app.core.database import Base


def _default_email_prefs() -> dict:
    return {"analysis_complete": True, "security_alerts": True, "product_updates": False}


def _default_privacy_settings() -> dict:
    return {"allow_model_training": False, "auto_delete_after_retention": False}


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    full_name = Column(String(255), nullable=False)
    email = Column(String(255), unique=True, index=True, nullable=False)
    password_hash = Column(String(255), nullable=False)
    profile_image = Column(String(500), nullable=True)
    is_verified = Column(Boolean, default=False)
    is_active = Column(Boolean, default=True)
    role = Column(String(20), default="user")  # user, admin
    plan = Column(String(20), default="free")  # free, pro, research
    usage_count = Column(Integer, default=0)
    custom_doc_limit = Column(Integer, nullable=True)
    usage_reset_date = Column(DateTime, nullable=True)
    language = Column(String(10), default="en")  # en, hi, te
    token_version = Column(Integer, default=0, nullable=False)
    email_preferences = Column(JSON, default=_default_email_prefs)
    privacy_settings = Column(JSON, default=_default_privacy_settings)
    ai_processing_consent = Column(Boolean, default=True, nullable=False)
    retention_days = Column(Integer, default=365, nullable=False)
    last_login_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(
        DateTime,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    # Relationships
    documents = relationship("Document", back_populates="owner", cascade="all, delete-orphan")
    activities = relationship("UserActivity", back_populates="user", cascade="all, delete-orphan")
    plagiarism_reports = relationship("PlagiarismReport", back_populates="user", cascade="all, delete-orphan")
    revised_documents = relationship("RevisedDocument", back_populates="user", cascade="all, delete-orphan")

    @property
    def plan_limits(self) -> dict:
        limits = {
            "free": {"documents_per_month": 5, "max_words": 5000},
            "pro": {"documents_per_month": 50, "max_words": 50000},
            "research": {"documents_per_month": 200, "max_words": 200000},
        }
        base = dict(limits.get(self.plan, limits["free"]))
        if self.custom_doc_limit is not None:
            base["documents_per_month"] = self.custom_doc_limit
        return base

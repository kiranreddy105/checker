"""SQLAlchemy models package."""
from app.models.user import User
from app.models.document import Document
from app.models.plagiarism_report import PlagiarismReport
from app.models.revised_document import RevisedDocument
from app.models.activity import UserActivity
from app.models.citation import CitationSuggestion
from app.models.used_token import UsedPurposeToken

__all__ = [
    "User",
    "Document",
    "PlagiarismReport",
    "RevisedDocument",
    "UserActivity",
    "CitationSuggestion",
    "UsedPurposeToken",
]

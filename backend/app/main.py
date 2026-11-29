"""ScribeGuard AI - Main FastAPI Application."""
import os
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from sqlalchemy import text
from app.api import admin, auth, citations, dashboard, documents, export, plagiarism, users, writing
from app.core.config import settings
from app.core.database import Base, engine, SessionLocal
from app.core.limiter import limiter
from app.core.logging_config import logger
from app.services.document_processor import _ocr_available
from app.services.queue_service import check_redis_health

# Ensure tables exist when launched directly (Alembic migrations manage schema in production)
Base.metadata.create_all(bind=engine)

if settings.ENVIRONMENT == "production" and (
    settings.JWT_SECRET_KEY == "dev-jwt-secret-change-in-production"
    or settings.SECRET_KEY == "dev-secret-change-in-production"
):
    logger.warning("Running in production environment with default dev secret keys; configure SECRET_KEY and JWT_SECRET_KEY.")

app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="ScribeGuard AI — Academic Plagiarism Checker & Intelligent Writing Assistant. Write Original. Verify Confidently.",
)

app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.error("Unhandled server error", extra={"path": request.url.path, "method": request.method})
    return JSONResponse(
        status_code=500,
        content={"detail": "An internal error occurred while processing your request."},
    )


# Register all API routers
app.include_router(auth.router)
app.include_router(users.router)
app.include_router(documents.router)
app.include_router(plagiarism.router)
app.include_router(writing.router)
app.include_router(citations.router)
app.include_router(dashboard.router)
app.include_router(export.router)
app.include_router(admin.router)


@app.get("/")
def root():
    return {
        "app": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "tagline": "Write Original. Verify Confidently.",
        "demo_mode": settings.is_demo_mode,
        "has_llm": settings.has_llm,
    }


@app.get("/api/health")
def health_check():
    db_status = "healthy"
    try:
        with SessionLocal() as db:
            db.execute(text("SELECT 1"))
    except Exception:
        db_status = "unhealthy"

    upload_ok = os.access(settings.upload_path, os.W_OK)
    redis_status = check_redis_health()
    overall = "healthy" if db_status == "healthy" and upload_ok and redis_status != "unhealthy" else "degraded"
    return {
        "status": overall,
        "version": settings.APP_VERSION,
        "database": db_status,
        "storage_writable": upload_ok,
        "redis": redis_status,
    }


@app.get("/api/config/public")
def public_config():
    """Return public feature configuration for frontend."""
    return {
        "app_name": settings.APP_NAME,
        "tagline": "Write Original. Verify Confidently.",
        "demo_mode": settings.is_demo_mode,
        "has_llm": settings.has_llm,
        "has_google_oauth": settings.has_google_oauth,
        "google_client_id": settings.GOOGLE_CLIENT_ID if settings.has_google_oauth else None,
        "ocr_available": _ocr_available(),
        "max_upload_size_mb": settings.MAX_UPLOAD_SIZE_MB,
        "supported_formats": ["pdf", "docx", "txt"],
        "supported_languages": ["en", "hi", "te"],
        "writing_modes": ["academic", "simple", "professional", "ieee", "journal", "thesis", "technical", "natural"],
        "humanize_styles": ["natural", "academic", "professional", "simple", "formal", "concise"],
        "citation_styles": ["ieee", "apa7", "mla", "chicago"],
        "similarity_bands": [
            {"label": "Low", "min": 0, "max": 10, "color": "#22c55e"},
            {"label": "Moderate", "min": 11, "max": 25, "color": "#f59e0b"},
            {"label": "High", "min": 26, "max": 50, "color": "#f97316"},
            {"label": "Very High", "min": 51, "max": 100, "color": "#ef4444"},
        ],
        "plans": {
            "free": {"documents_per_month": 5, "max_words": 5000},
            "pro": {"documents_per_month": 50, "max_words": 50000},
            "research": {"documents_per_month": 200, "max_words": 200000},
        },
        "privacy_notice": (
            "Your documents remain private to your account. Uploaded files are never used for AI model training without explicit consent."
        ),
    }

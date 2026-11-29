"""ScribeGuard AI - Core Configuration"""
import json
from pathlib import Path
from typing import List, Optional
from fastapi import Request
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    APP_NAME: str = "ScribeGuard AI"
    APP_VERSION: str = "1.0.0"
    ENVIRONMENT: str = "development"
    DEBUG: bool = True

    # Database
    DATABASE_URL: str = "sqlite:///./scribeguard.db"

    # File uploads (outside public static paths)
    UPLOAD_DIR: str = "./uploads"
    MAX_UPLOAD_SIZE_MB: int = 50

    # Redis (optional for distributed locking, progress cache & worker queue)
    REDIS_URL: Optional[str] = None

    # JWT Auth & Cookies
    SECRET_KEY: str = "dev-secret-change-in-production"
    JWT_SECRET_KEY: str = "dev-jwt-secret-change-in-production"
    JWT_ALGORITHM: str = "HS256"
    JWT_ACCESS_TOKEN_EXPIRE_MINUTES: int = 60
    JWT_REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    JWT_REMEMBER_EXPIRE_DAYS: int = 30
    ACCESS_TOKEN_COOKIE_NAME: str = "sg_access_token"
    REFRESH_TOKEN_COOKIE_NAME: str = "sg_refresh_token"
    CSRF_COOKIE_NAME: str = "sg_csrf_token"
    COOKIE_SECURE: bool = False
    COOKIE_SAMESITE: str = "lax"

    # Rate Limiting
    RATE_LIMIT_ENABLED: bool = True

    # AI/LLM
    LLM_API_KEY: Optional[str] = None
    LLM_API_URL: str = "https://api.openai.com/v1"
    LLM_MODEL: str = "gpt-4o-mini"

    # Plagiarism API
    PLAGIARISM_API_KEY: Optional[str] = None
    PLAGIARISM_API_URL: Optional[str] = None

    # Optional Google OAuth & SMTP
    GOOGLE_CLIENT_ID: Optional[str] = None
    SMTP_HOST: Optional[str] = None
    SMTP_PORT: int = 587
    SMTP_USER: Optional[str] = None
    SMTP_PASSWORD: Optional[str] = None
    SMTP_FROM: str = "noreply@scribeguard.local"

    # CORS
    CORS_ORIGINS: List[str] = [
        "http://localhost:5173",
        "http://localhost:3000",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:3000",
    ]

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    @field_validator("CORS_ORIGINS", mode="before")
    @classmethod
    def parse_cors(cls, v):
        if isinstance(v, str):
            v = v.strip()
            if v.startswith("["):
                return json.loads(v)
            return [item.strip() for item in v.split(",") if item.strip()]
        return v

    @property
    def upload_path(self) -> Path:
        p = Path(self.UPLOAD_DIR)
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def avatar_path(self) -> Path:
        p = self.upload_path / "_avatars"
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def is_demo_mode(self) -> bool:
        return not (self.PLAGIARISM_API_KEY and self.PLAGIARISM_API_URL)

    @property
    def has_llm(self) -> bool:
        return bool(self.LLM_API_KEY)

    @property
    def has_google_oauth(self) -> bool:
        return bool(self.GOOGLE_CLIENT_ID)

    @property
    def has_smtp(self) -> bool:
        return bool(self.SMTP_HOST)

    @property
    def has_redis(self) -> bool:
        return bool(self.REDIS_URL)

    @property
    def effective_cookie_secure(self) -> bool:
        return self.COOKIE_SECURE or (self.ENVIRONMENT == "production" and not self.DEBUG)

    def is_cookie_secure(self, request: Optional[Request] = None) -> bool:
        """Use Secure cookies when configured OR when served over HTTPS."""
        if self.COOKIE_SECURE:
            return True
        if request is not None:
            proto = request.headers.get("x-forwarded-proto", "").lower()
            if request.url.scheme == "https" or proto == "https":
                return True
            return False
        return self.effective_cookie_secure


settings = Settings()

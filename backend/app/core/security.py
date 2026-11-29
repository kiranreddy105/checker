"""Authentication, Argon2/bcrypt password hashing, JWT, Cookies, and CSRF utilities."""
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional
import bcrypt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError, InvalidHashError
from fastapi import Depends, HTTPException, Request, Response, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt
from sqlalchemy.orm import Session
from app.core.config import settings
from app.core.database import get_db

_argon2_hasher = PasswordHasher()
_optional_bearer = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    """Hash password securely using Argon2id."""
    return _argon2_hasher.hash(password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify password against Argon2 or legacy bcrypt hash."""
    if not hashed_password:
        return False
    if hashed_password.startswith("$argon2"):
        try:
            return _argon2_hasher.verify(hashed_password, plain_password)
        except (VerifyMismatchError, InvalidHashError):
            return False
    if hashed_password.startswith("$2"):
        try:
            return bcrypt.checkpw(
                plain_password.encode("utf-8")[:72],
                hashed_password.encode("utf-8"),
            )
        except Exception:
            return False
    return False


def create_access_token(
    data: dict,
    expires_delta: Optional[timedelta] = None,
    token_version: int = 0,
) -> str:
    to_encode = data.copy()
    expire = datetime.now(timezone.utc) + (
        expires_delta or timedelta(minutes=settings.JWT_ACCESS_TOKEN_EXPIRE_MINUTES)
    )
    to_encode.update({
        "exp": expire,
        "type": "access",
        "tv": token_version,
        "jti": secrets.token_hex(12),
    })
    return jwt.encode(to_encode, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)


def create_refresh_token(
    user_id: int,
    remember_me: bool = False,
    token_version: int = 0,
) -> str:
    days = settings.JWT_REMEMBER_EXPIRE_DAYS if remember_me else settings.JWT_REFRESH_TOKEN_EXPIRE_DAYS
    expire = datetime.now(timezone.utc) + timedelta(days=days)
    payload = {
        "sub": str(user_id),
        "exp": expire,
        "type": "refresh",
        "tv": token_version,
        "remember": remember_me,
        "jti": secrets.token_hex(12),
    }
    return jwt.encode(payload, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)


def create_purpose_token(
    user_id: int,
    purpose: str,
    expires_minutes: int = 30,
    token_version: int = 0,
) -> str:
    """Create a short-lived single-use signed token for password_reset or email_verification."""
    expire = datetime.now(timezone.utc) + timedelta(minutes=expires_minutes)
    payload = {
        "sub": str(user_id),
        "purpose": purpose,
        "tv": token_version,
        "exp": expire,
        "jti": secrets.token_hex(16),
    }
    return jwt.encode(payload, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)


def consume_purpose_token(db: Session, token: str, expected_purpose: str):
    """Validate and mark a single-use purpose token as consumed, preventing replay."""
    from app.models.used_token import UsedPurposeToken
    from app.models.user import User

    payload = decode_token(token)
    if payload.get("purpose") != expected_purpose:
        raise HTTPException(status_code=400, detail=f"Invalid {expected_purpose.replace('_', ' ')} token")

    jti = payload.get("jti")
    if not jti:
        raise HTTPException(status_code=400, detail="Malformed token")

    already_used = db.query(UsedPurposeToken).filter(UsedPurposeToken.jti == jti).first()
    if already_used:
        raise HTTPException(status_code=400, detail="This token has already been used")

    try:
        uid = int(payload["sub"])
    except (KeyError, TypeError, ValueError):
        raise HTTPException(status_code=400, detail="Invalid token subject")

    user = db.query(User).filter(User.id == uid).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    if expected_purpose == "password_reset" and payload.get("tv", 0) != (user.token_version or 0):
        raise HTTPException(status_code=400, detail="This password reset token is no longer valid")

    db.add(UsedPurposeToken(jti=jti, purpose=expected_purpose, user_id=user.id))
    return user


def sync_user_usage_window(user, db: Session) -> None:
    """Reset monthly usage counter if usage_reset_date has passed."""
    now = datetime.now(timezone.utc)
    reset_dt = user.usage_reset_date
    if reset_dt is None:
        user.usage_reset_date = now + timedelta(days=30)
        db.commit()
        return

    if reset_dt.tzinfo is None:
        reset_dt = reset_dt.replace(tzinfo=timezone.utc)

    if now >= reset_dt:
        user.usage_count = 0
        user.usage_reset_date = now + timedelta(days=30)
        db.commit()


def decode_token(token: str) -> dict:
    try:
        return jwt.decode(token, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
    except JWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
            headers={"WWW-Authenticate": "Bearer"},
        )


def generate_csrf_token() -> str:
    return secrets.token_urlsafe(32)


def set_auth_cookies(
    response: Response,
    access_token: str,
    refresh_token: str,
    csrf_token: str,
    remember_me: bool = False,
    request: Optional[Request] = None,
) -> None:
    secure = settings.is_cookie_secure(request)
    access_max_age = settings.JWT_ACCESS_TOKEN_EXPIRE_MINUTES * 60
    refresh_days = settings.JWT_REMEMBER_EXPIRE_DAYS if remember_me else settings.JWT_REFRESH_TOKEN_EXPIRE_DAYS
    refresh_max_age = refresh_days * 24 * 60 * 60

    response.set_cookie(
        key=settings.ACCESS_TOKEN_COOKIE_NAME,
        value=access_token,
        httponly=True,
        secure=secure,
        samesite=settings.COOKIE_SAMESITE,
        max_age=access_max_age,
        path="/",
    )
    response.set_cookie(
        key=settings.REFRESH_TOKEN_COOKIE_NAME,
        value=refresh_token,
        httponly=True,
        secure=secure,
        samesite=settings.COOKIE_SAMESITE,
        max_age=refresh_max_age,
        path="/api/auth",
    )
    response.set_cookie(
        key=settings.CSRF_COOKIE_NAME,
        value=csrf_token,
        httponly=False,  # Readable by SPA JS to send in X-CSRF-Token header
        secure=secure,
        samesite=settings.COOKIE_SAMESITE,
        max_age=refresh_max_age,
        path="/",
    )


def clear_auth_cookies(response: Response) -> None:
    response.delete_cookie(key=settings.ACCESS_TOKEN_COOKIE_NAME, path="/")
    response.delete_cookie(key=settings.REFRESH_TOKEN_COOKIE_NAME, path="/api/auth")
    response.delete_cookie(key=settings.CSRF_COOKIE_NAME, path="/")


def _extract_token_and_mode(
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials],
) -> tuple[Optional[str], bool]:
    """Return (token, used_cookie_auth)."""
    if credentials and credentials.credentials:
        return credentials.credentials, False
    cookie_token = request.cookies.get(settings.ACCESS_TOKEN_COOKIE_NAME)
    if cookie_token:
        return cookie_token, True
    return None, False


def enforce_csrf_for_cookie_auth(request: Request) -> None:
    """Validate double-submit CSRF token when mutating requests rely on cookie auth."""
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return
    auth_header = request.headers.get("Authorization", "")
    if auth_header.lower().startswith("bearer "):
        return
    has_cookie_auth = bool(
        request.cookies.get(settings.ACCESS_TOKEN_COOKIE_NAME)
        or request.cookies.get(settings.REFRESH_TOKEN_COOKIE_NAME)
    )
    if not has_cookie_auth:
        return

    cookie_csrf = request.cookies.get(settings.CSRF_COOKIE_NAME, "")
    header_csrf = request.headers.get("X-CSRF-Token", "")
    if not cookie_csrf or not header_csrf or not secrets.compare_digest(cookie_csrf, header_csrf):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="CSRF validation failed",
        )


def get_current_user(
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_optional_bearer),
    db: Session = Depends(get_db),
):
    from app.models.user import User

    token, used_cookie = _extract_token_and_mode(request, credentials)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if used_cookie:
        enforce_csrf_for_cookie_auth(request)

    payload = decode_token(token)
    if payload.get("type") not in (None, "access"):
        raise HTTPException(status_code=401, detail="Invalid token type")

    user_id = payload.get("sub")
    if user_id is None:
        raise HTTPException(status_code=401, detail="Invalid token payload")

    try:
        uid = int(user_id)
    except (TypeError, ValueError):
        raise HTTPException(status_code=401, detail="Invalid token subject")

    user = db.query(User).filter(User.id == uid).first()
    if user is None:
        raise HTTPException(status_code=401, detail="User not found")

    if payload.get("tv", 0) != (user.token_version or 0):
        raise HTTPException(status_code=401, detail="Session expired or logged out")

    if not user.is_active:
        raise HTTPException(status_code=403, detail="Account deactivated")
    return user


def get_admin_user(current_user=Depends(get_current_user)):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    return current_user

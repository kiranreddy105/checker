"""Authentication API routes with Argon2, HttpOnly cookies, CSRF, refresh tokens, verification & rate limiting."""
from datetime import datetime, timedelta, timezone
import os
import shutil
from typing import Optional
import httpx
from fastapi import APIRouter, Body, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session
from app.core.config import settings
from app.core.database import get_db
from app.core.email_service import send_transactional_email
from app.core.limiter import limiter
from app.core.logging_config import logger
from app.core.security import (
    clear_auth_cookies,
    consume_purpose_token,
    create_access_token,
    create_purpose_token,
    create_refresh_token,
    decode_token,
    enforce_csrf_for_cookie_auth,
    generate_csrf_token,
    get_current_user,
    hash_password,
    set_auth_cookies,
    sync_user_usage_window,
    verify_password,
)
from app.models.activity import UserActivity
from app.models.user import User
from app.schemas.user import (
    ForgotPassword,
    GoogleOAuthRequest,
    PasswordChange,
    RefreshTokenRequest,
    ResetPassword,
    TokenResponse,
    UserLogin,
    UserRegister,
    UserResponse,
    UserUpdate,
    VerifyEmailRequest,
)

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


def _issue_session(
    response: Response,
    user: User,
    remember_me: bool = False,
    request: Optional[Request] = None,
) -> TokenResponse:
    access_token = create_access_token({"sub": str(user.id)}, token_version=user.token_version or 0)
    refresh_token = create_refresh_token(user.id, remember_me=remember_me, token_version=user.token_version or 0)
    csrf_token = generate_csrf_token()
    set_auth_cookies(response, access_token, refresh_token, csrf_token, remember_me=remember_me, request=request)
    return TokenResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        csrf_token=csrf_token,
        user=UserResponse.model_validate(user),
    )


@router.post("/register", response_model=TokenResponse, status_code=201)
@limiter.limit("10/minute")
def register(request: Request, response: Response, data: UserRegister, db: Session = Depends(get_db)):
    """Register a new user account and send verification email."""
    normalized_email = data.email.lower().strip()
    existing = db.query(User).filter(User.email == normalized_email).first()
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")

    user = User(
        full_name=data.full_name,
        email=normalized_email,
        password_hash=hash_password(data.password),
        usage_reset_date=datetime.now(timezone.utc) + timedelta(days=30),
        last_login_at=datetime.now(timezone.utc),
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    verify_token = create_purpose_token(
        user.id,
        "email_verification",
        expires_minutes=1440,
        token_version=user.token_version or 0,
    )
    send_transactional_email(
        to_email=user.email,
        subject="Verify your ScribeGuard AI account",
        body=f"Welcome to ScribeGuard AI, {user.full_name}. Verify your email with token: {verify_token}",
        token_meta=verify_token,
    )

    db.add(UserActivity(
        user_id=user.id,
        activity_type="register",
        description="Account created",
    ))
    db.commit()

    logger.info("User registered", extra={"user_id": user.id})
    return _issue_session(response, user, remember_me=False, request=request)


@router.post("/login", response_model=TokenResponse)
@limiter.limit("15/minute")
def login(request: Request, response: Response, data: UserLogin, db: Session = Depends(get_db)):
    """Authenticate user and issue JWT + HttpOnly cookies."""
    normalized_email = data.email.lower().strip()
    user = db.query(User).filter(User.email == normalized_email).first()
    if not user or not verify_password(data.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")

    if not user.is_active:
        raise HTTPException(status_code=403, detail="Account deactivated")

    user.last_login_at = datetime.now(timezone.utc)
    db.add(UserActivity(
        user_id=user.id,
        activity_type="login",
        description="User logged in",
    ))
    db.commit()
    db.refresh(user)

    logger.info("User logged in", extra={"user_id": user.id})
    return _issue_session(response, user, remember_me=data.remember_me, request=request)


@router.post("/refresh", response_model=TokenResponse)
def refresh_session(
    request: Request,
    response: Response,
    body: Optional[RefreshTokenRequest] = Body(default=None),
    db: Session = Depends(get_db),
):
    """Refresh access token using refresh cookie or body refresh_token."""
    body_token = body.refresh_token if body else None
    token = body_token or request.cookies.get(settings.REFRESH_TOKEN_COOKIE_NAME)
    if not token:
        raise HTTPException(status_code=401, detail="Refresh token missing")

    if request.cookies.get(settings.REFRESH_TOKEN_COOKIE_NAME) and not body_token:
        enforce_csrf_for_cookie_auth(request)

    payload = decode_token(token)
    if payload.get("type") != "refresh":
        raise HTTPException(status_code=401, detail="Invalid refresh token")

    user = db.query(User).filter(User.id == int(payload["sub"])).first()
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="Invalid session")
    if payload.get("tv", 0) != (user.token_version or 0):
        raise HTTPException(status_code=401, detail="Refresh token revoked")

    remember = bool(payload.get("remember", False))
    return _issue_session(response, user, remember_me=remember, request=request)


@router.post("/logout")
def logout(
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Invalidate active tokens server-side and clear auth cookies."""
    current_user.token_version = (current_user.token_version or 0) + 1
    db.add(UserActivity(
        user_id=current_user.id,
        activity_type="logout",
        description="User logged out",
    ))
    db.commit()
    clear_auth_cookies(response)
    return {"message": "Logged out successfully"}


@router.post("/verify-email")
@limiter.limit("15/minute")
def verify_email(request: Request, data: VerifyEmailRequest, db: Session = Depends(get_db)):
    """Verify user email address with single-use expiring signed token."""
    user = consume_purpose_token(db, data.token, "email_verification")

    if not user.is_verified:
        user.is_verified = True
        user.updated_at = datetime.now(timezone.utc)
        db.add(UserActivity(
            user_id=user.id,
            activity_type="verify_email",
            description="Email address verified",
        ))
    db.commit()
    return {"message": "Email verified successfully", "is_verified": True}


@router.post("/resend-verification")
@limiter.limit("5/minute")
def resend_verification(
    request: Request,
    current_user: User = Depends(get_current_user),
):
    """Resend email verification token."""
    if current_user.is_verified:
        return {"message": "Email is already verified", "is_verified": True}
    verify_token = create_purpose_token(
        current_user.id,
        "email_verification",
        expires_minutes=1440,
        token_version=current_user.token_version or 0,
    )
    send_transactional_email(
        to_email=current_user.email,
        subject="Verify your ScribeGuard AI account",
        body=f"Verify your email with token: {verify_token}",
        token_meta=verify_token,
    )
    return {"message": "Verification email dispatched"}


@router.get("/me", response_model=UserResponse)
def get_me(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Get current authenticated user profile."""
    sync_user_usage_window(current_user, db)
    return UserResponse.model_validate(current_user)


@router.put("/me", response_model=UserResponse)
def update_me(
    data: UserUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Update current user profile."""
    if data.full_name is not None:
        current_user.full_name = data.full_name
    if data.language is not None:
        current_user.language = data.language
    if data.email_preferences is not None:
        current_user.email_preferences = data.email_preferences
    if data.privacy_settings is not None:
        current_user.privacy_settings = data.privacy_settings
    if data.ai_processing_consent is not None:
        current_user.ai_processing_consent = data.ai_processing_consent
    if data.retention_days is not None:
        current_user.retention_days = data.retention_days

    current_user.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(current_user)
    return UserResponse.model_validate(current_user)


@router.post("/change-password")
def change_password(
    request: Request,
    response: Response,
    data: PasswordChange,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Change user password and rotate session token version."""
    if not verify_password(data.current_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect")

    current_user.password_hash = hash_password(data.new_password)
    current_user.token_version = (current_user.token_version or 0) + 1
    current_user.updated_at = datetime.now(timezone.utc)
    db.add(UserActivity(
        user_id=current_user.id,
        activity_type="password_change",
        description="Account password updated",
    ))
    db.commit()
    db.refresh(current_user)
    session = _issue_session(response, current_user, remember_me=False, request=request)
    return {
        "message": "Password changed successfully",
        "access_token": session.access_token,
        "csrf_token": session.csrf_token,
    }


@router.post("/forgot-password")
@limiter.limit("5/minute")
def forgot_password(request: Request, data: ForgotPassword, db: Session = Depends(get_db)):
    """Initiate password reset via single-use expiring token without leaking whether email exists."""
    user = db.query(User).filter(User.email == data.email.lower().strip()).first()
    if user and user.is_active:
        reset_token = create_purpose_token(
            user.id,
            "password_reset",
            expires_minutes=30,
            token_version=user.token_version or 0,
        )
        send_transactional_email(
            to_email=user.email,
            subject="ScribeGuard AI Password Reset",
            body=f"Use this expiring token to reset your password: {reset_token}",
            token_meta=reset_token,
        )
    return {"message": "If the email exists, password reset instructions have been sent."}


@router.post("/reset-password")
@limiter.limit("10/minute")
def reset_password(request: Request, data: ResetPassword, db: Session = Depends(get_db)):
    """Reset password using single-use expiring reset token and invalidate older sessions."""
    user = consume_purpose_token(db, data.token, "password_reset")

    user.password_hash = hash_password(data.new_password)
    user.token_version = (user.token_version or 0) + 1
    user.updated_at = datetime.now(timezone.utc)
    db.add(UserActivity(
        user_id=user.id,
        activity_type="password_reset",
        description="Password reset completed via token",
    ))
    db.commit()
    return {"message": "Password reset successfully"}


@router.post("/oauth/google", response_model=TokenResponse)
@limiter.limit("15/minute")
async def google_oauth_login(
    request: Request,
    response: Response,
    data: GoogleOAuthRequest,
    db: Session = Depends(get_db),
):
    """Optional Google OAuth sign-in when GOOGLE_CLIENT_ID is configured."""
    if not settings.has_google_oauth:
        raise HTTPException(status_code=501, detail="Google OAuth is not configured on this server")

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            res = await client.get(
                "https://oauth2.googleapis.com/tokeninfo",
                params={"id_token": data.id_token},
            )
            if res.status_code != 200:
                raise HTTPException(status_code=401, detail="Invalid Google ID token")
            info = res.json()
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=502, detail="Failed to verify Google token")

    if info.get("aud") != settings.GOOGLE_CLIENT_ID:
        raise HTTPException(status_code=401, detail="Google token audience mismatch")
    if info.get("email_verified") not in (True, "true"):
        raise HTTPException(status_code=401, detail="Google account email is not verified")

    email = info["email"].lower().strip()
    user = db.query(User).filter(User.email == email).first()
    if not user:
        import secrets
        from datetime import timedelta
        user = User(
            full_name=info.get("name") or email.split("@")[0],
            email=email,
            password_hash=hash_password(secrets.token_urlsafe(32)),
            is_verified=True,
            usage_reset_date=datetime.now(timezone.utc) + timedelta(days=30),
        )
        db.add(user)
        db.commit()
        db.refresh(user)

    if not user.is_active:
        raise HTTPException(status_code=403, detail="Account deactivated")

    user.last_login_at = datetime.now(timezone.utc)
    db.add(UserActivity(user_id=user.id, activity_type="login_google", description="Logged in via Google OAuth"))
    db.commit()
    return _issue_session(response, user, remember_me=data.remember_me, request=request)


@router.delete("/account")
def delete_account(
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Delete user account, uploaded files, avatar, and all associated data."""
    from app.models.document import Document

    docs = db.query(Document).filter(Document.user_id == current_user.id).all()
    for d in docs:
        try:
            if d.file_path and os.path.exists(d.file_path):
                os.remove(d.file_path)
        except OSError:
            pass

    if current_user.profile_image and current_user.profile_image.startswith("/api/users/avatar/"):
        avatar_file = settings.avatar_path / os.path.basename(current_user.profile_image)
        try:
            if avatar_file.exists():
                avatar_file.unlink()
        except OSError:
            pass

    user_upload_dir = settings.upload_path / str(current_user.id)
    if user_upload_dir.exists():
        shutil.rmtree(user_upload_dir, ignore_errors=True)

    db.delete(current_user)
    db.commit()
    clear_auth_cookies(response)
    return {"message": "Account deleted successfully"}

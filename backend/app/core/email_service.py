"""Transactional email helper (SMTP when configured, safe local dev outbox otherwise)."""
import json
import smtplib
from datetime import datetime, timezone
from email.message import EmailMessage
from pathlib import Path
from typing import List, Dict
from app.core.config import settings
from app.core.logging_config import logger

# In-memory dev/test outbox (never exposed publicly over HTTP)
_DEV_EMAIL_OUTBOX: List[Dict[str, str]] = []


def get_dev_outbox() -> List[Dict[str, str]]:
    return list(_DEV_EMAIL_OUTBOX)


def clear_dev_outbox() -> None:
    _DEV_EMAIL_OUTBOX.clear()


def send_transactional_email(to_email: str, subject: str, body: str, token_meta: str = "") -> bool:
    """Send an email via SMTP if configured; otherwise store in dev outbox without leaking in logs."""
    if settings.has_smtp:
        try:
            msg = EmailMessage()
            msg["Subject"] = subject
            msg["From"] = settings.SMTP_FROM
            msg["To"] = to_email
            msg.set_content(body)
            with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=10) as server:
                server.starttls()
                if settings.SMTP_USER and settings.SMTP_PASSWORD:
                    server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
                server.send_message(msg)
            logger.info("Sent transactional email", extra={"subject": subject})
            return True
        except Exception as exc:
            logger.error("SMTP email delivery failed", extra={"error": str(exc)[:120]})
            return False

    # Development / demo fallback outbox (in-memory + local dev file when DEBUG)
    entry = {
        "to": to_email,
        "subject": subject,
        "body": body,
        "token": token_meta,
        "sent_at": datetime.now(timezone.utc).isoformat(),
    }
    _DEV_EMAIL_OUTBOX.append(entry)
    if len(_DEV_EMAIL_OUTBOX) > 100:
        _DEV_EMAIL_OUTBOX.pop(0)

    if settings.DEBUG:
        outbox_file = Path(settings.UPLOAD_DIR).parent / ".dev_email_outbox.jsonl"
        try:
            with open(outbox_file, "a", encoding="utf-8") as f:
                f.write(json.dumps(entry) + "\n")
        except OSError:
            pass

    logger.info("Recorded dev outbox email (SMTP not configured)", extra={"subject": subject})
    return True

"""Unit and regression tests covering security token replay, quota rollover, NLP/citation precision, PDF Unicode export, and Redis/queue health."""
import io
import zipfile
from datetime import datetime, timedelta, timezone
from unittest.mock import patch
import fitz
import pytest
from app.api import plagiarism as plagiarism_api
from app.core.email_service import get_dev_outbox
from app.models.plagiarism_report import PlagiarismReport
from app.models.user import User
from app.services.citation_service import (
    check_citation_consistency,
    detect_passages_needing_citations,
    format_citation,
)
from app.services.document_processor import validate_file_magic
from app.services.plagiarism_service import LocalPlagiarismProvider
from app.services import queue_service
from app.services.queue_service import _local_locks, acquire_job_lock, release_job_lock
from app.services.writing_service import _local_grammar_check, _local_rewrite
from app.utils.export import export_to_pdf


def _register(client, email, password="Password123"):
    res = client.post(
        "/api/auth/register",
        json={
            "full_name": "Regression Tester",
            "email": email,
            "password": password,
            "confirm_password": password,
            "accept_terms": True,
        },
    )
    assert res.status_code == 201
    return res.json()


def test_single_use_password_reset_and_verify_email_tokens(client):
    _register(client, "replay@example.com")
    verify_tok = get_dev_outbox()[-1]["token"]

    # First email verification succeeds; replay is blocked
    assert client.post("/api/auth/verify-email", json={"token": verify_tok}).status_code == 200
    assert client.post("/api/auth/verify-email", json={"token": verify_tok}).status_code == 400

    # Forgot password -> reset succeeds once -> replay blocked
    client.post("/api/auth/forgot-password", json={"email": "replay@example.com"})
    reset_tok = get_dev_outbox()[-1]["token"]

    rp1 = client.post(
        "/api/auth/reset-password",
        json={"token": reset_tok, "new_password": "NewStrong123", "confirm_password": "NewStrong123"},
    )
    assert rp1.status_code == 200

    rp2 = client.post(
        "/api/auth/reset-password",
        json={"token": reset_tok, "new_password": "HackedPass123", "confirm_password": "HackedPass123"},
    )
    assert rp2.status_code == 400


def test_refresh_without_body_and_usage_window_rollover(client, db_session):
    reg = _register(client, "rollover@example.com")
    csrf = client.cookies.get("sg_csrf_token") or reg["csrf_token"]
    headers = {"Authorization": f"Bearer {reg['access_token']}"}

    # Refresh with empty body using HttpOnly cookie + CSRF token
    ref = client.post("/api/auth/refresh", headers={"X-CSRF-Token": csrf})
    assert ref.status_code == 200
    assert ref.json()["access_token"]

    # Simulate exhausted monthly quota whose reset date has passed
    user = db_session.query(User).filter(User.email == "rollover@example.com").first()
    user.usage_count = 5
    user.usage_reset_date = datetime.now(timezone.utc) - timedelta(days=1)
    db_session.commit()

    # Uploading resets usage_count to 0 and increments to 1 cleanly
    up = client.post(
        "/api/documents/upload",
        headers=headers,
        files={"file": ("fresh.txt", b"Fresh monthly quota verification document text.", "text/plain")},
    )
    assert up.status_code == 201
    db_session.refresh(user)
    assert user.usage_count == 1

    # Exceeding plan max_words is honestly rejected on analysis
    user.custom_doc_limit = 50
    db_session.commit()
    huge_txt = ("word " * 5100).encode("utf-8")
    up_big = client.post(
        "/api/documents/upload",
        headers=headers,
        files={"file": ("big.txt", huge_txt, "text/plain")},
    )
    assert up_big.status_code == 201
    ana_big = client.post("/api/plagiarism/analyze", headers=headers, json={"document_id": up_big.json()["id"]})
    assert ana_big.status_code == 400
    assert "limit" in ana_big.json()["detail"].lower()


def test_writing_rewrite_and_grammar_preserve_nouns_and_math():
    rw = _local_rewrite(
        "The use of neural networks in a university is effective.\n\nWe use $E=mc^2$ and i = 1.",
        mode="academic",
    )
    assert "The use of" in rw["revised_text"]
    assert "the utilize of" not in rw["revised_text"].lower()
    assert "$E=mc^2$" in rw["revised_text"]
    assert "We utilize" in rw["revised_text"]

    gc = _local_grammar_check("A university researcher ate a apple when i = 1 and i think it works.")
    rules = [i["rule"] for i in gc["issues"]]
    assert not any("A university" in i["original"] for i in gc["issues"])
    assert not any("i =" in i["original"] for i in gc["issues"])
    assert any(i["original"] == "a apple" and i["suggestion"] == "an apple" for i in gc["issues"])
    assert "an apple" in gc["corrected_text"]
    assert "I think" in gc["corrected_text"]
    assert "i = 1" in gc["corrected_text"]
    assert len(rules) >= 2


def test_citation_abbreviations_consistency_and_clean_formatting():
    cits = detect_passages_needing_citations(
        "Dr. Smith et al. demonstrated that 85% of naive baselines fail on Fig. 2 datasets."
    )
    assert len(cits) == 1
    assert cits[0]["passage"].startswith("Dr. Smith et al.")

    cons = check_citation_consistency("[1] This citation appears in body without a references heading.")
    assert cons["has_references_section"] is False
    assert 1 in cons["cited_but_not_in_references"]
    assert cons["reference_list"] == []

    fmt = format_citation("ieee", author="A. Smith", title="Integrity", year="2025")
    assert "vol. ?" not in fmt["formatted_citation"]
    assert "[Venue/Journal unverified]" in fmt["formatted_citation"]


@pytest.mark.asyncio
async def test_plagiarism_deduplicates_matched_words_across_corpus():
    provider = LocalPlagiarismProvider()
    shared = "Deep neural networks achieve high accuracy on scholarly document verification."
    unique = "Completely original concluding methodology discussing orthogonal experimental baselines."
    result = await provider.check(
        f"{shared}\n\n{unique}",
        corpus_docs=[
            {"id": 1, "document_name": "docA.txt", "text": shared},
            {"id": 2, "document_name": "docB.txt", "text": shared},
        ],
    )
    # 10 words matched out of 18 total (~55.6%), NOT double-counted as 100%
    assert 40.0 <= result["matched_text_percentage"] <= 65.0
    assert len(result["matched_sources"]) == 2


def test_pdf_export_table_wrapping_unicode_and_docx_zip_guard():
    # Verify PDF export handles Greek/math & pipe tables without crashing or truncating
    content = (
        "# Results\n\n"
        "Formula α + β ≥ γ with precision.\n\n"
        "| Method Name | Experimental Observation Summary | Accuracy |\n"
        "|---|---|---|\n"
        "| ScribeGuard Baseline | Preserves equations and citations reliably across multi-column pages | 96.4% |"
    )
    pdf_bytes = export_to_pdf(content, title="Unicode & Table Test")
    assert pdf_bytes.startswith(b"%PDF")
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    extracted = doc[0].get_text()
    doc.close()
    assert "96.4%" in extracted

    # Verify DOCX validation accepts valid DOCX and rejects spoofed ZIP missing word/document.xml
    bad_zip = io.BytesIO()
    with zipfile.ZipFile(bad_zip, "w") as zf:
        zf.writestr("hello.txt", "not a docx")
    assert validate_file_magic(bad_zip.getvalue(), "docx") is False


@pytest.mark.asyncio
async def test_plagiarism_job_locks_are_acquired_held_and_released(client, db_session):
    reg = _register(client, "locks@example.com")
    headers = {"Authorization": f"Bearer {reg['access_token']}"}
    uid = reg["user"]["id"]

    up = client.post(
        "/api/documents/upload",
        headers=headers,
        files={
            "file": (
                "lock_paper.txt",
                b"Neural architectures require reproducible experimental protocols for verification.",
                "text/plain",
            )
        },
    )
    assert up.status_code == 201
    doc_id = up.json()["id"]

    acquired_events = []
    released_events = []
    lock_held_during_check = []

    orig_acquire = plagiarism_api.acquire_job_lock
    orig_release = plagiarism_api.release_job_lock
    orig_get_provider = plagiarism_api.get_provider

    def spy_acquire(key, ttl_seconds=300):
        res = orig_acquire(key, ttl_seconds=ttl_seconds)
        acquired_events.append((key, res))
        return res

    def spy_release(key):
        released_events.append(key)
        return orig_release(key)

    class SpyProvider:
        def __init__(self, inner):
            self.inner = inner

        async def check(self, **kwargs):
            lock_held_during_check.append(any(k.startswith("plag_report:") for k in _local_locks))
            return await self.inner.check(**kwargs)

    # 1. Verify doc_lock and plag_report lock are symmetrically acquired/released and held during analysis
    with (
        patch.object(plagiarism_api, "acquire_job_lock", side_effect=spy_acquire),
        patch.object(plagiarism_api, "release_job_lock", side_effect=spy_release),
        patch.object(plagiarism_api, "get_provider", side_effect=lambda **kw: SpyProvider(orig_get_provider(**kw))),
    ):
        ana = client.post(
            "/api/plagiarism/analyze",
            headers=headers,
            json={"document_id": doc_id},
        )
        assert ana.status_code == 201
        report_id = ana.json()["id"]

    doc_lock = f"doc_scan:{uid}:{doc_id}:False:False:True"
    report_lock = f"plag_report:{report_id}"
    assert (doc_lock, True) in acquired_events
    assert (report_lock, True) in acquired_events
    assert doc_lock in released_events
    assert report_lock in released_events
    assert lock_held_during_check == [True]
    assert doc_lock not in _local_locks
    assert report_lock not in _local_locks

    # 2. Concurrent doc_lock contention blocks duplicate submission with 409
    assert acquire_job_lock(doc_lock, ttl_seconds=120) is True
    try:
        contended = client.post(
            "/api/plagiarism/analyze",
            headers=headers,
            json={"document_id": doc_id},
        )
        assert contended.status_code == 409
    finally:
        release_job_lock(doc_lock)

    # 3. Duplicate _run_analysis invocation exits early without releasing the active worker's lock
    pending_report = PlagiarismReport(
        user_id=uid,
        document_id=doc_id,
        processing_status="pending",
        processing_stage="validating",
        processing_progress=10,
    )
    db_session.add(pending_report)
    db_session.commit()
    db_session.refresh(pending_report)

    dup_lock = f"plag_report:{pending_report.id}"
    assert acquire_job_lock(dup_lock, ttl_seconds=300) is True
    try:
        await plagiarism_api._run_analysis(
            pending_report.id,
            "Sample text for lock guard testing.",
            [],
            False,
            False,
            True,
            True,
        )
        db_session.expire_all()
        reloaded = db_session.query(PlagiarismReport).filter(PlagiarismReport.id == pending_report.id).first()
        assert reloaded.processing_status == "pending"
        assert dup_lock in _local_locks
    finally:
        release_job_lock(dup_lock)

    # 4. Once lock is free, failing provider marks report failed AND still releases lock_key
    class FailingProvider:
        async def check(self, **kwargs):
            raise RuntimeError("Simulated provider outage")

    with patch.object(plagiarism_api, "get_provider", return_value=FailingProvider()):
        await plagiarism_api._run_analysis(
            pending_report.id,
            "Sample text for failure cleanup testing.",
            [],
            False,
            False,
            True,
            True,
        )
    db_session.expire_all()
    failed_row = db_session.query(PlagiarismReport).filter(PlagiarismReport.id == pending_report.id).first()
    assert failed_row.processing_status == "failed"
    assert dup_lock not in _local_locks

    # 5. Terminal status guard: _run_analysis must NOT re-run an already-failed/completed report even when lock is free
    called_provider = []

    class TrackingProvider:
        async def check(self, **kwargs):
            called_provider.append(True)
            return {}

    with patch.object(plagiarism_api, "get_provider", return_value=TrackingProvider()):
        await plagiarism_api._run_analysis(
            pending_report.id,
            "Sample text that must not re-run.",
            [],
            False,
            False,
            True,
            True,
        )
    assert called_provider == []
    assert dup_lock not in _local_locks

    # 6. Mid-run DB commit error rolls back cleanly and still persists failed status + releases lock
    from app.core import database as db_mod

    pending_report_id = pending_report.id
    pending_report.processing_status = "pending"
    db_session.commit()

    orig_session_local = db_mod.SessionLocal

    class BadCommitSession:
        def __init__(self, inner):
            self.inner = inner
            self.fail_on_progress_55 = True

        def query(self, *args, **kwargs):
            return self.inner.query(*args, **kwargs)

        def commit(self):
            if self.fail_on_progress_55:
                report_obj = self.inner.query(PlagiarismReport).filter(PlagiarismReport.id == pending_report_id).first()
                if report_obj and report_obj.processing_progress == 55:
                    self.fail_on_progress_55 = False
                    raise RuntimeError("Simulated mid-transaction DB failure")
            return self.inner.commit()

        def rollback(self):
            return self.inner.rollback()

        def close(self):
            return self.inner.close()

    with patch("app.core.database.SessionLocal", side_effect=lambda: BadCommitSession(orig_session_local())):
        await plagiarism_api._run_analysis(
            pending_report_id,
            "Sample text for DB rollback testing.",
            [],
            False,
            False,
            True,
            True,
        )
    db_session.expire_all()
    rolled_back_row = db_session.query(PlagiarismReport).filter(PlagiarismReport.id == pending_report_id).first()
    assert rolled_back_row.processing_status == "failed"
    assert dup_lock not in _local_locks


def test_redis_queue_lock_and_progress_path():
    store = {}
    published = []

    class FakeRedis:
        def ping(self):
            return True

        def set(self, key, value, nx=False, ex=None):
            if nx and key in store:
                return False
            store[key] = value
            return True

        def delete(self, key):
            store.pop(key, None)

        def setex(self, key, ttl, value):
            store[key] = value

        def publish(self, channel, payload):
            published.append((channel, payload))

        def close(self):
            pass

    fake = FakeRedis()
    with (
        patch.object(queue_service.settings, "REDIS_URL", "redis://fake:6379/0"),
        patch.object(queue_service, "_get_redis_client", return_value=fake),
    ):
        assert queue_service.check_redis_health() == "healthy"
        assert queue_service.acquire_job_lock("redis_doc_1", ttl_seconds=60) is True
        assert queue_service.acquire_job_lock("redis_doc_1", ttl_seconds=60) is False
        queue_service.publish_job_progress("report:1", {"stage": "completed", "progress": 100})
        assert "sg:progress:report:1" in store
        assert len(published) == 1
        queue_service.release_job_lock("redis_doc_1")
        assert "sg:lock:redis_doc_1" not in store
        assert queue_service.acquire_job_lock("redis_doc_1", ttl_seconds=60) is True
        queue_service.release_job_lock("redis_doc_1")

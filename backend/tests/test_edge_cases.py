"""Edge-case, quota, refresh-token, empty-input, and mocked external provider error tests."""
import io
import pytest
from unittest.mock import AsyncMock, MagicMock, patch
from app.models.user import User
from app.services.plagiarism_service import ExternalPlagiarismProvider


def _register(client, email):
    res = client.post(
        "/api/auth/register",
        json={
            "full_name": "Edge Tester",
            "email": email,
            "password": "Password123",
            "confirm_password": "Password123",
            "accept_terms": True,
        },
    )
    assert res.status_code == 201
    return res.json()


def test_empty_inputs_and_quota_enforcement(client, db_session):
    auth = _register(client, "quota@example.com")
    headers = {"Authorization": f"Bearer {auth['access_token']}"}
    uid = auth["user"]["id"]

    # Empty writing inputs return 400 cleanly
    assert client.post("/api/writing/humanize", headers=headers, json={"text": "   ", "style": "natural"}).status_code == 400
    assert client.post("/api/writing/grammar-check", headers=headers, json={"text": ""}).status_code == 400
    assert client.post("/api/writing/quality-analysis", headers=headers, json={"text": "   "}).status_code == 400
    assert client.post("/api/writing/improve-passage", headers=headers, json={"passage": "  ", "mode": "academic"}).status_code == 400

    # Empty file upload rejected
    empty_up = client.post(
        "/api/documents/upload",
        headers=headers,
        files={"file": ("empty.txt", b"", "text/plain")},
    )
    assert empty_up.status_code == 400

    # Quota limit enforcement (set custom limit = 1)
    user_row = db_session.query(User).filter(User.id == uid).first()
    user_row.custom_doc_limit = 1
    db_session.commit()

    up1 = client.post(
        "/api/documents/upload",
        headers=headers,
        files={"file": ("one.txt", b"Valid academic paragraph one with sufficient words.", "text/plain")},
    )
    assert up1.status_code == 201

    up2 = client.post(
        "/api/documents/upload",
        headers=headers,
        files={"file": ("two.txt", b"Second document exceeding quota.", "text/plain")},
    )
    assert up2.status_code == 429


def test_refresh_token_and_cross_user_report_isolation(client):
    u1 = _register(client, "u1@example.com")
    u2 = _register(client, "u2@example.com")
    h1 = {"Authorization": f"Bearer {u1['access_token']}"}
    h2 = {"Authorization": f"Bearer {u2['access_token']}"}

    # Refresh token works
    ref = client.post("/api/auth/refresh", json={"refresh_token": u1["refresh_token"]})
    assert ref.status_code == 200
    assert ref.json()["access_token"]

    # Upload & analyze under u1
    up = client.post(
        "/api/documents/upload",
        headers=h1,
        files={"file": ("private.txt", b"Confidential thesis experiment shows 88% gain in throughput.", "text/plain")},
    )
    doc_id = up.json()["id"]
    rep = client.post("/api/plagiarism/analyze", headers=h1, json={"document_id": doc_id})
    rep_id = rep.json()["id"]

    # u2 MUST NOT read, download, delete report or analyze u1's doc or view citations/versions
    assert client.get(f"/api/plagiarism/reports/{rep_id}", headers=h2).status_code == 404
    assert client.get(f"/api/plagiarism/reports/{rep_id}/download?format=pdf", headers=h2).status_code == 404
    assert client.delete(f"/api/plagiarism/reports/{rep_id}", headers=h2).status_code == 404
    assert client.post("/api/plagiarism/analyze", headers=h2, json={"document_id": doc_id}).status_code == 404
    assert client.get(f"/api/citations/document/{doc_id}", headers=h2).status_code == 404
    assert client.get(f"/api/writing/versions/{doc_id}", headers=h2).status_code == 404

    # Logout invalidates refresh token too
    assert client.post("/api/auth/logout", headers={"Authorization": f"Bearer {ref.json()['access_token']}"}).status_code == 200
    assert client.post("/api/auth/refresh", json={"refresh_token": ref.json()["refresh_token"]}).status_code == 401


@pytest.mark.asyncio
async def test_external_plagiarism_provider_handles_rate_limit_and_success():
    provider = ExternalPlagiarismProvider(api_key="test-key", api_url="https://api.example.com/check")

    ok_resp = MagicMock()
    ok_resp.status_code = 200
    ok_resp.raise_for_status = MagicMock()
    ok_resp.json.return_value = {
        "similarity_score": 18.4,
        "sources": [{"name": "IEEE Xplore Paper", "url": "https://ieeexplore.ieee.org/123", "similarity_contribution": 18.4}],
        "passages": [{"text": "Sample matched sentence.", "similarity": 89.0, "source": "IEEE Xplore Paper"}],
    }

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.post = AsyncMock(return_value=ok_resp)

    with patch("httpx.AsyncClient", return_value=mock_client):
        result = await provider.check("Sample matched sentence.")
        assert result["is_demo"] is False
        assert result["analysis_mode"] == "api"
        assert result["similarity_score"] == 18.4

    # Test 429 rate limit failure raises honest RuntimeError
    rl_resp = MagicMock()
    rl_resp.status_code = 429
    mock_client.post = AsyncMock(return_value=rl_resp)
    with patch("httpx.AsyncClient", return_value=mock_client), patch("asyncio.sleep", new=AsyncMock()):
        with pytest.raises(RuntimeError, match="rate limit"):
            await provider.check("Sample text")

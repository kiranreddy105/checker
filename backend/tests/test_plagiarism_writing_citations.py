"""Tests for Plagiarism Analysis, AI Writing Assistant, Versioning, and Citation Assistant."""


def _setup_user_with_docs(client):
    reg = client.post(
        "/api/auth/register",
        json={
            "full_name": "Researcher",
            "email": "res@example.com",
            "password": "Password123",
            "confirm_password": "Password123",
            "accept_terms": True,
        },
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    txt1 = (
        "Deep learning models have significantly improved automated plagiarism detection across academic repositories.\n\n"
        "Research shows that 78% of automated text reviewers struggle when equations like $E=mc^2$ are rewritten improperly.\n\n"
        "In this paper, we present a robust methodology for preserving citations [1] and quantitative benchmarks.\n\n"
        "References\n"
        "[1] A. Author, \"Academic Integrity Systems,\" IEEE Access, 2024.\n"
        "[2] B. Researcher, \"Unused Reference,\" 2023."
    ).encode("utf-8")

    txt2 = (
        "Deep learning models have significantly improved automated plagiarism detection across academic repositories.\n\n"
        "In order to verify system robustness, it is important to note that our model achieved 95% precision."
    ).encode("utf-8")

    d1 = client.post("/api/documents/upload", headers=headers, files={"file": ("paper1.txt", txt1, "text/plain")}).json()
    d2 = client.post("/api/documents/upload", headers=headers, files={"file": ("paper2.txt", txt2, "text/plain")}).json()
    return headers, d1["id"], d2["id"]


def test_plagiarism_analysis_cross_doc_and_report_download(client):
    headers, d1_id, d2_id = _setup_user_with_docs(client)

    # Analyze d2 (should detect exact/partial overlap with user's private d1!)
    ana = client.post(
        "/api/plagiarism/analyze",
        headers=headers,
        json={
            "document_id": d2_id,
            "exclude_quotes": False,
            "exclude_references": True,
            "exclude_common_phrases": True,
        },
    )
    assert ana.status_code == 201, ana.text
    rep_id = ana.json()["id"]

    rep = client.get(f"/api/plagiarism/reports/{rep_id}", headers=headers)
    assert rep.status_code == 200
    body = rep.json()
    assert body["processing_status"] == "completed"
    assert body["is_demo"] is True
    assert body["analysis_mode"] == "local"
    assert body["similarity_score"] > 0
    assert len(body["matched_sources"]) >= 1
    assert "paper1.txt" in body["matched_sources"][0]["name"]
    assert body["writing_quality_data"] is not None

    # Download report in PDF, JSON, TXT
    pdf_dl = client.get(f"/api/plagiarism/reports/{rep_id}/download?format=pdf", headers=headers)
    assert pdf_dl.status_code == 200
    assert pdf_dl.content.startswith(b"%PDF")

    json_dl = client.get(f"/api/plagiarism/reports/{rep_id}/download?format=json", headers=headers)
    assert json_dl.status_code == 200

    # Delete report
    assert client.delete(f"/api/plagiarism/reports/{rep_id}", headers=headers).status_code == 200
    assert client.get(f"/api/plagiarism/reports/{rep_id}", headers=headers).status_code == 404


def test_writing_rewrite_humanize_versions_restore_and_diff(client):
    headers, d1_id, _ = _setup_user_with_docs(client)

    # Rewrite preserving equation & citation
    rw = client.post(
        "/api/writing/rewrite",
        headers=headers,
        json={"document_id": d1_id, "mode": "ieee"},
    )
    assert rw.status_code == 200
    assert "$E=mc^2$" in rw.json()["revised_text"]
    assert "[1]" in rw.json()["revised_text"]
    assert rw.json()["version_number"] == 1

    # Save manual edit as v2
    v2 = client.post(
        f"/api/writing/versions/{d1_id}",
        headers=headers,
        json={"revised_text": "Manually edited paragraph two with $E=mc^2$.", "rewriting_mode": "manual"},
    )
    assert v2.status_code == 201
    v2_id = v2.json()["id"]

    versions = client.get(f"/api/writing/versions/{d1_id}", headers=headers).json()
    assert len(versions) == 2

    # Restore v1 as v3
    v1_id = versions[-1]["id"]
    restored = client.post(f"/api/writing/versions/{d1_id}/{v1_id}/restore", headers=headers)
    assert restored.status_code == 200
    assert restored.json()["version_number"] == 3

    # Compare v1 vs v2 diff
    diff = client.get(f"/api/export/diff/{d1_id}?from_version_id={v1_id}&to_version_id={v2_id}", headers=headers)
    assert diff.status_code == 200
    assert len(diff.json()["word_diff"]) > 0

    # Passage improvement & humanize & 8-dimension writing quality
    imp = client.post(
        "/api/writing/improve-passage",
        headers=headers,
        json={
            "document_id": d1_id,
            "passage": "In order to show that $E=mc^2$ works, it is important to note that 85% of tests passed.",
            "mode": "academic",
        },
    )
    assert imp.status_code == 200
    assert "$E=mc^2$" in imp.json()["suggested_rewrite"]

    hum = client.post(
        "/api/writing/humanize",
        headers=headers,
        json={"text": "It is important to note that in order to achieve results we utilize deep learning.", "style": "concise"},
    )
    assert hum.status_code == 200
    assert "Notably" in hum.json()["revised_text"]

    qual = client.post(
        "/api/writing/quality-analysis",
        headers=headers,
        json={"text": "However, this research demonstrates clarity. Moreover, precision remains high across tests."},
    )
    assert qual.status_code == 200
    assert "academic_tone_score" in qual.json()
    assert "metric_explanations" in qual.json()


def test_citations_analyze_consistency_and_format(client):
    headers, d1_id, _ = _setup_user_with_docs(client)

    ana = client.post("/api/citations/analyze", headers=headers, json={"document_id": d1_id, "citation_style": "ieee"})
    assert ana.status_code == 200
    items = ana.json()
    assert len(items) >= 1
    first_id = items[0]["id"]

    upd = client.put(f"/api/citations/suggestions/{first_id}", headers=headers, json={"status": "accepted"})
    assert upd.status_code == 200

    cons = client.get(f"/api/citations/consistency/{d1_id}", headers=headers)
    assert cons.status_code == 200
    assert 2 in cons.json()["in_references_but_not_cited"]
    assert cons.json()["has_issues"] is True

    fmt = client.post(
        "/api/citations/format",
        headers=headers,
        json={"style": "ieee", "author": "A. Smith", "title": "Paper", "year": "2025"},
    )
    assert fmt.status_code == 200
    assert "A. Smith" in fmt.json()["formatted_citation"]
    assert "[Venue/Journal unverified]" in fmt.json()["formatted_citation"]
    assert fmt.json()["is_verified"] is False

"""Tests for Document Upload, Validation, PDF/DOCX/TXT Extraction, Ownership Isolation, and Exports."""
import io
import fitz
from docx import Document as DocxDocument


def _auth_header(client, email, name="Doc User"):
    res = client.post(
        "/api/auth/register",
        json={
            "full_name": name,
            "email": email,
            "password": "Password123",
            "confirm_password": "Password123",
            "accept_terms": True,
        },
    )
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _make_pdf_bytes(text: str) -> bytes:
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((72, 72), text)
    data = doc.tobytes()
    doc.close()
    return data


def _make_docx_bytes(heading: str, body: str) -> bytes:
    d = DocxDocument()
    d.add_heading(heading, level=1)
    d.add_paragraph(body)
    tbl = d.add_table(rows=2, cols=2)
    tbl.cell(0, 0).text = "Metric"
    tbl.cell(0, 1).text = "Score"
    tbl.cell(1, 0).text = "Accuracy"
    tbl.cell(1, 1).text = "94.2%"
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def test_upload_validation_rejects_bad_magic_and_extensions(client):
    headers = _auth_header(client, "val@example.com")

    # Bad extension
    r1 = client.post(
        "/api/documents/upload",
        headers=headers,
        files={"file": ("script.exe", b"MZ\x90\x00", "application/octet-stream")},
    )
    assert r1.status_code == 400

    # Spoofed PDF
    r2 = client.post(
        "/api/documents/upload",
        headers=headers,
        files={"file": ("fake.pdf", b"not a real pdf", "application/pdf")},
    )
    assert r2.status_code == 400

    # Binary disguised as TXT
    r3 = client.post(
        "/api/documents/upload",
        headers=headers,
        files={"file": ("bin.txt", b"hello\x00world", "text/plain")},
    )
    assert r3.status_code == 400


def test_pdf_docx_txt_upload_ownership_rename_export_and_delete(client):
    alice_headers = _auth_header(client, "alice_doc@example.com", "Alice")
    bob_headers = _auth_header(client, "bob_doc@example.com", "Bob")

    # Upload PDF
    pdf_bytes = _make_pdf_bytes(
        "INTRODUCTION\n\nNeural architectures demonstrate 92% accuracy in scholarly text classification [1]."
    )
    up_pdf = client.post(
        "/api/documents/upload",
        headers=alice_headers,
        files={"file": ("paper.pdf", pdf_bytes, "application/pdf")},
    )
    assert up_pdf.status_code == 201, up_pdf.text
    pdf_id = up_pdf.json()["id"]

    # Check extracted content
    detail = client.get(f"/api/documents/{pdf_id}", headers=alice_headers)
    assert detail.status_code == 200
    assert detail.json()["processing_status"] == "completed"
    assert "92% accuracy" in detail.json()["extracted_text"]

    # Upload DOCX with table
    docx_bytes = _make_docx_bytes(
        "Methodology",
        "In this paper, we evaluate model throughput across academic datasets.",
    )
    up_docx = client.post(
        "/api/documents/upload",
        headers=alice_headers,
        files={"file": ("study.docx", docx_bytes, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
    )
    assert up_docx.status_code == 201
    docx_id = up_docx.json()["id"]
    docx_detail = client.get(f"/api/documents/{docx_id}", headers=alice_headers).json()
    assert "# Methodology" in docx_detail["extracted_text"]
    assert "| Accuracy | 94.2% |" in docx_detail["extracted_text"]

    # Bob MUST NOT access, rename, export, or delete Alice's document
    assert client.get(f"/api/documents/{pdf_id}", headers=bob_headers).status_code == 404
    assert client.put(f"/api/documents/{pdf_id}", headers=bob_headers, json={"document_name": "stolen.pdf"}).status_code == 404
    assert client.get(f"/api/export/document/{pdf_id}?format=pdf", headers=bob_headers).status_code == 404
    assert client.delete(f"/api/documents/{pdf_id}", headers=bob_headers).status_code == 404

    # Alice renames & exports in PDF, DOCX, TXT with summary
    ren = client.put(f"/api/documents/{docx_id}", headers=alice_headers, json={"document_name": "renamed_study.docx"})
    assert ren.status_code == 200
    assert ren.json()["document_name"] == "renamed_study.docx"

    for fmt, prefix in [("pdf", b"%PDF"), ("docx", b"PK\x03\x04"), ("txt", b"")]:
        exp = client.get(f"/api/export/document/{docx_id}?format={fmt}&include_summary=true", headers=alice_headers)
        assert exp.status_code == 200
        if prefix:
            assert exp.content.startswith(prefix)
        else:
            assert b"ANALYSIS SUMMARY" in exp.content

    # Delete removes document
    assert client.delete(f"/api/documents/{pdf_id}", headers=alice_headers).status_code == 200
    assert client.get(f"/api/documents/{pdf_id}", headers=alice_headers).status_code == 404

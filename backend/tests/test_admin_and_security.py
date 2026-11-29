"""Tests for Admin RBAC, User Management, Dashboard Stats, and Health Checks."""
from app.models.user import User


def test_admin_rbac_and_controls(client, db_session):
    # Register regular user and admin user
    u_res = client.post(
        "/api/auth/register",
        json={
            "full_name": "Normal User",
            "email": "user@example.com",
            "password": "Password123",
            "confirm_password": "Password123",
            "accept_terms": True,
        },
    )
    a_res = client.post(
        "/api/auth/register",
        json={
            "full_name": "Admin User",
            "email": "admin@example.com",
            "password": "Password123",
            "confirm_password": "Password123",
            "accept_terms": True,
        },
    )
    user_headers = {"Authorization": f"Bearer {u_res.json()['access_token']}"}
    admin_headers = {"Authorization": f"Bearer {a_res.json()['access_token']}"}

    # Promote admin@example.com directly in DB
    admin_row = db_session.query(User).filter(User.email == "admin@example.com").first()
    admin_row.role = "admin"
    db_session.commit()

    # Non-admin denied
    assert client.get("/api/admin/stats", headers=user_headers).status_code == 403
    assert client.get("/api/admin/users", headers=user_headers).status_code == 403

    # Admin stats & provider status (no secrets exposed)
    stats = client.get("/api/admin/stats", headers=admin_headers)
    assert stats.status_code == 200
    assert stats.json()["total_users"] == 2
    assert "provider_status" in stats.json()
    assert "system_health" in stats.json()

    # Change plan, set custom limit, suspend & activate
    uid = u_res.json()["user"]["id"]
    assert client.put(f"/api/admin/users/{uid}/plan?plan=pro", headers=admin_headers).status_code == 200
    assert client.put(f"/api/admin/users/{uid}/limits?custom_doc_limit=120", headers=admin_headers).status_code == 200
    assert client.put(f"/api/admin/users/{uid}/suspend", headers=admin_headers).status_code == 200

    # Suspended user rejected on login & /me
    assert client.get("/api/auth/me", headers=user_headers).status_code in (401, 403)
    assert client.post("/api/auth/login", json={"email": "user@example.com", "password": "Password123"}).status_code == 403

    # Reactivate
    assert client.put(f"/api/admin/users/{uid}/activate", headers=admin_headers).status_code == 200
    relogin = client.post("/api/auth/login", json={"email": "user@example.com", "password": "Password123"})
    assert relogin.status_code == 200
    fresh_user_headers = {"Authorization": f"Bearer {relogin.json()['access_token']}"}

    # Audit logs recorded
    logs = client.get("/api/admin/audit-logs", headers=admin_headers)
    assert logs.status_code == 200
    assert len(logs.json()) >= 4

    # Health & public config
    assert client.get("/api/health").json()["status"] == "healthy"
    assert "similarity_bands" in client.get("/api/config/public").json()
    assert client.get("/api/users/dashboard", headers=fresh_user_headers).status_code == 200

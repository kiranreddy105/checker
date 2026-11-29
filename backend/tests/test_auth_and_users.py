"""Tests for Authentication, Cookies, CSRF, Email Verification, Password Reset, and User Profile APIs."""
from app.core.email_service import get_dev_outbox
from app.core.security import create_purpose_token


def _register_user(client, email="alice@example.com", name="Alice Scholar", password="Password123"):
    return client.post(
        "/api/auth/register",
        json={
            "full_name": name,
            "email": email,
            "password": password,
            "confirm_password": password,
            "accept_terms": True,
        },
    )


def test_register_login_me_and_logout_invalidation(client):
    res = _register_user(client)
    assert res.status_code == 201, res.text
    data = res.json()
    assert data["user"]["email"] == "alice@example.com"
    assert data["user"]["is_verified"] is False
    token = data["access_token"]
    assert token

    # Duplicate email rejection
    dup = _register_user(client)
    assert dup.status_code == 400

    # Authenticated /me
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["full_name"] == "Alice Scholar"

    # Logout invalidates active token via token_version increment
    out = client.post("/api/auth/logout", headers={"Authorization": f"Bearer {token}"})
    assert out.status_code == 200

    me_after = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_after.status_code == 401

    # Re-login works
    login_res = client.post(
        "/api/auth/login",
        json={"email": "alice@example.com", "password": "Password123", "remember_me": True},
    )
    assert login_res.status_code == 200
    assert login_res.json()["user"]["email"] == "alice@example.com"


def test_cookie_auth_requires_csrf_on_mutations(client):
    res = _register_user(client, email="cookie@example.com")
    assert res.status_code == 201
    csrf = res.cookies.get("sg_csrf_token")
    assert csrf

    # Clear bearer header; TestClient preserves cookies
    # Mutating without X-CSRF-Token should be rejected with 403
    bad = client.put("/api/users/profile", json={"full_name": "Updated Name"})
    assert bad.status_code == 403

    # Mutating WITH X-CSRF-Token succeeds
    good = client.put(
        "/api/users/profile",
        json={"full_name": "Updated Name", "language": "hi", "ai_processing_consent": False},
        headers={"X-CSRF-Token": csrf},
    )
    assert good.status_code == 200
    assert good.json()["full_name"] == "Updated Name"
    assert good.json()["language"] == "hi"
    assert good.json()["ai_processing_consent"] is False


def test_email_verification_and_password_reset_flow(client):
    reg = _register_user(client, email="verify@example.com")
    assert reg.status_code == 201
    outbox = get_dev_outbox()
    assert len(outbox) == 1
    verify_token = outbox[0]["token"]

    v_res = client.post("/api/auth/verify-email", json={"token": verify_token})
    assert v_res.status_code == 200
    assert v_res.json()["is_verified"] is True

    # Forgot password (non-existent email still returns 200)
    fp_missing = client.post("/api/auth/forgot-password", json={"email": "nobody@example.com"})
    assert fp_missing.status_code == 200

    fp = client.post("/api/auth/forgot-password", json={"email": "verify@example.com"})
    assert fp.status_code == 200
    reset_token = get_dev_outbox()[-1]["token"]

    # Wrong token purpose rejected
    bad_purpose = client.post(
        "/api/auth/reset-password",
        json={"token": verify_token, "new_password": "NewPassword99", "confirm_password": "NewPassword99"},
    )
    assert bad_purpose.status_code == 400

    # Valid reset
    rp = client.post(
        "/api/auth/reset-password",
        json={"token": reset_token, "new_password": "NewPassword99", "confirm_password": "NewPassword99"},
    )
    assert rp.status_code == 200

    # Old password fails, new password succeeds
    old_login = client.post("/api/auth/login", json={"email": "verify@example.com", "password": "Password123"})
    assert old_login.status_code == 401
    new_login = client.post("/api/auth/login", json={"email": "verify@example.com", "password": "NewPassword99"})
    assert new_login.status_code == 200


def test_profile_avatar_export_data_and_account_deletion(client):
    res = _register_user(client, email="bob@example.com")
    headers = {"Authorization": f"Bearer {res.json()['access_token']}"}

    # Upload invalid avatar rejected
    bad_avatar = client.post(
        "/api/users/profile/avatar",
        headers=headers,
        files={"file": ("avatar.png", b"NOT_AN_IMAGE", "image/png")},
    )
    assert bad_avatar.status_code == 400

    # Valid PNG magic bytes
    png_bytes = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
    ok_avatar = client.post(
        "/api/users/profile/avatar",
        headers=headers,
        files={"file": ("avatar.png", png_bytes, "image/png")},
    )
    assert ok_avatar.status_code == 200
    avatar_url = ok_avatar.json()["profile_image"]
    assert avatar_url.startswith("/api/users/avatar/")
    assert client.get(avatar_url).status_code == 200

    # Personal data export
    exp = client.get("/api/users/export-data", headers=headers)
    assert exp.status_code == 200
    assert exp.json()["user"]["email"] == "bob@example.com"

    # Change password
    cp = client.put(
        "/api/users/change-password",
        headers=headers,
        json={
            "current_password": "Password123",
            "new_password": "UpdatedPass456",
            "confirm_new_password": "UpdatedPass456",
        },
    )
    assert cp.status_code == 200

    # Re-login and delete account
    login2 = client.post("/api/auth/login", json={"email": "bob@example.com", "password": "UpdatedPass456"})
    headers2 = {"Authorization": f"Bearer {login2.json()['access_token']}"}
    del_res = client.delete("/api/users/account", headers=headers2)
    assert del_res.status_code == 200
    assert client.post("/api/auth/login", json={"email": "bob@example.com", "password": "UpdatedPass456"}).status_code == 401

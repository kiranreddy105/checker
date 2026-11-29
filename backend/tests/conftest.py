"""Isolated pytest fixtures for ScribeGuard AI backend tests."""
import os
import shutil
import tempfile
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

# Ensure test DB & isolated upload dir before importing app
_TEMP_DIR = tempfile.mkdtemp(prefix="sg_test_")
_TEST_DB_PATH = os.path.join(_TEMP_DIR, "test_scribeguard.db")
os.environ["DATABASE_URL"] = f"sqlite:///{_TEST_DB_PATH}"
os.environ["UPLOAD_DIR"] = os.path.join(_TEMP_DIR, "uploads")
os.environ["RATE_LIMIT_ENABLED"] = "false"
os.environ["DEBUG"] = "true"

from app.core import database as db_mod  # noqa: E402
from app.core.config import settings  # noqa: E402
from app.core.email_service import clear_dev_outbox  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
def cleanup_temp_dir():
    yield
    db_mod.engine.dispose()
    shutil.rmtree(_TEMP_DIR, ignore_errors=True)


@pytest.fixture(autouse=True)
def reset_database():
    """Reset schema and dev outbox between tests."""
    db_mod.Base.metadata.drop_all(bind=db_mod.engine)
    db_mod.Base.metadata.create_all(bind=db_mod.engine)
    clear_dev_outbox()
    if settings.upload_path.exists():
        for item in settings.upload_path.iterdir():
            if item.is_dir():
                shutil.rmtree(item, ignore_errors=True)
            else:
                item.unlink(missing_ok=True)
    yield


@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c


@pytest.fixture()
def db_session():
    session = db_mod.SessionLocal()
    try:
        yield session
    finally:
        session.close()

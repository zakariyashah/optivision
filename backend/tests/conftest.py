from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

# Point DATABASE_URL & storage/backups to a fresh temp directory before importing app
_TMP_DIR = Path(tempfile.mkdtemp(prefix="optivision_test_"))
os.environ["DATABASE_URL"] = f"sqlite:///{(_TMP_DIR / 'test_optivision.db').as_posix()}"
os.environ["LOCAL_STORAGE_DIR"] = (_TMP_DIR / "storage").as_posix()
os.environ["BACKUP_DIR"] = (_TMP_DIR / "backups").as_posix()
os.environ["JWT_SECRET_KEY"] = "test-secret-key-at-least-32-characters-long"
os.environ["INITIAL_OWNER_EMAIL"] = "owner@optivision.in"
os.environ["INITIAL_OWNER_PASSWORD"] = "OwnerPass!123"
os.environ["SEED_DEMO_DATA"] = "false"

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import get_settings
get_settings.cache_clear()

from app.main import app  # noqa: E402


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:
        yield c


def auth_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    resp = client.post("/api/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture(scope="session")
def owner_headers(client: TestClient) -> dict[str, str]:
    return auth_headers(client, "owner@optivision.in", "OwnerPass!123")

from __future__ import annotations

import uuid
import pytest
from sqlalchemy import text

from app.core.config import get_settings
from app.core.database import engine


def test_supabase_postgres_live_roundtrip_rollback():
    settings = get_settings()
    if not settings.DATABASE_URL.startswith("postgresql"):
        pytest.skip("Not configured for PostgreSQL")

    with engine.connect() as conn:
        tx = conn.begin()
        try:
            ver = conn.execute(text("SELECT version()")).scalar()
            assert "PostgreSQL" in ver

            store_id = conn.execute(text("SELECT id FROM stores LIMIT 1")).scalar()
            assert store_id is not None

            test_id = str(uuid.uuid4())
            test_code = f"TST-{test_id[:8]}"
            conn.execute(
                text(
                    "INSERT INTO customers (id, store_id, customer_code, full_name, mobile, category, "
                    "whatsapp_opt_in, email_opt_in, sms_opt_in, referral_code, registered_at, is_active, is_demo, created_at, updated_at) "
                    "VALUES (:id, :sid, :code, 'Test Verification', '+919000000099', 'regular', false, false, false, :ref, NOW(), true, true, NOW(), NOW())"
                ),
                {"id": test_id, "sid": store_id, "code": test_code, "ref": test_code},
            )
            fetched = conn.execute(text("SELECT full_name FROM customers WHERE id = :id"), {"id": test_id}).scalar()
            assert fetched == "Test Verification"
        finally:
            tx.rollback()

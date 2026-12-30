from __future__ import annotations

from tests.conftest import auth_headers


def test_owner_login_and_rbac_enforcement(client, owner_headers):
    # Create Cashier & Optometrist staff accounts
    r_cash = client.post(
        "/api/staff",
        headers=owner_headers,
        json={
            "full_name": "Neha Cashier",
            "email": "cashier@optivision.in",
            "password": "Password!123",
            "designation": "Cashier",
            "roles": ["CASHIER"],
        },
    )
    assert r_cash.status_code == 201, r_cash.text

    r_optom = client.post(
        "/api/staff",
        headers=owner_headers,
        json={
            "full_name": "Dr. Kabir Optom",
            "email": "optom@optivision.in",
            "password": "Password!123",
            "designation": "Optometrist",
            "roles": ["OPTOMETRIST"],
        },
    )
    assert r_optom.status_code == 201, r_optom.text

    cashier_hdrs = auth_headers(client, "cashier@optivision.in", "Password!123")
    optom_hdrs = auth_headers(client, "optom@optivision.in", "Password!123")

    # Unauthenticated request rejected
    assert client.get("/api/customers").status_code == 401

    # Cashier CANNOT access owner finance, settings update, or audit logs
    assert client.get("/api/expenses/pnl", headers=cashier_hdrs).status_code == 403
    assert client.get("/api/settings/audit-logs", headers=cashier_hdrs).status_code == 403
    assert client.post("/api/prescriptions", headers=cashier_hdrs, json={}).status_code == 403

    # Optometrist CANNOT operate POS or adjust stock
    assert client.get("/api/invoices", headers=optom_hdrs).status_code == 403
    assert client.post("/api/inventory/adjust", headers=optom_hdrs, json={"product_id": "x", "quantity_delta": 1, "reason": "test"}).status_code == 403

    # Owner CAN inspect audit logs
    audit = client.get("/api/settings/audit-logs", headers=owner_headers)
    assert audit.status_code == 200
    assert len(audit.json()) >= 1

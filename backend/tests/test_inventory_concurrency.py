from __future__ import annotations

from datetime import date


def test_prevent_negative_stock_and_duplicate_grn(client, owner_headers):
    sup = client.post(
        "/api/suppliers",
        headers=owner_headers,
        json={"company_name": "Vision Distributors", "phone": "9820001122", "is_laboratory": True},
    ).json()

    prod = client.post(
        "/api/products",
        headers=owner_headers,
        json={
            "sku": "STK-LOCK-01",
            "name": "Single Unit Rare Frame",
            "supplier_id": sup["id"],
            "purchase_price": "800.00",
            "selling_price": "1800.00",
            "initial_quantity": 1,
            "min_stock": 2,
        },
    ).json()

    cust = client.post(
        "/api/customers",
        headers=owner_headers,
        json={"full_name": "Concurrency Tester", "mobile": "9833334444"},
    ).json()

    # First user sells 1 unit -> succeeds
    r1 = client.post(
        "/api/invoices",
        headers=owner_headers,
        json={
            "customer_id": cust["id"],
            "items": [{"product_id": prod["id"], "description": prod["name"], "quantity": 1}],
            "payments": [{"payment_method": "CASH", "amount": "2016.00"}],
        },
    )
    assert r1.status_code == 201, r1.text

    # Second user tries to sell the same last unit -> blocked (409 Conflict, no oversell!)
    r2 = client.post(
        "/api/invoices",
        headers=owner_headers,
        json={
            "customer_id": cust["id"],
            "items": [{"product_id": prod["id"], "description": prod["name"], "quantity": 1}],
            "payments": [{"payment_method": "CASH", "amount": "2016.00"}],
        },
    )
    assert r2.status_code == 409

    # Create PO & receive goods -> duplicate GRN submission cannot double stock
    po = client.post(
        "/api/purchases/orders",
        headers=owner_headers,
        json={
            "supplier_id": sup["id"],
            "order_date": date.today().isoformat(),
            "items": [{"product_id": prod["id"], "ordered_qty": 4, "unit_cost": "800.00", "tax_rate": "12.00"}],
        },
    ).json()
    po_detail = [p for p in client.get("/api/purchases/orders", headers=owner_headers).json() if p["id"] == po["id"]][0]
    po_item_id = po_detail["items"][0]["id"]

    grn1 = client.post(
        "/api/purchases/receipts",
        headers=owner_headers,
        json={
            "purchase_order_id": po["id"],
            "idempotency_key": "grn-once-key-1",
            "quantity_verified": True,
            "quality_verified": True,
            "items": [{"po_item_id": po_item_id, "accepted_qty": 4, "rejected_qty": 0}],
        },
    )
    assert grn1.status_code == 201
    assert grn1.json()["duplicate"] is False

    # Re-submit same GRN idempotency key -> ignored safely
    grn2 = client.post(
        "/api/purchases/receipts",
        headers=owner_headers,
        json={
            "purchase_order_id": po["id"],
            "idempotency_key": "grn-once-key-1",
            "quantity_verified": True,
            "quality_verified": True,
            "items": [{"po_item_id": po_item_id, "accepted_qty": 4, "rejected_qty": 0}],
        },
    )
    assert grn2.status_code == 201
    assert grn2.json()["duplicate"] is True

    # Confirm final stock is exactly 4 (not 8)
    prods = client.get("/api/products?q=STK-LOCK-01", headers=owner_headers).json()
    assert prods[0]["quantity_on_hand"] == 4

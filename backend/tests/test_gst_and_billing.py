from __future__ import annotations

from decimal import Decimal
from app.services.tax import compute_line_tax


def test_decimal_gst_intra_vs_inter_state():
    intra = compute_line_tax(
        quantity=2,
        unit_price=Decimal("1000.00"),
        discount_amount=Decimal("100.00"),
        gst_rate=Decimal("12.00"),
        supply_type="INTRA_STATE",
    )
    assert intra.taxable_value == Decimal("1900.00")
    assert intra.cgst_amount == Decimal("114.00")
    assert intra.sgst_amount == Decimal("114.00")
    assert intra.igst_amount == Decimal("0.00")
    assert intra.line_total == Decimal("2128.00")

    inter = compute_line_tax(
        quantity=1,
        unit_price=Decimal("1500.00"),
        discount_amount=Decimal("0.00"),
        gst_rate=Decimal("18.00"),
        supply_type="INTER_STATE",
    )
    assert inter.cgst_amount == Decimal("0.00")
    assert inter.sgst_amount == Decimal("0.00")
    assert inter.igst_amount == Decimal("270.00")
    assert inter.line_total == Decimal("1770.00")


def test_duplicate_payment_prevention_and_invoice_cancellation(client, owner_headers):
    cust = client.post(
        "/api/customers",
        headers=owner_headers,
        json={"full_name": "Rohan Billing Test", "mobile": "9811112233"},
    ).json()

    prod = client.post(
        "/api/products",
        headers=owner_headers,
        json={
            "sku": "BILL-FRM-01",
            "name": "Billing Test Frame",
            "purchase_price": "500.00",
            "selling_price": "1000.00",
            "initial_quantity": 5,
            "min_stock": 2,
        },
    ).json()

    inv_resp = client.post(
        "/api/invoices",
        headers=owner_headers,
        json={
            "customer_id": cust["id"],
            "supply_type": "INTRA_STATE",
            "idempotency_key": "inv-idem-test-1",
            "items": [{"product_id": prod["id"], "description": prod["name"], "quantity": 1}],
            "payments": [{"payment_method": "UPI", "amount": "500.00"}],
        },
    )
    assert inv_resp.status_code == 201, inv_resp.text
    inv = inv_resp.json()
    assert inv["grand_total"] == "1120.00"
    assert inv["outstanding_amount"] == "620.00"

    # Duplicate payment submission with same idempotency_key must NOT create double financial entry
    p1 = client.post(
        "/api/payments",
        headers=owner_headers,
        json={
            "customer_id": cust["id"],
            "invoice_id": inv["id"],
            "payment_method": "CASH",
            "amount": "620.00",
            "idempotency_key": "pay-idem-unique-1",
        },
    )
    assert p1.status_code == 201
    assert p1.json()["duplicate"] is False

    p2 = client.post(
        "/api/payments",
        headers=owner_headers,
        json={
            "customer_id": cust["id"],
            "invoice_id": inv["id"],
            "payment_method": "CASH",
            "amount": "620.00",
            "idempotency_key": "pay-idem-unique-1",
        },
    )
    assert p2.status_code == 201
    assert p2.json()["duplicate"] is True

    # Cancel invoice -> creates Credit Note, restocks 1 unit back to 5, issues Refund
    c_resp = client.post(
        f"/api/invoices/{inv['id']}/cancel",
        headers=owner_headers,
        json={"reason": "Customer changed frame choice", "refund_amount": "1120.00", "refund_method": "UPI"},
    )
    assert c_resp.status_code == 200, c_resp.text
    assert c_resp.json()["credit_note_number"].startswith("CN-")

    # Verify stock restored to 5
    prods = client.get("/api/products?q=BILL-FRM-01", headers=owner_headers).json()
    assert prods[0]["quantity_on_hand"] == 5

    # Verify invoice PDF generation works
    pdf = client.get(f"/api/invoices/{inv['id']}/pdf", headers=owner_headers)
    assert pdf.status_code == 200
    assert pdf.content.startswith(b"%PDF")

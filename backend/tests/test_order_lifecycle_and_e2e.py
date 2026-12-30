from __future__ import annotations

from datetime import date, timedelta
from tests.conftest import auth_headers


def test_complete_19_step_optical_store_e2e_workflow(client, owner_headers):
    """
    PART 23 — END-TO-END BUSINESS SCENARIO:
    Verifies all 19 steps from customer registration, Rx, quotation, advance,
    order confirmation, inventory reservation, lab assignment, QC, READY FOR PICKUP,
    WhatsApp log, balance collection, delivery, invoice PDF, analytics, and follow-up.
    """
    # Ensure lab supplier, frame & lens exist
    lab = client.post(
        "/api/suppliers",
        headers=owner_headers,
        json={"company_name": "E2E Precision Optical Lab", "phone": "9899001122", "is_laboratory": True},
    ).json()

    frame = client.post(
        "/api/products",
        headers=owner_headers,
        json={
            "sku": "E2E-FRM-100",
            "name": "E2E Titanium Frame",
            "brand_name": "Titan",
            "purchase_price": "1000.00",
            "selling_price": "2000.00",
            "initial_quantity": 10,
            "min_stock": 2,
        },
    ).json()

    lens = client.post(
        "/api/products",
        headers=owner_headers,
        json={
            "sku": "E2E-LNS-100",
            "name": "E2E Progressive Blue-Cut Lens",
            "brand_name": "Essilor",
            "purchase_price": "1200.00",
            "selling_price": "3000.00",
            "initial_quantity": 10,
            "min_stock": 2,
        },
    ).json()

    # STEP 1: Cashier registers customer with name & mobile
    cust_resp = client.post(
        "/api/customers",
        headers=owner_headers,
        json={"full_name": "Vikram Deshmukh", "mobile": "9870012345", "whatsapp_opt_in": True},
    )
    assert cust_resp.status_code == 201, cust_resp.text
    cust = cust_resp.json()

    # STEP 2: Optometrist creates prescription and saves it
    rx = client.post(
        "/api/prescriptions",
        headers=owner_headers,
        json={
            "customer_id": cust["id"],
            "od_sph": "-1.75",
            "od_cyl": "-0.50",
            "od_axis": 90,
            "od_add": "1.50",
            "os_sph": "-1.50",
            "os_cyl": "-0.25",
            "os_axis": 80,
            "os_add": "1.50",
            "binocular_pd": "64.00",
            "examination_date": date.today().isoformat(),
            "prescription_date": date.today().isoformat(),
            "review_recommended_date": date.today().isoformat(),
            "prescribing_professional": "Dr. Kabir Optom",
        },
    ).json()

    # STEP 3 & 4: Select frame & lens and calculate quotation with real prices & GST (12%)
    quo_resp = client.post(
        "/api/quotations",
        headers=owner_headers,
        json={
            "customer_id": cust["id"],
            "prescription_id": rx["id"],
            "items": [
                {"product_id": frame["id"], "description": frame["name"], "quantity": 1},
                {"product_id": lens["id"], "description": lens["name"], "quantity": 1},
            ],
        },
    )
    assert quo_resp.status_code == 201
    quo = quo_resp.json()
    assert quo["total_amount"] == "5600.00"  # (2000 + 3000) * 1.12

    # STEP 5, 6, 7, 8: Confirm order with ₹2000 advance payment, link Rx/frame/lens, reserve inventory
    ord_resp = client.post(
        "/api/orders",
        headers=owner_headers,
        json={
            "customer_id": cust["id"],
            "prescription_id": rx["id"],
            "quotation_id": quo["id"],
            "order_type": "PROGRESSIVE",
            "frame_product_id": frame["id"],
            "lens_product_id": lens["id"],
            "lens_coating": "Anti-Reflective Blue Cut",
            "lens_index": "1.67",
            "quantity": 1,
            "expected_completion_date": (date.today() + timedelta(days=3)).isoformat(),
            "advance_payment_amount": "2000.00",
            "advance_payment_method": "UPI",
            "confirm_immediately": True,
        },
    )
    assert ord_resp.status_code == 201, ord_resp.text
    order = ord_resp.json()
    assert order["status"] == "ADVANCE_PAYMENT"
    assert order["balance_due"] == "3600.00"

    # Confirm inventory reserved = 1
    frame_after_res = client.get("/api/products?q=E2E-FRM-100", headers=owner_headers).json()[0]
    assert frame_after_res["quantity_reserved"] == 1
    assert frame_after_res["quantity_available"] == 9

    # STEP 9: Assign lens work to laboratory
    t_lab = client.post(
        f"/api/orders/{order['id']}/transition",
        headers=owner_headers,
        json={"to_status": "LABORATORY_ORDER", "supplier_id": lab["id"], "lab_reference": "LAB-7788"},
    )
    assert t_lab.status_code == 200
    assert t_lab.json()["status"] == "LABORATORY_ORDER"

    # STEP 10 & 11: Received from lab
    t_rec = client.post(
        f"/api/orders/{order['id']}/transition",
        headers=owner_headers,
        json={"to_status": "RECEIVED", "notes": "Lenses received from lab"},
    )
    assert t_rec.status_code == 200

    # STEP 12: Perform Quality Check
    t_qc = client.post(
        f"/api/orders/{order['id']}/transition",
        headers=owner_headers,
        json={"to_status": "QUALITY_CHECK", "qc_passed": True, "qc_notes": "Axis & PD verified"},
    )
    assert t_qc.status_code == 200

    # STEP 13 & 14: READY FOR PICKUP -> creates notification & logs WhatsApp pickup notification
    t_ready = client.post(
        f"/api/orders/{order['id']}/transition",
        headers=owner_headers,
        json={"to_status": "READY_FOR_PICKUP"},
    )
    assert t_ready.status_code == 200
    assert t_ready.json()["status"] == "READY_FOR_PICKUP"

    # Delivery MUST be blocked while ₹3600 balance remains unpaid!
    blocked_del = client.post(
        f"/api/orders/{order['id']}/transition",
        headers=owner_headers,
        json={"to_status": "DELIVERED"},
    )
    assert blocked_del.status_code == 409

    # STEP 15, 16, 17: Customer pays remaining ₹3600 & final invoice PDF generated, then order COMPLETED
    inv_resp = client.post(
        "/api/invoices",
        headers=owner_headers,
        json={
            "customer_id": cust["id"],
            "order_id": order["id"],
            "items": [
                {"product_id": frame["id"], "description": frame["name"], "quantity": 1},
                {"product_id": lens["id"], "description": lens["name"], "quantity": 1},
            ],
            "payments": [{"payment_method": "CARD", "amount": "3600.00", "reference_no": "POS-TXN-99"}],
        },
    )
    assert inv_resp.status_code == 201, inv_resp.text
    inv = inv_resp.json()
    assert inv["payment_status"] == "PAID"
    assert inv["outstanding_amount"] == "0.00"

    t_done = client.post(
        f"/api/orders/{order['id']}/transition",
        headers=owner_headers,
        json={"to_status": "DELIVERED"},
    )
    assert t_done.status_code == 200
    t_closed = client.post(
        f"/api/orders/{order['id']}/transition",
        headers=owner_headers,
        json={"to_status": "COMPLETED"},
    )
    assert t_closed.status_code == 200
    assert len(t_closed.json()["status_history"]) >= 6

    # Stock deducted from 10 -> 9 and reservation cleared to 0
    frame_after_del = client.get("/api/products?q=E2E-FRM-100", headers=owner_headers).json()[0]
    assert frame_after_del["quantity_on_hand"] == 9
    assert frame_after_del["quantity_reserved"] == 0

    # STEP 18: Customer 360 profile & Dashboard analytics updated
    profile = client.get(f"/api/customers/{cust['id']}", headers=owner_headers).json()
    assert len(profile["orders"]) == 1
    assert len(profile["invoices"]) == 1
    assert len(profile["payments"]) == 2
    assert len(profile["communications"]) >= 2

    dash = client.get("/api/dashboard?period=today", headers=owner_headers).json()
    assert float(dash["metrics"]["total_sales"]) >= 5600.0

    # STEP 19: Retention follow-up scheduled (since Rx review_recommended_date == today)
    ret = client.post("/api/automations/jobs/run-retention", headers=owner_headers)
    assert ret.status_code == 200
    assert ret.json()["retention_tasks_created"] >= 1

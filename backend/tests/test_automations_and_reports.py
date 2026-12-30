from __future__ import annotations

from datetime import date


def test_automations_backup_and_all_15_reports(client, owner_headers):
    # Expense entry & cash closing
    exp = client.post(
        "/api/expenses",
        headers=owner_headers,
        json={
            "category_name": "Electricity",
            "entry_type": "EXPENSE",
            "title": "Store Power Bill",
            "amount": "2400.00",
            "payment_method": "CASH",
            "expense_date": date.today().isoformat(),
        },
    )
    assert exp.status_code == 201

    closing = client.post(
        "/api/expenses/closings",
        headers=owner_headers,
        json={
            "closing_date": date.today().isoformat(),
            "opening_cash": "5000.00",
            "actual_counted_cash": "2600.00",
            "notes": "Verified drawer count",
        },
    )
    assert closing.status_code == 201

    # Run scheduled automation jobs
    for job in ("run-overdue", "run-reminders", "run-daily-report"):
        r = client.post(f"/api/automations/jobs/{job}", headers=owner_headers)
        assert r.status_code == 200, r.text

    # Run verified backup (Workflow 10)
    bkp = client.post("/api/automations/jobs/run-backup", headers=owner_headers)
    assert bkp.status_code == 200, bkp.text
    assert bkp.json()["verified"] is True
    assert len(bkp.json()["checksum_sha256"]) == 64

    # Verify workflow catalog & execution logs
    wf = client.get("/api/automations/workflows", headers=owner_headers).json()
    assert len(wf["workflows"]) == 10
    assert len(wf["executions"]) >= 1

    # Verify all 15 analytical reports return 200 + CSV export works
    report_types = [
        "sales", "invoices", "orders", "products", "brands", "inventory",
        "valuation", "purchases", "suppliers", "customers", "payments",
        "outstanding", "expenses", "profitability", "staff",
    ]
    for rt in report_types:
        rep = client.get(f"/api/reports/{rt}", headers=owner_headers)
        assert rep.status_code == 200, f"Report {rt} failed: {rep.text}"
        csv_rep = client.get(f"/api/reports/{rt}?export=csv", headers=owner_headers)
        assert csv_rep.status_code == 200
        assert "text/csv" in csv_rep.headers["content-type"]

    # Verify integration status reports honest configuration state
    integ = client.get("/api/settings/integrations", headers=owner_headers).json()
    assert integ["whatsapp_cloud_api"]["configured"] is False
    assert integ["n8n_webhooks"]["configured"] is False

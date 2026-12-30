from __future__ import annotations

from datetime import date, timedelta


def test_prescription_validation_versioning_and_pdf(client, owner_headers):
    cust = client.post(
        "/api/customers",
        headers=owner_headers,
        json={"full_name": "Meera Rx Patient", "mobile": "9844445555"},
    ).json()

    # Out-of-range axis (210 > 180) must fail validation instead of silently changing clinical values
    bad_rx = client.post(
        "/api/prescriptions",
        headers=owner_headers,
        json={
            "customer_id": cust["id"],
            "od_sph": "-2.25",
            "od_cyl": "-0.75",
            "od_axis": 210,
            "examination_date": date.today().isoformat(),
            "prescription_date": date.today().isoformat(),
            "prescribing_professional": "Dr. Kabir",
        },
    )
    assert bad_rx.status_code == 422

    # Valid v1 Rx
    rx_resp = client.post(
        "/api/prescriptions",
        headers=owner_headers,
        json={
            "customer_id": cust["id"],
            "od_sph": "-2.25",
            "od_cyl": "-0.75",
            "od_axis": 95,
            "os_sph": "-2.00",
            "os_cyl": "-0.50",
            "os_axis": 85,
            "binocular_pd": "62.00",
            "distance_vision_od": "6/6",
            "distance_vision_os": "6/6",
            "examination_date": date.today().isoformat(),
            "prescription_date": date.today().isoformat(),
            "review_recommended_date": (date.today() + timedelta(days=365)).isoformat(),
            "prescribing_professional": "Dr. Kabir",
            "notes": "Initial checkup",
        },
    )
    assert rx_resp.status_code == 201, rx_resp.text
    rx = rx_resp.json()
    assert rx["current_version"] == 1

    # Add v2 -> v1 must remain preserved in immutable history
    v2_resp = client.post(
        f"/api/prescriptions/{rx['id']}/versions",
        headers=owner_headers,
        json={
            "customer_id": cust["id"],
            "od_sph": "-2.50",
            "od_cyl": "-0.75",
            "od_axis": 95,
            "os_sph": "-2.00",
            "os_cyl": "-0.50",
            "os_axis": 85,
            "binocular_pd": "62.00",
            "examination_date": date.today().isoformat(),
            "prescription_date": date.today().isoformat(),
            "prescribing_professional": "Dr. Kabir",
            "change_reason": "Refined OD spherical power after trial frame",
        },
    )
    assert v2_resp.status_code == 201
    v2 = v2_resp.json()
    assert v2["current_version"] == 2
    assert len(v2["versions"]) == 2
    assert v2["versions"][0]["od_sph"] == "-2.50"
    assert v2["versions"][1]["od_sph"] == "-2.25"

    pdf = client.get(f"/api/prescriptions/{rx['id']}/pdf", headers=owner_headers)
    assert pdf.status_code == 200
    assert pdf.content.startswith(b"%PDF")

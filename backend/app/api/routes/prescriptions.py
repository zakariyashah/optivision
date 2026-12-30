from __future__ import annotations

import uuid
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permission
from app.core.audit import record_audit_log
from app.core.database import get_db
from app.models.core import Store
from app.models.crm import Customer, Prescription, PrescriptionVersion
from app.schemas.crm import PrescriptionVersionInput
from app.services.numbering import next_sequence_number
from app.services.pdf_service import build_prescription_pdf
from app.services.storage_service import storage_service

router = APIRouter(prefix="/prescriptions", tags=["Prescriptions"])


def _serialize_version(v: PrescriptionVersion) -> dict:
    return {
        "id": v.id,
        "version_number": v.version_number,
        "od_sph": str(v.od_sph) if v.od_sph is not None else None,
        "od_cyl": str(v.od_cyl) if v.od_cyl is not None else None,
        "od_axis": v.od_axis,
        "od_add": str(v.od_add) if v.od_add is not None else None,
        "od_prism": str(v.od_prism) if v.od_prism is not None else None,
        "od_base": v.od_base,
        "os_sph": str(v.os_sph) if v.os_sph is not None else None,
        "os_cyl": str(v.os_cyl) if v.os_cyl is not None else None,
        "os_axis": v.os_axis,
        "os_add": str(v.os_add) if v.os_add is not None else None,
        "os_prism": str(v.os_prism) if v.os_prism is not None else None,
        "os_base": v.os_base,
        "monocular_pd_od": str(v.monocular_pd_od) if v.monocular_pd_od is not None else None,
        "monocular_pd_os": str(v.monocular_pd_os) if v.monocular_pd_os is not None else None,
        "binocular_pd": str(v.binocular_pd) if v.binocular_pd is not None else None,
        "near_pd": str(v.near_pd) if v.near_pd is not None else None,
        "distance_vision_od": v.distance_vision_od,
        "distance_vision_os": v.distance_vision_os,
        "near_vision_od": v.near_vision_od,
        "near_vision_os": v.near_vision_os,
        "examination_date": v.examination_date.isoformat(),
        "prescription_date": v.prescription_date.isoformat(),
        "review_recommended_date": v.review_recommended_date.isoformat() if v.review_recommended_date else None,
        "prescribing_professional": v.prescribing_professional,
        "notes": v.notes,
        "attachment_storage_key": v.attachment_storage_key,
        "change_reason": v.change_reason,
        "created_at": v.created_at.isoformat(),
    }


def _serialize_rx(rx: Prescription, cust_name: str = "") -> dict:
    versions = sorted(rx.versions, key=lambda x: x.version_number, reverse=True)
    latest = _serialize_version(versions[0]) if versions else None
    return {
        "id": rx.id,
        "prescription_code": rx.prescription_code,
        "customer_id": rx.customer_id,
        "customer_name": cust_name,
        "family_member_id": rx.family_member_id,
        "current_version": rx.current_version,
        "latest_version_id": rx.latest_version_id,
        "prescribing_professional": rx.prescribing_professional,
        "examination_date": rx.examination_date.isoformat(),
        "prescription_date": rx.prescription_date.isoformat(),
        "review_recommended_date": rx.review_recommended_date.isoformat() if rx.review_recommended_date else None,
        "latest": latest,
        "versions": [_serialize_version(v) for v in versions],
    }


@router.get("")
def list_prescriptions(
    customer_id: Optional[str] = None,
    q: Optional[str] = None,
    cu: CurrentUser = Depends(require_permission("prescriptions:view")),
    db: Session = Depends(get_db),
):
    stmt = (
        select(Prescription, Customer.full_name)
        .join(Customer, Customer.id == Prescription.customer_id)
        .where(Prescription.store_id == cu.store_id)
    )
    if customer_id:
        stmt = stmt.where(Prescription.customer_id == customer_id)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Prescription.prescription_code.ilike(like),
                Customer.full_name.ilike(like),
                Customer.mobile.ilike(like),
            )
        )
    rows = db.execute(stmt.order_by(Prescription.created_at.desc())).all()
    return [_serialize_rx(rx, cname) for rx, cname in rows]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_prescription(
    payload: PrescriptionVersionInput,
    cu: CurrentUser = Depends(require_permission("prescriptions:write")),
    db: Session = Depends(get_db),
):
    cust = db.get(Customer, payload.customer_id)
    if not cust or cust.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Customer not found.")

    rx_code = next_sequence_number(db, cu.store_id, "PRESCRIPTION", "RX", include_period=False)
    rx = Prescription(
        id=str(uuid.uuid4()),
        store_id=cu.store_id,
        customer_id=cust.id,
        family_member_id=payload.family_member_id,
        prescription_code=rx_code,
        current_version=1,
        prescribed_by_user_id=cu.user.id,
        prescribing_professional=payload.prescribing_professional,
        examination_date=payload.examination_date,
        prescription_date=payload.prescription_date,
        review_recommended_date=payload.review_recommended_date,
    )
    db.add(rx)
    db.flush()

    ver = PrescriptionVersion(
        id=str(uuid.uuid4()),
        store_id=cu.store_id,
        prescription_id=rx.id,
        version_number=1,
        entered_by_user_id=cu.user.id,
        **payload.model_dump(exclude={"customer_id", "family_member_id"}),
    )
    db.add(ver)
    db.flush()
    rx.latest_version_id = ver.id

    record_audit_log(
        db,
        store_id=cu.store_id,
        user_id=cu.user.id,
        action="PRESCRIPTION_CREATED",
        entity_type="prescription",
        entity_id=rx.id,
        details={"prescription_code": rx.prescription_code, "customer_id": cust.id},
    )
    db.commit()
    db.refresh(rx)
    return _serialize_rx(rx, cust.full_name)


@router.post("/{prescription_id}/versions", status_code=status.HTTP_201_CREATED)
def add_prescription_version(
    prescription_id: str,
    payload: PrescriptionVersionInput,
    cu: CurrentUser = Depends(require_permission("prescriptions:write")),
    db: Session = Depends(get_db),
):
    """Add a new immutable version to an existing prescription without overwriting prior clinical history."""
    rx = db.get(Prescription, prescription_id)
    if not rx or rx.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Prescription not found.")
    cust = db.get(Customer, rx.customer_id)

    next_ver_num = rx.current_version + 1
    ver = PrescriptionVersion(
        id=str(uuid.uuid4()),
        store_id=cu.store_id,
        prescription_id=rx.id,
        version_number=next_ver_num,
        entered_by_user_id=cu.user.id,
        **payload.model_dump(exclude={"customer_id", "family_member_id"}),
    )
    db.add(ver)
    db.flush()
    rx.current_version = next_ver_num
    rx.latest_version_id = ver.id
    rx.prescribing_professional = payload.prescribing_professional
    rx.examination_date = payload.examination_date
    rx.prescription_date = payload.prescription_date
    rx.review_recommended_date = payload.review_recommended_date

    record_audit_log(
        db,
        store_id=cu.store_id,
        user_id=cu.user.id,
        action="PRESCRIPTION_VERSION_ADDED",
        entity_type="prescription",
        entity_id=rx.id,
        details={"version": next_ver_num, "reason": payload.change_reason},
    )
    db.commit()
    db.refresh(rx)
    return _serialize_rx(rx, cust.full_name if cust else "")


@router.post("/{prescription_id}/attachment")
async def upload_prescription_attachment(
    prescription_id: str,
    file: UploadFile = File(...),
    cu: CurrentUser = Depends(require_permission("prescriptions:write")),
    db: Session = Depends(get_db),
):
    rx = db.get(Prescription, prescription_id)
    if not rx or rx.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Prescription not found.")
    if file.content_type not in ("application/pdf", "image/jpeg", "image/png", "image/webp"):
        raise HTTPException(status_code=400, detail="Only PDF, JPEG, PNG, or WEBP attachments are allowed.")
    data = await file.read()
    if len(data) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Attachment exceeds 10 MB limit.")

    key = f"prescriptions/{cu.store_id}/{rx.id}/v{rx.current_version}_{uuid.uuid4().hex[:8]}"
    res = storage_service.save_bytes(key, data, content_type=file.content_type or "application/pdf")
    ver = db.get(PrescriptionVersion, rx.latest_version_id) if rx.latest_version_id else None
    if ver:
        ver.attachment_storage_key = res["storage_key"]
    db.commit()
    return res


@router.get("/{prescription_id}/pdf")
def download_prescription_pdf(
    prescription_id: str,
    cu: CurrentUser = Depends(require_permission("prescriptions:view")),
    db: Session = Depends(get_db),
):
    rx = db.get(Prescription, prescription_id)
    if not rx or rx.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Prescription not found.")
    ver = db.get(PrescriptionVersion, rx.latest_version_id) if rx.latest_version_id else None
    if not ver:
        raise HTTPException(status_code=404, detail="Prescription version missing.")
    store = db.get(Store, cu.store_id)
    cust = db.get(Customer, rx.customer_id)
    pdf_bytes = build_prescription_pdf(rx, ver, store, cust)  # type: ignore[arg-type]
    record_audit_log(
        db, store_id=cu.store_id, user_id=cu.user.id, action="PRESCRIPTION_PDF_DOWNLOADED", entity_type="prescription", entity_id=rx.id
    )
    db.commit()
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{rx.prescription_code}-v{ver.version_number}.pdf"'},
    )

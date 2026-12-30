from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, get_current_user, require_permission
from app.core.audit import record_audit_log
from app.core.config import get_settings
from app.core.database import get_db
from app.models.core import AuditLog, Store, StoreSetting, TaxCategory, User
from app.schemas.automation import StoreSettingsUpdate, TaxCategoryCreate
from app.services.seed import clear_demo_data, load_demo_data

router = APIRouter(prefix="/settings", tags=["Settings & Administration"])


@router.get("")
def get_settings_data(cu: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    store = db.get(Store, cu.store_id)
    st = db.execute(select(StoreSetting).where(StoreSetting.store_id == cu.store_id)).scalar_one_or_none()
    taxes = db.execute(select(TaxCategory).where(TaxCategory.store_id == cu.store_id).order_by(TaxCategory.gst_rate)).scalars().all()
    return {
        "store": {
            "id": store.id if store else "",
            "code": store.code if store else "",
            "name": store.name if store else "",
            "address": store.address if store else "",
            "city": store.city if store else "",
            "state": store.state if store else "",
            "state_code": store.state_code if store else "",
            "pincode": store.pincode if store else "",
            "phone": store.phone if store else "",
            "email": store.email if store else "",
            "gstin": store.gstin if store else "",
            "currency": store.currency if store else "INR",
            "timezone": store.timezone if store else "Asia/Kolkata",
        },
        "operational": {
            "invoice_prefix": st.invoice_prefix if st else "INV",
            "order_prefix": st.order_prefix if st else "ORD",
            "quotation_prefix": st.quotation_prefix if st else "QUO",
            "po_prefix": st.po_prefix if st else "PO",
            "receipt_footer": st.receipt_footer if st else "",
            "low_stock_threshold_default": st.low_stock_threshold_default if st else 5,
            "allow_negative_stock_override": st.allow_negative_stock_override if st else False,
            "require_qc_before_delivery": st.require_qc_before_delivery if st else True,
            "require_full_payment_before_delivery": st.require_full_payment_before_delivery if st else True,
            "enable_loyalty": st.enable_loyalty if st else True,
            "loyalty_earn_per_100_inr": str(st.loyalty_earn_per_100_inr) if st else "1.00",
            "loyalty_point_value_inr": str(st.loyalty_point_value_inr) if st else "1.00",
            "reminder_interval_days": st.reminder_interval_days if st else 7,
            "eye_checkup_recall_months": st.eye_checkup_recall_months if st else 12,
        },
        "tax_categories": [
            {"id": t.id, "code": t.code, "name": t.name, "hsn_sac": t.hsn_sac, "gst_rate": str(t.gst_rate), "is_default": t.is_default}
            for t in taxes
        ],
    }


@router.put("")
def update_settings(
    payload: StoreSettingsUpdate,
    cu: CurrentUser = Depends(require_permission("settings:manage")),
    db: Session = Depends(get_db),
):
    store = db.get(Store, cu.store_id)
    st = db.execute(select(StoreSetting).where(StoreSetting.store_id == cu.store_id)).scalar_one()
    if store:
        for f_src, f_dst in [
            ("store_name", "name"), ("address", "address"), ("city", "city"), ("state", "state"),
            ("state_code", "state_code"), ("pincode", "pincode"), ("phone", "phone"), ("email", "email"), ("gstin", "gstin"),
        ]:
            val = getattr(payload, f_src)
            if val is not None:
                setattr(store, f_dst, val)
    for f in [
        "invoice_prefix", "order_prefix", "quotation_prefix", "po_prefix", "receipt_footer",
        "low_stock_threshold_default", "allow_negative_stock_override", "require_qc_before_delivery",
        "require_full_payment_before_delivery", "enable_loyalty", "loyalty_earn_per_100_inr",
        "loyalty_point_value_inr", "reminder_interval_days", "eye_checkup_recall_months",
    ]:
        val = getattr(payload, f)
        if val is not None:
            setattr(st, f, val)

    record_audit_log(db, store_id=cu.store_id, user_id=cu.user.id, action="SETTINGS_UPDATED", entity_type="store_settings", entity_id=st.id)
    db.commit()
    return {"message": "Store settings updated."}


@router.get("/tax-categories")
def list_tax_categories(cu: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.execute(select(TaxCategory).where(TaxCategory.store_id == cu.store_id, TaxCategory.is_active.is_(True)).order_by(TaxCategory.gst_rate)).scalars().all()
    return [{"id": t.id, "code": t.code, "name": t.name, "hsn_sac": t.hsn_sac, "gst_rate": str(t.gst_rate), "is_default": t.is_default} for t in rows]


@router.post("/tax-categories", status_code=status.HTTP_201_CREATED)
def create_tax_category(
    payload: TaxCategoryCreate,
    cu: CurrentUser = Depends(require_permission("settings:manage")),
    db: Session = Depends(get_db),
):
    if payload.is_default:
        for existing in db.execute(select(TaxCategory).where(TaxCategory.store_id == cu.store_id)).scalars().all():
            existing.is_default = False
    tc = TaxCategory(
        id=str(uuid.uuid4()),
        store_id=cu.store_id,
        code=payload.code.strip().upper(),
        name=payload.name.strip(),
        hsn_sac=payload.hsn_sac,
        gst_rate=payload.gst_rate,
        is_default=payload.is_default,
    )
    db.add(tc)
    db.commit()
    return {"id": tc.id, "code": tc.code, "gst_rate": str(tc.gst_rate)}


@router.get("/integrations")
def integration_status(cu: CurrentUser = Depends(require_permission("settings:manage"))):
    s = get_settings()
    return {
        "database": {"connected": True, "engine": "PostgreSQL" if "postgres" in s.DATABASE_URL else "SQLite (Local)"},
        "supabase_storage": {"configured": s.supabase_storage_configured, "bucket": s.SUPABASE_STORAGE_BUCKET if s.supabase_storage_configured else "local_private_fallback"},
        "whatsapp_cloud_api": {"configured": s.whatsapp_configured, "api_version": s.WHATSAPP_API_VERSION, "note": "Configured" if s.whatsapp_configured else "Missing WHATSAPP_PHONE_NUMBER_ID or WHATSAPP_ACCESS_TOKEN"},
        "n8n_webhooks": {"configured": s.n8n_configured, "note": "Configured" if s.n8n_configured else "Missing N8N_WEBHOOK_URL"},
        "email_smtp": {"configured": s.smtp_configured, "note": "Configured" if s.smtp_configured else "Missing SMTP_HOST or SMTP_FROM_EMAIL"},
    }


@router.get("/audit-logs")
def get_audit_logs(cu: CurrentUser = Depends(require_permission("audit:view")), db: Session = Depends(get_db)):
    rows = db.execute(
        select(AuditLog, User.full_name)
        .outerjoin(User, User.id == AuditLog.user_id)
        .where(AuditLog.store_id == cu.store_id)
        .order_by(AuditLog.created_at.desc())
        .limit(200)
    ).all()
    return [
        {
            "id": a.id,
            "action": a.action,
            "entity_type": a.entity_type,
            "entity_id": a.entity_id,
            "user_name": uname or "System",
            "details": a.details_json,
            "ip_address": a.ip_address,
            "created_at": a.created_at.isoformat(),
        }
        for a, uname in rows
    ]


@router.get("/stores")
def list_stores(_: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    stores = db.execute(select(Store).where(Store.is_active.is_(True)).order_by(Store.is_primary.desc(), Store.name)).scalars().all()
    return [{"id": st.id, "code": st.code, "name": st.name, "city": st.city, "is_primary": st.is_primary} for st in stores]


@router.post("/demo/load")
def load_demo(cu: CurrentUser = Depends(require_permission("settings:manage")), db: Session = Depends(get_db)):
    return load_demo_data(db, cu.store_id)


@router.post("/demo/clear")
def clear_demo(cu: CurrentUser = Depends(require_permission("settings:manage")), db: Session = Depends(get_db)):
    return clear_demo_data(db, cu.store_id)

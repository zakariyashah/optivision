from __future__ import annotations

import secrets
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, select, update
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permission
from app.core.audit import record_audit_log
from app.core.database import get_db
from app.models.automation import CommunicationLog
from app.models.core import Store
from app.models.crm import (
    Coupon,
    Customer,
    CustomerFamilyMember,
    CustomerFollowup,
    LoyaltyAccount,
    LoyaltyTransaction,
    Prescription,
)
from app.models.sales import Invoice, Order, Payment
from app.schemas.automation import CampaignCreate, CouponCreate
from app.schemas.crm import (
    CustomerCreate,
    CustomerMergeRequest,
    CustomerUpdate,
    FamilyMemberCreate,
    FollowupCreate,
)
from app.services.automation_engine import trigger_workflow_event
from app.services.numbering import next_sequence_number
from app.services.whatsapp_service import send_whatsapp_message

router = APIRouter(prefix="/customers", tags=["CRM & Loyalty"])


def _serialize_customer(c: Customer) -> dict:
    return {
        "id": c.id,
        "customer_code": c.customer_code,
        "full_name": c.full_name,
        "mobile": c.mobile,
        "email": c.email,
        "date_of_birth": c.date_of_birth.isoformat() if c.date_of_birth else None,
        "gender": c.gender,
        "address": c.address,
        "city": c.city,
        "state": c.state,
        "category": c.category,
        "notes": c.notes,
        "whatsapp_opt_in": c.whatsapp_opt_in,
        "email_opt_in": c.email_opt_in,
        "sms_opt_in": c.sms_opt_in,
        "referral_code": c.referral_code,
        "registered_at": c.registered_at.isoformat(),
        "loyalty_points": str(c.loyalty_account.points_balance) if c.loyalty_account else "0.00",
        "loyalty_tier": c.loyalty_account.tier if c.loyalty_account else "SILVER",
        "is_demo": c.is_demo,
    }


@router.get("")
def list_customers(
    q: Optional[str] = None,
    category: Optional[str] = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=200),
    cu: CurrentUser = Depends(require_permission("customers:view")),
    db: Session = Depends(get_db),
):
    stmt = select(Customer).where(Customer.store_id == cu.store_id, Customer.deleted_at.is_(None))
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(Customer.full_name.ilike(like), Customer.mobile.ilike(like), Customer.customer_code.ilike(like))
        )
    if category:
        stmt = stmt.where(Customer.category == category)

    all_rows = db.execute(stmt.order_by(Customer.created_at.desc())).scalars().all()
    total = len(all_rows)
    start = (page - 1) * page_size
    items = [_serialize_customer(c) for c in all_rows[start : start + page_size]]
    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.post("", status_code=status.HTTP_201_CREATED)
def create_customer(
    payload: CustomerCreate,
    cu: CurrentUser = Depends(require_permission("customers:manage")),
    db: Session = Depends(get_db),
):
    existing = db.execute(
        select(Customer).where(
            Customer.store_id == cu.store_id,
            Customer.mobile == payload.mobile,
            Customer.deleted_at.is_(None),
        )
    ).scalar_one_or_none()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Customer already exists with mobile {payload.mobile}: {existing.full_name} ({existing.customer_code}).",
        )

    referred_by_id = None
    if payload.referred_by_code:
        ref = db.execute(
            select(Customer).where(
                Customer.store_id == cu.store_id,
                Customer.referral_code == payload.referred_by_code.strip().upper(),
            )
        ).scalar_one_or_none()
        if ref:
            referred_by_id = ref.id

    code = next_sequence_number(db, cu.store_id, "CUSTOMER", "CUST", include_period=False)
    ref_code = f"OPT{secrets.token_hex(3).upper()}"
    cust = Customer(
        id=str(uuid.uuid4()),
        store_id=cu.store_id,
        customer_code=code,
        full_name=payload.full_name.strip(),
        mobile=payload.mobile,
        email=payload.email,
        date_of_birth=payload.date_of_birth,
        gender=payload.gender,
        address=payload.address,
        city=payload.city,
        state=payload.state,
        category=payload.category,
        notes=payload.notes,
        whatsapp_opt_in=payload.whatsapp_opt_in,
        email_opt_in=payload.email_opt_in,
        sms_opt_in=payload.sms_opt_in,
        consent_notice_accepted_at=datetime.now(timezone.utc) if payload.consent_accepted else None,
        referred_by_customer_id=referred_by_id,
        referral_code=ref_code,
        created_by=cu.user.id,
    )
    db.add(cust)
    db.flush()
    db.add(LoyaltyAccount(id=str(uuid.uuid4()), store_id=cu.store_id, customer_id=cust.id))

    record_audit_log(
        db,
        store_id=cu.store_id,
        user_id=cu.user.id,
        action="CUSTOMER_CREATED",
        entity_type="customer",
        entity_id=cust.id,
        details={"customer_code": cust.customer_code, "mobile": cust.mobile},
    )

    store = db.get(Store, cu.store_id)
    store_name = store.name if store else "OPTIVISION"
    trigger_workflow_event(
        db,
        store_id=cu.store_id,
        workflow_code="NEW_CUSTOMER",
        event_name="customer.registered",
        idempotency_key=f"new_customer:{cust.id}",
        payload={"customer_id": cust.id, "customer_code": cust.customer_code, "full_name": cust.full_name},
        summary=f"Customer {cust.full_name} ({cust.customer_code}) registered",
        triggered_by=cu.user.id,
    )
    if cust.whatsapp_opt_in:
        send_whatsapp_message(
            db,
            store_id=cu.store_id,
            customer=cust,
            recipient_phone=cust.mobile,
            message_text=f"Hello {cust.full_name}, welcome to {store_name}! Your customer profile {cust.customer_code} is now registered.",
            template_code="CUSTOMER_WELCOME",
            reference_type="customer",
            reference_id=cust.id,
            triggered_by=cu.user.id,
        )

    db.commit()
    db.refresh(cust)
    return _serialize_customer(cust)


@router.get("/coupons")
def list_coupons(cu: CurrentUser = Depends(require_permission("customers:view")), db: Session = Depends(get_db)):
    rows = db.execute(select(Coupon).where(Coupon.store_id == cu.store_id).order_by(Coupon.created_at.desc())).scalars().all()
    return [
        {
            "id": c.id,
            "code": c.code,
            "description": c.description,
            "discount_type": c.discount_type,
            "discount_value": str(c.discount_value),
            "min_order_amount": str(c.min_order_amount),
            "times_used": c.times_used,
            "is_active": c.is_active,
        }
        for c in rows
    ]


@router.post("/coupons", status_code=status.HTTP_201_CREATED)
def create_coupon(
    payload: CouponCreate,
    cu: CurrentUser = Depends(require_permission("customers:manage")),
    db: Session = Depends(get_db),
):
    c = Coupon(
        id=str(uuid.uuid4()),
        store_id=cu.store_id,
        code=payload.code.strip().upper(),
        description=payload.description,
        discount_type=payload.discount_type,
        discount_value=payload.discount_value,
        min_order_amount=payload.min_order_amount,
        max_discount_amount=payload.max_discount_amount,
    )
    db.add(c)
    db.commit()
    return {"id": c.id, "code": c.code}


@router.get("/campaigns")
def list_campaigns(cu: CurrentUser = Depends(require_permission("customers:view")), db: Session = Depends(get_db)):
    from app.models.crm import Campaign
    rows = db.execute(select(Campaign).where(Campaign.store_id == cu.store_id).order_by(Campaign.created_at.desc())).scalars().all()
    return [
        {
            "id": cp.id,
            "name": cp.name,
            "segment_filter": cp.segment_filter,
            "channel": cp.channel,
            "status": cp.status,
            "target_count": cp.target_count,
            "sent_count": cp.sent_count,
            "failed_count": cp.failed_count,
            "created_at": cp.created_at.isoformat(),
        }
        for cp in rows
    ]


@router.post("/campaigns", status_code=status.HTTP_201_CREATED)
def create_and_send_campaign(
    payload: CampaignCreate,
    cu: CurrentUser = Depends(require_permission("communications:manage")),
    db: Session = Depends(get_db),
):
    from app.models.crm import Campaign
    stmt = select(Customer).where(Customer.store_id == cu.store_id, Customer.deleted_at.is_(None))
    if payload.segment_filter != "ALL":
        stmt = stmt.where(Customer.category == payload.segment_filter)
    targets = db.execute(stmt).scalars().all()

    sent = 0
    failed = 0
    store = db.get(Store, cu.store_id)
    store_name = store.name if store else "OPTIVISION"
    for cust in targets:
        msg = payload.message_body.replace("{{customer_name}}", cust.full_name).replace("{{store_name}}", store_name)
        log = send_whatsapp_message(
            db,
            store_id=cu.store_id,
            customer=cust,
            recipient_phone=cust.mobile,
            message_text=msg,
            template_code=payload.template_code,
            reference_type="campaign",
            triggered_by=cu.user.id,
        )
        if log.delivery_status == "SENT":
            sent += 1
        else:
            failed += 1

    camp = Campaign(
        id=str(uuid.uuid4()),
        store_id=cu.store_id,
        name=payload.name,
        segment_filter=payload.segment_filter,
        channel=payload.channel,
        template_code=payload.template_code,
        message_body=payload.message_body,
        status="SENT" if sent > 0 else "LOGGED_UNCONFIGURED",
        target_count=len(targets),
        sent_count=sent,
        failed_count=failed,
        created_by=cu.user.id,
    )
    db.add(camp)
    db.commit()
    return {"id": camp.id, "target_count": len(targets), "sent_count": sent, "failed_or_unconfigured": failed}


@router.get("/{customer_id}")
def get_customer_profile(
    customer_id: str,
    cu: CurrentUser = Depends(require_permission("customers:view")),
    db: Session = Depends(get_db),
):
    c = db.get(Customer, customer_id)
    if not c or c.store_id != cu.store_id or c.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Customer not found.")

    family = db.execute(
        select(CustomerFamilyMember).where(CustomerFamilyMember.customer_id == c.id)
    ).scalars().all()
    orders = db.execute(
        select(Order).where(Order.customer_id == c.id).order_by(Order.order_date.desc())
    ).scalars().all()
    invoices = db.execute(
        select(Invoice).where(Invoice.customer_id == c.id).order_by(Invoice.invoice_date.desc())
    ).scalars().all()
    payments = db.execute(
        select(Payment).where(Payment.customer_id == c.id).order_by(Payment.paid_at.desc())
    ).scalars().all()
    prescriptions = db.execute(
        select(Prescription).where(Prescription.customer_id == c.id).order_by(Prescription.prescription_date.desc())
    ).scalars().all()
    followups = db.execute(
        select(CustomerFollowup).where(CustomerFollowup.customer_id == c.id).order_by(CustomerFollowup.due_date.desc())
    ).scalars().all()
    comms = db.execute(
        select(CommunicationLog).where(CommunicationLog.customer_id == c.id).order_by(CommunicationLog.created_at.desc())
    ).scalars().all()
    loyalty_txns = db.execute(
        select(LoyaltyTransaction).where(LoyaltyTransaction.customer_id == c.id).order_by(LoyaltyTransaction.created_at.desc())
    ).scalars().all()

    data = _serialize_customer(c)
    data["family_members"] = [
        {"id": f.id, "full_name": f.full_name, "relationship_type": f.relationship_type, "mobile": f.mobile}
        for f in family
    ]
    data["orders"] = [
        {"id": o.id, "order_number": o.order_number, "order_type": o.order_type, "status": o.status, "total_amount": str(o.total_amount), "balance_due": str(o.balance_due), "order_date": o.order_date.isoformat()}
        for o in orders
    ]
    data["invoices"] = [
        {"id": i.id, "invoice_number": i.invoice_number, "grand_total": str(i.grand_total), "outstanding_amount": str(i.outstanding_amount), "payment_status": i.payment_status, "status": i.status, "invoice_date": i.invoice_date.isoformat()}
        for i in invoices
    ]
    data["payments"] = [
        {"id": p.id, "receipt_number": p.receipt_number, "amount": str(p.amount), "payment_method": p.payment_method, "paid_at": p.paid_at.isoformat()}
        for p in payments
    ]
    data["prescriptions"] = [
        {"id": rx.id, "prescription_code": rx.prescription_code, "current_version": rx.current_version, "prescribing_professional": rx.prescribing_professional, "prescription_date": rx.prescription_date.isoformat()}
        for rx in prescriptions
    ]
    data["followups"] = [
        {"id": fu.id, "followup_type": fu.followup_type, "due_date": fu.due_date.isoformat(), "status": fu.status, "notes": fu.notes}
        for fu in followups
    ]
    data["communications"] = [
        {"id": cm.id, "channel": cm.channel, "delivery_status": cm.delivery_status, "rendered_message": cm.rendered_message, "created_at": cm.created_at.isoformat()}
        for cm in comms
    ]
    data["loyalty_transactions"] = [
        {"id": lt.id, "txn_type": lt.txn_type, "points": str(lt.points), "notes": lt.notes, "created_at": lt.created_at.isoformat()}
        for lt in loyalty_txns
    ]
    return data


@router.put("/{customer_id}")
def update_customer(
    customer_id: str,
    payload: CustomerUpdate,
    cu: CurrentUser = Depends(require_permission("customers:manage")),
    db: Session = Depends(get_db),
):
    c = db.get(Customer, customer_id)
    if not c or c.store_id != cu.store_id or c.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Customer not found.")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(c, k, v)
    record_audit_log(db, store_id=cu.store_id, user_id=cu.user.id, action="CUSTOMER_UPDATED", entity_type="customer", entity_id=c.id)
    db.commit()
    return _serialize_customer(c)


@router.post("/{customer_id}/family", status_code=status.HTTP_201_CREATED)
def add_family_member(
    customer_id: str,
    payload: FamilyMemberCreate,
    cu: CurrentUser = Depends(require_permission("customers:manage")),
    db: Session = Depends(get_db),
):
    c = db.get(Customer, customer_id)
    if not c or c.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Customer not found.")
    fm = CustomerFamilyMember(
        id=str(uuid.uuid4()),
        store_id=cu.store_id,
        customer_id=customer_id,
        full_name=payload.full_name,
        relationship_type=payload.relationship_type,
        mobile=payload.mobile,
        date_of_birth=payload.date_of_birth,
        gender=payload.gender,
        notes=payload.notes,
    )
    db.add(fm)
    db.commit()
    return {"id": fm.id, "full_name": fm.full_name, "relationship_type": fm.relationship_type}


@router.post("/{customer_id}/followups", status_code=status.HTTP_201_CREATED)
def add_followup(
    customer_id: str,
    payload: FollowupCreate,
    cu: CurrentUser = Depends(require_permission("customers:manage")),
    db: Session = Depends(get_db),
):
    c = db.get(Customer, customer_id)
    if not c or c.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Customer not found.")
    fu = CustomerFollowup(
        id=str(uuid.uuid4()),
        store_id=cu.store_id,
        customer_id=customer_id,
        assigned_user_id=cu.user.id,
        followup_type=payload.followup_type,
        due_date=payload.due_date,
        notes=payload.notes,
    )
    db.add(fu)
    db.commit()
    return {"id": fu.id, "status": fu.status}


@router.post("/merge")
def merge_customers(
    payload: CustomerMergeRequest,
    cu: CurrentUser = Depends(require_permission("customers:manage")),
    db: Session = Depends(get_db),
):
    if payload.primary_customer_id == payload.duplicate_customer_id:
        raise HTTPException(status_code=400, detail="Cannot merge a customer with themselves.")
    p = db.get(Customer, payload.primary_customer_id)
    d = db.get(Customer, payload.duplicate_customer_id)
    if not p or not d or p.store_id != cu.store_id or d.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Customer records not found.")

    for tbl in (Order, Invoice, Payment, Prescription, CustomerFamilyMember, CustomerFollowup, CommunicationLog):
        db.execute(update(tbl).where(tbl.customer_id == d.id).values(customer_id=p.id))

    d.deleted_at = datetime.now(timezone.utc)
    d.is_active = False
    d.mobile = f"{d.mobile}_MERGED_{d.id[:6]}"
    record_audit_log(
        db,
        store_id=cu.store_id,
        user_id=cu.user.id,
        action="CUSTOMER_MERGED",
        entity_type="customer",
        entity_id=p.id,
        details={"merged_duplicate_id": d.id},
    )
    db.commit()
    return {"message": f"Merged {d.customer_code} into {p.customer_code}."}


@router.get("/{customer_id}/dpdp-export")
def dpdp_export(
    customer_id: str,
    cu: CurrentUser = Depends(require_permission("customers:view")),
    db: Session = Depends(get_db),
):
    profile = get_customer_profile(customer_id, cu, db)
    record_audit_log(
        db, store_id=cu.store_id, user_id=cu.user.id, action="DPDP_DATA_EXPORTED", entity_type="customer", entity_id=customer_id
    )
    db.commit()
    return {"exported_at": datetime.now(timezone.utc).isoformat(), "data": profile}


@router.delete("/{customer_id}")
def delete_or_anonymize_customer(
    customer_id: str,
    cu: CurrentUser = Depends(require_permission("customers:manage")),
    db: Session = Depends(get_db),
):
    c = db.get(Customer, customer_id)
    if not c or c.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Customer not found.")
    c.deleted_at = datetime.now(timezone.utc)
    c.is_active = False
    c.whatsapp_opt_in = False
    c.email_opt_in = False
    c.sms_opt_in = False
    record_audit_log(
        db, store_id=cu.store_id, user_id=cu.user.id, action="CUSTOMER_DELETED_DPDP", entity_type="customer", entity_id=c.id
    )
    db.commit()
    return {"message": "Customer record archived and communications disabled."}

from __future__ import annotations

import uuid
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permission
from app.core.audit import record_audit_log
from app.core.database import get_db
from app.models.crm import Customer
from app.models.sales import Invoice, Order, Payment, PaymentAllocation
from app.schemas.sales import PaymentCreate
from app.services.numbering import next_sequence_number
from app.services.realtime import create_notification
from app.services.tax import d2

router = APIRouter(prefix="/payments", tags=["Payments"])


@router.get("")
def list_payments(cu: CurrentUser = Depends(require_permission("pos:operate")), db: Session = Depends(get_db)):
    rows = db.execute(
        select(Payment, Customer.full_name)
        .join(Customer, Customer.id == Payment.customer_id)
        .where(Payment.store_id == cu.store_id)
        .order_by(Payment.paid_at.desc())
    ).all()
    return [
        {
            "id": p.id,
            "receipt_number": p.receipt_number,
            "customer_id": p.customer_id,
            "customer_name": cname,
            "invoice_id": p.invoice_id,
            "order_id": p.order_id,
            "payment_method": p.payment_method,
            "payment_kind": p.payment_kind,
            "amount": str(p.amount),
            "reference_no": p.reference_no,
            "paid_at": p.paid_at.isoformat(),
        }
        for p, cname in rows
    ]


@router.post("", status_code=status.HTTP_201_CREATED)
def collect_payment(
    payload: PaymentCreate,
    cu: CurrentUser = Depends(require_permission("pos:operate")),
    db: Session = Depends(get_db),
):
    # Duplicate submission protection
    dup = db.execute(
        select(Payment).where(Payment.store_id == cu.store_id, Payment.idempotency_key == payload.idempotency_key)
    ).scalar_one_or_none()
    if dup:
        return {
            "id": dup.id,
            "receipt_number": dup.receipt_number,
            "amount": str(dup.amount),
            "duplicate": True,
        }

    cust = db.get(Customer, payload.customer_id)
    if not cust or cust.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Customer not found.")

    amt = d2(payload.amount)
    rcpt_num = next_sequence_number(db, cu.store_id, "PAYMENT", "RCPT")
    pay = Payment(
        id=str(uuid.uuid4()),
        store_id=cu.store_id,
        receipt_number=rcpt_num,
        customer_id=cust.id,
        invoice_id=payload.invoice_id,
        order_id=payload.order_id,
        payment_method=payload.payment_method,
        payment_kind=payload.payment_kind,
        amount=amt,
        reference_no=payload.reference_no,
        idempotency_key=payload.idempotency_key,
        notes=payload.notes,
        received_by=cu.user.id,
    )
    db.add(pay)
    db.flush()

    db.add(
        PaymentAllocation(
            id=str(uuid.uuid4()),
            payment_id=pay.id,
            invoice_id=payload.invoice_id,
            order_id=payload.order_id,
            allocated_amount=amt,
        )
    )

    if payload.invoice_id:
        inv = db.get(Invoice, payload.invoice_id)
        if inv and inv.store_id == cu.store_id:
            if inv.status == "CANCELLED":
                raise HTTPException(status_code=400, detail="Cannot record payment on a cancelled invoice.")
            inv.amount_paid = d2(inv.amount_paid + amt)
            inv.outstanding_amount = max(Decimal("0.00"), d2(inv.grand_total - inv.amount_paid))
            inv.payment_status = "PAID" if inv.outstanding_amount == Decimal("0.00") else "PARTIAL"

    if payload.order_id:
        ord_obj = db.get(Order, payload.order_id)
        if ord_obj and ord_obj.store_id == cu.store_id:
            ord_obj.advance_paid = d2(ord_obj.advance_paid + amt)
            ord_obj.balance_due = max(Decimal("0.00"), d2(ord_obj.total_amount - ord_obj.advance_paid))

    create_notification(
        db,
        store_id=cu.store_id,
        target_role="OWNER",
        title=f"Payment Collected: {rcpt_num}",
        message=f"Received ₹{amt:.2f} via {payload.payment_method} from {cust.full_name}",
        severity="INFO",
        entity_type="payment",
        entity_id=pay.id,
    )
    record_audit_log(
        db,
        store_id=cu.store_id,
        user_id=cu.user.id,
        action="PAYMENT_COLLECTED",
        entity_type="payment",
        entity_id=pay.id,
        details={"receipt_number": rcpt_num, "amount": str(amt), "method": payload.payment_method},
    )
    db.commit()
    return {"id": pay.id, "receipt_number": rcpt_num, "amount": str(amt), "duplicate": False}

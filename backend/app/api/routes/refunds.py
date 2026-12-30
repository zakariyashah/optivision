from __future__ import annotations

import uuid
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permission
from app.core.audit import record_audit_log
from app.core.database import get_db
from app.models.crm import Customer
from app.models.sales import CreditNote, Invoice, Refund
from app.services.numbering import next_sequence_number
from app.services.tax import d2

router = APIRouter(prefix="/refunds", tags=["Refunds & Credit Notes"])


class RefundCreate(BaseModel):
    customer_id: str
    invoice_id: str | None = None
    amount: Decimal = Field(gt=Decimal("0.00"))
    refund_method: str = Field(default="UPI")
    reason: str = Field(min_length=3)


@router.get("")
def list_refunds(cu: CurrentUser = Depends(require_permission("pos:operate")), db: Session = Depends(get_db)):
    rows = db.execute(
        select(Refund, Customer.full_name)
        .join(Customer, Customer.id == Refund.customer_id)
        .where(Refund.store_id == cu.store_id)
        .order_by(Refund.refunded_at.desc())
    ).all()
    cns = db.execute(select(CreditNote).where(CreditNote.store_id == cu.store_id).order_by(CreditNote.issued_at.desc())).scalars().all()
    return {
        "refunds": [
            {
                "id": r.id,
                "refund_number": r.refund_number,
                "customer_name": cname,
                "invoice_id": r.invoice_id,
                "amount": str(r.amount),
                "refund_method": r.refund_method,
                "reason": r.reason,
                "refunded_at": r.refunded_at.isoformat(),
            }
            for r, cname in rows
        ],
        "credit_notes": [
            {
                "id": cn.id,
                "credit_note_number": cn.credit_note_number,
                "invoice_id": cn.invoice_id,
                "amount": str(cn.amount),
                "reason": cn.reason,
                "issued_at": cn.issued_at.isoformat(),
            }
            for cn in cns
        ],
    }


@router.post("", status_code=status.HTTP_201_CREATED)
def create_refund(
    payload: RefundCreate,
    cu: CurrentUser = Depends(require_permission("invoices:cancel")),
    db: Session = Depends(get_db),
):
    cust = db.get(Customer, payload.customer_id)
    if not cust or cust.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Customer not found.")
    if payload.invoice_id:
        inv = db.get(Invoice, payload.invoice_id)
        if not inv or inv.store_id != cu.store_id:
            raise HTTPException(status_code=404, detail="Invoice not found.")
        if payload.amount > inv.amount_paid:
            raise HTTPException(status_code=400, detail="Refund amount cannot exceed total amount paid on invoice.")

    ref_num = next_sequence_number(db, cu.store_id, "REFUND", "REF")
    rf = Refund(
        id=str(uuid.uuid4()),
        store_id=cu.store_id,
        refund_number=ref_num,
        invoice_id=payload.invoice_id,
        customer_id=cust.id,
        amount=d2(payload.amount),
        refund_method=payload.refund_method,
        reason=payload.reason,
        processed_by=cu.user.id,
    )
    db.add(rf)
    record_audit_log(
        db,
        store_id=cu.store_id,
        user_id=cu.user.id,
        action="REFUND_PROCESSED",
        entity_type="refund",
        entity_id=rf.id,
        details={"refund_number": ref_num, "amount": str(rf.amount), "reason": payload.reason},
    )
    db.commit()
    return {"id": rf.id, "refund_number": ref_num, "amount": str(rf.amount)}

from __future__ import annotations

import uuid
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permission
from app.core.audit import record_audit_log
from app.core.database import get_db
from app.models.inventory import Supplier, SupplierInvoice, SupplierPayment
from app.schemas.inventory import SupplierCreate, SupplierPaymentCreate
from app.services.numbering import next_sequence_number

router = APIRouter(prefix="/suppliers", tags=["Suppliers"])


@router.get("")
def list_suppliers(cu: CurrentUser = Depends(require_permission("inventory:view")), db: Session = Depends(get_db)):
    rows = db.execute(select(Supplier).where(Supplier.store_id == cu.store_id, Supplier.is_active.is_(True)).order_by(Supplier.company_name)).scalars().all()
    return [
        {
            "id": s.id,
            "supplier_code": s.supplier_code,
            "company_name": s.company_name,
            "contact_person": s.contact_person,
            "phone": s.phone,
            "email": s.email,
            "address": s.address,
            "gstin": s.gstin,
            "payment_terms": s.payment_terms,
            "is_laboratory": s.is_laboratory,
            "outstanding_balance": str(s.outstanding_balance),
            "is_demo": s.is_demo,
        }
        for s in rows
    ]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_supplier(
    payload: SupplierCreate,
    cu: CurrentUser = Depends(require_permission("purchases:manage")),
    db: Session = Depends(get_db),
):
    code = next_sequence_number(db, cu.store_id, "SUPPLIER", "SUP", include_period=False)
    s = Supplier(
        id=str(uuid.uuid4()),
        store_id=cu.store_id,
        supplier_code=code,
        company_name=payload.company_name.strip(),
        contact_person=payload.contact_person,
        phone=payload.phone,
        email=payload.email,
        address=payload.address,
        gstin=payload.gstin,
        payment_terms=payload.payment_terms,
        is_laboratory=payload.is_laboratory,
    )
    db.add(s)
    record_audit_log(db, store_id=cu.store_id, user_id=cu.user.id, action="SUPPLIER_CREATED", entity_type="supplier", entity_id=s.id)
    db.commit()
    return {"id": s.id, "supplier_code": s.supplier_code, "company_name": s.company_name}


@router.get("/{supplier_id}/ledger")
def supplier_ledger(
    supplier_id: str,
    cu: CurrentUser = Depends(require_permission("purchases:manage")),
    db: Session = Depends(get_db),
):
    sup = db.get(Supplier, supplier_id)
    if not sup or sup.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Supplier not found.")
    invs = db.execute(
        select(SupplierInvoice).where(SupplierInvoice.supplier_id == sup.id).order_by(SupplierInvoice.invoice_date.desc())
    ).scalars().all()
    pays = db.execute(
        select(SupplierPayment).where(SupplierPayment.supplier_id == sup.id).order_by(SupplierPayment.paid_at.desc())
    ).scalars().all()
    return {
        "supplier": {"id": sup.id, "company_name": sup.company_name, "outstanding_balance": str(sup.outstanding_balance)},
        "invoices": [
            {"id": i.id, "invoice_number": i.invoice_number, "invoice_date": i.invoice_date.isoformat(), "total_amount": str(i.total_amount), "paid_amount": str(i.paid_amount), "status": i.status}
            for i in invs
        ],
        "payments": [
            {"id": p.id, "amount": str(p.amount), "payment_method": p.payment_method, "reference_no": p.reference_no, "paid_at": p.paid_at.isoformat()}
            for p in pays
        ],
    }


@router.post("/payments", status_code=status.HTTP_201_CREATED)
def record_supplier_payment(
    payload: SupplierPaymentCreate,
    cu: CurrentUser = Depends(require_permission("purchases:manage")),
    db: Session = Depends(get_db),
):
    sup = db.get(Supplier, payload.supplier_id)
    if not sup or sup.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Supplier not found.")
    pay = SupplierPayment(
        id=str(uuid.uuid4()),
        store_id=cu.store_id,
        supplier_id=sup.id,
        supplier_invoice_id=payload.supplier_invoice_id,
        amount=payload.amount,
        payment_method=payload.payment_method,
        reference_no=payload.reference_no,
        recorded_by=cu.user.id,
    )
    db.add(pay)
    sup.outstanding_balance = max(Decimal("0.00"), sup.outstanding_balance - payload.amount)
    if payload.supplier_invoice_id:
        si = db.get(SupplierInvoice, payload.supplier_invoice_id)
        if si and si.supplier_id == sup.id:
            si.paid_amount += payload.amount
            si.status = "PAID" if si.paid_amount >= si.total_amount else "PARTIAL"
    record_audit_log(
        db, store_id=cu.store_id, user_id=cu.user.id, action="SUPPLIER_PAYMENT_RECORDED", entity_type="supplier", entity_id=sup.id, details={"amount": str(payload.amount)}
    )
    db.commit()
    return {"id": pay.id, "outstanding_balance": str(sup.outstanding_balance)}

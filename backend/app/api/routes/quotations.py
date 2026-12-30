from __future__ import annotations

import uuid
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permission
from app.core.database import get_db
from app.models.core import StoreSetting, TaxCategory
from app.models.crm import Customer
from app.models.inventory import Product
from app.models.sales import Quotation, QuotationItem
from app.schemas.sales import QuotationCreate
from app.services.numbering import next_sequence_number
from app.services.tax import compute_line_tax, d2

router = APIRouter(prefix="/quotations", tags=["Quotations"])


@router.get("")
def list_quotations(cu: CurrentUser = Depends(require_permission("pos:operate")), db: Session = Depends(get_db)):
    rows = db.execute(
        select(Quotation, Customer.full_name)
        .join(Customer, Customer.id == Quotation.customer_id)
        .where(Quotation.store_id == cu.store_id)
        .order_by(Quotation.created_at.desc())
    ).all()
    return [
        {
            "id": q.id,
            "quotation_number": q.quotation_number,
            "customer_id": q.customer_id,
            "customer_name": cname,
            "prescription_id": q.prescription_id,
            "status": q.status,
            "subtotal": str(q.subtotal),
            "discount_amount": str(q.discount_amount),
            "tax_amount": str(q.tax_amount),
            "total_amount": str(q.total_amount),
            "valid_until": q.valid_until.isoformat() if q.valid_until else None,
            "created_at": q.created_at.isoformat(),
            "items": [
                {
                    "product_id": it.product_id,
                    "description": it.description,
                    "quantity": it.quantity,
                    "unit_price": str(it.unit_price),
                    "tax_rate": str(it.tax_rate),
                    "line_total": str(it.line_total),
                }
                for it in q.items
            ],
        }
        for q, cname in rows
    ]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_quotation(
    payload: QuotationCreate,
    cu: CurrentUser = Depends(require_permission("pos:operate")),
    db: Session = Depends(get_db),
):
    cust = db.get(Customer, payload.customer_id)
    if not cust or cust.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Customer not found.")
    st = db.execute(select(StoreSetting).where(StoreSetting.store_id == cu.store_id)).scalar_one_or_none()
    q_num = next_sequence_number(db, cu.store_id, "QUOTATION", st.quotation_prefix if st else "QUO")

    quo = Quotation(
        id=str(uuid.uuid4()),
        store_id=cu.store_id,
        quotation_number=q_num,
        customer_id=cust.id,
        prescription_id=payload.prescription_id,
        valid_until=payload.valid_until,
        notes=payload.notes,
        created_by=cu.user.id,
    )
    db.add(quo)
    db.flush()

    sub = Decimal("0.00")
    disc = Decimal("0.00")
    tax = Decimal("0.00")
    tot = Decimal("0.00")

    for line in payload.items:
        prod = db.get(Product, line.product_id) if line.product_id else None
        unit_price = line.unit_price if line.unit_price is not None else (prod.selling_price if prod else Decimal("0.00"))
        gst_rate = line.tax_rate
        if gst_rate is None and prod and prod.tax_category_id:
            tc = db.get(TaxCategory, prod.tax_category_id)
            gst_rate = tc.gst_rate if tc else Decimal("12.00")
        elif gst_rate is None:
            gst_rate = Decimal("12.00")

        calc = compute_line_tax(quantity=line.quantity, unit_price=unit_price, discount_amount=line.discount_amount, gst_rate=gst_rate)
        sub += calc.taxable_value
        disc += calc.discount_amount
        tax += calc.tax_total
        tot += calc.line_total
        db.add(
            QuotationItem(
                id=str(uuid.uuid4()),
                quotation_id=quo.id,
                product_id=prod.id if prod else None,
                description=line.description,
                quantity=line.quantity,
                unit_price=d2(unit_price),
                discount_amount=calc.discount_amount,
                tax_rate=calc.gst_rate,
                tax_amount=calc.tax_total,
                line_total=calc.line_total,
            )
        )

    quo.subtotal = sub
    quo.discount_amount = disc
    quo.tax_amount = tax
    quo.total_amount = tot
    db.commit()
    return {"id": quo.id, "quotation_number": quo.quotation_number, "subtotal": str(sub), "tax_amount": str(tax), "total_amount": str(tot)}

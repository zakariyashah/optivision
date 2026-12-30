from __future__ import annotations

import uuid
from decimal import Decimal
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permission
from app.api.routes.inventory import adjust_stock_atomic
from app.core.audit import record_audit_log
from app.core.database import get_db
from app.models.core import Store, StoreSetting, TaxCategory
from app.models.crm import Coupon, Customer, LoyaltyAccount, LoyaltyTransaction
from app.models.inventory import Inventory, Product
from app.models.sales import CreditNote, Invoice, InvoiceItem, Order, Payment, PaymentAllocation, Refund
from app.schemas.sales import InvoiceCancelRequest, InvoiceCreate
from app.services.numbering import next_sequence_number
from app.services.pdf_service import build_invoice_pdf
from app.services.realtime import create_notification
from app.services.storage_service import storage_service
from app.services.tax import compute_line_tax, d2

router = APIRouter(prefix="/invoices", tags=["POS & Invoices"])


def _serialize_invoice(inv: Invoice, cname: str = "") -> dict:
    return {
        "id": inv.id,
        "invoice_number": inv.invoice_number,
        "invoice_date": inv.invoice_date.isoformat(),
        "customer_id": inv.customer_id,
        "customer_name": cname,
        "order_id": inv.order_id,
        "supply_type": inv.supply_type,
        "subtotal_taxable": str(inv.subtotal_taxable),
        "discount_total": str(inv.discount_total),
        "additional_charges": str(inv.additional_charges),
        "cgst_total": str(inv.cgst_total),
        "sgst_total": str(inv.sgst_total),
        "igst_total": str(inv.igst_total),
        "tax_total": str(inv.tax_total),
        "grand_total": str(inv.grand_total),
        "amount_paid": str(inv.amount_paid),
        "outstanding_amount": str(inv.outstanding_amount),
        "payment_status": inv.payment_status,
        "status": inv.status,
        "cancellation_reason": inv.cancellation_reason,
        "items": [
            {
                "id": it.id,
                "product_id": it.product_id,
                "description": it.description,
                "hsn_sac": it.hsn_sac,
                "quantity": it.quantity,
                "unit_price": str(it.unit_price),
                "discount_amount": str(it.discount_amount),
                "taxable_value": str(it.taxable_value),
                "gst_rate": str(it.gst_rate),
                "cgst_amount": str(it.cgst_amount),
                "sgst_amount": str(it.sgst_amount),
                "igst_amount": str(it.igst_amount),
                "line_total": str(it.line_total),
            }
            for it in inv.items
        ],
    }


@router.get("")
def list_invoices(
    q: Optional[str] = None,
    cu: CurrentUser = Depends(require_permission("pos:operate")),
    db: Session = Depends(get_db),
):
    stmt = (
        select(Invoice, Customer.full_name)
        .join(Customer, Customer.id == Invoice.customer_id)
        .where(Invoice.store_id == cu.store_id)
    )
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Invoice.invoice_number.ilike(like), Customer.full_name.ilike(like), Customer.mobile.ilike(like)))
    rows = db.execute(stmt.order_by(Invoice.invoice_date.desc())).all()
    return [_serialize_invoice(inv, cname) for inv, cname in rows]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_invoice(
    payload: InvoiceCreate,
    cu: CurrentUser = Depends(require_permission("pos:operate")),
    db: Session = Depends(get_db),
):
    if payload.idempotency_key:
        existing_pay = db.execute(
            select(Payment).where(Payment.store_id == cu.store_id, Payment.idempotency_key == payload.idempotency_key)
        ).scalar_one_or_none()
        if existing_pay and existing_pay.invoice_id:
            inv_existing = db.get(Invoice, existing_pay.invoice_id)
            cust_ex = db.get(Customer, inv_existing.customer_id) if inv_existing else None
            if inv_existing:
                return _serialize_invoice(inv_existing, cust_ex.full_name if cust_ex else "")

    cust = db.get(Customer, payload.customer_id)
    if not cust or cust.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Customer not found.")

    st = db.execute(select(StoreSetting).where(StoreSetting.store_id == cu.store_id)).scalar_one_or_none()
    inv_num = next_sequence_number(db, cu.store_id, "INVOICE", st.invoice_prefix if st else "INV")

    inv = Invoice(
        id=str(uuid.uuid4()),
        store_id=cu.store_id,
        invoice_number=inv_num,
        customer_id=cust.id,
        order_id=payload.order_id,
        supply_type=payload.supply_type,
        additional_charges=d2(payload.additional_charges),
        created_by=cu.user.id,
    )
    db.add(inv)
    db.flush()

    order = db.get(Order, payload.order_id) if payload.order_id else None
    sub = Decimal("0.00")
    disc = Decimal("0.00")
    cgst = Decimal("0.00")
    sgst = Decimal("0.00")
    igst = Decimal("0.00")
    tax_tot = Decimal("0.00")
    est_cost = Decimal("0.00")
    gross_lines_total = Decimal("0.00")

    for line in payload.items:
        prod = db.get(Product, line.product_id) if line.product_id else None
        unit_price = line.unit_price if line.unit_price is not None else (prod.selling_price if prod else Decimal("0.00"))
        cost_price = prod.purchase_price if prod else Decimal("0.00")
        tc = db.get(TaxCategory, prod.tax_category_id) if (prod and prod.tax_category_id) else None
        gst_rate = line.tax_rate if line.tax_rate is not None else (tc.gst_rate if tc else Decimal("12.00"))
        hsn = tc.hsn_sac if tc else "9003"

        calc = compute_line_tax(
            quantity=line.quantity,
            unit_price=unit_price,
            discount_amount=line.discount_amount,
            gst_rate=gst_rate,
            supply_type=payload.supply_type,
        )
        sub += calc.taxable_value
        disc += calc.discount_amount
        cgst += calc.cgst_amount
        sgst += calc.sgst_amount
        igst += calc.igst_amount
        tax_tot += calc.tax_total
        gross_lines_total += calc.line_total
        est_cost += d2(cost_price * Decimal(line.quantity))

        db.add(
            InvoiceItem(
                id=str(uuid.uuid4()),
                invoice_id=inv.id,
                product_id=prod.id if prod else None,
                description=line.description,
                hsn_sac=hsn,
                quantity=line.quantity,
                unit_price=d2(unit_price),
                cost_price=d2(cost_price),
                discount_amount=calc.discount_amount,
                taxable_value=calc.taxable_value,
                gst_rate=calc.gst_rate,
                cgst_amount=calc.cgst_amount,
                sgst_amount=calc.sgst_amount,
                igst_amount=calc.igst_amount,
                line_total=calc.line_total,
            )
        )

        # Deduct stock atomically; release order reservation if tied to an order item
        if prod:
            if order:
                for oi in order.items:
                    if oi.product_id == prod.id and oi.inventory_reserved:
                        inv_rec = db.execute(
                            select(Inventory).where(Inventory.store_id == cu.store_id, Inventory.product_id == prod.id)
                        ).scalar_one_or_none()
                        if inv_rec:
                            inv_rec.quantity_reserved = max(0, inv_rec.quantity_reserved - oi.quantity)
                        oi.inventory_reserved = False
            adjust_stock_atomic(
                db,
                store_id=cu.store_id,
                product_id=prod.id,
                quantity_delta=-line.quantity,
                movement_type="SALE",
                reason=f"Billed on Invoice {inv_num}",
                user_id=cu.user.id,
                reference_type="invoice",
                reference_id=inv.id,
                allow_negative_override=payload.allow_negative_stock_override and cu.has_role("OWNER", "MANAGER", "INVENTORY_MANAGER"),
            )

    extra_discount = Decimal("0.00")
    if payload.coupon_code:
        cp = db.execute(
            select(Coupon).where(Coupon.store_id == cu.store_id, Coupon.code == payload.coupon_code.strip().upper(), Coupon.is_active.is_(True))
        ).scalar_one_or_none()
        if not cp:
            raise HTTPException(status_code=400, detail="Invalid or inactive coupon code.")
        if gross_lines_total < cp.min_order_amount:
            raise HTTPException(status_code=400, detail=f"Minimum amount ₹{cp.min_order_amount:.2f} required for coupon {cp.code}.")
        if cp.discount_type == "PERCENT":
            extra_discount = d2(gross_lines_total * cp.discount_value / Decimal("100.00"))
            if cp.max_discount_amount:
                extra_discount = min(extra_discount, cp.max_discount_amount)
        else:
            extra_discount = min(d2(cp.discount_value), gross_lines_total)
        cp.times_used += 1
        inv.coupon_code = cp.code

    loyalty_discount = Decimal("0.00")
    if payload.redeem_loyalty_points > Decimal("0.00") and (not st or st.enable_loyalty):
        la = cust.loyalty_account
        if not la or la.points_balance < payload.redeem_loyalty_points:
            raise HTTPException(status_code=400, detail="Insufficient loyalty points balance.")
        pt_val = st.loyalty_point_value_inr if st else Decimal("1.00")
        loyalty_discount = min(d2(payload.redeem_loyalty_points * pt_val), gross_lines_total - extra_discount)
        la.points_balance -= payload.redeem_loyalty_points
        la.lifetime_redeemed += payload.redeem_loyalty_points
        inv.loyalty_points_redeemed = payload.redeem_loyalty_points
        db.add(
            LoyaltyTransaction(
                id=str(uuid.uuid4()),
                store_id=cu.store_id,
                loyalty_account_id=la.id,
                customer_id=cust.id,
                txn_type="REDEEM",
                points=-payload.redeem_loyalty_points,
                reference_type="invoice",
                reference_id=inv.id,
                notes=f"Redeemed on Invoice {inv_num}",
                created_by=cu.user.id,
            )
        )

    grand_total = max(Decimal("0.00"), d2(gross_lines_total + inv.additional_charges - extra_discount - loyalty_discount))
    inv.subtotal_taxable = sub
    inv.discount_total = d2(disc + extra_discount + loyalty_discount)
    inv.cgst_total = cgst
    inv.sgst_total = sgst
    inv.igst_total = igst
    inv.tax_total = tax_tot
    inv.grand_total = grand_total
    inv.estimated_cost_total = est_cost

    # Collect split/mixed payments + count prior order advance if linked
    paid_now = Decimal("0.00")
    for idx, pl in enumerate(payload.payments):
        rcpt_num = next_sequence_number(db, cu.store_id, "PAYMENT", "RCPT")
        idem = f"{payload.idempotency_key}:{idx}" if payload.idempotency_key else f"inv:{inv.id}:{idx}"
        p = Payment(
            id=str(uuid.uuid4()),
            store_id=cu.store_id,
            receipt_number=rcpt_num,
            customer_id=cust.id,
            invoice_id=inv.id,
            order_id=inv.order_id,
            payment_method=pl.payment_method,
            payment_kind="PAYMENT",
            amount=d2(pl.amount),
            reference_no=pl.reference_no,
            idempotency_key=idem,
            received_by=cu.user.id,
        )
        db.add(p)
        db.flush()
        db.add(PaymentAllocation(id=str(uuid.uuid4()), payment_id=p.id, invoice_id=inv.id, order_id=inv.order_id, allocated_amount=d2(pl.amount)))
        paid_now += d2(pl.amount)

    prior_advance = order.advance_paid if order else Decimal("0.00")
    effective_paid = min(grand_total, d2(paid_now + prior_advance))
    inv.amount_paid = effective_paid
    inv.outstanding_amount = max(Decimal("0.00"), d2(grand_total - effective_paid))
    inv.payment_status = "PAID" if inv.outstanding_amount == Decimal("0.00") else ("PARTIAL" if effective_paid > Decimal("0.00") else "UNPAID")

    if order:
        order.advance_paid = effective_paid
        order.balance_due = inv.outstanding_amount

    # Award loyalty points for eligible net amount
    if (not st or st.enable_loyalty) and cust.loyalty_account and grand_total > Decimal("0.00"):
        earn_rate = st.loyalty_earn_per_100_inr if st else Decimal("1.00")
        pts = d2((grand_total / Decimal("100.00")) * earn_rate)
        if pts > Decimal("0.00"):
            cust.loyalty_account.points_balance += pts
            cust.loyalty_account.lifetime_earned += pts
            db.add(
                LoyaltyTransaction(
                    id=str(uuid.uuid4()),
                    store_id=cu.store_id,
                    loyalty_account_id=cust.loyalty_account.id,
                    customer_id=cust.id,
                    txn_type="EARN",
                    points=pts,
                    reference_type="invoice",
                    reference_id=inv.id,
                    notes=f"Earned on Invoice {inv_num}",
                    created_by=cu.user.id,
                )
            )

    db.flush()
    db.refresh(inv)
    store = db.get(Store, cu.store_id)
    if store:
        pdf_bytes = build_invoice_pdf(inv, store, cust, thermal=False)
        res = storage_service.save_bytes(f"invoices/{cu.store_id}/{inv.invoice_number}.pdf", pdf_bytes)
        inv.pdf_storage_key = res["storage_key"]

    create_notification(
        db,
        store_id=cu.store_id,
        target_role="OWNER",
        title=f"Invoice Issued: {inv_num}",
        message=f"{cust.full_name} · Grand Total ₹{grand_total:.2f} · Status: {inv.payment_status}",
        severity="INFO",
        entity_type="invoice",
        entity_id=inv.id,
    )
    record_audit_log(
        db,
        store_id=cu.store_id,
        user_id=cu.user.id,
        action="INVOICE_CREATED",
        entity_type="invoice",
        entity_id=inv.id,
        details={"invoice_number": inv_num, "grand_total": str(grand_total), "paid": str(effective_paid)},
    )
    db.commit()
    db.refresh(inv)
    return _serialize_invoice(inv, cust.full_name)


@router.get("/{invoice_id}/pdf")
def download_invoice_pdf(
    invoice_id: str,
    thermal: bool = False,
    cu: CurrentUser = Depends(require_permission("pos:operate")),
    db: Session = Depends(get_db),
):
    inv = db.get(Invoice, invoice_id)
    if not inv or inv.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Invoice not found.")
    store = db.get(Store, cu.store_id)
    cust = db.get(Customer, inv.customer_id)
    pdf_bytes = build_invoice_pdf(inv, store, cust, thermal=thermal)  # type: ignore[arg-type]
    suffix = "thermal" if thermal else "a4"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{inv.invoice_number}-{suffix}.pdf"'},
    )


@router.post("/{invoice_id}/cancel")
def cancel_invoice(
    invoice_id: str,
    payload: InvoiceCancelRequest,
    cu: CurrentUser = Depends(require_permission("invoices:cancel")),
    db: Session = Depends(get_db),
):
    inv = db.get(Invoice, invoice_id)
    if not inv or inv.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Invoice not found.")
    if inv.status == "CANCELLED":
        raise HTTPException(status_code=400, detail="Invoice is already cancelled.")

    cn_num = next_sequence_number(db, cu.store_id, "CREDIT_NOTE", "CN")
    cn = CreditNote(
        id=str(uuid.uuid4()),
        store_id=cu.store_id,
        credit_note_number=cn_num,
        invoice_id=inv.id,
        customer_id=inv.customer_id,
        amount=inv.grand_total,
        reason=payload.reason,
        issued_by=cu.user.id,
    )
    db.add(cn)
    db.flush()

    inv.status = "CANCELLED"
    inv.payment_status = "REFUNDED" if payload.refund_amount > 0 else "CANCELLED"
    inv.cancellation_reason = payload.reason
    inv.outstanding_amount = Decimal("0.00")

    # Restock billed items
    for item in inv.items:
        if item.product_id:
            adjust_stock_atomic(
                db,
                store_id=cu.store_id,
                product_id=item.product_id,
                quantity_delta=item.quantity,
                movement_type="RETURN",
                reason=f"Restocked via Credit Note {cn_num} for cancelled Invoice {inv.invoice_number}",
                user_id=cu.user.id,
                reference_type="credit_note",
                reference_id=cn.id,
            )

    # Reverse earned loyalty points for cancelled invoice
    earned = db.execute(
        select(LoyaltyTransaction).where(
            LoyaltyTransaction.reference_type == "invoice",
            LoyaltyTransaction.reference_id == inv.id,
            LoyaltyTransaction.txn_type == "EARN",
        )
    ).scalars().all()
    for lt in earned:
        la = db.get(LoyaltyAccount, lt.loyalty_account_id)
        if la:
            la.points_balance = max(Decimal("0.00"), la.points_balance - lt.points)
            db.add(
                LoyaltyTransaction(
                    id=str(uuid.uuid4()),
                    store_id=cu.store_id,
                    loyalty_account_id=la.id,
                    customer_id=inv.customer_id,
                    txn_type="REVERSAL",
                    points=-lt.points,
                    reference_type="credit_note",
                    reference_id=cn.id,
                    notes=f"Reversed earned points due to cancelled Invoice {inv.invoice_number}",
                    created_by=cu.user.id,
                )
            )

    refund_id = None
    if payload.refund_amount > Decimal("0.00"):
        ref_num = next_sequence_number(db, cu.store_id, "REFUND", "REF")
        rf = Refund(
            id=str(uuid.uuid4()),
            store_id=cu.store_id,
            refund_number=ref_num,
            invoice_id=inv.id,
            credit_note_id=cn.id,
            customer_id=inv.customer_id,
            amount=min(d2(payload.refund_amount), inv.amount_paid),
            refund_method=payload.refund_method,
            reason=payload.reason,
            processed_by=cu.user.id,
        )
        db.add(rf)
        db.flush()
        refund_id = rf.id

    record_audit_log(
        db,
        store_id=cu.store_id,
        user_id=cu.user.id,
        action="INVOICE_CANCELLED_CREDIT_NOTE",
        entity_type="invoice",
        entity_id=inv.id,
        details={"credit_note_number": cn_num, "reason": payload.reason, "refund_amount": str(payload.refund_amount)},
    )
    db.commit()
    return {"invoice_id": inv.id, "status": inv.status, "credit_note_number": cn_num, "refund_id": refund_id}

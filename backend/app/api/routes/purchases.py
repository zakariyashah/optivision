from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permission
from app.api.routes.inventory import adjust_stock_atomic
from app.core.audit import record_audit_log
from app.core.database import get_db
from app.models.core import StoreSetting
from app.models.inventory import (
    GoodsReceipt,
    GoodsReceiptItem,
    Product,
    PurchaseOrder,
    PurchaseOrderItem,
    PurchaseReturn,
    Supplier,
    SupplierInvoice,
)
from app.schemas.inventory import GoodsReceiptCreate, PurchaseOrderCreate, PurchaseReturnCreate
from app.services.automation_engine import trigger_workflow_event
from app.services.numbering import next_sequence_number
from app.services.tax import d2

router = APIRouter(prefix="/purchases", tags=["Purchases"])


@router.get("/orders")
def list_purchase_orders(cu: CurrentUser = Depends(require_permission("purchases:manage")), db: Session = Depends(get_db)):
    pos = db.execute(select(PurchaseOrder).where(PurchaseOrder.store_id == cu.store_id).order_by(PurchaseOrder.created_at.desc())).scalars().all()
    sups = {s.id: s.company_name for s in db.execute(select(Supplier).where(Supplier.store_id == cu.store_id)).scalars().all()}
    prods = {p.id: p.name for p in db.execute(select(Product).where(Product.store_id == cu.store_id)).scalars().all()}
    return [
        {
            "id": po.id,
            "po_number": po.po_number,
            "supplier_id": po.supplier_id,
            "supplier_name": sups.get(po.supplier_id, "-"),
            "status": po.status,
            "order_date": po.order_date.isoformat(),
            "expected_date": po.expected_date.isoformat() if po.expected_date else None,
            "total_amount": str(po.total_amount),
            "items": [
                {
                    "id": it.id,
                    "product_id": it.product_id,
                    "product_name": prods.get(it.product_id, "-"),
                    "ordered_qty": it.ordered_qty,
                    "received_qty": it.received_qty,
                    "unit_cost": str(it.unit_cost),
                    "line_total": str(it.line_total),
                }
                for it in po.items
            ],
        }
        for po in pos
    ]


@router.post("/orders", status_code=status.HTTP_201_CREATED)
def create_purchase_order(
    payload: PurchaseOrderCreate,
    cu: CurrentUser = Depends(require_permission("purchases:manage")),
    db: Session = Depends(get_db),
):
    sup = db.get(Supplier, payload.supplier_id)
    if not sup or sup.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Supplier not found.")
    st = db.execute(select(StoreSetting).where(StoreSetting.store_id == cu.store_id)).scalar_one_or_none()
    po_num = next_sequence_number(db, cu.store_id, "PO", st.po_prefix if st else "PO")

    po = PurchaseOrder(
        id=str(uuid.uuid4()),
        store_id=cu.store_id,
        po_number=po_num,
        supplier_id=sup.id,
        status="DRAFT",
        order_date=payload.order_date,
        expected_date=payload.expected_date,
        notes=payload.notes,
        created_by=cu.user.id,
    )
    db.add(po)
    db.flush()

    subtotal = Decimal("0.00")
    tax_total = Decimal("0.00")
    for item in payload.items:
        prod = db.get(Product, item.product_id)
        if not prod or prod.store_id != cu.store_id:
            raise HTTPException(status_code=404, detail=f"Product {item.product_id} not found.")
        base = d2(Decimal(item.ordered_qty) * item.unit_cost)
        tax = d2(base * item.tax_rate / Decimal("100.00"))
        lt = d2(base + tax)
        subtotal += base
        tax_total += tax
        db.add(
            PurchaseOrderItem(
                id=str(uuid.uuid4()),
                purchase_order_id=po.id,
                product_id=prod.id,
                ordered_qty=item.ordered_qty,
                unit_cost=item.unit_cost,
                tax_rate=item.tax_rate,
                line_total=lt,
            )
        )
    po.subtotal = subtotal
    po.tax_amount = tax_total
    po.total_amount = d2(subtotal + tax_total)
    record_audit_log(db, store_id=cu.store_id, user_id=cu.user.id, action="PO_CREATED", entity_type="purchase_order", entity_id=po.id)
    db.commit()
    return {"id": po.id, "po_number": po.po_number, "total_amount": str(po.total_amount)}


@router.post("/orders/{po_id}/send")
def send_purchase_order(
    po_id: str,
    cu: CurrentUser = Depends(require_permission("purchases:manage")),
    db: Session = Depends(get_db),
):
    po = db.get(PurchaseOrder, po_id)
    if not po or po.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Purchase order not found.")
    if po.status != "DRAFT":
        raise HTTPException(status_code=400, detail="Only DRAFT purchase orders can be marked SENT.")
    po.status = "SENT"
    db.commit()
    return {"id": po.id, "status": po.status}


@router.post("/receipts", status_code=status.HTTP_201_CREATED)
def receive_goods(
    payload: GoodsReceiptCreate,
    cu: CurrentUser = Depends(require_permission("purchases:manage")),
    db: Session = Depends(get_db),
):
    # Prevent duplicate stock additions from repeated receipt submissions
    existing_grn = db.execute(
        select(GoodsReceipt).where(
            GoodsReceipt.store_id == cu.store_id,
            GoodsReceipt.idempotency_key == payload.idempotency_key,
        )
    ).scalar_one_or_none()
    if existing_grn:
        return {"id": existing_grn.id, "grn_number": existing_grn.grn_number, "status": existing_grn.status, "duplicate": True}

    po = db.get(PurchaseOrder, payload.purchase_order_id)
    if not po or po.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Purchase order not found.")
    if po.status == "CANCELLED":
        raise HTTPException(status_code=400, detail="Cannot receive goods on a cancelled purchase order.")

    grn_num = next_sequence_number(db, cu.store_id, "GRN", "GRN")
    accepted_flag = payload.quantity_verified and payload.quality_verified
    grn = GoodsReceipt(
        id=str(uuid.uuid4()),
        store_id=cu.store_id,
        grn_number=grn_num,
        purchase_order_id=po.id,
        supplier_id=po.supplier_id,
        idempotency_key=payload.idempotency_key,
        quantity_verified=payload.quantity_verified,
        quality_verified=payload.quality_verified,
        status="ACCEPTED" if accepted_flag else "REJECTED",
        notes=payload.notes,
        received_by=cu.user.id,
    )
    db.add(grn)
    db.flush()

    payable_delta = Decimal("0.00")
    po_items_by_id = {it.id: it for it in po.items}
    for row in payload.items:
        poi = po_items_by_id.get(row.po_item_id)
        if not poi:
            raise HTTPException(status_code=404, detail=f"PO item {row.po_item_id} not found on PO {po.po_number}.")
        remaining = poi.ordered_qty - poi.received_qty
        if row.accepted_qty > remaining:
            raise HTTPException(
                status_code=400,
                detail=f"Cannot accept {row.accepted_qty} units; only {remaining} remaining on PO line.",
            )
        db.add(
            GoodsReceiptItem(
                id=str(uuid.uuid4()),
                goods_receipt_id=grn.id,
                po_item_id=poi.id,
                product_id=poi.product_id,
                accepted_qty=row.accepted_qty,
                rejected_qty=row.rejected_qty,
                unit_cost=poi.unit_cost,
            )
        )
        # Inventory increases ONLY when goods are received AND verified/accepted
        if accepted_flag and row.accepted_qty > 0:
            poi.received_qty += row.accepted_qty
            adjust_stock_atomic(
                db,
                store_id=cu.store_id,
                product_id=poi.product_id,
                quantity_delta=row.accepted_qty,
                movement_type="PURCHASE",
                reason=f"Goods received via {grn_num} (PO {po.po_number})",
                user_id=cu.user.id,
                reference_type="goods_receipt",
                reference_id=grn.id,
            )
            line_base = d2(Decimal(row.accepted_qty) * poi.unit_cost)
            line_tax = d2(line_base * poi.tax_rate / Decimal("100.00"))
            payable_delta += d2(line_base + line_tax)

    if accepted_flag and payable_delta > Decimal("0.00"):
        all_received = all(it.received_qty >= it.ordered_qty for it in po.items)
        po.status = "RECEIVED" if all_received else "PARTIAL"
        sup = db.get(Supplier, po.supplier_id)
        if sup:
            sup.outstanding_balance += payable_delta
        inv_num = payload.supplier_invoice_number or f"SUPINV-{grn_num}"
        db.add(
            SupplierInvoice(
                id=str(uuid.uuid4()),
                store_id=cu.store_id,
                supplier_id=po.supplier_id,
                goods_receipt_id=grn.id,
                invoice_number=inv_num,
                invoice_date=date.today(),
                total_amount=payable_delta,
            )
        )
        trigger_workflow_event(
            db,
            store_id=cu.store_id,
            workflow_code="PURCHASE_RECEIVED",
            event_name="purchase.goods_received",
            idempotency_key=f"grn:{grn.id}",
            payload={"grn_id": grn.id, "grn_number": grn_num, "po_number": po.po_number, "payable": str(payable_delta)},
            summary=f"Goods Receipt {grn_num} accepted for PO {po.po_number} (Payable ₹{payable_delta:.2f})",
            triggered_by=cu.user.id,
        )

    record_audit_log(db, store_id=cu.store_id, user_id=cu.user.id, action="GRN_RECORDED", entity_type="goods_receipt", entity_id=grn.id)
    db.commit()
    return {"id": grn.id, "grn_number": grn_num, "status": grn.status, "payable_added": str(payable_delta), "duplicate": False}


@router.post("/returns", status_code=status.HTTP_201_CREATED)
def create_purchase_return(
    payload: PurchaseReturnCreate,
    cu: CurrentUser = Depends(require_permission("purchases:manage")),
    db: Session = Depends(get_db),
):
    sup = db.get(Supplier, payload.supplier_id)
    if not sup or sup.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Supplier not found.")
    adjust_stock_atomic(
        db,
        store_id=cu.store_id,
        product_id=payload.product_id,
        quantity_delta=-payload.quantity,
        movement_type="RETURN",
        reason=f"Purchase return to {sup.company_name}: {payload.reason}",
        user_id=cu.user.id,
        reference_type="supplier",
        reference_id=sup.id,
    )
    pr = PurchaseReturn(
        id=str(uuid.uuid4()),
        store_id=cu.store_id,
        supplier_id=sup.id,
        product_id=payload.product_id,
        quantity=payload.quantity,
        credit_amount=payload.credit_amount,
        reason=payload.reason,
        created_by=cu.user.id,
    )
    db.add(pr)
    sup.outstanding_balance = max(Decimal("0.00"), sup.outstanding_balance - payload.credit_amount)
    db.commit()
    return {"id": pr.id, "supplier_balance": str(sup.outstanding_balance)}

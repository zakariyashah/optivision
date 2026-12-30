from __future__ import annotations

import uuid
from datetime import datetime, timezone
from decimal import Decimal
from typing import Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permission
from app.core.audit import record_audit_log
from app.core.database import get_db
from app.models.core import Store, StoreSetting, TaxCategory
from app.models.crm import Customer, Prescription
from app.models.inventory import Inventory, Product, StockMovement
from app.models.sales import (
    LaboratoryOrder,
    Order,
    OrderItem,
    OrderStatusHistory,
    Payment,
    PaymentAllocation,
    Quotation,
)
from app.schemas.sales import OrderCreate, OrderStatusTransition
from app.services.automation_engine import trigger_workflow_event
from app.services.numbering import next_sequence_number
from app.services.realtime import create_notification
from app.services.tax import compute_line_tax, d2
from app.services.whatsapp_service import send_whatsapp_message

router = APIRouter(prefix="/orders", tags=["Optical Orders"])

ORDER_STATUSES = [
    "QUOTATION",
    "CONFIRMED",
    "ADVANCE_PAYMENT",
    "PROCESSING",
    "LABORATORY_ORDER",
    "RECEIVED",
    "QUALITY_CHECK",
    "READY_FOR_PICKUP",
    "DELIVERED",
    "COMPLETED",
]

ALLOWED_TRANSITIONS = {
    "QUOTATION": {"CONFIRMED", "CANCELLED"},
    "CONFIRMED": {"ADVANCE_PAYMENT", "PROCESSING", "LABORATORY_ORDER", "CANCELLED"},
    "ADVANCE_PAYMENT": {"PROCESSING", "LABORATORY_ORDER", "CANCELLED"},
    "PROCESSING": {"LABORATORY_ORDER", "RECEIVED", "QUALITY_CHECK", "CANCELLED"},
    "LABORATORY_ORDER": {"RECEIVED", "QUALITY_CHECK", "CANCELLED"},
    "RECEIVED": {"QUALITY_CHECK", "CANCELLED"},
    "QUALITY_CHECK": {"READY_FOR_PICKUP", "PROCESSING", "CANCELLED"},
    "READY_FOR_PICKUP": {"DELIVERED", "COMPLETED", "CANCELLED"},
    "DELIVERED": {"COMPLETED"},
    "COMPLETED": set(),
    "CANCELLED": set(),
}


def _reserve_order_inventory(db: Session, order: Order, user_id: str) -> None:
    for item in order.items:
        if item.product_id and not item.inventory_reserved:
            inv = db.execute(
                select(Inventory).where(Inventory.store_id == order.store_id, Inventory.product_id == item.product_id)
            ).scalar_one_or_none()
            prod = db.get(Product, item.product_id)
            if inv and prod:
                if inv.quantity_available < item.quantity:
                    raise HTTPException(
                        status_code=409,
                        detail=f"Insufficient available stock to reserve {prod.name} (available: {inv.quantity_available}).",
                    )
                inv.quantity_reserved += item.quantity
                item.inventory_reserved = True
                db.add(
                    StockMovement(
                        id=str(uuid.uuid4()),
                        store_id=order.store_id,
                        product_id=prod.id,
                        movement_type="RESERVE",
                        previous_quantity=inv.quantity_on_hand,
                        quantity_changed=0,
                        new_quantity=inv.quantity_on_hand,
                        reason=f"Reserved {item.quantity} unit(s) for Order {order.order_number}",
                        reference_type="order",
                        reference_id=order.id,
                        user_id=user_id,
                    )
                )


def _release_order_inventory(db: Session, order: Order, user_id: str) -> None:
    for item in order.items:
        if item.product_id and item.inventory_reserved:
            inv = db.execute(
                select(Inventory).where(Inventory.store_id == order.store_id, Inventory.product_id == item.product_id)
            ).scalar_one_or_none()
            if inv:
                inv.quantity_reserved = max(0, inv.quantity_reserved - item.quantity)
                item.inventory_reserved = False
                db.add(
                    StockMovement(
                        id=str(uuid.uuid4()),
                        store_id=order.store_id,
                        product_id=item.product_id,
                        movement_type="RELEASE",
                        previous_quantity=inv.quantity_on_hand,
                        quantity_changed=0,
                        new_quantity=inv.quantity_on_hand,
                        reason=f"Released reservation from cancelled Order {order.order_number}",
                        reference_type="order",
                        reference_id=order.id,
                        user_id=user_id,
                    )
                )


def _serialize_order(o: Order, cust_name: str = "") -> dict:
    now = datetime.now(timezone.utc)
    changed_at = o.status_changed_at.replace(tzinfo=timezone.utc) if o.status_changed_at.tzinfo is None else o.status_changed_at
    hours_in_status = round((now - changed_at).total_seconds() / 3600, 1)
    today = datetime.now(ZoneInfo("Asia/Kolkata")).date()
    overdue = bool(
        o.expected_completion_date
        and o.expected_completion_date < today
        and o.status not in ("READY_FOR_PICKUP", "DELIVERED", "COMPLETED", "CANCELLED")
    )
    return {
        "id": o.id,
        "order_number": o.order_number,
        "customer_id": o.customer_id,
        "customer_name": cust_name,
        "prescription_id": o.prescription_id,
        "order_type": o.order_type,
        "frame_product_id": o.frame_product_id,
        "lens_product_id": o.lens_product_id,
        "lens_specifications": o.lens_specifications,
        "lens_coating": o.lens_coating,
        "lens_index": o.lens_index,
        "tint": o.tint,
        "quantity": o.quantity,
        "supplier_id": o.supplier_id,
        "assigned_employee_id": o.assigned_employee_id,
        "status": o.status,
        "status_changed_at": o.status_changed_at.isoformat(),
        "hours_in_current_status": hours_in_status,
        "order_date": o.order_date.isoformat(),
        "expected_completion_date": o.expected_completion_date.isoformat() if o.expected_completion_date else None,
        "is_overdue": o.is_overdue or overdue,
        "qc_passed": o.qc_passed,
        "qc_notes": o.qc_notes,
        "subtotal": str(o.subtotal),
        "discount_amount": str(o.discount_amount),
        "tax_amount": str(o.tax_amount),
        "total_amount": str(o.total_amount),
        "advance_paid": str(o.advance_paid),
        "balance_due": str(o.balance_due),
        "cancellation_reason": o.cancellation_reason,
        "notes": o.notes,
        "items": [
            {
                "id": it.id,
                "product_id": it.product_id,
                "item_role": it.item_role,
                "description": it.description,
                "quantity": it.quantity,
                "unit_price": str(it.unit_price),
                "tax_rate": str(it.tax_rate),
                "line_total": str(it.line_total),
                "inventory_reserved": it.inventory_reserved,
            }
            for it in o.items
        ],
        "status_history": [
            {
                "id": h.id,
                "from_status": h.from_status,
                "to_status": h.to_status,
                "notes": h.notes,
                "changed_at": h.changed_at.isoformat(),
            }
            for h in o.status_history
        ],
        "laboratory_orders": [
            {
                "id": lo.id,
                "supplier_id": lo.supplier_id,
                "lab_reference": lo.lab_reference,
                "status": lo.status,
                "sent_at": lo.sent_at.isoformat() if lo.sent_at else None,
                "received_at": lo.received_at.isoformat() if lo.received_at else None,
            }
            for lo in o.laboratory_orders
        ],
    }


@router.get("")
def list_orders(
    status_filter: Optional[str] = None,
    overdue_only: bool = False,
    cu: CurrentUser = Depends(require_permission("orders:view")),
    db: Session = Depends(get_db),
):
    stmt = (
        select(Order, Customer.full_name)
        .join(Customer, Customer.id == Order.customer_id)
        .where(Order.store_id == cu.store_id)
    )
    if status_filter:
        stmt = stmt.where(Order.status == status_filter)
    rows = db.execute(stmt.order_by(Order.created_at.desc())).all()
    items = [_serialize_order(o, cname) for o, cname in rows]
    if overdue_only:
        items = [x for x in items if x["is_overdue"]]
    return items


@router.get("/{order_id}")
def get_order(
    order_id: str,
    cu: CurrentUser = Depends(require_permission("orders:view")),
    db: Session = Depends(get_db),
):
    o = db.get(Order, order_id)
    if not o or o.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Order not found.")
    cust = db.get(Customer, o.customer_id)
    return _serialize_order(o, cust.full_name if cust else "")


@router.post("", status_code=status.HTTP_201_CREATED)
def create_order(
    payload: OrderCreate,
    cu: CurrentUser = Depends(require_permission("orders:manage")),
    db: Session = Depends(get_db),
):
    cust = db.get(Customer, payload.customer_id)
    if not cust or cust.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Customer not found.")

    rx = db.get(Prescription, payload.prescription_id) if payload.prescription_id else None
    st = db.execute(select(StoreSetting).where(StoreSetting.store_id == cu.store_id)).scalar_one_or_none()
    ord_num = next_sequence_number(db, cu.store_id, "ORDER", st.order_prefix if st else "ORD")

    # Build order items from explicit items or frame/lens references
    input_items = list(payload.items)
    if not input_items:
        if payload.frame_product_id:
            fp = db.get(Product, payload.frame_product_id)
            if not fp:
                raise HTTPException(status_code=404, detail="Frame product not found.")
            input_items.append(
                type("Item", (), {
                    "product_id": fp.id, "item_role": "FRAME", "description": fp.name,
                    "quantity": payload.quantity, "unit_price": fp.selling_price,
                    "discount_amount": Decimal("0.00"), "tax_rate": None,
                })()
            )
        if payload.lens_product_id:
            lp = db.get(Product, payload.lens_product_id)
            if not lp:
                raise HTTPException(status_code=404, detail="Lens product not found.")
            input_items.append(
                type("Item", (), {
                    "product_id": lp.id, "item_role": "LENS", "description": lp.name,
                    "quantity": payload.quantity, "unit_price": lp.selling_price,
                    "discount_amount": Decimal("0.00"), "tax_rate": None,
                })()
            )
    if not input_items:
        raise HTTPException(status_code=400, detail="Order must include at least one frame, lens, or custom line item.")

    initial_status = "CONFIRMED" if payload.confirm_immediately else "QUOTATION"
    if payload.advance_payment_amount > Decimal("0.00") and payload.confirm_immediately:
        initial_status = "ADVANCE_PAYMENT"

    order = Order(
        id=str(uuid.uuid4()),
        store_id=cu.store_id,
        order_number=ord_num,
        customer_id=cust.id,
        prescription_id=rx.id if rx else None,
        prescription_version_id=rx.latest_version_id if rx else None,
        quotation_id=payload.quotation_id,
        order_type=payload.order_type,
        frame_product_id=payload.frame_product_id,
        lens_product_id=payload.lens_product_id,
        lens_specifications=payload.lens_specifications,
        lens_coating=payload.lens_coating,
        lens_index=payload.lens_index,
        tint=payload.tint,
        quantity=payload.quantity,
        supplier_id=payload.supplier_id,
        assigned_employee_id=payload.assigned_employee_id or cu.user.id,
        status=initial_status,
        expected_completion_date=payload.expected_completion_date,
        notes=payload.notes,
        created_by=cu.user.id,
    )
    db.add(order)
    db.flush()

    if payload.quotation_id:
        q = db.get(Quotation, payload.quotation_id)
        if q:
            q.status = "CONVERTED"

    sub = Decimal("0.00")
    disc = Decimal("0.00")
    tax = Decimal("0.00")
    tot = Decimal("0.00")

    for line in input_items:
        prod = db.get(Product, line.product_id) if line.product_id else None
        unit_price = line.unit_price if line.unit_price is not None else (prod.selling_price if prod else Decimal("0.00"))
        cost_price = prod.purchase_price if prod else Decimal("0.00")
        gst_rate = line.tax_rate
        if gst_rate is None and prod and prod.tax_category_id:
            tc = db.get(TaxCategory, prod.tax_category_id)
            gst_rate = tc.gst_rate if tc else Decimal("12.00")
        elif gst_rate is None:
            gst_rate = Decimal("12.00")

        calc = compute_line_tax(
            quantity=line.quantity,
            unit_price=unit_price,
            discount_amount=line.discount_amount,
            gst_rate=gst_rate,
        )
        sub += calc.taxable_value
        disc += calc.discount_amount
        tax += calc.tax_total
        tot += calc.line_total
        db.add(
            OrderItem(
                id=str(uuid.uuid4()),
                order_id=order.id,
                product_id=prod.id if prod else None,
                item_role=line.item_role,
                description=line.description,
                quantity=line.quantity,
                unit_price=d2(unit_price),
                cost_price=cost_price,
                discount_amount=calc.discount_amount,
                tax_rate=calc.gst_rate,
                tax_amount=calc.tax_total,
                line_total=calc.line_total,
            )
        )

    db.flush()
    db.refresh(order)

    order.subtotal = sub
    order.discount_amount = disc
    order.tax_amount = tax
    order.total_amount = tot
    advance = min(d2(payload.advance_payment_amount), tot)
    order.advance_paid = advance
    order.balance_due = d2(tot - advance)

    db.add(
        OrderStatusHistory(
            id=str(uuid.uuid4()),
            store_id=cu.store_id,
            order_id=order.id,
            from_status=None,
            to_status=initial_status,
            changed_by=cu.user.id,
            notes="Order created" + (f" with advance ₹{advance:.2f}" if advance > 0 else ""),
        )
    )

    if payload.confirm_immediately:
        _reserve_order_inventory(db, order, cu.user.id)

    if advance > Decimal("0.00"):
        rcpt_num = next_sequence_number(db, cu.store_id, "PAYMENT", "RCPT")
        pay = Payment(
            id=str(uuid.uuid4()),
            store_id=cu.store_id,
            receipt_number=rcpt_num,
            customer_id=cust.id,
            order_id=order.id,
            payment_method=payload.advance_payment_method,
            payment_kind="ADVANCE",
            amount=advance,
            idempotency_key=payload.payment_idempotency_key or f"ord_adv:{order.id}",
            received_by=cu.user.id,
        )
        db.add(pay)
        db.flush()
        db.add(PaymentAllocation(id=str(uuid.uuid4()), payment_id=pay.id, order_id=order.id, allocated_amount=advance))

    store = db.get(Store, cu.store_id)
    store_name = store.name if store else "OPTIVISION"
    if payload.confirm_immediately:
        create_notification(
            db,
            store_id=cu.store_id,
            target_role="MANAGER",
            title=f"New Optical Order: {ord_num}",
            message=f"Customer {cust.full_name} · Total ₹{tot:.2f} · Advance ₹{advance:.2f}",
            severity="INFO",
            entity_type="order",
            entity_id=order.id,
        )
        trigger_workflow_event(
            db,
            store_id=cu.store_id,
            workflow_code="NEW_ORDER",
            event_name="order.confirmed",
            idempotency_key=f"new_order:{order.id}",
            payload={"order_id": order.id, "order_number": ord_num, "total": str(tot), "advance": str(advance)},
            summary=f"Order {ord_num} confirmed for {cust.full_name} (₹{tot:.2f})",
            triggered_by=cu.user.id,
        )
        if cust.whatsapp_opt_in:
            send_whatsapp_message(
                db,
                store_id=cu.store_id,
                customer=cust,
                recipient_phone=cust.mobile,
                message_text=(
                    f"Hello {cust.full_name}, your optical order {ord_num} has been confirmed at {store_name}. "
                    f"Total: ₹{tot:.2f}, Advance: ₹{advance:.2f}, Balance: ₹{order.balance_due:.2f}."
                ),
                template_code="ORDER_CONFIRMATION",
                reference_type="order",
                reference_id=order.id,
                triggered_by=cu.user.id,
            )

    record_audit_log(
        db,
        store_id=cu.store_id,
        user_id=cu.user.id,
        action="ORDER_CREATED",
        entity_type="order",
        entity_id=order.id,
        details={"order_number": ord_num, "status": initial_status, "total": str(tot)},
    )
    db.commit()
    db.refresh(order)
    return _serialize_order(order, cust.full_name)


@router.post("/{order_id}/transition")
def transition_order_status(
    order_id: str,
    payload: OrderStatusTransition,
    cu: CurrentUser = Depends(require_permission("orders:manage")),
    db: Session = Depends(get_db),
):
    order = db.get(Order, order_id)
    if not order or order.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Order not found.")

    target = payload.to_status
    if target not in ALLOWED_TRANSITIONS.get(order.status, set()):
        raise HTTPException(
            status_code=400,
            detail=f"Invalid order transition from {order.status} to {target}.",
        )

    cust = db.get(Customer, order.customer_id)
    store = db.get(Store, cu.store_id)
    st = db.execute(select(StoreSetting).where(StoreSetting.store_id == cu.store_id)).scalar_one_or_none()
    store_name = store.name if store else "OPTIVISION"

    if target == "CANCELLED":
        if not payload.cancellation_reason:
            raise HTTPException(status_code=400, detail="Cancellation reason is required.")
        order.cancellation_reason = payload.cancellation_reason
        _release_order_inventory(db, order, cu.user.id)

    if target == "CONFIRMED":
        _reserve_order_inventory(db, order, cu.user.id)

    if target == "LABORATORY_ORDER":
        sup_id = payload.supplier_id or order.supplier_id
        if not sup_id:
            raise HTTPException(status_code=400, detail="Supplier/laboratory selection is required for LABORATORY_ORDER.")
        order.supplier_id = sup_id
        db.add(
            LaboratoryOrder(
                id=str(uuid.uuid4()),
                store_id=cu.store_id,
                order_id=order.id,
                supplier_id=sup_id,
                lab_reference=payload.lab_reference,
                status="ASSIGNED",
                notes=payload.notes,
            )
        )

    if target == "RECEIVED":
        for lo in order.laboratory_orders:
            if lo.status != "RECEIVED":
                lo.status = "RECEIVED"
                lo.received_at = datetime.now(timezone.utc)

    if target == "QUALITY_CHECK":
        if payload.qc_passed is not None:
            order.qc_passed = payload.qc_passed
            order.qc_notes = payload.qc_notes
            order.qc_checked_by = cu.user.id
            order.qc_checked_at = datetime.now(timezone.utc)

    if target == "READY_FOR_PICKUP":
        if payload.qc_passed is False:
            raise HTTPException(status_code=400, detail="Cannot mark order READY FOR PICKUP when quality check failed.")
        if not order.qc_passed:
            order.qc_passed = True
            order.qc_notes = payload.qc_notes or "Quality check passed"
            order.qc_checked_by = cu.user.id
            order.qc_checked_at = datetime.now(timezone.utc)

        create_notification(
            db,
            store_id=cu.store_id,
            target_role="CASHIER",
            title=f"Order Ready for Pickup: {order.order_number}",
            message=f"{cust.full_name if cust else 'Customer'} · Remaining Balance ₹{order.balance_due:.2f}",
            severity="INFO",
            entity_type="order",
            entity_id=order.id,
        )
        trigger_workflow_event(
            db,
            store_id=cu.store_id,
            workflow_code="ORDER_READY",
            event_name="order.ready_for_pickup",
            idempotency_key=f"order_ready:{order.id}",
            payload={"order_id": order.id, "order_number": order.order_number, "balance": str(order.balance_due)},
            summary=f"Order {order.order_number} passed QC and is READY FOR PICKUP",
            triggered_by=cu.user.id,
        )
        if cust:
            msg = (
                f"Hello {cust.full_name},\n\n"
                f"Your spectacle order {order.order_number} is now ready for pickup at {store_name}.\n\n"
                f"Remaining balance: ₹{order.balance_due:.2f}\n\n"
                f"Thank you for choosing {store_name}."
            )
            send_whatsapp_message(
                db,
                store_id=cu.store_id,
                customer=cust,
                recipient_phone=cust.mobile,
                message_text=msg,
                template_code="ORDER_READY",
                reference_type="order",
                reference_id=order.id,
                triggered_by=cu.user.id,
            )

    if target in ("DELIVERED", "COMPLETED"):
        req_qc = st.require_qc_before_delivery if st else True
        req_paid = st.require_full_payment_before_delivery if st else True
        qc_ok = (not req_qc) or order.qc_passed
        paid_ok = (not req_paid) or (order.balance_due <= Decimal("0.00"))
        if not (qc_ok and paid_ok):
            if not payload.delivery_override:
                raise HTTPException(
                    status_code=409,
                    detail=f"Delivery blocked: QC passed={order.qc_passed}, balance due=₹{order.balance_due:.2f}. Collect balance / pass QC or record an authorised override.",
                )
            if not cu.has_permission("orders:deliver_override"):
                raise HTTPException(status_code=403, detail="You lack permission to override delivery checks.")
            if not payload.delivery_override_reason:
                raise HTTPException(status_code=400, detail="Delivery override reason is required.")
            order.delivery_override_reason = payload.delivery_override_reason

        # Consume reserved inventory upon delivery if not already deducted by POS invoice
        for item in order.items:
            if item.product_id and item.inventory_reserved:
                inv = db.execute(
                    select(Inventory).where(Inventory.store_id == order.store_id, Inventory.product_id == item.product_id)
                ).scalar_one_or_none()
                if inv:
                    prev = inv.quantity_on_hand
                    inv.quantity_reserved = max(0, inv.quantity_reserved - item.quantity)
                    inv.quantity_on_hand -= item.quantity
                    item.inventory_reserved = False
                    db.add(
                        StockMovement(
                            id=str(uuid.uuid4()),
                            store_id=order.store_id,
                            product_id=item.product_id,
                            movement_type="SALE",
                            previous_quantity=prev,
                            quantity_changed=-item.quantity,
                            new_quantity=inv.quantity_on_hand,
                            reason=f"Order {order.order_number} delivered",
                            reference_type="order",
                            reference_id=order.id,
                            user_id=cu.user.id,
                        )
                    )

    prev_status = order.status
    order.status = target
    order.status_changed_at = datetime.now(timezone.utc)
    if target in ("READY_FOR_PICKUP", "DELIVERED", "COMPLETED", "CANCELLED"):
        order.is_overdue = False

    db.add(
        OrderStatusHistory(
            id=str(uuid.uuid4()),
            store_id=cu.store_id,
            order_id=order.id,
            from_status=prev_status,
            to_status=target,
            changed_by=cu.user.id,
            notes=payload.notes or payload.cancellation_reason or payload.delivery_override_reason,
        )
    )
    record_audit_log(
        db,
        store_id=cu.store_id,
        user_id=cu.user.id,
        action="ORDER_STATUS_CHANGED",
        entity_type="order",
        entity_id=order.id,
        details={"from": prev_status, "to": target, "override": payload.delivery_override},
    )
    db.commit()
    db.refresh(order)
    return _serialize_order(order, cust.full_name if cust else "")

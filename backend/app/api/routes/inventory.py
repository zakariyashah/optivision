from __future__ import annotations

import uuid
from decimal import Decimal
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permission
from app.core.audit import record_audit_log
from app.core.database import get_db
from app.models.core import User
from app.models.inventory import Inventory, Product, StockMovement
from app.schemas.inventory import StockAdjustmentRequest
from app.services.automation_engine import run_low_stock_check

router = APIRouter(prefix="/inventory", tags=["Inventory"])


def adjust_stock_atomic(
    db: Session,
    *,
    store_id: str,
    product_id: str,
    quantity_delta: int,
    movement_type: str,
    reason: str,
    user_id: Optional[str],
    reference_type: Optional[str] = None,
    reference_id: Optional[str] = None,
    allow_negative_override: bool = False,
) -> StockMovement:
    stmt = select(Inventory).where(Inventory.store_id == store_id, Inventory.product_id == product_id)
    if db.bind and db.bind.dialect.name != "sqlite":
        stmt = stmt.with_for_update()

    inv = db.execute(stmt).scalar_one_or_none()
    prod = db.get(Product, product_id)
    if not inv or not prod:
        raise HTTPException(status_code=404, detail="Inventory record not found for product.")

    prev_qty = inv.quantity_on_hand
    new_qty = prev_qty + quantity_delta
    if new_qty < 0 and not allow_negative_override:
        raise HTTPException(
            status_code=409,
            detail=f"Insufficient stock for {prod.name} (available: {inv.quantity_available}, on hand: {prev_qty}, requested change: {quantity_delta}).",
        )

    inv.quantity_on_hand = new_qty
    mv = StockMovement(
        id=str(uuid.uuid4()),
        store_id=store_id,
        product_id=product_id,
        movement_type=movement_type,
        previous_quantity=prev_qty,
        quantity_changed=quantity_delta,
        new_quantity=new_qty,
        reason=reason,
        reference_type=reference_type,
        reference_id=reference_id,
        is_override=bool(new_qty < 0 and allow_negative_override),
        user_id=user_id,
    )
    db.add(mv)
    db.flush()
    if quantity_delta < 0:
        run_low_stock_check(db, store_id, prod, inv, user_id=user_id)
    return mv


@router.get("/alerts")
def low_stock_alerts(cu: CurrentUser = Depends(require_permission("inventory:view")), db: Session = Depends(get_db)):
    rows = db.execute(
        select(Product, Inventory)
        .join(Inventory, Inventory.product_id == Product.id)
        .where(Product.store_id == cu.store_id, Product.is_active.is_(True))
    ).all()
    alerts = []
    for p, inv in rows:
        if inv.quantity_on_hand <= p.min_stock:
            alerts.append(
                {
                    "product_id": p.id,
                    "sku": p.sku,
                    "name": p.name,
                    "quantity_on_hand": inv.quantity_on_hand,
                    "min_stock": p.min_stock,
                    "status": "OUT_OF_STOCK" if inv.quantity_on_hand <= 0 else "LOW_STOCK",
                    "suggested_reorder_qty": max(p.min_stock * 2 - inv.quantity_on_hand, 5),
                }
            )
    return alerts


@router.get("/valuation")
def inventory_valuation(cu: CurrentUser = Depends(require_permission("inventory:view")), db: Session = Depends(get_db)):
    rows = db.execute(
        select(Product, Inventory)
        .join(Inventory, Inventory.product_id == Product.id)
        .where(Product.store_id == cu.store_id, Product.is_active.is_(True))
    ).all()
    total_units = 0
    total_cost_value = Decimal("0.00")
    total_retail_value = Decimal("0.00")
    items = []
    for p, inv in rows:
        qty = max(inv.quantity_on_hand, 0)
        cost_val = p.purchase_price * qty
        retail_val = p.selling_price * qty
        total_units += qty
        total_cost_value += cost_val
        total_retail_value += retail_val
        items.append(
            {
                "product_id": p.id,
                "sku": p.sku,
                "name": p.name,
                "quantity_on_hand": inv.quantity_on_hand,
                "cost_value": str(cost_val),
                "retail_value": str(retail_val),
            }
        )
    return {
        "total_skus": len(rows),
        "total_units": total_units,
        "total_cost_value": str(total_cost_value),
        "total_retail_value": str(total_retail_value),
        "items": items,
    }


@router.get("/movements")
def list_movements(
    product_id: Optional[str] = None,
    cu: CurrentUser = Depends(require_permission("inventory:view")),
    db: Session = Depends(get_db),
):
    stmt = (
        select(StockMovement, Product.name, Product.sku, User.full_name)
        .join(Product, Product.id == StockMovement.product_id)
        .outerjoin(User, User.id == StockMovement.user_id)
        .where(StockMovement.store_id == cu.store_id)
    )
    if product_id:
        stmt = stmt.where(StockMovement.product_id == product_id)
    rows = db.execute(stmt.order_by(StockMovement.created_at.desc()).limit(200)).all()
    return [
        {
            "id": mv.id,
            "product_id": mv.product_id,
            "sku": sku,
            "product_name": pname,
            "movement_type": mv.movement_type,
            "previous_quantity": mv.previous_quantity,
            "quantity_changed": mv.quantity_changed,
            "new_quantity": mv.new_quantity,
            "reason": mv.reason,
            "is_override": mv.is_override,
            "user_name": uname or "System",
            "created_at": mv.created_at.isoformat(),
        }
        for mv, pname, sku, uname in rows
    ]


@router.post("/adjust")
def adjust_stock(
    payload: StockAdjustmentRequest,
    cu: CurrentUser = Depends(require_permission("inventory:manage")),
    db: Session = Depends(get_db),
):
    if payload.allow_negative_override and not cu.has_role("OWNER", "MANAGER", "INVENTORY_MANAGER"):
        raise HTTPException(status_code=403, detail="Only Owner, Manager, or Inventory Manager may override negative stock.")
    mv = adjust_stock_atomic(
        db,
        store_id=cu.store_id,
        product_id=payload.product_id,
        quantity_delta=payload.quantity_delta,
        movement_type=payload.movement_type,
        reason=payload.reason,
        user_id=cu.user.id,
        allow_negative_override=payload.allow_negative_override,
    )
    record_audit_log(
        db,
        store_id=cu.store_id,
        user_id=cu.user.id,
        action="STOCK_ADJUSTED",
        entity_type="inventory",
        entity_id=payload.product_id,
        details={"delta": payload.quantity_delta, "new_qty": mv.new_quantity, "override": mv.is_override, "reason": payload.reason},
    )
    db.commit()
    return {"id": mv.id, "new_quantity": mv.new_quantity}

from __future__ import annotations

import csv
import io
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permission
from app.core.audit import record_audit_log
from app.core.database import get_db
from app.models.core import TaxCategory
from app.models.inventory import Brand, Inventory, Product, ProductCategory, StockMovement
from app.schemas.inventory import ProductCreate, ProductUpdate

router = APIRouter(prefix="/products", tags=["Products"])


def _serialize_product(p: Product, db: Session) -> dict:
    tax = db.get(TaxCategory, p.tax_category_id) if p.tax_category_id else None
    inv = p.inventory
    return {
        "id": p.id,
        "sku": p.sku,
        "barcode": p.barcode,
        "name": p.name,
        "category_id": p.category_id,
        "category_name": p.category.name if p.category else None,
        "brand_id": p.brand_id,
        "brand_name": p.brand.name if p.brand else None,
        "tax_category_id": p.tax_category_id,
        "gst_rate": str(tax.gst_rate) if tax else "12.00",
        "hsn_sac": tax.hsn_sac if tax else "9003",
        "supplier_id": p.supplier_id,
        "model_number": p.model_number,
        "color": p.color,
        "size": p.size,
        "material": p.material,
        "purchase_price": str(p.purchase_price),
        "selling_price": str(p.selling_price),
        "min_stock": p.min_stock,
        "quantity_on_hand": inv.quantity_on_hand if inv else 0,
        "quantity_reserved": inv.quantity_reserved if inv else 0,
        "quantity_available": inv.quantity_available if inv else 0,
        "image_url": p.image_url,
        "description": p.description,
        "is_active": p.is_active,
        "is_demo": p.is_demo,
    }


@router.get("/categories")
def list_categories(cu: CurrentUser = Depends(require_permission("inventory:view")), db: Session = Depends(get_db)):
    cats = db.execute(select(ProductCategory).where(ProductCategory.store_id == cu.store_id).order_by(ProductCategory.name)).scalars().all()
    return [{"id": c.id, "code": c.code, "name": c.name, "description": c.description} for c in cats]


@router.get("/brands")
def list_brands(cu: CurrentUser = Depends(require_permission("inventory:view")), db: Session = Depends(get_db)):
    brands = db.execute(select(Brand).where(Brand.store_id == cu.store_id).order_by(Brand.name)).scalars().all()
    return [{"id": b.id, "name": b.name} for b in brands]


@router.get("")
def list_products(
    q: Optional[str] = None,
    category_id: Optional[str] = None,
    include_archived: bool = False,
    cu: CurrentUser = Depends(require_permission("inventory:view")),
    db: Session = Depends(get_db),
):
    stmt = select(Product).where(Product.store_id == cu.store_id)
    if not include_archived:
        stmt = stmt.where(Product.is_active.is_(True))
    if category_id:
        stmt = stmt.where(Product.category_id == category_id)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Product.name.ilike(like), Product.sku.ilike(like), Product.barcode.ilike(like)))
    rows = db.execute(stmt.order_by(Product.created_at.desc())).scalars().all()
    return [_serialize_product(p, db) for p in rows]


@router.get("/barcode/{code}")
def lookup_barcode(code: str, cu: CurrentUser = Depends(require_permission("inventory:view")), db: Session = Depends(get_db)):
    p = db.execute(
        select(Product).where(
            Product.store_id == cu.store_id,
            Product.is_active.is_(True),
            or_(Product.barcode == code.strip(), Product.sku == code.strip()),
        )
    ).scalar_one_or_none()
    if not p:
        raise HTTPException(status_code=404, detail="No product found with that barcode or SKU.")
    return _serialize_product(p, db)


@router.post("", status_code=status.HTTP_201_CREATED)
def create_product(
    payload: ProductCreate,
    cu: CurrentUser = Depends(require_permission("inventory:manage")),
    db: Session = Depends(get_db),
):
    dup = db.execute(select(Product).where(Product.store_id == cu.store_id, Product.sku == payload.sku.strip())).scalar_one_or_none()
    if dup:
        raise HTTPException(status_code=409, detail=f"SKU {payload.sku} already exists.")

    brand_id = None
    if payload.brand_name:
        b = db.execute(select(Brand).where(Brand.store_id == cu.store_id, Brand.name == payload.brand_name.strip())).scalar_one_or_none()
        if not b:
            b = Brand(id=str(uuid.uuid4()), store_id=cu.store_id, name=payload.brand_name.strip())
            db.add(b)
            db.flush()
        brand_id = b.id

    tax_id = payload.tax_category_id
    if not tax_id:
        default_tax = db.execute(
            select(TaxCategory).where(TaxCategory.store_id == cu.store_id, TaxCategory.is_default.is_(True))
        ).scalar_one_or_none()
        tax_id = default_tax.id if default_tax else None

    p = Product(
        id=str(uuid.uuid4()),
        store_id=cu.store_id,
        sku=payload.sku.strip(),
        barcode=payload.barcode,
        name=payload.name.strip(),
        category_id=payload.category_id,
        brand_id=brand_id,
        tax_category_id=tax_id,
        supplier_id=payload.supplier_id,
        model_number=payload.model_number,
        color=payload.color,
        size=payload.size,
        material=payload.material,
        purchase_price=payload.purchase_price,
        selling_price=payload.selling_price,
        min_stock=payload.min_stock,
        image_url=payload.image_url,
        description=payload.description,
    )
    db.add(p)
    db.flush()
    db.add(Inventory(id=str(uuid.uuid4()), store_id=cu.store_id, product_id=p.id, quantity_on_hand=payload.initial_quantity))
    if payload.initial_quantity > 0:
        db.add(
            StockMovement(
                id=str(uuid.uuid4()),
                store_id=cu.store_id,
                product_id=p.id,
                movement_type="PURCHASE",
                previous_quantity=0,
                quantity_changed=payload.initial_quantity,
                new_quantity=payload.initial_quantity,
                reason="Initial product opening stock",
                user_id=cu.user.id,
            )
        )
    record_audit_log(db, store_id=cu.store_id, user_id=cu.user.id, action="PRODUCT_CREATED", entity_type="product", entity_id=p.id)
    db.commit()
    db.refresh(p)
    return _serialize_product(p, db)


@router.put("/{product_id}")
def update_product(
    product_id: str,
    payload: ProductUpdate,
    cu: CurrentUser = Depends(require_permission("inventory:manage")),
    db: Session = Depends(get_db),
):
    p = db.get(Product, product_id)
    if not p or p.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Product not found.")
    data = payload.model_dump(exclude_unset=True)
    bname = data.pop("brand_name", None)
    if bname:
        b = db.execute(select(Brand).where(Brand.store_id == cu.store_id, Brand.name == bname.strip())).scalar_one_or_none()
        if not b:
            b = Brand(id=str(uuid.uuid4()), store_id=cu.store_id, name=bname.strip())
            db.add(b)
            db.flush()
        p.brand_id = b.id
    for k, v in data.items():
        setattr(p, k, v)
    db.commit()
    db.refresh(p)
    return _serialize_product(p, db)


@router.post("/{product_id}/archive")
def archive_product(
    product_id: str,
    cu: CurrentUser = Depends(require_permission("inventory:manage")),
    db: Session = Depends(get_db),
):
    p = db.get(Product, product_id)
    if not p or p.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Product not found.")
    p.is_active = False
    p.archived_at = datetime.now(timezone.utc)
    record_audit_log(db, store_id=cu.store_id, user_id=cu.user.id, action="PRODUCT_ARCHIVED", entity_type="product", entity_id=p.id)
    db.commit()
    return {"message": f"Product {p.sku} archived."}


@router.get("/export-csv")
def export_products_csv(cu: CurrentUser = Depends(require_permission("inventory:view")), db: Session = Depends(get_db)):
    rows = db.execute(select(Product).where(Product.store_id == cu.store_id)).scalars().all()
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["sku", "barcode", "name", "purchase_price", "selling_price", "quantity_on_hand", "min_stock", "is_active"])
    for p in rows:
        qty = p.inventory.quantity_on_hand if p.inventory else 0
        writer.writerow([p.sku, p.barcode or "", p.name, str(p.purchase_price), str(p.selling_price), qty, p.min_stock, p.is_active])
    return Response(content=buf.getvalue(), media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="optivision-inventory.csv"'})


@router.post("/import-csv")
async def import_products_csv(
    file: UploadFile = File(...),
    cu: CurrentUser = Depends(require_permission("inventory:manage")),
    db: Session = Depends(get_db),
):
    text = (await file.read()).decode("utf-8-sig")
    reader = csv.DictReader(io.StringIO(text))
    created = 0
    updated = 0
    default_tax = db.execute(select(TaxCategory).where(TaxCategory.store_id == cu.store_id, TaxCategory.is_default.is_(True))).scalar_one_or_none()
    for row in reader:
        sku = (row.get("sku") or "").strip()
        name = (row.get("name") or "").strip()
        if not sku or not name:
            continue
        p = db.execute(select(Product).where(Product.store_id == cu.store_id, Product.sku == sku)).scalar_one_or_none()
        if p:
            p.name = name
            p.selling_price = Decimal(row.get("selling_price") or p.selling_price)
            p.purchase_price = Decimal(row.get("purchase_price") or p.purchase_price)
            updated += 1
        else:
            qty = int(row.get("quantity_on_hand") or 0)
            p = Product(
                id=str(uuid.uuid4()),
                store_id=cu.store_id,
                sku=sku,
                barcode=(row.get("barcode") or "").strip() or None,
                name=name,
                tax_category_id=default_tax.id if default_tax else None,
                purchase_price=Decimal(row.get("purchase_price") or "0.00"),
                selling_price=Decimal(row.get("selling_price") or "0.00"),
                min_stock=int(row.get("min_stock") or 5),
            )
            db.add(p)
            db.flush()
            db.add(Inventory(id=str(uuid.uuid4()), store_id=cu.store_id, product_id=p.id, quantity_on_hand=max(qty, 0)))
            created += 1
    db.commit()
    return {"created": created, "updated": updated}

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Optional

from pydantic import BaseModel, EmailStr, Field


class ProductCreate(BaseModel):
    sku: str = Field(min_length=2, max_length=64)
    barcode: Optional[str] = Field(default=None, max_length=64)
    name: str = Field(min_length=2, max_length=180)
    category_id: Optional[str] = None
    brand_name: Optional[str] = Field(default=None, max_length=100)
    tax_category_id: Optional[str] = None
    supplier_id: Optional[str] = None
    model_number: Optional[str] = Field(default=None, max_length=80)
    color: Optional[str] = Field(default=None, max_length=60)
    size: Optional[str] = Field(default=None, max_length=40)
    material: Optional[str] = Field(default=None, max_length=60)
    purchase_price: Decimal = Field(ge=Decimal("0.00"))
    selling_price: Decimal = Field(ge=Decimal("0.00"))
    initial_quantity: int = Field(default=0, ge=0)
    min_stock: int = Field(default=5, ge=0)
    image_url: Optional[str] = None
    description: Optional[str] = None


class ProductUpdate(BaseModel):
    barcode: Optional[str] = Field(default=None, max_length=64)
    name: Optional[str] = Field(default=None, min_length=2, max_length=180)
    category_id: Optional[str] = None
    brand_name: Optional[str] = Field(default=None, max_length=100)
    tax_category_id: Optional[str] = None
    supplier_id: Optional[str] = None
    model_number: Optional[str] = Field(default=None, max_length=80)
    color: Optional[str] = Field(default=None, max_length=60)
    size: Optional[str] = Field(default=None, max_length=40)
    material: Optional[str] = Field(default=None, max_length=60)
    purchase_price: Optional[Decimal] = Field(default=None, ge=Decimal("0.00"))
    selling_price: Optional[Decimal] = Field(default=None, ge=Decimal("0.00"))
    min_stock: Optional[int] = Field(default=None, ge=0)
    image_url: Optional[str] = None
    description: Optional[str] = None
    is_active: Optional[bool] = None


class StockAdjustmentRequest(BaseModel):
    product_id: str
    quantity_delta: int
    reason: str = Field(min_length=3, max_length=180)
    movement_type: str = Field(default="ADJUST")
    allow_negative_override: bool = False


class SupplierCreate(BaseModel):
    company_name: str = Field(min_length=2, max_length=160)
    contact_person: Optional[str] = Field(default=None, max_length=120)
    phone: str = Field(min_length=8, max_length=32)
    email: Optional[EmailStr] = None
    address: Optional[str] = None
    gstin: Optional[str] = Field(default=None, max_length=20)
    payment_terms: Optional[str] = Field(default=None, max_length=80)
    is_laboratory: bool = False


class POItemInput(BaseModel):
    product_id: str
    ordered_qty: int = Field(gt=0)
    unit_cost: Decimal = Field(ge=Decimal("0.00"))
    tax_rate: Decimal = Field(default=Decimal("12.00"), ge=Decimal("0.00"), le=Decimal("28.00"))


class PurchaseOrderCreate(BaseModel):
    supplier_id: str
    order_date: date
    expected_date: Optional[date] = None
    notes: Optional[str] = None
    items: list[POItemInput] = Field(min_length=1)


class GRNItemInput(BaseModel):
    po_item_id: str
    accepted_qty: int = Field(ge=0)
    rejected_qty: int = Field(default=0, ge=0)


class GoodsReceiptCreate(BaseModel):
    purchase_order_id: str
    idempotency_key: str = Field(min_length=4, max_length=80)
    quantity_verified: bool = True
    quality_verified: bool = True
    supplier_invoice_number: Optional[str] = None
    notes: Optional[str] = None
    items: list[GRNItemInput] = Field(min_length=1)


class SupplierPaymentCreate(BaseModel):
    supplier_id: str
    supplier_invoice_id: Optional[str] = None
    amount: Decimal = Field(gt=Decimal("0.00"))
    payment_method: str = Field(default="BANK_TRANSFER")
    reference_no: Optional[str] = None


class PurchaseReturnCreate(BaseModel):
    supplier_id: str
    product_id: str
    quantity: int = Field(gt=0)
    credit_amount: Decimal = Field(gt=Decimal("0.00"))
    reason: str = Field(min_length=3)

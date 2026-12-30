from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Optional

from pydantic import BaseModel, Field


class OrderItemInput(BaseModel):
    product_id: Optional[str] = None
    item_role: str = Field(default="PRODUCT")
    description: str = Field(min_length=1, max_length=200)
    quantity: int = Field(default=1, gt=0)
    unit_price: Optional[Decimal] = Field(default=None, ge=Decimal("0.00"))
    discount_amount: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    tax_rate: Optional[Decimal] = Field(default=None, ge=Decimal("0.00"), le=Decimal("28.00"))


class QuotationCreate(BaseModel):
    customer_id: str
    prescription_id: Optional[str] = None
    valid_until: Optional[date] = None
    notes: Optional[str] = None
    items: list[OrderItemInput] = Field(min_length=1)


class OrderCreate(BaseModel):
    customer_id: str
    prescription_id: Optional[str] = None
    quotation_id: Optional[str] = None
    order_type: str = Field(min_length=2, max_length=40)
    frame_product_id: Optional[str] = None
    lens_product_id: Optional[str] = None
    lens_specifications: Optional[str] = None
    lens_coating: Optional[str] = None
    lens_index: Optional[str] = None
    tint: Optional[str] = None
    quantity: int = Field(default=1, gt=0)
    supplier_id: Optional[str] = None
    assigned_employee_id: Optional[str] = None
    expected_completion_date: Optional[date] = None
    advance_payment_amount: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    advance_payment_method: str = Field(default="UPI")
    payment_idempotency_key: Optional[str] = None
    confirm_immediately: bool = True
    notes: Optional[str] = None
    items: list[OrderItemInput] = Field(default_factory=list)


class OrderStatusTransition(BaseModel):
    to_status: str
    notes: Optional[str] = None
    supplier_id: Optional[str] = None
    lab_reference: Optional[str] = None
    qc_passed: Optional[bool] = None
    qc_notes: Optional[str] = None
    cancellation_reason: Optional[str] = None
    delivery_override: bool = False
    delivery_override_reason: Optional[str] = None


class PaymentLineInput(BaseModel):
    payment_method: str
    amount: Decimal = Field(gt=Decimal("0.00"))
    reference_no: Optional[str] = None


class InvoiceCreate(BaseModel):
    customer_id: str
    order_id: Optional[str] = None
    supply_type: str = Field(default="INTRA_STATE")
    additional_charges: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    coupon_code: Optional[str] = None
    redeem_loyalty_points: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    items: list[OrderItemInput] = Field(min_length=1)
    payments: list[PaymentLineInput] = Field(default_factory=list)
    idempotency_key: Optional[str] = Field(default=None, max_length=80)
    allow_negative_stock_override: bool = False


class PaymentCreate(BaseModel):
    customer_id: str
    invoice_id: Optional[str] = None
    order_id: Optional[str] = None
    payment_method: str
    payment_kind: str = Field(default="PAYMENT")
    amount: Decimal = Field(gt=Decimal("0.00"))
    reference_no: Optional[str] = None
    idempotency_key: str = Field(min_length=4, max_length=80)
    notes: Optional[str] = None


class InvoiceCancelRequest(BaseModel):
    reason: str = Field(min_length=3)
    refund_amount: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    refund_method: str = Field(default="UPI")

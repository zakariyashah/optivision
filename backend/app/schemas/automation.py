from __future__ import annotations

from decimal import Decimal
from typing import Dict, Optional

from pydantic import BaseModel, Field


class SendCommunicationRequest(BaseModel):
    customer_id: Optional[str] = None
    recipient_phone: Optional[str] = None
    recipient_email: Optional[str] = None
    channel: str = Field(default="WHATSAPP")
    template_code: Optional[str] = None
    custom_message: Optional[str] = None
    subject: Optional[str] = None
    variables: Dict[str, str] = Field(default_factory=dict)
    reference_type: Optional[str] = None
    reference_id: Optional[str] = None


class TemplateUpdate(BaseModel):
    name: Optional[str] = None
    body: Optional[str] = None
    subject: Optional[str] = None
    is_active: Optional[bool] = None


class StoreSettingsUpdate(BaseModel):
    store_name: Optional[str] = None
    address: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    state_code: Optional[str] = None
    pincode: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    gstin: Optional[str] = None
    invoice_prefix: Optional[str] = None
    order_prefix: Optional[str] = None
    quotation_prefix: Optional[str] = None
    po_prefix: Optional[str] = None
    receipt_footer: Optional[str] = None
    low_stock_threshold_default: Optional[int] = Field(default=None, ge=0)
    allow_negative_stock_override: Optional[bool] = None
    require_qc_before_delivery: Optional[bool] = None
    require_full_payment_before_delivery: Optional[bool] = None
    enable_loyalty: Optional[bool] = None
    loyalty_earn_per_100_inr: Optional[Decimal] = Field(default=None, ge=Decimal("0.00"))
    loyalty_point_value_inr: Optional[Decimal] = Field(default=None, ge=Decimal("0.00"))
    reminder_interval_days: Optional[int] = Field(default=None, ge=1)
    eye_checkup_recall_months: Optional[int] = Field(default=None, ge=1)


class TaxCategoryCreate(BaseModel):
    code: str = Field(min_length=2, max_length=32)
    name: str = Field(min_length=2, max_length=80)
    hsn_sac: Optional[str] = Field(default=None, max_length=16)
    gst_rate: Decimal = Field(ge=Decimal("0.00"), le=Decimal("28.00"))
    is_default: bool = False


class CouponCreate(BaseModel):
    code: str = Field(min_length=2, max_length=32)
    description: Optional[str] = None
    discount_type: str = Field(default="PERCENT")
    discount_value: Decimal = Field(gt=Decimal("0.00"))
    min_order_amount: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    max_discount_amount: Optional[Decimal] = None


class CampaignCreate(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    segment_filter: str = Field(default="ALL")
    channel: str = Field(default="WHATSAPP")
    template_code: Optional[str] = None
    message_body: str = Field(min_length=3)

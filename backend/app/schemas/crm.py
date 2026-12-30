from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Optional

from pydantic import BaseModel, EmailStr, Field, field_validator


class CustomerCreate(BaseModel):
    full_name: str = Field(min_length=2, max_length=160)
    mobile: str = Field(min_length=8, max_length=20)
    email: Optional[EmailStr] = None
    date_of_birth: Optional[date] = None
    gender: Optional[str] = Field(default=None, max_length=24)
    address: Optional[str] = None
    city: Optional[str] = Field(default=None, max_length=80)
    state: Optional[str] = Field(default=None, max_length=80)
    category: str = Field(default="REGULAR", max_length=32)
    notes: Optional[str] = None
    whatsapp_opt_in: bool = True
    email_opt_in: bool = True
    sms_opt_in: bool = False
    referred_by_code: Optional[str] = Field(default=None, max_length=32)
    consent_accepted: bool = True

    @field_validator("mobile")
    @classmethod
    def clean_mobile(cls, v: str) -> str:
        digits = "".join(c for c in v if c.isdigit())
        if len(digits) < 10:
            raise ValueError("Mobile number must contain at least 10 digits.")
        return digits[-10:] if len(digits) > 10 and digits.startswith("91") else digits


class CustomerUpdate(BaseModel):
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=160)
    mobile: Optional[str] = Field(default=None, min_length=8, max_length=20)
    email: Optional[EmailStr] = None
    date_of_birth: Optional[date] = None
    gender: Optional[str] = Field(default=None, max_length=24)
    address: Optional[str] = None
    city: Optional[str] = Field(default=None, max_length=80)
    state: Optional[str] = Field(default=None, max_length=80)
    category: Optional[str] = Field(default=None, max_length=32)
    notes: Optional[str] = None
    whatsapp_opt_in: Optional[bool] = None
    email_opt_in: Optional[bool] = None
    sms_opt_in: Optional[bool] = None


class FamilyMemberCreate(BaseModel):
    full_name: str = Field(min_length=2, max_length=160)
    relationship_type: str = Field(min_length=2, max_length=40)
    mobile: Optional[str] = Field(default=None, max_length=20)
    date_of_birth: Optional[date] = None
    gender: Optional[str] = Field(default=None, max_length=24)
    notes: Optional[str] = None


class CustomerMergeRequest(BaseModel):
    primary_customer_id: str
    duplicate_customer_id: str


class FollowupCreate(BaseModel):
    followup_type: str = Field(default="GENERAL", max_length=40)
    due_date: date
    notes: Optional[str] = None


class PrescriptionVersionInput(BaseModel):
    customer_id: str
    family_member_id: Optional[str] = None
    od_sph: Optional[Decimal] = Field(default=None, ge=Decimal("-25.00"), le=Decimal("25.00"))
    od_cyl: Optional[Decimal] = Field(default=None, ge=Decimal("-12.00"), le=Decimal("12.00"))
    od_axis: Optional[int] = Field(default=None, ge=0, le=180)
    od_add: Optional[Decimal] = Field(default=None, ge=Decimal("0.00"), le=Decimal("6.00"))
    od_prism: Optional[Decimal] = Field(default=None, ge=Decimal("0.00"), le=Decimal("20.00"))
    od_base: Optional[str] = Field(default=None, max_length=24)

    os_sph: Optional[Decimal] = Field(default=None, ge=Decimal("-25.00"), le=Decimal("25.00"))
    os_cyl: Optional[Decimal] = Field(default=None, ge=Decimal("-12.00"), le=Decimal("12.00"))
    os_axis: Optional[int] = Field(default=None, ge=0, le=180)
    os_add: Optional[Decimal] = Field(default=None, ge=Decimal("0.00"), le=Decimal("6.00"))
    os_prism: Optional[Decimal] = Field(default=None, ge=Decimal("0.00"), le=Decimal("20.00"))
    os_base: Optional[str] = Field(default=None, max_length=24)

    monocular_pd_od: Optional[Decimal] = Field(default=None, ge=Decimal("15.00"), le=Decimal("45.00"))
    monocular_pd_os: Optional[Decimal] = Field(default=None, ge=Decimal("15.00"), le=Decimal("45.00"))
    binocular_pd: Optional[Decimal] = Field(default=None, ge=Decimal("40.00"), le=Decimal("85.00"))
    near_pd: Optional[Decimal] = Field(default=None, ge=Decimal("35.00"), le=Decimal("80.00"))

    distance_vision_od: Optional[str] = Field(default=None, max_length=24)
    distance_vision_os: Optional[str] = Field(default=None, max_length=24)
    near_vision_od: Optional[str] = Field(default=None, max_length=24)
    near_vision_os: Optional[str] = Field(default=None, max_length=24)

    examination_date: date
    prescription_date: date
    review_recommended_date: Optional[date] = None
    prescribing_professional: str = Field(min_length=2, max_length=120)
    notes: Optional[str] = None
    change_reason: Optional[str] = None

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.core import TimestampMixin, new_uuid, utcnow


class Customer(Base, TimestampMixin):
    __tablename__ = "customers"
    __table_args__ = (
        UniqueConstraint("store_id", "customer_code", name="uq_customer_store_code"),
        UniqueConstraint("store_id", "mobile", name="uq_customer_store_mobile"),
        Index("ix_customers_store_name", "store_id", "full_name"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    store_id: Mapped[str] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"), nullable=False)
    customer_code: Mapped[str] = mapped_column(String(32), nullable=False)
    full_name: Mapped[str] = mapped_column(String(160), nullable=False)
    mobile: Mapped[str] = mapped_column(String(20), nullable=False)
    email: Mapped[Optional[str]] = mapped_column(String(160))
    date_of_birth: Mapped[Optional[date]] = mapped_column(Date)
    gender: Mapped[Optional[str]] = mapped_column(String(24))
    address: Mapped[Optional[str]] = mapped_column(Text)
    city: Mapped[Optional[str]] = mapped_column(String(80))
    state: Mapped[Optional[str]] = mapped_column(String(80))
    category: Mapped[str] = mapped_column(String(32), default="REGULAR", nullable=False)
    notes: Mapped[Optional[str]] = mapped_column(Text)
    whatsapp_opt_in: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    email_opt_in: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    sms_opt_in: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    consent_notice_accepted_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    referred_by_customer_id: Mapped[Optional[str]] = mapped_column(ForeignKey("customers.id", ondelete="SET NULL"))
    referral_code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False)
    registered_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    created_by: Mapped[Optional[str]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    deleted_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))

    family_members: Mapped[list["CustomerFamilyMember"]] = relationship(
        "CustomerFamilyMember", back_populates="customer", cascade="all, delete-orphan"
    )
    loyalty_account: Mapped[Optional["LoyaltyAccount"]] = relationship(
        "LoyaltyAccount", back_populates="customer", uselist=False, cascade="all, delete-orphan"
    )


class CustomerFamilyMember(Base, TimestampMixin):
    __tablename__ = "customer_family_members"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    store_id: Mapped[str] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"), nullable=False)
    customer_id: Mapped[str] = mapped_column(ForeignKey("customers.id", ondelete="CASCADE"), nullable=False)
    full_name: Mapped[str] = mapped_column(String(160), nullable=False)
    relationship_type: Mapped[str] = mapped_column(String(40), nullable=False)
    mobile: Mapped[Optional[str]] = mapped_column(String(20))
    date_of_birth: Mapped[Optional[date]] = mapped_column(Date)
    gender: Mapped[Optional[str]] = mapped_column(String(24))
    notes: Mapped[Optional[str]] = mapped_column(Text)

    customer: Mapped["Customer"] = relationship("Customer", back_populates="family_members")


class CustomerFollowup(Base, TimestampMixin):
    __tablename__ = "customer_followups"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    store_id: Mapped[str] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"), nullable=False)
    customer_id: Mapped[str] = mapped_column(ForeignKey("customers.id", ondelete="CASCADE"), nullable=False)
    assigned_user_id: Mapped[Optional[str]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    followup_type: Mapped[str] = mapped_column(String(40), default="GENERAL", nullable=False)
    due_date: Mapped[date] = mapped_column(Date, nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="PENDING", nullable=False)
    notes: Mapped[Optional[str]] = mapped_column(Text)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))


class Prescription(Base, TimestampMixin):
    __tablename__ = "prescriptions"
    __table_args__ = (Index("ix_prescriptions_customer", "store_id", "customer_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    store_id: Mapped[str] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"), nullable=False)
    customer_id: Mapped[str] = mapped_column(ForeignKey("customers.id", ondelete="CASCADE"), nullable=False)
    family_member_id: Mapped[Optional[str]] = mapped_column(
        ForeignKey("customer_family_members.id", ondelete="SET NULL")
    )
    prescription_code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False)
    current_version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    latest_version_id: Mapped[Optional[str]] = mapped_column(String(36))
    prescribed_by_user_id: Mapped[Optional[str]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    prescribing_professional: Mapped[str] = mapped_column(String(120), nullable=False)
    examination_date: Mapped[date] = mapped_column(Date, nullable=False)
    prescription_date: Mapped[date] = mapped_column(Date, nullable=False)
    review_recommended_date: Mapped[Optional[date]] = mapped_column(Date)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    versions: Mapped[list["PrescriptionVersion"]] = relationship(
        "PrescriptionVersion", back_populates="prescription", cascade="all, delete-orphan",
        order_by="PrescriptionVersion.version_number.desc()",
    )


class PrescriptionVersion(Base, TimestampMixin):
    __tablename__ = "prescription_versions"
    __table_args__ = (
        UniqueConstraint("prescription_id", "version_number", name="uq_rx_version_num"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    store_id: Mapped[str] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"), nullable=False)
    prescription_id: Mapped[str] = mapped_column(ForeignKey("prescriptions.id", ondelete="CASCADE"), nullable=False)
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)

    # Right Eye (OD)
    od_sph: Mapped[Optional[Decimal]] = mapped_column(Numeric(6, 2))
    od_cyl: Mapped[Optional[Decimal]] = mapped_column(Numeric(6, 2))
    od_axis: Mapped[Optional[int]] = mapped_column(Integer)
    od_add: Mapped[Optional[Decimal]] = mapped_column(Numeric(6, 2))
    od_prism: Mapped[Optional[Decimal]] = mapped_column(Numeric(6, 2))
    od_base: Mapped[Optional[str]] = mapped_column(String(24))

    # Left Eye (OS)
    os_sph: Mapped[Optional[Decimal]] = mapped_column(Numeric(6, 2))
    os_cyl: Mapped[Optional[Decimal]] = mapped_column(Numeric(6, 2))
    os_axis: Mapped[Optional[int]] = mapped_column(Integer)
    os_add: Mapped[Optional[Decimal]] = mapped_column(Numeric(6, 2))
    os_prism: Mapped[Optional[Decimal]] = mapped_column(Numeric(6, 2))
    os_base: Mapped[Optional[str]] = mapped_column(String(24))

    # Additional clinical measurements
    monocular_pd_od: Mapped[Optional[Decimal]] = mapped_column(Numeric(5, 2))
    monocular_pd_os: Mapped[Optional[Decimal]] = mapped_column(Numeric(5, 2))
    binocular_pd: Mapped[Optional[Decimal]] = mapped_column(Numeric(5, 2))
    near_pd: Mapped[Optional[Decimal]] = mapped_column(Numeric(5, 2))
    distance_vision_od: Mapped[Optional[str]] = mapped_column(String(24))
    distance_vision_os: Mapped[Optional[str]] = mapped_column(String(24))
    near_vision_od: Mapped[Optional[str]] = mapped_column(String(24))
    near_vision_os: Mapped[Optional[str]] = mapped_column(String(24))

    examination_date: Mapped[date] = mapped_column(Date, nullable=False)
    prescription_date: Mapped[date] = mapped_column(Date, nullable=False)
    review_recommended_date: Mapped[Optional[date]] = mapped_column(Date)
    prescribing_professional: Mapped[str] = mapped_column(String(120), nullable=False)
    notes: Mapped[Optional[str]] = mapped_column(Text)
    attachment_storage_key: Mapped[Optional[str]] = mapped_column(Text)
    entered_by_user_id: Mapped[Optional[str]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    change_reason: Mapped[Optional[str]] = mapped_column(Text)

    prescription: Mapped["Prescription"] = relationship("Prescription", back_populates="versions")


class LoyaltyAccount(Base, TimestampMixin):
    __tablename__ = "loyalty_accounts"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    store_id: Mapped[str] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"), nullable=False)
    customer_id: Mapped[str] = mapped_column(ForeignKey("customers.id", ondelete="CASCADE"), unique=True, nullable=False)
    points_balance: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"), nullable=False)
    lifetime_earned: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"), nullable=False)
    lifetime_redeemed: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"), nullable=False)
    tier: Mapped[str] = mapped_column(String(24), default="SILVER", nullable=False)

    customer: Mapped["Customer"] = relationship("Customer", back_populates="loyalty_account")


class LoyaltyTransaction(Base, TimestampMixin):
    __tablename__ = "loyalty_transactions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    store_id: Mapped[str] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"), nullable=False)
    loyalty_account_id: Mapped[str] = mapped_column(
        ForeignKey("loyalty_accounts.id", ondelete="CASCADE"), nullable=False
    )
    customer_id: Mapped[str] = mapped_column(ForeignKey("customers.id", ondelete="CASCADE"), nullable=False)
    txn_type: Mapped[str] = mapped_column(String(24), nullable=False)  # EARN, REDEEM, REVERSAL, ADJUST
    points: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    reference_type: Mapped[Optional[str]] = mapped_column(String(40))
    reference_id: Mapped[Optional[str]] = mapped_column(String(36))
    notes: Mapped[Optional[str]] = mapped_column(Text)
    created_by: Mapped[Optional[str]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class Coupon(Base, TimestampMixin):
    __tablename__ = "coupons"
    __table_args__ = (UniqueConstraint("store_id", "code", name="uq_coupon_store_code"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    store_id: Mapped[str] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"), nullable=False)
    code: Mapped[str] = mapped_column(String(32), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text)
    discount_type: Mapped[str] = mapped_column(String(16), default="PERCENT", nullable=False)  # PERCENT, FLAT
    discount_value: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    min_order_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    max_discount_amount: Mapped[Optional[Decimal]] = mapped_column(Numeric(14, 2))
    valid_from: Mapped[Optional[date]] = mapped_column(Date)
    valid_to: Mapped[Optional[date]] = mapped_column(Date)
    usage_limit: Mapped[Optional[int]] = mapped_column(Integer)
    times_used: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class Campaign(Base, TimestampMixin):
    __tablename__ = "campaigns"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    store_id: Mapped[str] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"), nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    segment_filter: Mapped[str] = mapped_column(String(64), default="ALL", nullable=False)
    channel: Mapped[str] = mapped_column(String(32), default="WHATSAPP", nullable=False)
    template_code: Mapped[Optional[str]] = mapped_column(String(64))
    message_body: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="DRAFT", nullable=False)
    target_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    sent_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    failed_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_by: Mapped[Optional[str]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

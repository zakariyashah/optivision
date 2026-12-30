from __future__ import annotations

from datetime import datetime
from typing import Optional

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.core import TimestampMixin, new_uuid, utcnow


class CommunicationTemplate(Base, TimestampMixin):
    __tablename__ = "communication_templates"
    __table_args__ = (UniqueConstraint("store_id", "code", name="uq_comm_tpl_store_code"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    store_id: Mapped[str] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"), nullable=False)
    code: Mapped[str] = mapped_column(String(64), nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    channel: Mapped[str] = mapped_column(String(24), default="WHATSAPP", nullable=False)
    whatsapp_template_name: Mapped[Optional[str]] = mapped_column(String(120))
    subject: Mapped[Optional[str]] = mapped_column(String(180))
    body: Mapped[str] = mapped_column(Text, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class CommunicationLog(Base, TimestampMixin):
    __tablename__ = "communication_logs"
    __table_args__ = (Index("ix_comm_logs_store_status", "store_id", "delivery_status"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    store_id: Mapped[str] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"), nullable=False)
    customer_id: Mapped[Optional[str]] = mapped_column(ForeignKey("customers.id", ondelete="SET NULL"))
    template_code: Mapped[Optional[str]] = mapped_column(String(64))
    channel: Mapped[str] = mapped_column(String(24), nullable=False)
    recipient: Mapped[str] = mapped_column(String(120), nullable=False)
    rendered_message: Mapped[str] = mapped_column(Text, nullable=False)
    delivery_status: Mapped[str] = mapped_column(String(32), default="QUEUED", nullable=False)  # SENT, FAILED, NOT_CONFIGURED, OPTED_OUT, MANUAL_PENDING
    provider_message_id: Mapped[Optional[str]] = mapped_column(String(120))
    error_message: Mapped[Optional[str]] = mapped_column(Text)
    retry_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    reference_type: Mapped[Optional[str]] = mapped_column(String(40))
    reference_id: Mapped[Optional[str]] = mapped_column(String(36))
    sent_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    triggered_by: Mapped[Optional[str]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class AutomationEvent(Base, TimestampMixin):
    __tablename__ = "automation_events"
    __table_args__ = (UniqueConstraint("store_id", "idempotency_key", name="uq_auto_event_idempotency"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    store_id: Mapped[str] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"), nullable=False)
    workflow_code: Mapped[str] = mapped_column(String(64), nullable=False)
    event_name: Mapped[str] = mapped_column(String(80), nullable=False)
    idempotency_key: Mapped[str] = mapped_column(String(160), nullable=False)
    payload_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class AutomationExecution(Base, TimestampMixin):
    __tablename__ = "automation_executions"
    __table_args__ = (Index("ix_auto_exec_workflow_status", "store_id", "workflow_code", "status"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    store_id: Mapped[str] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"), nullable=False)
    event_id: Mapped[str] = mapped_column(ForeignKey("automation_events.id", ondelete="CASCADE"), nullable=False)
    workflow_code: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="RUNNING", nullable=False)  # SUCCESS, FAILED, PARTIAL, SKIPPED
    attempts: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    n8n_dispatched: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    n8n_status_code: Mapped[Optional[int]] = mapped_column(Integer)
    result_summary: Mapped[Optional[str]] = mapped_column(Text)
    error_message: Mapped[Optional[str]] = mapped_column(Text)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    finished_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))


class BackupRun(Base, TimestampMixin):
    __tablename__ = "backup_runs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    store_id: Mapped[str] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False)  # VERIFIED, FAILED
    mechanism: Mapped[str] = mapped_column(String(40), nullable=False)
    file_path: Mapped[Optional[str]] = mapped_column(Text)
    checksum_sha256: Mapped[Optional[str]] = mapped_column(String(64))
    size_bytes: Mapped[Optional[int]] = mapped_column(Integer)
    verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    error_message: Mapped[Optional[str]] = mapped_column(Text)
    triggered_by: Mapped[Optional[str]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

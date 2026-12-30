from __future__ import annotations

import smtplib
import uuid
from datetime import datetime, timezone
from email.message import EmailMessage
from typing import Optional

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.automation import CommunicationLog
from app.models.crm import Customer


def send_email_message(
    db: Session,
    *,
    store_id: str,
    customer: Optional[Customer],
    recipient_email: str,
    subject: str,
    body_text: str,
    template_code: Optional[str] = None,
    reference_type: Optional[str] = None,
    reference_id: Optional[str] = None,
    triggered_by: Optional[str] = None,
) -> CommunicationLog:
    settings = get_settings()

    if customer and not customer.email_opt_in:
        log = CommunicationLog(
            id=str(uuid.uuid4()),
            store_id=store_id,
            customer_id=customer.id,
            template_code=template_code,
            channel="EMAIL",
            recipient=recipient_email,
            rendered_message=f"{subject}\n\n{body_text}",
            delivery_status="OPTED_OUT",
            error_message="Customer opted out of email notifications.",
            reference_type=reference_type,
            reference_id=reference_id,
            triggered_by=triggered_by,
        )
        db.add(log)
        db.flush()
        return log

    if not settings.smtp_configured:
        log = CommunicationLog(
            id=str(uuid.uuid4()),
            store_id=store_id,
            customer_id=customer.id if customer else None,
            template_code=template_code,
            channel="EMAIL",
            recipient=recipient_email,
            rendered_message=f"{subject}\n\n{body_text}",
            delivery_status="NOT_CONFIGURED",
            error_message="SMTP credentials (SMTP_HOST / SMTP_FROM_EMAIL) are not configured.",
            reference_type=reference_type,
            reference_id=reference_id,
            triggered_by=triggered_by,
        )
        db.add(log)
        db.flush()
        return log

    msg = EmailMessage()
    msg["From"] = settings.SMTP_FROM_EMAIL
    msg["To"] = recipient_email
    msg["Subject"] = subject
    msg.set_content(body_text)

    status_val = "FAILED"
    error_msg: Optional[str] = None
    sent_at: Optional[datetime] = None

    try:
        with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=15) as server:
            if settings.SMTP_USE_TLS:
                server.starttls()
            if settings.SMTP_USERNAME and settings.SMTP_PASSWORD:
                server.login(settings.SMTP_USERNAME, settings.SMTP_PASSWORD)
            server.send_message(msg)
        status_val = "SENT"
        sent_at = datetime.now(timezone.utc)
    except Exception as exc:
        error_msg = f"SMTP send failed: {exc}"

    log = CommunicationLog(
        id=str(uuid.uuid4()),
        store_id=store_id,
        customer_id=customer.id if customer else None,
        template_code=template_code,
        channel="EMAIL",
        recipient=recipient_email,
        rendered_message=f"{subject}\n\n{body_text}",
        delivery_status=status_val,
        error_message=error_msg,
        sent_at=sent_at,
        reference_type=reference_type,
        reference_id=reference_id,
        triggered_by=triggered_by,
    )
    db.add(log)
    db.flush()
    return log

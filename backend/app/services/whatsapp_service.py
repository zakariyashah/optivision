from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Dict, Optional

import httpx
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.automation import CommunicationLog
from app.models.crm import Customer


def render_template_text(template_body: str, variables: Dict[str, str]) -> str:
    rendered = template_body
    for k, v in variables.items():
        rendered = rendered.replace("{{" + k + "}}", str(v))
    return rendered


def normalize_indian_phone(phone: str) -> str:
    digits = "".join(ch for ch in phone if ch.isdigit())
    if len(digits) == 10:
        return "91" + digits
    return digits


def send_whatsapp_message(
    db: Session,
    *,
    store_id: str,
    customer: Optional[Customer],
    recipient_phone: str,
    message_text: str,
    template_code: Optional[str] = None,
    reference_type: Optional[str] = None,
    reference_id: Optional[str] = None,
    triggered_by: Optional[str] = None,
    existing_log: Optional[CommunicationLog] = None,
) -> CommunicationLog:
    settings = get_settings()

    if customer and not customer.whatsapp_opt_in:
        log = existing_log or CommunicationLog(
            id=str(uuid.uuid4()),
            store_id=store_id,
            customer_id=customer.id,
            template_code=template_code,
            channel="WHATSAPP",
            recipient=recipient_phone,
            rendered_message=message_text,
            delivery_status="OPTED_OUT",
            error_message="Customer has opted out of WhatsApp communications.",
            reference_type=reference_type,
            reference_id=reference_id,
            triggered_by=triggered_by,
        )
        if existing_log:
            log.delivery_status = "OPTED_OUT"
            log.error_message = "Customer has opted out of WhatsApp communications."
        else:
            db.add(log)
        db.flush()
        return log

    if not settings.whatsapp_configured:
        if existing_log:
            existing_log.delivery_status = "NOT_CONFIGURED"
            existing_log.error_message = (
                "WhatsApp Cloud API credentials (WHATSAPP_PHONE_NUMBER_ID / WHATSAPP_ACCESS_TOKEN) are not configured. "
                "Send manually via WhatsApp Business."
            )
            existing_log.retry_count += 1
            db.flush()
            return existing_log

        log = CommunicationLog(
            id=str(uuid.uuid4()),
            store_id=store_id,
            customer_id=customer.id if customer else None,
            template_code=template_code,
            channel="WHATSAPP",
            recipient=recipient_phone,
            rendered_message=message_text,
            delivery_status="NOT_CONFIGURED",
            error_message=(
                "WhatsApp Cloud API credentials (WHATSAPP_PHONE_NUMBER_ID / WHATSAPP_ACCESS_TOKEN) are not configured. "
                "Send manually via WhatsApp Business."
            ),
            reference_type=reference_type,
            reference_id=reference_id,
            triggered_by=triggered_by,
        )
        db.add(log)
        db.flush()
        return log

    url = f"https://graph.facebook.com/{settings.WHATSAPP_API_VERSION}/{settings.WHATSAPP_PHONE_NUMBER_ID}/messages"
    payload = {
        "messaging_product": "whatsapp",
        "to": normalize_indian_phone(recipient_phone),
        "type": "text",
        "text": {"preview_url": False, "body": message_text},
    }
    headers = {
        "Authorization": f"Bearer {settings.WHATSAPP_ACCESS_TOKEN}",
        "Content-Type": "application/json",
    }

    status_val = "FAILED"
    provider_id: Optional[str] = None
    error_msg: Optional[str] = None
    sent_at: Optional[datetime] = None

    try:
        with httpx.Client(timeout=15.0) as client:
            resp = client.post(url, json=payload, headers=headers)
            if 200 <= resp.status_code < 300:
                body = resp.json()
                msgs = body.get("messages") or []
                provider_id = msgs[0].get("id") if msgs else None
                status_val = "SENT"
                sent_at = datetime.now(timezone.utc)
            else:
                error_msg = f"WhatsApp API HTTP {resp.status_code}: {resp.text[:300]}"
    except Exception as exc:
        error_msg = f"WhatsApp API request error: {exc}"

    if existing_log:
        existing_log.delivery_status = status_val
        existing_log.provider_message_id = provider_id
        existing_log.error_message = error_msg
        existing_log.sent_at = sent_at
        existing_log.retry_count += 1
        db.flush()
        return existing_log

    log = CommunicationLog(
        id=str(uuid.uuid4()),
        store_id=store_id,
        customer_id=customer.id if customer else None,
        template_code=template_code,
        channel="WHATSAPP",
        recipient=recipient_phone,
        rendered_message=message_text,
        delivery_status=status_val,
        provider_message_id=provider_id,
        error_message=error_msg,
        sent_at=sent_at,
        reference_type=reference_type,
        reference_id=reference_id,
        triggered_by=triggered_by,
    )
    db.add(log)
    db.flush()
    return log

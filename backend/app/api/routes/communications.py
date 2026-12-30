from __future__ import annotations

import hashlib
import hmac
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import PlainTextResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permission
from app.core.config import get_settings
from app.core.database import get_db
from app.models.automation import CommunicationLog, CommunicationTemplate
from app.models.core import Store
from app.models.crm import Customer
from app.schemas.automation import SendCommunicationRequest, TemplateUpdate
from app.services.email_service import send_email_message
from app.services.whatsapp_service import render_template_text, send_whatsapp_message

router = APIRouter(prefix="/communications", tags=["Communications & WhatsApp"])
webhook_router = APIRouter(prefix="/webhooks", tags=["Webhooks"])


@router.get("/templates")
def list_templates(cu: CurrentUser = Depends(require_permission("communications:manage")), db: Session = Depends(get_db)):
    rows = db.execute(
        select(CommunicationTemplate).where(CommunicationTemplate.store_id == cu.store_id).order_by(CommunicationTemplate.code)
    ).scalars().all()
    return [
        {
            "id": t.id,
            "code": t.code,
            "name": t.name,
            "channel": t.channel,
            "whatsapp_template_name": t.whatsapp_template_name,
            "subject": t.subject,
            "body": t.body,
            "is_active": t.is_active,
        }
        for t in rows
    ]


@router.put("/templates/{code}")
def update_template(
    code: str,
    payload: TemplateUpdate,
    cu: CurrentUser = Depends(require_permission("communications:manage")),
    db: Session = Depends(get_db),
):
    t = db.execute(
        select(CommunicationTemplate).where(CommunicationTemplate.store_id == cu.store_id, CommunicationTemplate.code == code)
    ).scalar_one_or_none()
    if not t:
        raise HTTPException(status_code=404, detail="Template not found.")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(t, k, v)
    db.commit()
    return {"id": t.id, "code": t.code, "body": t.body}


@router.get("/logs")
def list_communication_logs(
    cu: CurrentUser = Depends(require_permission("communications:manage")),
    db: Session = Depends(get_db),
):
    rows = db.execute(
        select(CommunicationLog).where(CommunicationLog.store_id == cu.store_id).order_by(CommunicationLog.created_at.desc()).limit(150)
    ).scalars().all()
    return [
        {
            "id": l.id,
            "customer_id": l.customer_id,
            "template_code": l.template_code,
            "channel": l.channel,
            "recipient": l.recipient,
            "rendered_message": l.rendered_message,
            "delivery_status": l.delivery_status,
            "error_message": l.error_message,
            "retry_count": l.retry_count,
            "sent_at": l.sent_at.isoformat() if l.sent_at else None,
            "created_at": l.created_at.isoformat(),
        }
        for l in rows
    ]


@router.post("/send")
def send_communication(
    payload: SendCommunicationRequest,
    cu: CurrentUser = Depends(require_permission("communications:manage")),
    db: Session = Depends(get_db),
):
    cust = db.get(Customer, payload.customer_id) if payload.customer_id else None
    store = db.get(Store, cu.store_id)
    store_name = store.name if store else "OPTIVISION"

    body = payload.custom_message or ""
    subj = payload.subject or f"Message from {store_name}"
    if payload.template_code:
        tpl = db.execute(
            select(CommunicationTemplate).where(
                CommunicationTemplate.store_id == cu.store_id, CommunicationTemplate.code == payload.template_code
            )
        ).scalar_one_or_none()
        if not tpl:
            raise HTTPException(status_code=404, detail="Template not found.")
        vars_map = {"store_name": store_name, "customer_name": cust.full_name if cust else "Customer", **payload.variables}
        body = render_template_text(tpl.body, vars_map)
        if tpl.subject:
            subj = render_template_text(tpl.subject, vars_map)

    if not body:
        raise HTTPException(status_code=400, detail="Either template_code or custom_message is required.")

    if payload.channel.upper() == "EMAIL":
        recipient = payload.recipient_email or (cust.email if cust else None)
        if not recipient:
            raise HTTPException(status_code=400, detail="Recipient email address is required.")
        log = send_email_message(
            db,
            store_id=cu.store_id,
            customer=cust,
            recipient_email=recipient,
            subject=subj,
            body_text=body,
            template_code=payload.template_code,
            reference_type=payload.reference_type,
            reference_id=payload.reference_id,
            triggered_by=cu.user.id,
        )
    else:
        recipient = payload.recipient_phone or (cust.mobile if cust else None)
        if not recipient:
            raise HTTPException(status_code=400, detail="Recipient phone number is required.")
        log = send_whatsapp_message(
            db,
            store_id=cu.store_id,
            customer=cust,
            recipient_phone=recipient,
            message_text=body,
            template_code=payload.template_code,
            reference_type=payload.reference_type,
            reference_id=payload.reference_id,
            triggered_by=cu.user.id,
        )

    db.commit()
    return {
        "id": log.id,
        "channel": log.channel,
        "delivery_status": log.delivery_status,
        "rendered_message": log.rendered_message,
        "error_message": log.error_message,
    }


@router.post("/logs/{log_id}/retry")
def retry_communication(
    log_id: str,
    cu: CurrentUser = Depends(require_permission("communications:manage")),
    db: Session = Depends(get_db),
):
    log = db.get(CommunicationLog, log_id)
    if not log or log.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Communication log not found.")
    cust = db.get(Customer, log.customer_id) if log.customer_id else None
    updated = send_whatsapp_message(
        db,
        store_id=cu.store_id,
        customer=cust,
        recipient_phone=log.recipient,
        message_text=log.rendered_message,
        template_code=log.template_code,
        triggered_by=cu.user.id,
        existing_log=log,
    )
    db.commit()
    return {"id": updated.id, "delivery_status": updated.delivery_status, "retry_count": updated.retry_count, "error_message": updated.error_message}


@webhook_router.get("/whatsapp")
def verify_whatsapp_webhook(
    hub_mode: Optional[str] = Query(default=None, alias="hub.mode"),
    hub_verify_token: Optional[str] = Query(default=None, alias="hub.verify_token"),
    hub_challenge: Optional[str] = Query(default=None, alias="hub.challenge"),
):
    settings = get_settings()
    if hub_mode == "subscribe" and settings.WHATSAPP_WEBHOOK_VERIFY_TOKEN and hub_verify_token == settings.WHATSAPP_WEBHOOK_VERIFY_TOKEN:
        return PlainTextResponse(hub_challenge or "")
    raise HTTPException(status_code=403, detail="Webhook verification failed.")


@webhook_router.post("/whatsapp")
async def receive_whatsapp_webhook(request: Request, db: Session = Depends(get_db)):
    settings = get_settings()
    body_bytes = await request.body()
    if settings.WHATSAPP_APP_SECRET:
        sig = request.headers.get("X-Hub-Signature-256", "")
        expected = "sha256=" + hmac.new(settings.WHATSAPP_APP_SECRET.encode("utf-8"), body_bytes, hashlib.sha256).hexdigest()
        if not hmac.compare_digest(sig, expected):
            raise HTTPException(status_code=401, detail="Invalid webhook signature.")
    payload = await request.json()
    for entry in payload.get("entry", []):
        for change in entry.get("changes", []):
            statuses = change.get("value", {}).get("statuses", [])
            for st in statuses:
                msg_id = st.get("id")
                status_str = st.get("status", "").upper()
                if msg_id:
                    log = db.execute(select(CommunicationLog).where(CommunicationLog.provider_message_id == msg_id)).scalar_one_or_none()
                    if log and status_str in ("SENT", "DELIVERED", "READ", "FAILED"):
                        log.delivery_status = status_str
    db.commit()
    return {"status": "ok"}

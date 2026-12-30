from __future__ import annotations

import hashlib
import hmac
import json
import sqlite3
import subprocess
import uuid
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from typing import Any, Dict, Optional
from zoneinfo import ZoneInfo

import httpx
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.automation import AutomationEvent, AutomationExecution, BackupRun, CommunicationLog, CommunicationTemplate
from app.models.core import Store
from app.models.crm import Customer, CustomerFollowup, Prescription
from app.models.inventory import Inventory, Product
from app.models.sales import Expense, Invoice, Order, Payment
from app.services.realtime import create_notification
from app.services.whatsapp_service import render_template_text, send_whatsapp_message


WORKFLOW_CATALOG = [
    ("NEW_CUSTOMER", "Workflow 1 — New Customer Onboarding", "Triggered on customer registration"),
    ("NEW_ORDER", "Workflow 2 — New Optical Order", "Triggered on order confirmation"),
    ("LOW_STOCK", "Workflow 3 — Low Stock Alert", "Triggered when stock falls below min threshold"),
    ("ORDER_DELAY", "Workflow 4 — Overdue Order Alert", "Triggered when expected completion date passes"),
    ("ORDER_READY", "Workflow 5 — Order Ready for Pickup", "Triggered when quality check passes"),
    ("PAYMENT_REMINDER", "Workflow 6 — Payment Balance Reminder", "Triggered for unpaid balances"),
    ("DAILY_REPORT", "Workflow 7 — Daily Store Closing Report", "Generates daily sales & collections summary"),
    ("CUSTOMER_RETENTION", "Workflow 8 — Retention & Eye Checkup Follow-Up", "Creates follow-up tasks & sends recall messages"),
    ("PURCHASE_RECEIVED", "Workflow 9 — Purchase Goods Receipt", "Triggered when GRN is accepted"),
    ("DAILY_BACKUP", "Workflow 10 — Verified Database Backup", "Creates and verifies SHA-256 backup"),
]


def _dispatch_n8n(workflow_code: str, event_name: str, payload: Dict[str, Any]) -> tuple[bool, Optional[int], Optional[str]]:
    settings = get_settings()
    if not settings.n8n_configured:
        return False, None, None
    body_bytes = json.dumps(
        {"workflow_code": workflow_code, "event_name": event_name, "payload": payload},
        default=str,
    ).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    if settings.N8N_WEBHOOK_SECRET:
        sig = hmac.new(settings.N8N_WEBHOOK_SECRET.encode("utf-8"), body_bytes, hashlib.sha256).hexdigest()
        headers["X-Optivision-Signature"] = sig
    try:
        with httpx.Client(timeout=8.0) as client:
            resp = client.post(settings.N8N_WEBHOOK_URL, content=body_bytes, headers=headers)
            return True, resp.status_code, None if resp.is_success else f"n8n HTTP {resp.status_code}"
    except Exception as exc:
        return False, None, str(exc)


def _get_template_text(db: Session, store_id: str, code: str, fallback: str) -> str:
    tpl = db.execute(
        select(CommunicationTemplate).where(
            CommunicationTemplate.store_id == store_id,
            CommunicationTemplate.code == code,
            CommunicationTemplate.is_active.is_(True),
        )
    ).scalar_one_or_none()
    return tpl.body if tpl else fallback


def trigger_workflow_event(
    db: Session,
    *,
    store_id: str,
    workflow_code: str,
    event_name: str,
    idempotency_key: str,
    payload: Dict[str, Any],
    summary: str,
    triggered_by: Optional[str] = None,
) -> tuple[AutomationExecution, bool]:
    """
    Record an idempotent AutomationEvent + AutomationExecution and optionally notify n8n.
    Returns (execution, duplicate_skipped).
    """
    existing = db.execute(
        select(AutomationEvent).where(
            AutomationEvent.store_id == store_id,
            AutomationEvent.idempotency_key == idempotency_key,
        )
    ).scalar_one_or_none()
    if existing is not None:
        prev_exec = db.execute(
            select(AutomationExecution)
            .where(AutomationExecution.event_id == existing.id)
            .order_by(AutomationExecution.created_at.desc())
        ).scalars().first()
        if prev_exec:
            return prev_exec, True

    event = AutomationEvent(
        id=str(uuid.uuid4()),
        store_id=store_id,
        workflow_code=workflow_code,
        event_name=event_name,
        idempotency_key=idempotency_key,
        payload_json=json.dumps(payload, default=str),
    )
    db.add(event)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        existing = db.execute(
            select(AutomationEvent).where(
                AutomationEvent.store_id == store_id,
                AutomationEvent.idempotency_key == idempotency_key,
            )
        ).scalar_one()
        prev_exec = db.execute(
            select(AutomationExecution).where(AutomationExecution.event_id == existing.id)
        ).scalars().first()
        return prev_exec, True  # type: ignore[return-value]

    dispatched, code, err = _dispatch_n8n(workflow_code, event_name, payload)
    status_val = "PARTIAL" if err else "SUCCESS"
    execution = AutomationExecution(
        id=str(uuid.uuid4()),
        store_id=store_id,
        event_id=event.id,
        workflow_code=workflow_code,
        status=status_val,
        attempts=1,
        n8n_dispatched=dispatched,
        n8n_status_code=code,
        result_summary=summary,
        error_message=err,
        finished_at=datetime.now(timezone.utc),
    )
    db.add(execution)
    db.flush()
    return execution, False


def retry_execution(db: Session, execution: AutomationExecution) -> AutomationExecution:
    event = db.get(AutomationEvent, execution.event_id)
    payload = json.loads(event.payload_json) if event else {}
    dispatched, code, err = _dispatch_n8n(
        execution.workflow_code,
        event.event_name if event else execution.workflow_code,
        payload,
    )
    execution.attempts += 1
    execution.n8n_dispatched = dispatched
    execution.n8n_status_code = code
    execution.error_message = err
    execution.status = "PARTIAL" if err else "SUCCESS"
    execution.finished_at = datetime.now(timezone.utc)
    db.flush()
    return execution


def run_low_stock_check(db: Session, store_id: str, product: Product, inv: Inventory, user_id: Optional[str] = None):
    if inv.quantity_on_hand <= product.min_stock:
        suggested = max(product.min_stock * 2 - inv.quantity_on_hand, 5)
        severity = "CRITICAL" if inv.quantity_on_hand <= 0 else "WARNING"
        create_notification(
            db,
            store_id=store_id,
            target_role="INVENTORY_MANAGER",
            title=f"Low Stock: {product.name}",
            message=f"SKU {product.sku} has {inv.quantity_on_hand} left (min {product.min_stock}). Suggested reorder: {suggested}.",
            severity=severity,
            entity_type="product",
            entity_id=product.id,
        )
        day_key = datetime.now(ZoneInfo("Asia/Kolkata")).strftime("%Y-%m-%d")
        trigger_workflow_event(
            db,
            store_id=store_id,
            workflow_code="LOW_STOCK",
            event_name="stock.below_threshold",
            idempotency_key=f"low_stock:{product.id}:{inv.quantity_on_hand}:{day_key}",
            payload={
                "product_id": product.id,
                "sku": product.sku,
                "name": product.name,
                "current_qty": inv.quantity_on_hand,
                "min_stock": product.min_stock,
                "suggested_reorder_qty": suggested,
            },
            summary=f"Low stock alert for {product.name} ({inv.quantity_on_hand} on hand, suggested reorder {suggested})",
            triggered_by=user_id,
        )


def run_overdue_orders_job(db: Session, store_id: str, user_id: Optional[str] = None) -> dict:
    today = datetime.now(ZoneInfo("Asia/Kolkata")).date()
    active_statuses = ("CONFIRMED", "ADVANCE_PAYMENT", "PROCESSING", "LABORATORY_ORDER", "RECEIVED", "QUALITY_CHECK")
    orders = db.execute(
        select(Order).where(
            Order.store_id == store_id,
            Order.status.in_(active_statuses),
            Order.expected_completion_date.is_not(None),
            Order.expected_completion_date < today,
        )
    ).scalars().all()

    flagged = 0
    for order in orders:
        if not order.is_overdue:
            order.is_overdue = True
        flagged += 1
        existing_fu = db.execute(
            select(CustomerFollowup).where(
                CustomerFollowup.store_id == store_id,
                CustomerFollowup.customer_id == order.customer_id,
                CustomerFollowup.followup_type == "ORDER_DELAY",
                CustomerFollowup.status == "PENDING",
            )
        ).scalars().first()
        if not existing_fu:
            db.add(
                CustomerFollowup(
                    id=str(uuid.uuid4()),
                    store_id=store_id,
                    customer_id=order.customer_id,
                    followup_type="ORDER_DELAY",
                    due_date=today,
                    status="PENDING",
                    notes=f"Overdue order {order.order_number} (expected {order.expected_completion_date.strftime('%d/%m/%Y')})",
                )
            )
        create_notification(
            db,
            store_id=store_id,
            target_role="MANAGER",
            title=f"Order Delayed: {order.order_number}",
            message=f"Expected date {order.expected_completion_date.strftime('%d/%m/%Y')} has passed.",
            severity="WARNING",
            entity_type="order",
            entity_id=order.id,
        )
        trigger_workflow_event(
            db,
            store_id=store_id,
            workflow_code="ORDER_DELAY",
            event_name="order.overdue",
            idempotency_key=f"order_delay:{order.id}:{today.isoformat()}",
            payload={"order_id": order.id, "order_number": order.order_number},
            summary=f"Order {order.order_number} marked overdue",
            triggered_by=user_id,
        )
    db.flush()
    return {"checked": len(orders), "flagged_overdue": flagged}


def run_payment_reminders_job(db: Session, store_id: str, user_id: Optional[str] = None) -> dict:
    today = datetime.now(ZoneInfo("Asia/Kolkata")).date()
    store = db.get(Store, store_id)
    store_name = store.name if store else "OPTIVISION"

    invoices = db.execute(
        select(Invoice).where(
            Invoice.store_id == store_id,
            Invoice.status == "ISSUED",
            Invoice.outstanding_amount > Decimal("0.00"),
        )
    ).scalars().all()

    sent_or_logged = 0
    for inv in invoices:
        cust = db.get(Customer, inv.customer_id)
        if not cust:
            continue
        idem = f"pay_rem:{inv.id}:{today.isoformat()}"
        tpl = _get_template_text(
            db,
            store_id,
            "PAYMENT_REMINDER",
            "Hello {{customer_name}}, a gentle reminder from {{store_name}} for pending balance ₹{{balance}} on invoice {{invoice_number}}.",
        )
        msg = render_template_text(
            tpl,
            {
                "customer_name": cust.full_name,
                "store_name": store_name,
                "balance": f"{inv.outstanding_amount:.2f}",
                "invoice_number": inv.invoice_number,
            },
        )
        _, skipped = trigger_workflow_event(
            db,
            store_id=store_id,
            workflow_code="PAYMENT_REMINDER",
            event_name="payment.reminder_due",
            idempotency_key=idem,
            payload={"invoice_id": inv.id, "balance": str(inv.outstanding_amount)},
            summary=f"Payment reminder processed for invoice {inv.invoice_number}",
            triggered_by=user_id,
        )
        if not skipped:
            send_whatsapp_message(
                db,
                store_id=store_id,
                customer=cust,
                recipient_phone=cust.mobile,
                message_text=msg,
                template_code="PAYMENT_REMINDER",
                reference_type="invoice",
                reference_id=inv.id,
                triggered_by=user_id,
            )
            sent_or_logged += 1
    db.flush()
    return {"open_invoices": len(invoices), "reminders_processed": sent_or_logged}


def run_retention_job(db: Session, store_id: str, user_id: Optional[str] = None) -> dict:
    today = datetime.now(ZoneInfo("Asia/Kolkata")).date()
    store = db.get(Store, store_id)
    store_name = store.name if store else "OPTIVISION"
    due_rxs = db.execute(
        select(Prescription).where(
            Prescription.store_id == store_id,
            Prescription.review_recommended_date.is_not(None),
            Prescription.review_recommended_date <= today,
        )
    ).scalars().all()
    created = 0
    for rx in due_rxs:
        cust = db.get(Customer, rx.customer_id)
        if not cust:
            continue
        idem = f"retention:{cust.id}:{today.strftime('%Y-%m')}"
        _, skipped = trigger_workflow_event(
            db,
            store_id=store_id,
            workflow_code="CUSTOMER_RETENTION",
            event_name="customer.eye_checkup_due",
            idempotency_key=idem,
            payload={"customer_id": cust.id, "prescription_id": rx.id},
            summary=f"Eye checkup follow-up scheduled for {cust.full_name}",
            triggered_by=user_id,
        )
        if not skipped:
            db.add(
                CustomerFollowup(
                    id=str(uuid.uuid4()),
                    store_id=store_id,
                    customer_id=cust.id,
                    followup_type="EYE_CHECKUP_RECALL",
                    due_date=today,
                    status="PENDING",
                    notes=f"Annual eye checkup review due (Rx {rx.prescription_code})",
                )
            )
            tpl = _get_template_text(
                db,
                store_id,
                "EYE_CHECKUP_REMINDER",
                "Hello {{customer_name}}, your periodic eye checkup at {{store_name}} is due. Book your visit today!",
            )
            msg = render_template_text(tpl, {"customer_name": cust.full_name, "store_name": store_name})
            send_whatsapp_message(
                db,
                store_id=store_id,
                customer=cust,
                recipient_phone=cust.mobile,
                message_text=msg,
                template_code="EYE_CHECKUP_REMINDER",
                reference_type="customer",
                reference_id=cust.id,
                triggered_by=user_id,
            )
            created += 1
    db.flush()
    return {"eligible_prescriptions": len(due_rxs), "retention_tasks_created": created}


def run_daily_report_job(db: Session, store_id: str, user_id: Optional[str] = None) -> dict:
    ist = ZoneInfo("Asia/Kolkata")
    today = datetime.now(ist).date()
    start_dt = datetime(today.year, today.month, today.day, tzinfo=ist).astimezone(timezone.utc)
    end_dt = start_dt + timedelta(days=1)

    sales_total = db.execute(
        select(func.coalesce(func.sum(Invoice.grand_total), Decimal("0.00"))).where(
            Invoice.store_id == store_id,
            Invoice.status == "ISSUED",
            Invoice.invoice_date >= start_dt,
            Invoice.invoice_date < end_dt,
        )
    ).scalar_one()
    collections_total = db.execute(
        select(func.coalesce(func.sum(Payment.amount), Decimal("0.00"))).where(
            Payment.store_id == store_id,
            Payment.paid_at >= start_dt,
            Payment.paid_at < end_dt,
        )
    ).scalar_one()
    expenses_total = db.execute(
        select(func.coalesce(func.sum(Expense.amount), Decimal("0.00"))).where(
            Expense.store_id == store_id,
            Expense.entry_type == "EXPENSE",
            Expense.expense_date == today,
        )
    ).scalar_one()
    outstanding_total = db.execute(
        select(func.coalesce(func.sum(Invoice.outstanding_amount), Decimal("0.00"))).where(
            Invoice.store_id == store_id,
            Invoice.status == "ISSUED",
        )
    ).scalar_one()

    report_summary = (
        f"Daily Report ({today.strftime('%d/%m/%Y')}): Sales ₹{sales_total:.2f}, "
        f"Collections ₹{collections_total:.2f}, Expenses ₹{expenses_total:.2f}, Outstanding ₹{outstanding_total:.2f}"
    )
    create_notification(
        db,
        store_id=store_id,
        target_role="OWNER",
        title=f"Daily Closing Report — {today.strftime('%d/%m/%Y')}",
        message=report_summary,
        severity="INFO",
        entity_type="report",
    )
    trigger_workflow_event(
        db,
        store_id=store_id,
        workflow_code="DAILY_REPORT",
        event_name="report.daily_generated",
        idempotency_key=f"daily_report:{store_id}:{today.isoformat()}",
        payload={
            "date": today.isoformat(),
            "sales": str(sales_total),
            "collections": str(collections_total),
            "expenses": str(expenses_total),
            "outstanding": str(outstanding_total),
        },
        summary=report_summary,
        triggered_by=user_id,
    )
    db.flush()
    return {
        "date": today.strftime("%d/%m/%Y"),
        "sales": str(sales_total),
        "collections": str(collections_total),
        "expenses": str(expenses_total),
        "outstanding": str(outstanding_total),
    }


def run_verified_backup(db: Session, store_id: str, user_id: Optional[str] = None) -> BackupRun:
    settings = get_settings()
    ts = datetime.now(ZoneInfo("Asia/Kolkata")).strftime("%Y%m%d_%H%M%S")
    backup_dir = Path(settings.BACKUP_DIR).resolve()
    backup_dir.mkdir(parents=True, exist_ok=True)

    mechanism = "sqlite_online_backup"
    out_file = backup_dir / f"optivision_backup_{ts}.db"
    verified = False
    error_msg: Optional[str] = None
    checksum: Optional[str] = None
    size_bytes: Optional[int] = None

    try:
        if settings.DATABASE_URL.startswith("sqlite:///"):
            src_path = settings.DATABASE_URL.replace("sqlite:///", "", 1)
            if src_path == ":memory:":
                raise RuntimeError("In-memory SQLite database cannot be persisted as a file backup.")
            src_conn = sqlite3.connect(src_path)
            dst_conn = sqlite3.connect(str(out_file))
            try:
                src_conn.backup(dst_conn)
            finally:
                dst_conn.close()
                src_conn.close()
            # Integrity check on backed-up file
            chk_conn = sqlite3.connect(str(out_file))
            res = chk_conn.execute("PRAGMA integrity_check").fetchone()
            chk_conn.close()
            if not res or res[0] != "ok":
                raise RuntimeError(f"SQLite backup integrity check failed: {res}")
            verified = True
        else:
            mechanism = "pg_dump"
            out_file = backup_dir / f"optivision_backup_{ts}.sql"
            pg_url = settings.DATABASE_URL.replace("+psycopg", "")
            proc = subprocess.run(
                ["pg_dump", pg_url, "-f", str(out_file)],
                capture_output=True,
                text=True,
                timeout=120,
            )
            if proc.returncode != 0:
                raise RuntimeError(proc.stderr.strip() or "pg_dump failed")
            verified = out_file.exists() and out_file.stat().st_size > 0

        if out_file.exists():
            data = out_file.read_bytes()
            size_bytes = len(data)
            checksum = hashlib.sha256(data).hexdigest()
    except Exception as exc:
        verified = False
        error_msg = str(exc)

    run = BackupRun(
        id=str(uuid.uuid4()),
        store_id=store_id,
        status="VERIFIED" if verified else "FAILED",
        mechanism=mechanism,
        file_path=str(out_file) if out_file.exists() else None,
        checksum_sha256=checksum,
        size_bytes=size_bytes,
        verified=verified,
        error_message=error_msg,
        triggered_by=user_id,
    )
    db.add(run)
    if not verified:
        create_notification(
            db,
            store_id=store_id,
            target_role="OWNER",
            title="Database Backup Failed",
            message=error_msg or "Backup verification failed",
            severity="CRITICAL",
            entity_type="backup",
            entity_id=run.id,
        )
    trigger_workflow_event(
        db,
        store_id=store_id,
        workflow_code="DAILY_BACKUP",
        event_name="backup.completed" if verified else "backup.failed",
        idempotency_key=f"backup:{run.id}",
        payload={"backup_id": run.id, "verified": verified, "checksum": checksum, "error": error_msg},
        summary=f"Backup {run.status} via {mechanism}" + (f" ({size_bytes} bytes)" if size_bytes else ""),
        triggered_by=user_id,
    )
    db.flush()
    return run

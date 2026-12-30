from __future__ import annotations

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, bearer_scheme, get_current_user, require_permission
from app.core.config import get_settings
from app.core.database import get_db
from app.models.automation import AutomationExecution, BackupRun
from app.models.core import Store
from app.services.automation_engine import (
    WORKFLOW_CATALOG,
    retry_execution,
    run_daily_report_job,
    run_overdue_orders_job,
    run_payment_reminders_job,
    run_retention_job,
    run_verified_backup,
)

router = APIRouter(prefix="/automations", tags=["Automation Engine"])


def _authorize_job(
    request: Request,
    x_cron_secret: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> tuple[str, str | None]:
    settings = get_settings()
    if x_cron_secret and x_cron_secret == settings.CRON_SECRET:
        store = db.execute(select(Store).where(Store.is_primary.is_(True))).scalar_one()
        return store.id, None

    auth_header = request.headers.get("Authorization")
    if auth_header and auth_header.startswith("Bearer "):
        token = auth_header.split(" ", 1)[1]
        from fastapi.security import HTTPAuthorizationCredentials
        cu = get_current_user(request, HTTPAuthorizationCredentials(scheme="Bearer", credentials=token), db)
        if not cu.has_permission("automations:manage"):
            raise HTTPException(status_code=403, detail="Insufficient permissions for automation execution.")
        return cu.store_id, cu.user.id
    raise HTTPException(status_code=401, detail="Valid auth session or X-Cron-Secret required.")


@router.get("/workflows")
def list_workflows(cu: CurrentUser = Depends(require_permission("automations:manage")), db: Session = Depends(get_db)):
    settings = get_settings()
    execs = db.execute(
        select(AutomationExecution)
        .where(AutomationExecution.store_id == cu.store_id)
        .order_by(AutomationExecution.created_at.desc())
        .limit(100)
    ).scalars().all()
    return {
        "n8n_configured": settings.n8n_configured,
        "workflows": [{"code": c, "name": n, "description": d} for c, n, d in WORKFLOW_CATALOG],
        "executions": [
            {
                "id": ex.id,
                "workflow_code": ex.workflow_code,
                "status": ex.status,
                "attempts": ex.attempts,
                "n8n_dispatched": ex.n8n_dispatched,
                "n8n_status_code": ex.n8n_status_code,
                "result_summary": ex.result_summary,
                "error_message": ex.error_message,
                "started_at": ex.started_at.isoformat(),
                "finished_at": ex.finished_at.isoformat() if ex.finished_at else None,
            }
            for ex in execs
        ],
    }


@router.post("/executions/{execution_id}/retry")
def retry_workflow_execution(
    execution_id: str,
    cu: CurrentUser = Depends(require_permission("automations:manage")),
    db: Session = Depends(get_db),
):
    ex = db.get(AutomationExecution, execution_id)
    if not ex or ex.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Execution record not found.")
    updated = retry_execution(db, ex)
    db.commit()
    return {"id": updated.id, "status": updated.status, "attempts": updated.attempts, "error_message": updated.error_message}


@router.post("/jobs/run-overdue")
def trigger_overdue_job(auth: tuple[str, str | None] = Depends(_authorize_job), db: Session = Depends(get_db)):
    store_id, user_id = auth
    res = run_overdue_orders_job(db, store_id, user_id)
    db.commit()
    return res


@router.post("/jobs/run-reminders")
def trigger_reminders_job(auth: tuple[str, str | None] = Depends(_authorize_job), db: Session = Depends(get_db)):
    store_id, user_id = auth
    res = run_payment_reminders_job(db, store_id, user_id)
    db.commit()
    return res


@router.post("/jobs/run-retention")
def trigger_retention_job(auth: tuple[str, str | None] = Depends(_authorize_job), db: Session = Depends(get_db)):
    store_id, user_id = auth
    res = run_retention_job(db, store_id, user_id)
    db.commit()
    return res


@router.post("/jobs/run-daily-report")
def trigger_daily_report(auth: tuple[str, str | None] = Depends(_authorize_job), db: Session = Depends(get_db)):
    store_id, user_id = auth
    res = run_daily_report_job(db, store_id, user_id)
    db.commit()
    return res


@router.post("/jobs/run-backup")
def trigger_backup(auth: tuple[str, str | None] = Depends(_authorize_job), db: Session = Depends(get_db)):
    store_id, user_id = auth
    run = run_verified_backup(db, store_id, user_id)
    db.commit()
    return {
        "id": run.id,
        "status": run.status,
        "mechanism": run.mechanism,
        "verified": run.verified,
        "checksum_sha256": run.checksum_sha256,
        "size_bytes": run.size_bytes,
        "error_message": run.error_message,
    }


@router.get("/backups")
def list_backups(cu: CurrentUser = Depends(require_permission("automations:manage")), db: Session = Depends(get_db)):
    runs = db.execute(select(BackupRun).where(BackupRun.store_id == cu.store_id).order_by(BackupRun.created_at.desc()).limit(30)).scalars().all()
    return [
        {
            "id": r.id,
            "status": r.status,
            "mechanism": r.mechanism,
            "verified": r.verified,
            "checksum_sha256": r.checksum_sha256,
            "size_bytes": r.size_bytes,
            "error_message": r.error_message,
            "created_at": r.created_at.isoformat(),
        }
        for r in runs
    ]

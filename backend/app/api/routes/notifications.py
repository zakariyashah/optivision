from __future__ import annotations

import asyncio
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, get_current_user
from app.core.database import get_db
from app.models.core import Notification
from app.services.realtime import realtime_hub

router = APIRouter(tags=["Notifications & Realtime"])


@router.get("/notifications")
def list_notifications(cu: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.execute(
        select(Notification).where(Notification.store_id == cu.store_id).order_by(Notification.created_at.desc()).limit(60)
    ).scalars().all()
    filtered = [
        n for n in rows
        if (n.target_user_id is None or n.target_user_id == cu.user.id)
        and (n.target_role is None or "OWNER" in cu.roles or n.target_role in cu.roles)
    ]
    return {
        "unread_count": sum(1 for n in filtered if not n.is_read),
        "items": [
            {
                "id": n.id,
                "title": n.title,
                "message": n.message,
                "severity": n.severity,
                "target_role": n.target_role,
                "entity_type": n.entity_type,
                "entity_id": n.entity_id,
                "is_read": n.is_read,
                "created_at": n.created_at.isoformat(),
            }
            for n in filtered
        ],
    }


@router.post("/notifications/{notif_id}/read")
def mark_read(notif_id: str, cu: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    n = db.get(Notification, notif_id)
    if n and n.store_id == cu.store_id:
        n.is_read = True
        n.read_at = datetime.now(timezone.utc)
        db.commit()
    return {"status": "ok"}


@router.post("/notifications/read-all")
def mark_all_read(cu: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    now = datetime.now(timezone.utc)
    for n in db.execute(select(Notification).where(Notification.store_id == cu.store_id, Notification.is_read.is_(False))).scalars().all():
        n.is_read = True
        n.read_at = now
    db.commit()
    return {"status": "ok"}


@router.get("/realtime/stream")
async def realtime_stream(request: Request, cu: CurrentUser = Depends(get_current_user)):
    queue = realtime_hub.subscribe(cu.store_id)

    async def event_gen():
        try:
            yield 'event: connected\ndata: {"status":"ok"}\n\n'
            while True:
                if await request.is_disconnected():
                    break
                try:
                    msg = await asyncio.wait_for(queue.get(), timeout=20.0)
                    yield f"event: update\ndata: {msg}\n\n"
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            realtime_hub.unsubscribe(cu.store_id, queue)

    return StreamingResponse(event_gen(), media_type="text/event-stream")

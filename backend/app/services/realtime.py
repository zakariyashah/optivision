from __future__ import annotations

import asyncio
import json
import uuid
from collections import defaultdict
from typing import Any, Dict, Set

from sqlalchemy.orm import Session

from app.models.core import Notification


class RealtimeHub:
    def __init__(self) -> None:
        self._subscribers: Dict[str, Set[asyncio.Queue[str]]] = defaultdict(set)

    def subscribe(self, store_id: str) -> asyncio.Queue[str]:
        q: asyncio.Queue[str] = asyncio.Queue(maxsize=100)
        self._subscribers[store_id].add(q)
        return q

    def unsubscribe(self, store_id: str, q: asyncio.Queue[str]) -> None:
        self._subscribers[store_id].discard(q)

    def publish(self, store_id: str, event_type: str, data: Dict[str, Any]) -> None:
        payload = json.dumps({"event": event_type, "data": data}, default=str)
        for q in list(self._subscribers.get(store_id, set())):
            try:
                q.put_nowait(payload)
            except asyncio.QueueFull:
                pass


realtime_hub = RealtimeHub()


def create_notification(
    db: Session,
    *,
    store_id: str,
    title: str,
    message: str,
    severity: str = "INFO",
    target_role: str | None = None,
    target_user_id: str | None = None,
    entity_type: str | None = None,
    entity_id: str | None = None,
) -> Notification:
    notif = Notification(
        id=str(uuid.uuid4()),
        store_id=store_id,
        target_role=target_role,
        target_user_id=target_user_id,
        title=title,
        message=message,
        severity=severity,
        entity_type=entity_type,
        entity_id=entity_id,
        is_read=False,
    )
    db.add(notif)
    db.flush()
    realtime_hub.publish(
        store_id,
        "notification",
        {
            "id": notif.id,
            "title": title,
            "message": message,
            "severity": severity,
            "target_role": target_role,
            "entity_type": entity_type,
            "entity_id": entity_id,
        },
    )
    return notif

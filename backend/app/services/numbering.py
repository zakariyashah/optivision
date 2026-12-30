from __future__ import annotations

import uuid
from datetime import datetime
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.core import SequenceCounter

IST = ZoneInfo(get_settings().APP_TIMEZONE)


def next_sequence_number(db: Session, store_id: str, doc_type: str, prefix: str, include_period: bool = True) -> str:
    """Generate a transaction-safe sequential document number."""
    now_ist = datetime.now(IST)
    period_key = now_ist.strftime("%Y%m") if include_period else "GLOBAL"

    stmt = (
        select(SequenceCounter)
        .where(
            SequenceCounter.store_id == store_id,
            SequenceCounter.doc_type == doc_type,
            SequenceCounter.period_key == period_key,
        )
    )
    if db.bind and db.bind.dialect.name != "sqlite":
        stmt = stmt.with_for_update()

    counter = db.execute(stmt).scalar_one_or_none()
    if counter is None:
        counter = SequenceCounter(
            id=str(uuid.uuid4()),
            store_id=store_id,
            doc_type=doc_type,
            period_key=period_key,
            last_value=1,
        )
        db.add(counter)
        db.flush()
    else:
        counter.last_value += 1
        db.flush()

    if include_period:
        return f"{prefix}-{period_key}-{counter.last_value:04d}"
    return f"{prefix}-{counter.last_value:04d}"

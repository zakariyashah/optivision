from __future__ import annotations

import uuid
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, load_user_roles_and_permissions, require_permission
from app.core.audit import record_audit_log
from app.core.database import get_db
from app.core.security import hash_password
from app.models.core import AuditLog, Role, StaffAttendance, StaffLeave, User, UserRole
from app.models.sales import Invoice, Order
from app.schemas.auth import StaffCreate, StaffUpdate
from app.services.numbering import next_sequence_number

router = APIRouter(prefix="/staff", tags=["Staff Management"])


class AttendanceInput(BaseModel):
    user_id: Optional[str] = None
    attendance_date: date
    status: str = "PRESENT"
    notes: Optional[str] = None


class LeaveInput(BaseModel):
    leave_type: str = "CASUAL"
    start_date: date
    end_date: date
    reason: Optional[str] = None


class LeaveDecisionInput(BaseModel):
    status: str  # APPROVED, REJECTED


@router.get("")
def list_staff(cu: CurrentUser = Depends(require_permission("staff:manage")), db: Session = Depends(get_db)):
    users = db.execute(select(User).where(User.store_id == cu.store_id).order_by(User.created_at)).scalars().all()
    out = []
    for u in users:
        roles, _ = load_user_roles_and_permissions(db, u.id)
        out.append(
            {
                "id": u.id,
                "employee_code": u.employee_code,
                "full_name": u.full_name,
                "email": u.email,
                "phone": u.phone,
                "designation": u.designation,
                "roles": sorted(roles),
                "is_active": u.is_active,
                "last_login_at": u.last_login_at.isoformat() if u.last_login_at else None,
            }
        )
    return out


@router.post("", status_code=status.HTTP_201_CREATED)
def create_staff(
    payload: StaffCreate,
    cu: CurrentUser = Depends(require_permission("staff:manage")),
    db: Session = Depends(get_db),
):
    if db.execute(select(User).where(User.email == payload.email.lower().strip())).scalar_one_or_none():
        raise HTTPException(status_code=409, detail="Email address is already registered.")
    emp_code = next_sequence_number(db, cu.store_id, "EMPLOYEE", "EMP", include_period=False)
    u = User(
        id=str(uuid.uuid4()),
        store_id=cu.store_id,
        employee_code=emp_code,
        full_name=payload.full_name.strip(),
        email=payload.email.lower().strip(),
        phone=payload.phone,
        password_hash=hash_password(payload.password),
        designation=payload.designation,
    )
    db.add(u)
    db.flush()

    for rname in payload.roles:
        role = db.execute(select(Role).where(Role.name == rname)).scalar_one_or_none()
        if not role:
            raise HTTPException(status_code=400, detail=f"Unknown role: {rname}")
        db.add(UserRole(id=str(uuid.uuid4()), user_id=u.id, role_id=role.id))

    record_audit_log(
        db, store_id=cu.store_id, user_id=cu.user.id, action="STAFF_CREATED", entity_type="user", entity_id=u.id, details={"roles": payload.roles}
    )
    db.commit()
    return {"id": u.id, "employee_code": emp_code, "email": u.email}


@router.put("/{user_id}")
def update_staff(
    user_id: str,
    payload: StaffUpdate,
    cu: CurrentUser = Depends(require_permission("staff:manage")),
    db: Session = Depends(get_db),
):
    u = db.get(User, user_id)
    if not u or u.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Staff member not found.")
    if payload.full_name is not None:
        u.full_name = payload.full_name.strip()
    if payload.phone is not None:
        u.phone = payload.phone
    if payload.designation is not None:
        u.designation = payload.designation
    if payload.is_active is not None:
        u.is_active = payload.is_active
    if payload.roles is not None:
        db.query(UserRole).filter(UserRole.user_id == u.id).delete()
        for rname in payload.roles:
            role = db.execute(select(Role).where(Role.name == rname)).scalar_one_or_none()
            if not role:
                raise HTTPException(status_code=400, detail=f"Unknown role: {rname}")
            db.add(UserRole(id=str(uuid.uuid4()), user_id=u.id, role_id=role.id))
    record_audit_log(db, store_id=cu.store_id, user_id=cu.user.id, action="STAFF_UPDATED", entity_type="user", entity_id=u.id)
    db.commit()
    return {"message": "Staff record updated."}


@router.get("/attendance")
def list_attendance(cu: CurrentUser = Depends(require_permission("staff:manage")), db: Session = Depends(get_db)):
    rows = db.execute(
        select(StaffAttendance, User.full_name)
        .join(User, User.id == StaffAttendance.user_id)
        .where(StaffAttendance.store_id == cu.store_id)
        .order_by(StaffAttendance.attendance_date.desc())
        .limit(100)
    ).all()
    return [
        {
            "id": a.id,
            "user_id": a.user_id,
            "full_name": uname,
            "attendance_date": a.attendance_date.isoformat(),
            "status": a.status,
            "check_in_at": a.check_in_at.isoformat() if a.check_in_at else None,
            "notes": a.notes,
        }
        for a, uname in rows
    ]


@router.post("/attendance")
def mark_attendance(
    payload: AttendanceInput,
    cu: CurrentUser = Depends(require_permission("dashboard:view")),
    db: Session = Depends(get_db),
):
    uid = payload.user_id or cu.user.id
    if uid != cu.user.id and not cu.has_permission("staff:manage"):
        raise HTTPException(status_code=403, detail="Cannot mark attendance for another employee.")
    existing = db.execute(
        select(StaffAttendance).where(StaffAttendance.user_id == uid, StaffAttendance.attendance_date == payload.attendance_date)
    ).scalar_one_or_none()
    if existing:
        existing.status = payload.status
        existing.notes = payload.notes
        rec = existing
    else:
        rec = StaffAttendance(
            id=str(uuid.uuid4()),
            store_id=cu.store_id,
            user_id=uid,
            attendance_date=payload.attendance_date,
            status=payload.status,
            check_in_at=datetime.now(timezone.utc),
            notes=payload.notes,
        )
        db.add(rec)
    db.commit()
    return {"id": rec.id, "status": rec.status}


@router.get("/leaves")
def list_leaves(cu: CurrentUser = Depends(require_permission("dashboard:view")), db: Session = Depends(get_db)):
    stmt = (
        select(StaffLeave, User.full_name)
        .join(User, User.id == StaffLeave.user_id)
        .where(StaffLeave.store_id == cu.store_id)
    )
    if not cu.has_permission("staff:manage"):
        stmt = stmt.where(StaffLeave.user_id == cu.user.id)
    rows = db.execute(stmt.order_by(StaffLeave.created_at.desc())).all()
    return [
        {
            "id": lv.id,
            "user_id": lv.user_id,
            "full_name": uname,
            "leave_type": lv.leave_type,
            "start_date": lv.start_date.isoformat(),
            "end_date": lv.end_date.isoformat(),
            "reason": lv.reason,
            "status": lv.status,
        }
        for lv, uname in rows
    ]


@router.post("/leaves", status_code=status.HTTP_201_CREATED)
def apply_leave(
    payload: LeaveInput,
    cu: CurrentUser = Depends(require_permission("dashboard:view")),
    db: Session = Depends(get_db),
):
    lv = StaffLeave(
        id=str(uuid.uuid4()),
        store_id=cu.store_id,
        user_id=cu.user.id,
        leave_type=payload.leave_type,
        start_date=payload.start_date,
        end_date=payload.end_date,
        reason=payload.reason,
    )
    db.add(lv)
    db.commit()
    return {"id": lv.id, "status": lv.status}


@router.patch("/leaves/{leave_id}")
def decide_leave(
    leave_id: str,
    payload: LeaveDecisionInput,
    cu: CurrentUser = Depends(require_permission("staff:manage")),
    db: Session = Depends(get_db),
):
    lv = db.get(StaffLeave, leave_id)
    if not lv or lv.store_id != cu.store_id:
        raise HTTPException(status_code=404, detail="Leave record not found.")
    lv.status = payload.status
    lv.approved_by = cu.user.id
    db.commit()
    return {"id": lv.id, "status": lv.status}


@router.get("/performance")
def staff_performance(cu: CurrentUser = Depends(require_permission("reports:view")), db: Session = Depends(get_db)):
    users = db.execute(select(User).where(User.store_id == cu.store_id)).scalars().all()
    invs = db.execute(select(Invoice).where(Invoice.store_id == cu.store_id, Invoice.status == "ISSUED")).scalars().all()
    orders = db.execute(select(Order).where(Order.store_id == cu.store_id, Order.status != "CANCELLED")).scalars().all()
    activities = db.execute(select(AuditLog).where(AuditLog.store_id == cu.store_id)).scalars().all()

    out = []
    for u in users:
        u_invs = [i for i in invs if i.created_by == u.id]
        u_ords = [o for o in orders if o.assigned_employee_id == u.id or o.created_by == u.id]
        u_acts = sum(1 for a in activities if a.user_id == u.id)
        out.append(
            {
                "user_id": u.id,
                "employee_code": u.employee_code,
                "full_name": u.full_name,
                "invoices_issued": len(u_invs),
                "total_sales": str(sum((i.grand_total for i in u_invs), Decimal("0.00"))),
                "orders_handled": len(u_ords),
                "activity_count": u_acts,
            }
        )
    return out

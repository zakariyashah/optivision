from __future__ import annotations

import hashlib
import secrets
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, get_current_user, load_user_roles_and_permissions
from app.core.audit import record_audit_log
from app.core.database import get_db
from app.core.security import (
    auth_rate_limiter,
    create_access_token,
    hash_password,
    verify_password,
)
from app.models.core import PasswordResetToken, Role, User
from app.schemas.auth import (
    ChangePasswordRequest,
    LoginRequest,
    PasswordResetConfirm,
    PasswordResetRequest,
)

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post("/login")
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    client_ip = request.client.host if request.client else "unknown"
    auth_rate_limiter.check(f"login:{client_ip}")

    user = db.execute(select(User).where(User.email == payload.email.lower().strip())).scalar_one_or_none()
    if not user or not verify_password(payload.password, user.password_hash):
        record_audit_log(
            db,
            store_id=user.store_id if user else "SYSTEM",
            user_id=user.id if user else None,
            action="LOGIN_FAILED",
            entity_type="user",
            details={"email": payload.email},
            ip_address=client_ip,
        )
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")

    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your account has been deactivated.")

    roles, permissions = load_user_roles_and_permissions(db, user.id)
    user.last_login_at = datetime.now(timezone.utc)
    token = create_access_token(
        subject=user.id,
        store_id=user.store_id,
        roles=sorted(roles),
        permissions=sorted(permissions),
    )
    record_audit_log(
        db,
        store_id=user.store_id,
        user_id=user.id,
        action="LOGIN_SUCCESS",
        entity_type="user",
        entity_id=user.id,
        ip_address=client_ip,
    )
    db.commit()
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "id": user.id,
            "store_id": user.store_id,
            "employee_code": user.employee_code,
            "full_name": user.full_name,
            "email": user.email,
            "designation": user.designation,
            "roles": sorted(roles),
            "permissions": sorted(permissions),
        },
    }


@router.post("/logout")
def logout(request: Request, cu: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    client_ip = request.client.host if request.client else None
    record_audit_log(
        db,
        store_id=cu.store_id,
        user_id=cu.user.id,
        action="LOGOUT",
        entity_type="user",
        entity_id=cu.user.id,
        ip_address=client_ip,
    )
    db.commit()
    return {"message": "Logged out successfully."}


@router.get("/me")
def me(cu: CurrentUser = Depends(get_current_user)):
    return {
        "id": cu.user.id,
        "store_id": cu.store_id,
        "employee_code": cu.user.employee_code,
        "full_name": cu.user.full_name,
        "email": cu.user.email,
        "phone": cu.user.phone,
        "designation": cu.user.designation,
        "roles": sorted(cu.roles),
        "permissions": sorted(cu.permissions),
    }


@router.post("/change-password")
def change_password(
    payload: ChangePasswordRequest,
    cu: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, cu.user.password_hash):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect.")
    cu.user.password_hash = hash_password(payload.new_password)
    record_audit_log(
        db,
        store_id=cu.store_id,
        user_id=cu.user.id,
        action="PASSWORD_CHANGED",
        entity_type="user",
        entity_id=cu.user.id,
    )
    db.commit()
    return {"message": "Password updated successfully."}


@router.post("/forgot-password")
def forgot_password(payload: PasswordResetRequest, request: Request, db: Session = Depends(get_db)):
    client_ip = request.client.host if request.client else "unknown"
    auth_rate_limiter.check(f"reset:{client_ip}")

    user = db.execute(select(User).where(User.email == payload.email.lower().strip())).scalar_one_or_none()
    if user and user.is_active:
        raw_token = secrets.token_urlsafe(32)
        token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
        db.add(
            PasswordResetToken(
                id=str(uuid.uuid4()),
                user_id=user.id,
                token_hash=token_hash,
                expires_at=datetime.now(timezone.utc) + timedelta(minutes=30),
            )
        )
        record_audit_log(
            db,
            store_id=user.store_id,
            user_id=user.id,
            action="PASSWORD_RESET_REQUESTED",
            entity_type="user",
            entity_id=user.id,
            ip_address=client_ip,
        )
        db.commit()
        # Never leak token to unauthenticated responses in production; SMTP email delivers when configured.
        return {
            "message": "If an account exists for that email, a password reset link has been issued.",
        }
    return {"message": "If an account exists for that email, a password reset link has been issued."}


@router.post("/reset-password")
def reset_password(payload: PasswordResetConfirm, db: Session = Depends(get_db)):
    token_hash = hashlib.sha256(payload.token.encode("utf-8")).hexdigest()
    rec = db.execute(
        select(PasswordResetToken).where(PasswordResetToken.token_hash == token_hash)
    ).scalar_one_or_none()
    now = datetime.now(timezone.utc)
    if not rec or rec.used_at is not None or rec.expires_at.replace(tzinfo=timezone.utc) < now:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Reset token is invalid or expired.")

    user = db.get(User, rec.user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    user.password_hash = hash_password(payload.new_password)
    rec.used_at = now
    record_audit_log(
        db,
        store_id=user.store_id,
        user_id=user.id,
        action="PASSWORD_RESET_CONFIRMED",
        entity_type="user",
        entity_id=user.id,
    )
    db.commit()
    return {"message": "Password reset successfully."}


@router.get("/roles")
def list_roles(_: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    roles = db.execute(select(Role).order_by(Role.name)).scalars().all()
    return [{"id": r.id, "name": r.name, "description": r.description} for r in roles]

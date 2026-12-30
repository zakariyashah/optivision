from __future__ import annotations

from dataclasses import dataclass
from typing import Callable, Optional, Set

import httpx
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.security import decode_access_token
from app.models.core import Permission, Role, RolePermission, User, UserRole

bearer_scheme = HTTPBearer(auto_error=False)


@dataclass
class CurrentUser:
    user: User
    store_id: str
    roles: Set[str]
    permissions: Set[str]

    def has_role(self, *allowed: str) -> bool:
        return bool(self.roles.intersection(allowed))

    def has_permission(self, code: str) -> bool:
        return "OWNER" in self.roles or code in self.permissions


def load_user_roles_and_permissions(db: Session, user_id: str) -> tuple[Set[str], Set[str]]:
    role_rows = db.execute(
        select(Role).join(UserRole, UserRole.role_id == Role.id).where(UserRole.user_id == user_id)
    ).scalars().all()
    role_names = {r.name for r in role_rows}
    role_ids = [r.id for r in role_rows]
    if not role_ids:
        return role_names, set()
    perm_codes = set(
        db.execute(
            select(Permission.code)
            .join(RolePermission, RolePermission.permission_id == Permission.id)
            .where(RolePermission.role_id.in_(role_ids))
        ).scalars().all()
    )
    return role_names, perm_codes


def _verify_supabase_token(token: str) -> Optional[str]:
    """Verify a Supabase Auth JWT via /auth/v1/user and return the verified email."""
    settings = get_settings()
    if not settings.supabase_configured:
        return None
    try:
        resp = httpx.get(
            f"{settings.SUPABASE_URL.rstrip('/')}/auth/v1/user",
            headers={
                "apikey": settings.SUPABASE_ANON_KEY,
                "Authorization": f"Bearer {token}",
            },
            timeout=5.0,
        )
        if resp.status_code != 200:
            return None
        data = resp.json()
        return (data.get("email") or "").lower().strip() or None
    except Exception:
        return None


def get_current_user(
    request: Request,
    creds: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> CurrentUser:
    token = creds.credentials if creds else request.query_params.get("token")
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")

    user: Optional[User] = None
    try:
        payload = decode_access_token(token)
        user_id = payload.get("sub")
        if user_id:
            user = db.get(User, user_id)
    except HTTPException:
        # Fallback to Supabase Auth JWT verification when configured
        sb_email = _verify_supabase_token(token)
        if not sb_email:
            raise
        user = db.execute(select(User).where(User.email == sb_email)).scalar_one_or_none()

    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account is inactive or missing.")

    roles, perms = load_user_roles_and_permissions(db, user.id)
    header_store = request.headers.get("X-Store-Id")
    store_id = header_store or user.store_id
    return CurrentUser(user=user, store_id=store_id, roles=roles, permissions=perms)


def require_roles(*allowed_roles: str) -> Callable[[CurrentUser], CurrentUser]:
    def _dep(cu: CurrentUser = Depends(get_current_user)) -> CurrentUser:
        if "OWNER" in cu.roles or cu.roles.intersection(allowed_roles):
            return cu
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Access denied. Required role: {', '.join(allowed_roles)}",
        )

    return _dep


def require_permission(perm_code: str) -> Callable[[CurrentUser], CurrentUser]:
    def _dep(cu: CurrentUser = Depends(get_current_user)) -> CurrentUser:
        if cu.has_permission(perm_code):
            return cu
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Missing required permission: {perm_code}",
        )

    return _dep

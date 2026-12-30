from __future__ import annotations

import os
from pathlib import Path
from typing import Optional

import httpx

from app.core.config import get_settings


class PrivateStorageService:
    """Stores sensitive prescription documents and PDFs in Supabase private bucket or local private dir."""

    def __init__(self) -> None:
        self.settings = get_settings()

    def save_bytes(self, object_key: str, data: bytes, content_type: str = "application/pdf") -> dict:
        clean_key = object_key.lstrip("/").replace("..", "")
        if self.settings.supabase_storage_configured:
            bucket = self.settings.SUPABASE_STORAGE_BUCKET
            url = f"{self.settings.SUPABASE_URL.rstrip('/')}/storage/v1/object/{bucket}/{clean_key}"
            headers = {
                "apikey": self.settings.SUPABASE_SERVICE_ROLE_KEY,
                "Authorization": f"Bearer {self.settings.SUPABASE_SERVICE_ROLE_KEY}",
                "Content-Type": content_type,
                "x-upsert": "true",
            }
            try:
                with httpx.Client(timeout=15.0) as client:
                    resp = client.post(url, content=data, headers=headers)
                    if resp.status_code in (200, 201):
                        return {"backend": "supabase", "storage_key": clean_key, "size_bytes": len(data)}
            except Exception:
                pass

        base = Path(self.settings.LOCAL_STORAGE_DIR).resolve()
        target = (base / clean_key).resolve()
        if not str(target).startswith(str(base)):
            raise ValueError("Invalid storage path")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        return {"backend": "local_private", "storage_key": clean_key, "size_bytes": len(data)}

    def read_bytes(self, object_key: str) -> Optional[bytes]:
        clean_key = object_key.lstrip("/").replace("..", "")
        if self.settings.supabase_storage_configured:
            bucket = self.settings.SUPABASE_STORAGE_BUCKET
            url = f"{self.settings.SUPABASE_URL.rstrip('/')}/storage/v1/object/authenticated/{bucket}/{clean_key}"
            headers = {
                "apikey": self.settings.SUPABASE_SERVICE_ROLE_KEY,
                "Authorization": f"Bearer {self.settings.SUPABASE_SERVICE_ROLE_KEY}",
            }
            try:
                with httpx.Client(timeout=15.0) as client:
                    resp = client.get(url, headers=headers)
                    if resp.status_code == 200:
                        return resp.content
            except Exception:
                pass

        base = Path(self.settings.LOCAL_STORAGE_DIR).resolve()
        target = (base / clean_key).resolve()
        if str(target).startswith(str(base)) and target.exists():
            return target.read_bytes()
        return None


storage_service = PrivateStorageService()

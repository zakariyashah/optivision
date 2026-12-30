# Security & Access Control

- **Authentication**: PBKDF2-SHA256 password hashing + HS256 JWT tokens (`backend/app/core/security.py`), plus Supabase Auth JWT verification fallback (`backend/app/api/deps.py`).
- **RBAC**: `OWNER`, `MANAGER`, `OPTICIAN`, `CASHIER`, `STAFF` enforced on backend routes via `require_permission(...)` and `require_roles(...)`.
- **RLS**: Enabled on all 56 application tables in `public`. `public.alembic_version` has RLS disabled (remediation: `ALTER TABLE "public"."alembic_version" ENABLE ROW LEVEL SECURITY;`).
- **Secrets**: `.env` and `frontend/.env` are gitignored; service-role keys and database passwords are never exposed in browser code.

# OptiVision — Backend & Supabase Audit (`docs/BACKEND_AUDIT.md`)

**Live Website Audited:** `https://zakariyashah.github.io/optivision/#/`  
**Supabase Project:** `avewyjvdicedsttjdquy` (`https://avewyjvdicedsttjdquy.supabase.co`)

## Executive Summary

1. **Why the live GitHub Pages site (`zakariyashah.github.io/optivision/#/`) was not connected to Supabase:**
   - GitHub Pages serves static assets only; it cannot run the Python FastAPI backend (`backend/`).
   - `frontend/src/lib/api.ts` defaults to `browser` mode (`frontend/src/lib/localEngine.ts`, storing data in browser `localStorage`) whenever `window.location.hostname.endsWith('github.io')` and no `VITE_API_BASE_URL` or `?api=` remote URL is configured.
   - `VITE_API_BASE_URL` was unset during the GitHub Pages build, and `backend/` has not yet been deployed to a public HTTPS host (e.g. Render/Railway/Fly.io).
2. **Backend & Database Status:**
   - The FastAPI + SQLAlchemy + Alembic backend (`backend/`) is functional and now connected to live Supabase PostgreSQL (`avewyjvdicedsttjdquy` via `aws-1-eu-west-1.pooler.supabase.com:5432`) with all 58 tables created and initial store/owner bootstrapped (`Stores: 1`, `Users: 1`).

---

## Module-by-Module Audit

| Module | Status | Current Behavior | Root Cause | Required Fix | Priority |
|---|---|---|---|---|---|
| **GitHub Pages Hosting & API Routing** | **Database disconnected** | Live site at `zakariyashah.github.io/optivision/#/` runs in `browser` mode (`localStorage`) instead of Supabase | No public FastAPI HTTPS URL configured in `VITE_API_BASE_URL`; GitHub Pages cannot host Python | Deploy `backend/` (`render.yaml` / `railway.toml`) and set `VITE_API_BASE_URL` or `?api=<backend-url>` | **P0** |
| **Database Schema & Migrations** | **Working** | 58 PostgreSQL tables created in Supabase `avewyjvdicedsttjdquy` | Initial Alembic schema was not yet applied to Supabase | Applied `000_alembic_schema.sql` & `001_optivision_supabase_schema.sql` via Supabase MCP | **P0** |
| **Row Level Security (RLS)** | **Partially working** | RLS enabled on 56/57 application tables; `public.alembic_version` has RLS disabled; backend connects as `postgres` | No `anon`/`authenticated` PostgREST policies defined because FastAPI owns DB access | Keep service access in FastAPI; optionally enable RLS on `alembic_version` | **P1** |
| **Authentication & RBAC** | **Working** | FastAPI `/api/auth/login` + RBAC + Supabase JWT fallback (`deps.py`) | GitHub Pages was hitting `localEngine.ts` instead of FastAPI | Connect frontend to deployed FastAPI URL; sign in with `owner@optivision.in` | **P0** |
| **Customers & CRM** | **Working (Backend)** / **Database disconnected (GH Pages)** | Full CRUD, family members, follow-ups, consent flags in FastAPI | Live GH Pages defaults to `localStorage` | Point GH Pages to deployed FastAPI backend | **P0** |
| **Prescriptions** | **Working (Backend)** | Structured OD/OS, versioning, PDF generation in FastAPI | Live GH Pages defaults to `localStorage` | Point GH Pages to deployed FastAPI backend | **P0** |
| **Products & Inventory** | **Working (Backend)** | Products, variants, stock movements, GRN, negative stock guard | Live GH Pages defaults to `localStorage` | Point GH Pages to deployed FastAPI backend | **P0** |
| **POS, Billing, Invoices & Payments** | **Working (Backend)** | Atomic order, GST (CGST/SGST & IGST), invoice, payment allocation | Live GH Pages defaults to `localStorage` | Point GH Pages to deployed FastAPI backend | **P0** |
| **Dashboard & Reports** | **Working (Backend)** | Live SQL aggregations & 15 reports in FastAPI | Live GH Pages defaults to `localStorage` | Point GH Pages to deployed FastAPI backend | **P1** |
| **WhatsApp & Automations** | **Partially working** | Meta Cloud API & n8n adapters implemented; returns `Not Configured` when keys absent | `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `N8N_WEBHOOK_URL` unset | Add Meta WhatsApp Cloud API credentials in backend env when ready | **P2** |
| **Browser localStorage Fallback (`localEngine.ts`)** | **Mock data only** | Simulates ERP in browser memory on `github.io` | Designed as offline/demo fallback | Switch mode to `FastAPI Backend` in Settings or via `VITE_API_BASE_URL` | **P1** |

# OPTIVISION — Optical Store ERP, POS & Business Automation Platform

OPTIVISION is an integrated, production-oriented Optical Retail ERP, Point-of-Sale (POS), CRM, Clinical Eye Prescription, Optical Order Management, Inventory/Purchasing, Accounting, and Automation platform built for Indian optical retail stores (`INR ₹`, `Asia/Kolkata`, `DD/MM/YYYY`, configurable `CGST/SGST/IGST`).

## Architecture Overview

- **Frontend (`frontend/`)**: React 19, TypeScript, Vite, Tailwind CSS v4, React Router, React Hook Form + Zod validation, Recharts analytics.
- **Backend (`backend/`)**: Python, FastAPI, SQLAlchemy 2, Alembic migrations, Pydantic v2 validation, ReportLab PDF generation (A4 GST invoices, 80mm thermal receipts, clinical prescriptions).
- **Database (`supabase/` & Alembic)**: PostgreSQL (Supabase PostgreSQL recommended) with UUID primary keys, `NUMERIC(14,2)` monetary columns, foreign keys, concurrency-safe sequence counters, and Row Level Security (`supabase/migrations/001_optivision_supabase_schema.sql`).
- **Automation & Integrations**: Event-driven workflow engine (10 workflows), n8n HMAC-signed webhooks, official Meta WhatsApp Business Cloud API adapter, SMTP email adapter, Supabase private bucket storage, Server-Sent Events (SSE) notifications, and SHA-256 verified backups.

## Prerequisites

- Python 3.11+
- Node.js 20+ (LTS v22 recommended)
- PostgreSQL 15+ or Supabase PostgreSQL project (SQLite fallback supported for local development/testing)
- Optional: Docker & Docker Compose

## Quick Start (Local Development)

### 1. Configure Environment Variables

```bash
cp .env.example .env
```

Update `JWT_SECRET_KEY`, `INITIAL_OWNER_EMAIL`, `INITIAL_OWNER_PASSWORD`, and `DATABASE_URL` (leave SQLite `sqlite:///./optivision.db` for local testing or provide your Supabase PostgreSQL URL).

### 2. Backend Setup & Database Migrations

```bash
cd backend
python -m venv .venv
# Linux/macOS: source .venv/bin/activate
# Windows PowerShell: .venv\Scripts\Activate.ps1
pip install -r requirements.txt
alembic upgrade head
uvicorn app.main:app --reload --port 8000
```

Interactive OpenAPI documentation is available at `http://localhost:8000/docs` and health check at `http://localhost:8000/api/health`.

### 3. Frontend Setup

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` and sign in using `INITIAL_OWNER_EMAIL` and `INITIAL_OWNER_PASSWORD` from `.env`.

> **Demo Data:** Set `SEED_DEMO_DATA=true` or use **Settings → Load Labelled Demo Data**. Every demo record is prefixed with `[DEMO]` and tagged `is_demo=true`, and can be removed cleanly via **Settings → Remove Demo Data**.

## Automation Services & Scheduled Jobs

Trigger scheduled jobs via n8n Cron or system cron using `X-Cron-Secret: <CRON_SECRET>`:

- `POST /api/automations/jobs/run-overdue` — Flag overdue optical orders & notify managers
- `POST /api/automations/jobs/run-reminders` — Send/log payment balance reminders
- `POST /api/automations/jobs/run-retention` — Create periodic eye-checkup recall tasks
- `POST /api/automations/jobs/run-daily-report` — Generate end-of-day sales & collections report
- `POST /api/automations/jobs/run-backup` — Run and SHA-256 verify database backup

## Testing

### Backend (Pytest — RBAC, GST, Concurrency, Prescriptions, 19-Step E2E, Reports)

```bash
cd backend
pytest -v
```

### Frontend (TypeScript, Production Build & Vitest)

```bash
cd frontend
npm run typecheck
npm run test
npm run build
```

## Integration Credentials Checklist

| Integration | Required Env Variables | Behavior When Unconfigured |
| --- | --- | --- |
| **PostgreSQL / Supabase DB** | `DATABASE_URL` | Falls back to local SQLite (`optivision.db`) |
| **Supabase Private Storage** | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET` | Stores files securely in local private `LOCAL_STORAGE_DIR` |
| **WhatsApp Cloud API** | `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET` | Logs honest `NOT_CONFIGURED` status for manual dispatch |
| **n8n Automation Webhooks** | `N8N_WEBHOOK_URL`, `N8N_WEBHOOK_SECRET` | Executes workflows locally and marks `n8n_dispatched=false` |
| **Email (SMTP)** | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL` | Logs honest `NOT_CONFIGURED` status |

See [DEPLOYMENT.md](./DEPLOYMENT.md) and [BACKUP_AND_RECOVERY.md](./BACKUP_AND_RECOVERY.md) for production rollout and recovery procedures.

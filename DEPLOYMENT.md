# OPTIVISION Production Deployment Guide

## 1. Connect Supabase PostgreSQL + Host FastAPI Backend (For GitHub Pages Frontend)

GitHub Pages (`https://zakariyashah.github.io/optivision/`) serves the static React frontend only. To connect it to your live **Supabase PostgreSQL** database, deploy the Python FastAPI backend (`backend/`) using the included `render.yaml` (or `railway.toml` / Docker) and point the frontend to your backend URL:

### Option A: One-Click Deploy Backend on Render + Supabase

1. In Supabase, copy your **Direct / Session Pooler PostgreSQL URL** (`postgresql+psycopg://postgres:<YOUR_PASSWORD>@db.<PROJECT_REF>.supabase.co:5432/postgres?sslmode=require`).
2. Create a new Web Service / Blueprint on **Render** from `zakariyashah/optivision` (uses `render.yaml`).
3. Set environment variables in Render:
   - `DATABASE_URL` = your Supabase PostgreSQL URL (`postgresql+psycopg://...`)
   - `INITIAL_OWNER_PASSWORD` = your secure Owner password
   - `BACKEND_CORS_ORIGINS` = `https://zakariyashah.github.io,http://localhost:5173`
   - Optional: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, WhatsApp & n8n vars
4. Render runs `alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port $PORT`, which automatically creates all 57 relational tables in Supabase and bootstraps your primary store & Owner account.
5. Also run `supabase/migrations/001_optivision_supabase_schema.sql` in the Supabase SQL Editor to configure the private Storage bucket (`optivision-private`), Row Level Security (RLS), and Realtime publications.
6. Connect your deployed backend to GitHub Pages:
   - Open `https://zakariyashah.github.io/optivision/` → switch Connection Mode to **FastAPI Backend** → paste your Render URL (`https://optivision-api.onrender.com/api`) → click **Test** and sign in!
   - Or share the pre-configured link `https://zakariyashah.github.io/optivision/#/?api=https://optivision-api.onrender.com/api` with your staff.

### Option B: Run FastAPI Locally Against Supabase (Testing)

```bash
cd backend
cp ../.env.example .env
# Set DATABASE_URL=postgresql+psycopg://postgres:<PASSWORD>@db.<REF>.supabase.co:5432/postgres?sslmode=require
alembic upgrade head
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Then select **FastAPI Backend** (`http://localhost:8000/api`) on `https://zakariyashah.github.io/optivision/` or run `cd frontend && npm run dev`.

## 2. Docker Compose Deployment (Self-Hosted / VPS)

1. Copy `.env.example` to `.env` and set strong production secrets (`JWT_SECRET_KEY`, `CRON_SECRET`, `INITIAL_OWNER_PASSWORD`, `POSTGRES_PASSWORD` or external Supabase `DATABASE_URL`).
2. Start all services:
   ```bash
   docker compose up -d --build
   ```
3. Verify health:
   ```bash
   curl http://localhost/api/health
   ```

## 3. HTTPS & Security Checklist

- Never place `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET_KEY`, or `WHATSAPP_ACCESS_TOKEN` in any `VITE_*` frontend variable.
- Restrict `BACKEND_CORS_ORIGINS` to your production frontend origin (`https://zakariyashah.github.io`).
- Schedule cron calls to `/api/automations/jobs/run-*` with header `X-Cron-Secret: <CRON_SECRET>`.

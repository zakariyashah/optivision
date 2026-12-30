# OPTIVISION Production Deployment Guide

## 1. Docker Compose Deployment (Recommended Self-Hosted / VPS)

1. Copy `.env.example` to `.env` and set strong production secrets:
   - `JWT_SECRET_KEY` (48+ random bytes)
   - `CRON_SECRET`
   - `INITIAL_OWNER_PASSWORD` (change immediately after first login)
   - `POSTGRES_PASSWORD` (if using bundled Postgres) or external Supabase `DATABASE_URL`
2. Start all services:
   ```bash
   docker compose up -d --build
   ```
3. Verify health:
   ```bash
   curl http://localhost/api/health
   ```

## 2. Supabase PostgreSQL & Storage Setup

1. Create a Supabase project and copy the Postgres connection string (`postgresql+psycopg://postgres:<PASSWORD>@db.<REF>.supabase.co:5432/postgres?sslmode=require`) into `DATABASE_URL`.
2. Run backend Alembic migrations against Supabase:
   ```bash
   cd backend
   alembic upgrade head
   ```
3. Execute `supabase/migrations/001_optivision_supabase_schema.sql` in the Supabase SQL Editor to:
   - Provision the private `optivision-private` Storage bucket for prescriptions & invoices
   - Enable Row Level Security (RLS) across all ERP tables
   - Enable Supabase Realtime on `notifications` and `orders`

## 3. HTTPS & Security Checklist

- Serve frontend and API behind TLS/HTTPS (Nginx/Caddy/Cloudflare/Vercel/Render).
- Restrict `BACKEND_CORS_ORIGINS` to your production frontend origin.
- Never place `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET_KEY`, or `WHATSAPP_ACCESS_TOKEN` in any `VITE_*` frontend variable.
- Schedule cron calls to `/api/automations/jobs/run-*` with header `X-Cron-Secret: <CRON_SECRET>`.

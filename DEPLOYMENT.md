# OPTIVISION Deployment Guide

## 1. GitHub Pages (Frontend)
GitHub Pages serves the production Vite build directly from the repository root (`index.html`, `404.html`, `.nojekyll`, `assets/`):

```bash
cd frontend
npm ci
npm run typecheck && npm test && npm run build
```

Copy `frontend/dist/index.html` -> `./index.html` and `./404.html`, and copy `frontend/dist/assets/*` -> `./assets/` before committing.

## 2. Node.js Backend (`server/`)
Deploy `server/` to any Node 22 host (Render, Railway, Fly.io, VPS) with:
- Build command: `npm install`
- Start command: `npm start`
- Environment variables (from `.env.example`):
  - `CORS_ORIGINS=https://zakariyashah.github.io`
  - `SUPABASE_URL`
  - `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`
  - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`
  - `GEMINI_API_KEY` (optional, enables live AI CRM copy generation on `/api/ai/draft`)

Never place `service_role` keys, `WHATSAPP_ACCESS_TOKEN`, `SMTP_PASS`, or `GEMINI_API_KEY` in `frontend/`.

## 3. Supabase Production Configuration
1. Run `supabase/schema.sql` in your Supabase SQL Editor.
2. Under **Authentication → Providers → Google**, enable Google OAuth and configure your Google Cloud OAuth Client ID/Secret.
3. Under **Authentication → URL Configuration**, add `https://zakariyashah.github.io/optivision/` to **Redirect URLs**.
4. Sign in with `therockkey4@gmail.com` (`ADMIN`), then add the real Gmail addresses for **Owner** and **Cashier** inside **Settings & Roles**.

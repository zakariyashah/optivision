# Deployment Guide

- **Frontend (GitHub Pages)**: `https://zakariyashah.github.io/optivision/#/` serves static assets from `main`.
- **Backend (Render / Railway / Fly.io)**:
  - Use `render.yaml`, `railway.toml`, or `backend/Procfile` (`uvicorn app.main:app --host 0.0.0.0 --port $PORT`).
  - Set `DATABASE_URL` (Supabase Session Pooler URL), `JWT_SECRET_KEY`, `CRON_SECRET`, and `BACKEND_CORS_ORIGINS=https://zakariyashah.github.io`.
- **Connecting GitHub Pages to Deployed Backend**:
  - Either open Settings in the live app, switch to `FastAPI`, and enter `https://<your-backend-host>/api`, or open `https://zakariyashah.github.io/optivision/#/?api=https://<your-backend-host>/api`, or rebuild with `VITE_API_BASE_URL`.

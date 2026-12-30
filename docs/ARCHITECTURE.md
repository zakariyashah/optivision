# OptiVision Architecture

- **Frontend (`frontend/`)**: React 19 + TypeScript + Vite + Tailwind CSS v4 + `HashRouter` (`App.tsx`). Supports `FastAPI Backend` (`remote`) mode and `Browser Local Store` (`browser`) offline fallback (`localEngine.ts`).
- **Backend (`backend/`)**: Python FastAPI + SQLAlchemy 2 + Alembic + ReportLab PDF generation. Exposes `/api/*` endpoints for Auth/RBAC, Customers/CRM, Prescriptions, Products/Inventory, POS/Billing, Invoices/Payments, Reports, and Settings.
- **Database & Storage**: Supabase PostgreSQL (`avewyjvdicedsttjdquy`, 58 tables) + `optivision-private` storage bucket + Supabase Realtime on `notifications` and `orders`.

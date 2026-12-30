# OPTIVISION — Optical Store ERP, POS, CRM & Automated Push Platform

OPTIVISION is a streamlined, production-oriented optical retail ERP and CRM platform built for Indian optical stores (`INR ₹`, `DD/MM/YYYY`, `Asia/Kolkata`, configurable GST CGST/SGST/IGST).

## Architecture

- **Frontend (`frontend/`)**: React 19, TypeScript, Vite, Tailwind CSS v4, React Router, Recharts, Lucide icons, and `@supabase/supabase-js`.
- **Database & Auth (`supabase/schema.sql`)**: Supabase PostgreSQL with Row Level Security (`TO authenticated`), private role helper (`private.current_optivision_role()`), and Google OAuth authentication for **Admin**, **Owner**, and **Cashier** Gmail accounts.
- **Automation & Messaging Server (`server/`)**: Node.js + Express backend handling automated batch **WhatsApp Business Cloud API** push, **SMTP Email** batch push, and the **AI CRM Draft Assistant** webhook (`/api/ai/draft`).

## Active Modules

1. **Dashboard** — Period revenue, collections, outstanding balances, new customers, and daily/payment-method analytics.
2. **POS & GST Billing** — Fast optical counter billing, presets + custom lines, CGST/SGST/IGST calculation, loyalty coupons, split payments, and A4 + 80mm thermal PDF invoices.
3. **Customers (CRM) & 360° Timeline** — Customer profiles, CRM segment groups (`VIP`, `Eye Checkup Due`, `Pending Balance`, `Progressive Wearers`, `Sunglass Buyers`), family members, follow-ups, duplicate merging, CSV export, and AI CRM draft hook.
4. **Eye Prescriptions** — Clinical OD/OS (`SPH`, `CYL`, `AXIS`, `ADD`, `PD`, Distance/Near VA) with immutable version history and PDF exports.
5. **Invoices, Payments & Refunds** — Balance payment collection, controlled invoice cancellation with Credit Note issuance, payment receipts.
6. **Loyalty & Campaigns** — Points ledger, membership tiers, referrals, and POS coupons.
7. **WhatsApp & Email Group Push** — Target specific CRM groups or selected individuals for batch WhatsApp + Email dispatch with delivery logs and honest manual `wa.me`/`mailto` fallback when API keys are absent.
8. **Reports** — Sales, Outstanding, Payments, Customers, and Prescriptions exports (CSV + Print).
9. **Settings & Gmail Roles** — Store/GST config, Supabase & Node endpoint setup, and the **Admin / Owner / Cashier** Gmail allowlist manager.

## Prerequisites

- Node.js 22+ & npm
- Supabase project (for PostgreSQL + Google OAuth)

## Quick Start

### 1. Supabase Database & Google OAuth Setup
See [supabase/README.md](supabase/README.md) and apply [supabase/schema.sql](supabase/schema.sql).

### 2. Node.js Automation & Messaging Backend
```bash
cd server
cp ../.env.example .env   # Fill WHATSAPP_*, SMTP_*, GEMINI_API_KEY when ready
npm install
npm test
npm start
```

### 3. React Frontend
```bash
cd frontend
npm install
npm run typecheck
npm test
npm run dev
```

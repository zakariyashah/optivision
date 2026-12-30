# OPTIVISION — Optical Store ERP, POS, CRM & Automated Push Platform

OPTIVISION is an optical retail ERP and CRM platform built for Indian optical stores (`INR ₹`, `DD/MM/YYYY`, `Asia/Kolkata`, configurable GST CGST/SGST/IGST).

## Architecture

- **Frontend (`frontend/`)**: React 19, TypeScript, Vite, Tailwind CSS v4, React Router, Recharts, Lucide icons, and `@supabase/supabase-js`.
- **Database & Storage (`supabase/schema.sql`)**: Supabase PostgreSQL (`cxvemgnlvfremcpwoths.supabase.co`) with Row Level Security (`TO authenticated`), private role helper (`private.current_optivision_role()`), `product-images` public Storage bucket, and Google OAuth authentication for **Admin**, **Owner**, and **Cashier** Gmail accounts.
- **Automation & Messaging Server (`server/`)**: Node.js + Express backend handling automated batch **WhatsApp Business Cloud API** push, **SMTP Email** batch push, and the **AI CRM Draft Assistant** webhook (`/api/ai/draft`).

## Active Modules

1. **Dashboard** — Period revenue, collections, outstanding balances, new customers, and analytics.
2. **POS & GST Billing** — Fast counter billing, live product search & stock deduction, CGST/SGST/IGST calculation, coupons, split payments, and A4 + 80mm thermal PDF invoices.
3. **Products & Images** — Optical catalog (`SKU`, `Barcode`, `Brand`, `Category`, `Prices`, `GST %`, `Stock`), **Add Product Image** upload to Supabase Storage, stock adjustments, and **CSV Import / Export** synced automatically to Supabase (managed by Admin & Owner).
4. **Customers (CRM) & 360° Timeline** — Customer profiles, CRM groups, family members, follow-ups, duplicate merge, **CSV Import / Export**, and AI CRM draft hook.
5. **Eye Prescriptions** — Clinical OD/OS measurements with immutable version history and PDF export.
6. **Invoices, Payments & Refunds** — Balance collection, controlled Credit Note refunds, and payment receipts.
7. **Loyalty & Campaigns** — Points ledger, membership tiers, referrals, and POS coupons.
8. **WhatsApp & Email Push (All & Groups)** — One-click **Push to ALL** or CRM group targeting via **Email All (BCC)**, interactive **WhatsApp Push All Queue**, and automated server API dispatch.
9. **Reports** — Sales, Outstanding, Payments, Customers, and Prescriptions exports (CSV + Print).
10. **Settings & Roles** — Store/GST config and **Admin / Owner / Cashier** Gmail allowlist manager.

## Quick Start

See [supabase/README.md](supabase/README.md) and [DEPLOYMENT.md](DEPLOYMENT.md).

-- ==============================================================================
-- OPTIVISION — Supabase PostgreSQL Schema, Indexes, RLS & Private Storage Setup
-- Run via Supabase SQL Editor or CLI migrations before deploying FastAPI backend.
-- ==============================================================================

create extension if not exists "pgcrypto";

-- Note: FastAPI SQLAlchemy + Alembic (`alembic upgrade head`) creates all core
-- tables directly when pointed at your Supabase PostgreSQL `DATABASE_URL`.
-- Below are Supabase-native RLS policies, private storage bucket rules, and
-- Realtime publication setup for notifications & order updates.

-- 1. Create private storage bucket for sensitive prescriptions & invoice PDFs
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'optivision-private',
  'optivision-private',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

-- Deny public anonymous reads on private storage bucket; backend uses service-role signed access
drop policy if exists "Optivision private bucket authenticated read" on storage.objects;
create policy "Optivision private bucket authenticated read"
on storage.objects for select
to authenticated
using (bucket_id = 'optivision-private');

-- 2. Enable Row Level Security across tables (when present)
do $$
declare
  tbl text;
  tables text[] := array[
    'stores','store_settings','tax_categories','roles','permissions','role_permissions',
    'users','user_roles','password_reset_tokens','staff_attendance','staff_leaves',
    'notifications','audit_logs','sequence_counters','customers','customer_family_members',
    'customer_followups','prescriptions','prescription_versions','loyalty_accounts',
    'loyalty_transactions','coupons','campaigns','product_categories','brands','suppliers',
    'products','product_variants','inventory','stock_movements','purchase_orders',
    'purchase_order_items','goods_receipts','goods_receipt_items','supplier_invoices',
    'supplier_payments','purchase_returns','quotations','quotation_items','orders',
    'order_items','order_status_history','laboratory_orders','invoices','invoice_items',
    'payments','payment_allocations','credit_notes','refunds','expense_categories',
    'expenses','daily_cash_closings','communication_templates','communication_logs',
    'automation_events','automation_executions','backup_runs'
  ];
begin
  foreach tbl in array tables loop
    if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = tbl) then
      execute format('alter table public.%I enable row level security', tbl);
    end if;
  end loop;
end $$;

-- 3. Enable Supabase Realtime on notifications and orders (when tables exist)
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'notifications') then
    alter publication supabase_realtime add table public.notifications;
  end if;
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'orders') then
    alter publication supabase_realtime add table public.orders;
  end if;
exception when duplicate_object then
  null;
end $$;

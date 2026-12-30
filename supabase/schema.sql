-- OPTIVISION Optical Store ERP + CRM Schema for Supabase PostgreSQL
-- Modules: Auth/Roles (Gmail OAuth allowlist), Products & Image Storage,
-- Customers & CRM (CSV sync), Prescriptions, POS/Invoices/Payments/Credit Notes,
-- Loyalty/Coupons, WhatsApp/Email Group Push, Settings.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Keep internal SECURITY DEFINER role lookup out of the exposed public schema
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
GRANT USAGE ON SCHEMA private TO authenticated;

-- 1. Authorized Gmail Users (ADMIN, OWNER, CASHIER)
CREATE TABLE IF NOT EXISTS public.optivision_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('ADMIN', 'OWNER', 'CASHIER')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_optivision_users_email_lower
  ON public.optivision_users (lower(email));

INSERT INTO public.optivision_users (email, full_name, role, is_active)
VALUES
  ('therockkey4@gmail.com', 'Zakariya Shah (Admin)', 'ADMIN', TRUE)
ON CONFLICT (email) DO UPDATE
  SET role = EXCLUDED.role, is_active = TRUE;

-- Internal role helper in private schema (never exposed to anon/PostgREST)
CREATE OR REPLACE FUNCTION private.current_optivision_role()
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  caller_email TEXT;
  user_role TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NULL;
  END IF;
  caller_email := lower(coalesce(auth.jwt() ->> 'email', ''));
  IF caller_email = '' THEN
    RETURN NULL;
  END IF;
  SELECT u.role INTO user_role
  FROM public.optivision_users u
  WHERE lower(u.email) = caller_email
    AND u.is_active = TRUE
  LIMIT 1;
  RETURN user_role;
END;
$$;

REVOKE ALL ON FUNCTION private.current_optivision_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_optivision_role() TO authenticated;

-- 2. Store Settings
CREATE TABLE IF NOT EXISTS public.store_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_name TEXT NOT NULL DEFAULT 'OPTIVISION Opticals',
  tagline TEXT NOT NULL DEFAULT 'Precision Eyecare & Optical Retail',
  address TEXT NOT NULL DEFAULT 'MG Road, Mumbai, Maharashtra 400001',
  phone TEXT NOT NULL DEFAULT '+91 98200 00000',
  email TEXT NOT NULL DEFAULT 'care@optivision.in',
  gstin TEXT NOT NULL DEFAULT '27AABCO1234M1Z5',
  invoice_prefix TEXT NOT NULL DEFAULT 'OPT-INV',
  next_invoice_number INTEGER NOT NULL DEFAULT 1001,
  loyalty_earn_rate NUMERIC(10, 2) NOT NULL DEFAULT 1.00,
  ai_provider TEXT NOT NULL DEFAULT 'gemini',
  ai_model TEXT NOT NULL DEFAULT 'gemini-2.5-flash',
  whatsapp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  email_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ai_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.store_settings (store_name)
SELECT 'OPTIVISION Opticals'
WHERE NOT EXISTS (SELECT 1 FROM public.store_settings);

-- 3. Optical Products & Catalog (with Images & CSV Bulk Upsert)
CREATE TABLE IF NOT EXISTS public.products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sku TEXT NOT NULL UNIQUE,
  barcode TEXT NOT NULL DEFAULT '',
  product_name TEXT NOT NULL,
  brand TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Eyeglass Frames',
  model TEXT NOT NULL DEFAULT '',
  colour TEXT NOT NULL DEFAULT '',
  size TEXT NOT NULL DEFAULT '',
  material TEXT NOT NULL DEFAULT '',
  purchase_price NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  selling_price NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  gst_rate NUMERIC(5, 2) NOT NULL DEFAULT 12.00,
  hsn_sac TEXT NOT NULL DEFAULT '9003',
  current_stock INTEGER NOT NULL DEFAULT 0,
  minimum_stock INTEGER NOT NULL DEFAULT 5,
  image_url TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_products_sku ON public.products (sku);
CREATE INDEX IF NOT EXISTS idx_products_barcode ON public.products (barcode);
CREATE INDEX IF NOT EXISTS idx_products_category ON public.products (category);

-- 4. Customers & CRM
CREATE TABLE IF NOT EXISTS public.customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_code TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  mobile TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Regular',
  group_tag TEXT NOT NULL DEFAULT 'General',
  notes TEXT NOT NULL DEFAULT '',
  ai_summary TEXT NOT NULL DEFAULT '',
  whatsapp_opt_in BOOLEAN NOT NULL DEFAULT TRUE,
  email_opt_in BOOLEAN NOT NULL DEFAULT TRUE,
  loyalty_points NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  loyalty_tier TEXT NOT NULL DEFAULT 'SILVER',
  referral_code TEXT NOT NULL UNIQUE,
  registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_customers_group_tag ON public.customers (group_tag);
CREATE INDEX IF NOT EXISTS idx_customers_mobile ON public.customers (mobile);

CREATE TABLE IF NOT EXISTS public.customer_family_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  relationship_type TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.customer_followups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  followup_type TEXT NOT NULL,
  due_date DATE NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'DONE')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Eye Prescriptions & Immutable Version History
CREATE TABLE IF NOT EXISTS public.prescriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prescription_code TEXT NOT NULL UNIQUE,
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  customer_name TEXT NOT NULL,
  current_version INTEGER NOT NULL DEFAULT 1,
  prescribing_professional TEXT NOT NULL,
  examination_date DATE NOT NULL,
  prescription_date DATE NOT NULL,
  review_recommended_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.prescription_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prescription_id UUID NOT NULL REFERENCES public.prescriptions(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  od_sph TEXT,
  od_cyl TEXT,
  od_axis INTEGER CHECK (od_axis IS NULL OR (od_axis >= 0 AND od_axis <= 180)),
  od_add TEXT,
  od_prism TEXT,
  od_base TEXT,
  os_sph TEXT,
  os_cyl TEXT,
  os_axis INTEGER CHECK (os_axis IS NULL OR (os_axis >= 0 AND os_axis <= 180)),
  os_add TEXT,
  os_prism TEXT,
  os_base TEXT,
  binocular_pd TEXT,
  distance_vision_od TEXT,
  distance_vision_os TEXT,
  near_vision_od TEXT,
  near_vision_os TEXT,
  prescribing_professional TEXT NOT NULL,
  examination_date DATE NOT NULL,
  prescription_date DATE NOT NULL,
  notes TEXT,
  change_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (prescription_id, version_number)
);

-- 6. POS Invoices, Payments & Credit Notes
CREATE TABLE IF NOT EXISTS public.invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number TEXT NOT NULL UNIQUE,
  invoice_date DATE NOT NULL,
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  customer_name TEXT NOT NULL,
  supply_type TEXT NOT NULL DEFAULT 'INTRA_STATE' CHECK (supply_type IN ('INTRA_STATE', 'INTER_STATE')),
  subtotal_taxable NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  discount_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  cgst_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  sgst_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  igst_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  tax_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  grand_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  amount_paid NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  balance_due NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  payment_status TEXT NOT NULL DEFAULT 'UNPAID' CHECK (payment_status IN ('PAID', 'PARTIAL', 'UNPAID', 'REFUNDED')),
  status TEXT NOT NULL DEFAULT 'ISSUED' CHECK (status IN ('ISSUED', 'CANCELLED')),
  coupon_code TEXT,
  created_by_email TEXT NOT NULL DEFAULT '',
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_invoices_date ON public.invoices (invoice_date DESC);

CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number TEXT NOT NULL UNIQUE,
  invoice_id UUID NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  customer_name TEXT NOT NULL,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('CASH', 'UPI', 'CARD', 'BANK_TRANSFER')),
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  status TEXT NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('COMPLETED', 'REFUNDED')),
  payment_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.credit_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  credit_note_number TEXT NOT NULL UNIQUE,
  invoice_id UUID NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  invoice_number TEXT NOT NULL,
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  customer_name TEXT NOT NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
  reason TEXT NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Loyalty & Coupons
CREATE TABLE IF NOT EXISTS public.coupons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  discount_type TEXT NOT NULL CHECK (discount_type IN ('PERCENT', 'FLAT')),
  discount_value NUMERIC(10, 2) NOT NULL CHECK (discount_value > 0),
  min_order_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  usage_count INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Group WhatsApp & Email Push Campaigns & Logs
CREATE TABLE IF NOT EXISTS public.campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('WHATSAPP', 'EMAIL', 'BOTH')),
  target_group TEXT NOT NULL,
  recipient_count INTEGER NOT NULL DEFAULT 0,
  sent_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  subject TEXT NOT NULL DEFAULT '',
  message_body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'QUEUED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.communication_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID REFERENCES public.campaigns(id) ON DELETE SET NULL,
  customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL,
  recipient TEXT NOT NULL,
  target_group TEXT NOT NULL DEFAULT 'ALL',
  channel TEXT NOT NULL CHECK (channel IN ('WHATSAPP', 'EMAIL')),
  subject TEXT NOT NULL DEFAULT '',
  message_body TEXT NOT NULL,
  status TEXT NOT NULL,
  provider_message_id TEXT,
  error_message TEXT,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Grants for Data API access by authenticated Google users
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;

-- Enable Row Level Security on every exposed table
ALTER TABLE public.optivision_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_family_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_followups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prescriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prescription_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credit_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.communication_logs ENABLE ROW LEVEL SECURITY;

-- Policies for optivision_users
DROP POLICY IF EXISTS "users_select_own_or_admin" ON public.optivision_users;
CREATE POLICY "users_select_own_or_admin"
  ON public.optivision_users FOR SELECT TO authenticated
  USING (
    (SELECT auth.uid()) IS NOT NULL
    AND (
      lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      OR private.current_optivision_role() IN ('ADMIN', 'OWNER')
    )
  );

DROP POLICY IF EXISTS "users_admin_insert" ON public.optivision_users;
CREATE POLICY "users_admin_insert"
  ON public.optivision_users FOR INSERT TO authenticated
  WITH CHECK (private.current_optivision_role() = 'ADMIN');

DROP POLICY IF EXISTS "users_admin_update" ON public.optivision_users;
CREATE POLICY "users_admin_update"
  ON public.optivision_users FOR UPDATE TO authenticated
  USING (private.current_optivision_role() = 'ADMIN')
  WITH CHECK (private.current_optivision_role() = 'ADMIN');

DROP POLICY IF EXISTS "users_admin_delete" ON public.optivision_users;
CREATE POLICY "users_admin_delete"
  ON public.optivision_users FOR DELETE TO authenticated
  USING (private.current_optivision_role() = 'ADMIN');

-- Policies for store_settings
DROP POLICY IF EXISTS "settings_select_staff" ON public.store_settings;
CREATE POLICY "settings_select_staff"
  ON public.store_settings FOR SELECT TO authenticated
  USING (private.current_optivision_role() IN ('ADMIN', 'OWNER', 'CASHIER'));

DROP POLICY IF EXISTS "settings_update_admin_owner" ON public.store_settings;
CREATE POLICY "settings_update_admin_owner"
  ON public.store_settings FOR UPDATE TO authenticated
  USING (private.current_optivision_role() IN ('ADMIN', 'OWNER'))
  WITH CHECK (private.current_optivision_role() IN ('ADMIN', 'OWNER'));

-- Policies for products (Cashier can read + update stock on POS sale; Admin & Owner manage catalog & CSV imports)
DROP POLICY IF EXISTS "products_staff_select" ON public.products;
CREATE POLICY "products_staff_select"
  ON public.products FOR SELECT TO authenticated
  USING (private.current_optivision_role() IN ('ADMIN', 'OWNER', 'CASHIER'));

DROP POLICY IF EXISTS "products_admin_owner_insert" ON public.products;
CREATE POLICY "products_admin_owner_insert"
  ON public.products FOR INSERT TO authenticated
  WITH CHECK (private.current_optivision_role() IN ('ADMIN', 'OWNER'));

DROP POLICY IF EXISTS "products_staff_update" ON public.products;
CREATE POLICY "products_staff_update"
  ON public.products FOR UPDATE TO authenticated
  USING (private.current_optivision_role() IN ('ADMIN', 'OWNER', 'CASHIER'))
  WITH CHECK (private.current_optivision_role() IN ('ADMIN', 'OWNER', 'CASHIER'));

DROP POLICY IF EXISTS "products_admin_owner_delete" ON public.products;
CREATE POLICY "products_admin_owner_delete"
  ON public.products FOR DELETE TO authenticated
  USING (private.current_optivision_role() IN ('ADMIN', 'OWNER'));

-- Shared role-scoped policies for operational tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'customers',
    'customer_family_members',
    'customer_followups',
    'prescriptions',
    'prescription_versions',
    'invoices',
    'payments',
    'credit_notes',
    'coupons',
    'campaigns',
    'communication_logs'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "%s_staff_select" ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "%s_staff_select" ON public.%I FOR SELECT TO authenticated USING (private.current_optivision_role() IN (''ADMIN'', ''OWNER'', ''CASHIER''));',
      tbl, tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS "%s_staff_insert" ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "%s_staff_insert" ON public.%I FOR INSERT TO authenticated WITH CHECK (private.current_optivision_role() IN (''ADMIN'', ''OWNER'', ''CASHIER''));',
      tbl, tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS "%s_staff_update" ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "%s_staff_update" ON public.%I FOR UPDATE TO authenticated USING (private.current_optivision_role() IN (''ADMIN'', ''OWNER'', ''CASHIER'')) WITH CHECK (private.current_optivision_role() IN (''ADMIN'', ''OWNER'', ''CASHIER''));',
      tbl, tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS "%s_admin_owner_delete" ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "%s_admin_owner_delete" ON public.%I FOR DELETE TO authenticated USING (private.current_optivision_role() IN (''ADMIN'', ''OWNER''));',
      tbl, tbl
    );
  END LOOP;
END;
$$;

-- 10. Public Storage Bucket & Upsert-Ready RLS for Product Images
INSERT INTO storage.buckets (id, name, public)
VALUES ('product-images', 'product-images', TRUE)
ON CONFLICT (id) DO UPDATE SET public = TRUE;

DROP POLICY IF EXISTS "product_images_public_select" ON storage.objects;
CREATE POLICY "product_images_public_select"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'product-images');

DROP POLICY IF EXISTS "product_images_admin_owner_insert" ON storage.objects;
CREATE POLICY "product_images_admin_owner_insert"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'product-images'
    AND private.current_optivision_role() IN ('ADMIN', 'OWNER')
  );

DROP POLICY IF EXISTS "product_images_admin_owner_update" ON storage.objects;
CREATE POLICY "product_images_admin_owner_update"
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'product-images'
    AND private.current_optivision_role() IN ('ADMIN', 'OWNER')
  )
  WITH CHECK (
    bucket_id = 'product-images'
    AND private.current_optivision_role() IN ('ADMIN', 'OWNER')
  );

DROP POLICY IF EXISTS "product_images_admin_owner_delete" ON storage.objects;
CREATE POLICY "product_images_admin_owner_delete"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'product-images'
    AND private.current_optivision_role() IN ('ADMIN', 'OWNER')
  );

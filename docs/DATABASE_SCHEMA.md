# Database Schema (`avewyjvdicedsttjdquy`)

- **Migrations**:
  - `supabase/migrations/000_alembic_schema.sql`: Core 57 application tables + `alembic_version` (`0001_initial_optivision`).
  - `supabase/migrations/001_optivision_supabase_schema.sql`: `optivision-private` bucket, RLS enabled on 56 application tables, Realtime publication on `notifications` and `orders`.
- **Key Entities**: `stores`, `store_settings`, `users`, `roles`, `permissions`, `user_roles`, `role_permissions`, `customers`, `customer_family_members`, `customer_followups`, `prescriptions`, `prescription_versions`, `products`, `product_variants`, `inventory`, `stock_movements`, `orders`, `order_items`, `invoices`, `invoice_items`, `payments`, `payment_allocations`, `audit_logs`.
- **Money Precision**: All monetary columns use `NUMERIC(14, 2)` and tax rates use `NUMERIC(5, 2)`.

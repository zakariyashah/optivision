# Supabase Setup for OPTIVISION

1. Open your Supabase Dashboard → **SQL Editor**.
2. Paste and execute the contents of [`schema.sql`](schema.sql).
3. In **Authentication → Providers → Google**:
   - Enable Google sign-in.
   - Add the Redirect URL: `https://zakariyashah.github.io/optivision/` (and `http://localhost:5173/` for local dev).
4. In OPTIVISION **Login** or **Settings & Roles**, enter your public **Supabase Project URL** (`https://...supabase.co`) and **Publishable / Anon Key**.
5. Initial role seed:
   - `therockkey4@gmail.com` → `ADMIN`
   - Add your store Owner & Cashier Gmail accounts in `public.optivision_users` or via the **Settings & Roles** page once signed in as Admin.

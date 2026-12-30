# Supabase Setup for OPTIVISION (`zeufrvaflbvfkzhjgpev`)

The frontend is already pre-connected to your Supabase project (`https://zeufrvaflbvfkzhjgpev.supabase.co`).

To activate live Google OAuth and persistent PostgreSQL tables in production:

1. Open your Supabase Dashboard (`zeufrvaflbvfkzhjgpev`) → **SQL Editor** → New query.
2. Paste and run the full contents of [`schema.sql`](schema.sql).
3. Go to **Authentication → Providers → Google**:
   - Toggle **Enable Sign in with Google** ON.
   - Enter your Google Cloud Console OAuth **Client ID** and **Client Secret**.
   - Copy the Supabase callback URL (`https://zeufrvaflbvfkzhjgpev.supabase.co/auth/v1/callback`) into your Google Cloud OAuth **Authorized redirect URIs**.
4. Go to **Authentication → URL Configuration**:
   - Set **Site URL**: `https://zakariyashah.github.io/optivision/`
   - Add **Redirect URLs**: `https://zakariyashah.github.io/optivision/` and `http://localhost:5173/`
5. Sign in with `therockkey4@gmail.com` (`ADMIN`), then open **Settings & Roles** in OPTIVISION to add your Store Owner and Cashier Gmail addresses.

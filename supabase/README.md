# Supabase Setup for OPTIVISION (`cxvemgnlvfremcpwoths`)

The frontend is already pre-connected to your Supabase project (`https://cxvemgnlvfremcpwoths.supabase.co`).

To activate live Google OAuth, Product Image Storage (`product-images`), CSV Sync, and persistent PostgreSQL tables:

1. Open your Supabase Dashboard (`cxvemgnlvfremcpwoths`) → **SQL Editor** → New query.
2. Paste and run the full contents of [`schema.sql`](schema.sql).
3. Go to **Authentication → Providers → Google**:
   - Toggle **Enable Sign in with Google** ON.
   - Enter your Google Cloud Console OAuth **Client ID** and **Client Secret**.
   - Add `https://cxvemgnlvfremcpwoths.supabase.co/auth/v1/callback` to Google Cloud **Authorized redirect URIs**.
4. Go to **Authentication → URL Configuration**:
   - Set **Site URL**: `https://zakariyashah.github.io/optivision/`
   - Add **Redirect URLs**: `https://zakariyashah.github.io/optivision/` and `http://localhost:5173/`
5. Sign in with `therockkey4@gmail.com` (`ADMIN`), then manage Products, CSV Imports/Exports, and Owner/Cashier Gmail accounts cleanly inside OPTIVISION.

import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-store-id",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
};

const JWT_SECRET = Deno.env.get("JWT_SECRET_KEY") || "optivision-edge-jwt-secret-key-2026";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function b64url(bytes: Uint8Array): string {
  let str = "";
  for (const b of bytes) str += String.fromCharCode(b);
  return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlStr(str: string): string {
  return b64url(new TextEncoder().encode(str));
}

function decodeB64url(str: string): Uint8Array {
  const pad = str.length % 4 === 0 ? "" : "=".repeat(4 - (str.length % 4));
  const bin = atob(str.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function signJwt(payload: Record<string, unknown>): Promise<string> {
  const header = b64urlStr(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const now = Math.floor(Date.now() / 1000);
  const body = b64urlStr(JSON.stringify({ ...payload, iat: now, exp: now + 8 * 3600 }));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(JWT_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${header}.${body}`));
  return `${header}.${body}.${b64url(new Uint8Array(sig))}`;
}

async function verifyJwt(token: string): Promise<Record<string, unknown> | null> {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(JWT_SECRET),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const ok = await crypto.subtle.verify(
      "HMAC",
      key,
      decodeB64url(parts[2]),
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
    );
    if (!ok) return null;
    const payload = JSON.parse(new TextDecoder().decode(decodeB64url(parts[1])));
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

async function verifyPbkdf2(password: string, stored: string): Promise<boolean> {
  try {
    const [scheme, iterStr, salt, hexDigest] = String(stored).split("$");
    if (scheme !== "pbkdf2_sha256") return false;
    const iters = Number.parseInt(iterStr, 10);
    const baseKey = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(password),
      "PBKDF2",
      false,
      ["deriveBits"],
    );
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt: new TextEncoder().encode(salt), iterations: iters, hash: "SHA-256" },
      baseKey,
      256,
    );
    const derived = Array.from(new Uint8Array(bits)).map((b) => b.toString(16).padStart(2, "0")).join("");
    return derived === hexDigest;
  } catch {
    return false;
  }
}

async function loadRolesAndPerms(userId: string) {
  const { data: urRows } = await sb.from("user_roles").select("role_id, roles(id, name)").eq("user_id", userId);
  const roles = (urRows || []).map((r: any) => r.roles?.name).filter(Boolean);
  const roleIds = (urRows || []).map((r: any) => r.role_id).filter(Boolean);
  if (!roleIds.length) return { roles, permissions: [] as string[] };
  const { data: rpRows } = await sb.from("role_permissions").select("permissions(code)").in("role_id", roleIds);
  const permissions = Array.from(new Set((rpRows || []).map((p: any) => p.permissions?.code).filter(Boolean)));
  return { roles, permissions };
}

async function authenticate(req: Request) {
  const auth = req.headers.get("authorization") || "";
  const url = new URL(req.url);
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : (url.searchParams.get("token") || "");
  if (!token) return null;
  const payload = await verifyJwt(token);
  if (!payload?.sub) return null;
  const { data: user } = await sb.from("users").select("*").eq("id", payload.sub).maybeSingle();
  if (!user || !user.is_active) return null;
  const { roles, permissions } = await loadRolesAndPerms(user.id);
  const storeId = req.headers.get("x-store-id") || user.store_id;
  return { user, storeId, roles, permissions };
}

function hasPerm(cu: { roles: string[]; permissions: string[] }, code: string) {
  return cu.roles.includes("OWNER") || cu.permissions.includes(code);
}

function normalizeMobile(raw: string): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith("91") && /^[6-9]/.test(digits.slice(2))) return `+${digits}`;
  throw new Error("Please enter a valid 10-digit Indian mobile number.");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const url = new URL(req.url);
  let path = url.pathname.replace(/^\/functions\/v1\/api/, "").replace(/^\/api/, "");
  if (!path.startsWith("/")) path = `/${path}`;

  try {
    if (path === "/health" || path === "/") {
      return json({
        status: "healthy",
        service: "optivision-supabase-edge-api",
        currency: "INR",
        timezone: "Asia/Kolkata",
      });
    }

    if (path === "/auth/login" && req.method === "POST") {
      const body = await req.json();
      const email = String(body?.email || "").toLowerCase().trim();
      const password = String(body?.password || "");
      const { data: user, error: userErr } = await sb.from("users").select("*").eq("email", email).maybeSingle();
      if (userErr) return json({ detail: `DB error: ${userErr.message}` }, 500);
      if (!user || !(await verifyPbkdf2(password, user.password_hash))) {
        return json({ detail: "Invalid email or password." }, 401);
      }
      if (!user.is_active) return json({ detail: "Your account has been deactivated." }, 403);
      const { roles, permissions } = await loadRolesAndPerms(user.id);
      await sb.from("users").update({ last_login_at: new Date().toISOString() }).eq("id", user.id);
      const access_token = await signJwt({ sub: user.id, store_id: user.store_id, roles, permissions });
      return json({
        access_token,
        token_type: "bearer",
        user: {
          id: user.id,
          store_id: user.store_id,
          employee_code: user.employee_code,
          full_name: user.full_name,
          email: user.email,
          designation: user.designation,
          roles,
          permissions,
        },
      });
    }

    const cu = await authenticate(req);
    if (!cu) return json({ detail: "Authentication required." }, 401);

    if (path === "/auth/logout" && req.method === "POST") return json({ message: "Logged out successfully." });
    if (path === "/auth/me" && req.method === "GET") {
      return json({
        id: cu.user.id,
        store_id: cu.storeId,
        employee_code: cu.user.employee_code,
        full_name: cu.user.full_name,
        email: cu.user.email,
        phone: cu.user.phone,
        designation: cu.user.designation,
        roles: cu.roles,
        permissions: cu.permissions,
      });
    }

    if (path === "/dashboard" && req.method === "GET") {
      if (!hasPerm(cu, "dashboard:view")) return json({ detail: "Forbidden" }, 403);
      const [custRes, prodRes, invRes, ordRes] = await Promise.all([
        sb.from("customers").select("id", { count: "exact", head: true }).eq("store_id", cu.storeId).is("deleted_at", null),
        sb.from("products").select("id", { count: "exact", head: true }).eq("store_id", cu.storeId).eq("is_active", true),
        sb.from("invoices").select("grand_total, outstanding_amount, status").eq("store_id", cu.storeId).neq("status", "CANCELLED"),
        sb.from("orders").select("id, order_number, status, total_amount, customers(full_name)").eq("store_id", cu.storeId).order("order_date", { ascending: false }).limit(10),
      ]);
      const invoices = invRes.data || [];
      const total_sales = invoices.reduce((s: number, i: any) => s + Number(i.grand_total || 0), 0).toFixed(2);
      const pending_balance = invoices.reduce((s: number, i: any) => s + Number(i.outstanding_amount || 0), 0).toFixed(2);
      return json({
        total_customers: custRes.count || 0,
        total_products: prodRes.count || 0,
        total_sales,
        pending_balance,
        invoice_count: invoices.length,
        recent_orders: (ordRes.data || []).map((o: any) => ({ ...o, customer_name: o.customers?.full_name })),
      });
    }

    if (path === "/customers" && req.method === "GET") {
      if (!hasPerm(cu, "customers:view")) return json({ detail: "Forbidden" }, 403);
      const q = (url.searchParams.get("q") || "").trim();
      let query = sb.from("customers").select("*, loyalty_accounts(points_balance, tier)").eq("store_id", cu.storeId).is("deleted_at", null);
      if (q) query = query.or(`full_name.ilike.%${q}%,mobile.ilike.%${q}%,customer_code.ilike.%${q}%`);
      const { data, error } = await query.order("created_at", { ascending: false }).limit(200);
      if (error) return json({ detail: error.message }, 500);
      const items = (data || []).map((c: any) => ({
        ...c,
        loyalty_points: c.loyalty_accounts?.[0]?.points_balance ?? "0.00",
        loyalty_tier: c.loyalty_accounts?.[0]?.tier ?? "BRONZE",
      }));
      return json({ items, total: items.length });
    }

    if (path === "/customers" && req.method === "POST") {
      if (!hasPerm(cu, "customers:manage")) return json({ detail: "Forbidden" }, 403);
      const body = await req.json();
      let normMobile = "";
      try {
        normMobile = normalizeMobile(body.mobile);
      } catch (e: any) {
        return json({ detail: e.message }, 400);
      }
      const { data: dup } = await sb.from("customers").select("id, full_name").eq("store_id", cu.storeId).eq("mobile", normMobile).is("deleted_at", null).maybeSingle();
      if (dup) return json({ detail: `Customer with mobile ${normMobile} already exists (${dup.full_name}).` }, 409);

      const now = new Date().toISOString();
      const id = crypto.randomUUID();
      const code = `CUST-${id.slice(0, 6).toUpperCase()}`;
      const { data, error } = await sb.from("customers").insert({
        id,
        store_id: cu.storeId,
        customer_code: code,
        full_name: String(body.full_name || "").trim(),
        mobile: normMobile,
        email: body.email || null,
        city: body.city || null,
        category: body.category || "REGULAR",
        notes: body.notes || null,
        whatsapp_opt_in: Boolean(body.whatsapp_opt_in),
        email_opt_in: false,
        sms_opt_in: false,
        referral_code: `REF-${id.slice(0, 6).toUpperCase()}`,
        registered_at: now,
        created_by: cu.user.id,
        is_active: true,
        is_demo: false,
        created_at: now,
        updated_at: now,
      }).select().single();
      if (error) return json({ detail: error.message }, 400);
      return json(data, 201);
    }

    if (path === "/products" && req.method === "GET") {
      if (!hasPerm(cu, "inventory:view")) return json({ detail: "Forbidden" }, 403);
      const { data, error } = await sb.from("products").select("*, inventory(quantity_on_hand, quantity_reserved)").eq("store_id", cu.storeId).eq("is_active", true).order("created_at", { ascending: false }).limit(200);
      if (error) return json({ detail: error.message }, 500);
      const items = (data || []).map((p: any) => ({
        ...p,
        quantity_on_hand: p.inventory?.[0]?.quantity_on_hand ?? 0,
        quantity_reserved: p.inventory?.[0]?.quantity_reserved ?? 0,
      }));
      return json({ items, total: items.length });
    }

    if (path === "/orders" && req.method === "GET") {
      if (!hasPerm(cu, "orders:view")) return json({ detail: "Forbidden" }, 403);
      const { data, error } = await sb.from("orders").select("*, customers(full_name, mobile)").eq("store_id", cu.storeId).order("order_date", { ascending: false }).limit(200);
      if (error) return json({ detail: error.message }, 500);
      const items = (data || []).map((o: any) => ({ ...o, customer_name: o.customers?.full_name, customer_mobile: o.customers?.mobile }));
      return json({ items, total: items.length });
    }

    if (path === "/prescriptions" && req.method === "GET") {
      if (!hasPerm(cu, "prescriptions:view")) return json({ detail: "Forbidden" }, 403);
      const { data, error } = await sb.from("prescriptions").select("*, customers(full_name)").eq("store_id", cu.storeId).eq("is_active", true).order("prescription_date", { ascending: false }).limit(200);
      if (error) return json({ detail: error.message }, 500);
      return json({ items: (data || []).map((r: any) => ({ ...r, customer_name: r.customers?.full_name })), total: (data || []).length });
    }

    if (path === "/invoices" && req.method === "GET") {
      if (!hasPerm(cu, "pos:operate")) return json({ detail: "Forbidden" }, 403);
      const { data, error } = await sb.from("invoices").select("*, customers(full_name)").eq("store_id", cu.storeId).order("invoice_date", { ascending: false }).limit(200);
      if (error) return json({ detail: error.message }, 500);
      return json({ items: (data || []).map((i: any) => ({ ...i, customer_name: i.customers?.full_name })), total: (data || []).length });
    }

    if (path === "/settings" && req.method === "GET") {
      if (!hasPerm(cu, "settings:manage")) return json({ detail: "Forbidden" }, 403);
      const [sRes, opRes, taxRes] = await Promise.all([
        sb.from("stores").select("*").eq("id", cu.storeId).maybeSingle(),
        sb.from("store_settings").select("*").eq("store_id", cu.storeId).maybeSingle(),
        sb.from("tax_categories").select("*").eq("store_id", cu.storeId).order("gst_rate"),
      ]);
      return json({ store: sRes.data || {}, operational: opRes.data || {}, tax_categories: taxRes.data || [] });
    }

    if (path === "/settings" && req.method === "PUT") {
      if (!hasPerm(cu, "settings:manage")) return json({ detail: "Forbidden" }, 403);
      const body = await req.json();
      await sb.from("stores").update({
        name: body.store_name,
        address: body.address,
        city: body.city,
        state: body.state,
        phone: body.phone,
        email: body.email,
        gstin: body.gstin,
        updated_at: new Date().toISOString(),
      }).eq("id", cu.storeId);
      await sb.from("store_settings").update({
        require_qc_before_delivery: Boolean(body.require_qc_before_delivery),
        require_full_payment_before_delivery: Boolean(body.require_full_payment_before_delivery),
        updated_at: new Date().toISOString(),
      }).eq("store_id", cu.storeId);
      return json({ message: "Settings updated" });
    }

    if (path === "/settings/stores" && req.method === "GET") {
      const { data } = await sb.from("stores").select("id, code, name, city, gstin, currency, timezone").eq("is_active", true);
      return json(data || []);
    }

    if (path === "/settings/integrations" && req.method === "GET") {
      return json({
        database: { connected: true, engine: "Supabase PostgreSQL (Edge API)" },
        whatsapp: { configured: false, note: "Configure Meta WhatsApp Cloud API secrets in Supabase Edge Function secrets" },
        n8n: { configured: false },
      });
    }

    if (path === "/settings/audit-logs" && req.method === "GET") {
      const { data } = await sb.from("audit_logs").select("id, action, entity_type, details_json, created_at, users(full_name)").eq("store_id", cu.storeId).order("created_at", { ascending: false }).limit(50);
      return json((data || []).map((a: any) => ({ ...a, details: a.details_json, user_name: a.users?.full_name || "System" })));
    }

    if (path === "/notifications" && req.method === "GET") {
      const { data } = await sb.from("notifications").select("*").eq("store_id", cu.storeId).order("created_at", { ascending: false }).limit(20);
      const items = data || [];
      return json({ unread_count: items.filter((n: any) => !n.is_read).length, items });
    }

    return json({ detail: `Route not found: ${req.method} ${path}` }, 404);
  } catch (err: any) {
    return json({ detail: err?.message || "Internal server error" }, 500);
  }
});

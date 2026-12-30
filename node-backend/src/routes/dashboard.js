import { Router } from 'express';
import { query } from '../db.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

const router = Router();

router.get('/dashboard', requireAuth, requirePermission('dashboard:view'), async (req, res) => {
  try {
    const sid = req.currentUser.storeId;
    const [custCount, prodCount, invStats, lowStock, recentOrders] = await Promise.all([
      query('SELECT COUNT(*)::int AS cnt FROM customers WHERE store_id = $1 AND deleted_at IS NULL', [sid]),
      query('SELECT COUNT(*)::int AS cnt FROM products WHERE store_id = $1 AND is_active = true', [sid]),
      query(
        `SELECT COALESCE(SUM(grand_total), 0)::numeric(14,2) AS total_sales,
                COALESCE(SUM(outstanding_amount), 0)::numeric(14,2) AS pending_balance,
                COUNT(*)::int AS invoice_count
         FROM invoices WHERE store_id = $1 AND status != 'CANCELLED'`,
        [sid]
      ),
      query(
        `SELECT COUNT(*)::int AS cnt FROM products p
         JOIN inventory i ON i.product_id = p.id
         WHERE p.store_id = $1 AND p.is_active = true AND i.quantity_on_hand <= p.min_stock`,
        [sid]
      ),
      query(
        `SELECT o.id, o.order_number, o.status, o.total_amount, c.full_name AS customer_name
         FROM orders o JOIN customers c ON c.id = o.customer_id
         WHERE o.store_id = $1 ORDER BY o.order_date DESC LIMIT 10`,
        [sid]
      ),
    ]);

    return res.json({
      total_customers: custCount.rows[0].cnt,
      total_products: prodCount.rows[0].cnt,
      total_sales: invStats.rows[0].total_sales,
      pending_balance: invStats.rows[0].pending_balance,
      invoice_count: invStats.rows[0].invoice_count,
      low_stock_count: lowStock.rows[0].cnt,
      recent_orders: recentOrders.rows,
    });
  } catch (err) {
    return res.status(500).json({ detail: err.message });
  }
});

router.get('/settings', requireAuth, requirePermission('settings:manage'), async (req, res) => {
  try {
    const sid = req.currentUser.storeId;
    const [store, operational, taxes] = await Promise.all([
      query('SELECT * FROM stores WHERE id = $1 LIMIT 1', [sid]),
      query('SELECT * FROM store_settings WHERE store_id = $1 LIMIT 1', [sid]),
      query('SELECT * FROM tax_categories WHERE store_id = $1 ORDER BY gst_rate', [sid]),
    ]);
    return res.json({
      store: store.rows[0] || {},
      operational: operational.rows[0] || {},
      tax_categories: taxes.rows,
    });
  } catch (err) {
    return res.status(500).json({ detail: err.message });
  }
});

router.get('/settings/stores', requireAuth, async (req, res) => {
  try {
    const stores = await query('SELECT id, code, name, city, gstin, currency, timezone FROM stores WHERE is_active = true');
    return res.json(stores.rows);
  } catch (err) {
    return res.status(500).json({ detail: err.message });
  }
});

router.get('/settings/integrations', requireAuth, requirePermission('settings:manage'), (_req, res) => {
  return res.json({
    database: { connected: true, engine: 'Supabase PostgreSQL (Node.js pg)' },
    whatsapp: {
      configured: Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_ACCESS_TOKEN),
      note: 'Configure Meta WhatsApp Cloud API keys in server env',
    },
    n8n: { configured: Boolean(process.env.N8N_WEBHOOK_URL) },
  });
});

router.get('/settings/audit-logs', requireAuth, requirePermission('settings:manage'), async (req, res) => {
  try {
    const logs = await query(
      `SELECT a.id, a.action, a.entity_type, COALESCE(u.full_name, 'System') AS user_name, a.details_json AS details, a.created_at
       FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
       WHERE a.store_id = $1 ORDER BY a.created_at DESC LIMIT 50`,
      [req.currentUser.storeId]
    );
    return res.json(logs.rows);
  } catch (err) {
    return res.status(500).json({ detail: err.message });
  }
});

router.get('/notifications', requireAuth, async (req, res) => {
  try {
    const items = await query(
      'SELECT * FROM notifications WHERE store_id = $1 ORDER BY created_at DESC LIMIT 20',
      [req.currentUser.storeId]
    );
    const unread_count = items.rows.filter((n) => !n.is_read).length;
    return res.json({ unread_count, items: items.rows });
  } catch (err) {
    return res.status(500).json({ detail: err.message });
  }
});

export default router;

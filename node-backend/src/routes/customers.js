import crypto from 'node:crypto';
import { Router } from 'express';
import { query } from '../db.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

const router = Router();

function normalizeMobile(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]/.test(digits.slice(2))) return `+${digits}`;
  throw new Error('Please enter a valid 10-digit Indian mobile number.');
}

router.get('/', requireAuth, requirePermission('customers:view'), async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const limit = Math.min(Number(req.query.page_size || 50), 200);
    const params = [req.currentUser.storeId];
    let sql = `
      SELECT c.*, COALESCE(l.points_balance, 0) AS loyalty_points, COALESCE(l.tier, 'BRONZE') AS loyalty_tier
      FROM customers c
      LEFT JOIN loyalty_accounts l ON l.customer_id = c.id
      WHERE c.store_id = $1 AND c.deleted_at IS NULL
    `;
    if (q) {
      params.push(`%${q}%`);
      sql += ` AND (c.full_name ILIKE $2 OR c.mobile ILIKE $2 OR c.customer_code ILIKE $2)`;
    }
    params.push(limit);
    sql += ` ORDER BY c.created_at DESC LIMIT $${params.length}`;

    const result = await query(sql, params);
    return res.json({ items: result.rows, total: result.rows.length });
  } catch (err) {
    return res.status(500).json({ detail: err.message });
  }
});

router.post('/', requireAuth, requirePermission('customers:manage'), async (req, res) => {
  try {
    const { full_name, mobile, email, city, category = 'REGULAR', whatsapp_opt_in = false, notes } = req.body || {};
    if (!full_name || String(full_name).trim().length < 2) {
      return res.status(400).json({ detail: 'Full name is required.' });
    }
    let normMobile;
    try {
      normMobile = normalizeMobile(mobile);
    } catch (e) {
      return res.status(400).json({ detail: e.message });
    }

    const dup = await query(
      'SELECT id, full_name FROM customers WHERE store_id = $1 AND mobile = $2 AND deleted_at IS NULL LIMIT 1',
      [req.currentUser.storeId, normMobile]
    );
    if (dup.rows.length) {
      return res.status(409).json({ detail: `Customer with mobile ${normMobile} already exists (${dup.rows[0].full_name}).` });
    }

    const id = crypto.randomUUID();
    const code = `CUST-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const refCode = `REF-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const inserted = await query(
      `INSERT INTO customers (
        id, store_id, customer_code, full_name, mobile, email, city, category, notes,
        whatsapp_opt_in, email_opt_in, sms_opt_in, referral_code, registered_at,
        created_by, is_active, is_demo, created_at, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,false,false,$11,NOW(),$12,true,false,NOW(),NOW())
      RETURNING *`,
      [
        id, req.currentUser.storeId, code, String(full_name).trim(), normMobile,
        email || null, city || null, category, notes || null, Boolean(whatsapp_opt_in),
        refCode, req.currentUser.user.id,
      ]
    );
    return res.status(201).json(inserted.rows[0]);
  } catch (err) {
    return res.status(500).json({ detail: err.message });
  }
});

router.get('/:id', requireAuth, requirePermission('customers:view'), async (req, res) => {
  try {
    const c = await query('SELECT * FROM customers WHERE id = $1 AND store_id = $2 LIMIT 1', [
      req.params.id, req.currentUser.storeId,
    ]);
    if (!c.rows.length) return res.status(404).json({ detail: 'Customer not found.' });
    const [rx, ord, inv, pay] = await Promise.all([
      query('SELECT * FROM prescriptions WHERE customer_id = $1 ORDER BY prescription_date DESC', [req.params.id]),
      query('SELECT * FROM orders WHERE customer_id = $1 ORDER BY order_date DESC', [req.params.id]),
      query('SELECT * FROM invoices WHERE customer_id = $1 ORDER BY invoice_date DESC', [req.params.id]),
      query('SELECT * FROM payments WHERE customer_id = $1 ORDER BY paid_at DESC', [req.params.id]),
    ]);
    return res.json({
      customer: c.rows[0],
      prescriptions: rx.rows,
      orders: ord.rows,
      invoices: inv.rows,
      payments: pay.rows,
    });
  } catch (err) {
    return res.status(500).json({ detail: err.message });
  }
});

export default router;

import crypto from 'node:crypto';
import { Router } from 'express';
import { pool, query } from '../db.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

const router = Router();

router.get('/products', requireAuth, requirePermission('inventory:view'), async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const params = [req.currentUser.storeId];
    let sql = `
      SELECT p.*, COALESCE(i.quantity_on_hand, 0) AS quantity_on_hand,
             COALESCE(i.quantity_reserved, 0) AS quantity_reserved,
             pc.name AS category_name, b.name AS brand_name
      FROM products p
      LEFT JOIN inventory i ON i.product_id = p.id
      LEFT JOIN product_categories pc ON pc.id = p.category_id
      LEFT JOIN brands b ON b.id = p.brand_id
      WHERE p.store_id = $1 AND p.is_active = true
    `;
    if (q) {
      params.push(`%${q}%`);
      sql += ` AND (p.name ILIKE $2 OR p.sku ILIKE $2 OR p.barcode ILIKE $2)`;
    }
    sql += ' ORDER BY p.created_at DESC LIMIT 200';
    const result = await query(sql, params);
    return res.json({ items: result.rows, total: result.rows.length });
  } catch (err) {
    return res.status(500).json({ detail: err.message });
  }
});

router.post('/products', requireAuth, requirePermission('inventory:manage'), async (req, res) => {
  const client = await pool.connect();
  try {
    const { sku, name, selling_price, purchase_price = 0, min_stock = 3, opening_stock = 0, color, size, material } = req.body || {};
    if (!sku || !name || selling_price === undefined) {
      return res.status(400).json({ detail: 'sku, name, and selling_price are required.' });
    }
    await client.query('BEGIN');
    const prodId = crypto.randomUUID();
    const prodRes = await client.query(
      `INSERT INTO products (
        id, store_id, sku, name, purchase_price, selling_price, min_stock, color, size, material,
        is_active, is_demo, created_at, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,true,false,NOW(),NOW()) RETURNING *`,
      [prodId, req.currentUser.storeId, String(sku).trim(), String(name).trim(), purchase_price, selling_price, min_stock, color || null, size || null, material || null]
    );
    await client.query(
      `INSERT INTO inventory (id, store_id, product_id, quantity_on_hand, quantity_reserved, created_at, updated_at)
       VALUES ($1,$2,$3,$4,0,NOW(),NOW())`,
      [crypto.randomUUID(), req.currentUser.storeId, prodId, Math.max(0, Number(opening_stock))]
    );
    await client.query('COMMIT');
    return res.status(201).json(prodRes.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err.code === '23505') return res.status(409).json({ detail: 'Product SKU already exists.' });
    return res.status(500).json({ detail: err.message });
  } finally {
    client.release();
  }
});

router.get('/inventory/low-stock', requireAuth, requirePermission('inventory:view'), async (req, res) => {
  try {
    const result = await query(
      `SELECT p.id, p.sku, p.name, p.min_stock, COALESCE(i.quantity_on_hand, 0) AS quantity_on_hand
       FROM products p
       JOIN inventory i ON i.product_id = p.id
       WHERE p.store_id = $1 AND p.is_active = true AND i.quantity_on_hand <= p.min_stock
       ORDER BY i.quantity_on_hand ASC`,
      [req.currentUser.storeId]
    );
    return res.json(result.rows);
  } catch (err) {
    return res.status(500).json({ detail: err.message });
  }
});

router.post('/inventory/adjust', requireAuth, requirePermission('inventory:manage'), async (req, res) => {
  const client = await pool.connect();
  try {
    const { product_id, quantity_changed, reason = 'Manual adjustment' } = req.body || {};
    const delta = Number(quantity_changed);
    if (!product_id || !Number.isInteger(delta) || delta === 0) {
      return res.status(400).json({ detail: 'product_id and non-zero integer quantity_changed are required.' });
    }
    await client.query('BEGIN');
    const invRes = await client.query(
      'SELECT * FROM inventory WHERE product_id = $1 AND store_id = $2 FOR UPDATE',
      [product_id, req.currentUser.storeId]
    );
    if (!invRes.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ detail: 'Inventory record not found.' });
    }
    const prev = invRes.rows[0].quantity_on_hand;
    const nextQty = prev + delta;
    if (nextQty < 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ detail: `Insufficient stock (available: ${prev}).` });
    }
    await client.query('UPDATE inventory SET quantity_on_hand = $1, updated_at = NOW() WHERE id = $2', [nextQty, invRes.rows[0].id]);
    await client.query(
      `INSERT INTO stock_movements (id, store_id, product_id, movement_type, previous_quantity, quantity_changed, new_quantity, reason, is_override, user_id, created_at, updated_at)
       VALUES ($1,$2,$3,'ADJUSTMENT',$4,$5,$6,$7,false,$8,NOW(),NOW())`,
      [crypto.randomUUID(), req.currentUser.storeId, product_id, prev, delta, nextQty, reason, req.currentUser.user.id]
    );
    await client.query('COMMIT');
    return res.json({ product_id, quantity_on_hand: nextQty });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    return res.status(500).json({ detail: err.message });
  } finally {
    client.release();
  }
});

export default router;

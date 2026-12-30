import crypto from 'node:crypto';
import { Router } from 'express';
import { pool, query } from '../db.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

const router = Router();

router.get('/orders', requireAuth, requirePermission('orders:view'), async (req, res) => {
  try {
    const result = await query(
      `SELECT o.*, c.full_name AS customer_name, c.mobile AS customer_mobile
       FROM orders o
       JOIN customers c ON c.id = o.customer_id
       WHERE o.store_id = $1
       ORDER BY o.order_date DESC LIMIT 200`,
      [req.currentUser.storeId]
    );
    return res.json({ items: result.rows, total: result.rows.length });
  } catch (err) {
    return res.status(500).json({ detail: err.message });
  }
});

router.patch('/orders/:id/status', requireAuth, requirePermission('orders:view'), async (req, res) => {
  try {
    const { status, notes } = req.body || {};
    const existing = await query('SELECT * FROM orders WHERE id = $1 AND store_id = $2 LIMIT 1', [
      req.params.id, req.currentUser.storeId,
    ]);
    if (!existing.rows.length) return res.status(404).json({ detail: 'Order not found.' });

    const prevStatus = existing.rows[0].status;
    await query('UPDATE orders SET status = $1, status_changed_at = NOW(), updated_at = NOW() WHERE id = $2', [
      status, req.params.id,
    ]);
    await query(
      `INSERT INTO order_status_history (id, store_id, order_id, from_status, to_status, changed_by, notes, changed_at, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,NOW(),NOW(),NOW())`,
      [crypto.randomUUID(), req.currentUser.storeId, req.params.id, prevStatus, status, req.currentUser.user.id, notes || null]
    );
    return res.json({ id: req.params.id, status });
  } catch (err) {
    return res.status(500).json({ detail: err.message });
  }
});

router.get('/invoices', requireAuth, requirePermission('pos:operate'), async (req, res) => {
  try {
    const result = await query(
      `SELECT i.*, c.full_name AS customer_name
       FROM invoices i
       JOIN customers c ON c.id = i.customer_id
       WHERE i.store_id = $1
       ORDER BY i.invoice_date DESC LIMIT 200`,
      [req.currentUser.storeId]
    );
    return res.json({ items: result.rows, total: result.rows.length });
  } catch (err) {
    return res.status(500).json({ detail: err.message });
  }
});

router.post('/invoices', requireAuth, requirePermission('pos:operate'), async (req, res) => {
  const client = await pool.connect();
  try {
    const {
      customer_id,
      items = [],
      supply_type = 'INTRA_STATE',
      discount_total = 0,
      amount_paid = 0,
      payment_method = 'CASH',
      idempotency_key,
    } = req.body || {};

    if (!customer_id || !Array.isArray(items) || !items.length) {
      return res.status(400).json({ detail: 'customer_id and at least one item are required.' });
    }

    await client.query('BEGIN');
    if (idempotency_key) {
      const dupPay = await client.query(
        'SELECT invoice_id FROM payments WHERE store_id = $1 AND idempotency_key = $2 LIMIT 1',
        [req.currentUser.storeId, idempotency_key]
      );
      if (dupPay.rows.length) {
        await client.query('ROLLBACK');
        return res.status(409).json({ detail: 'Duplicate billing submission blocked by idempotency key.' });
      }
    }

    let subtotalTaxable = 0;
    let totalTax = 0;
    const computedItems = [];

    for (const item of items) {
      const qty = Number(item.quantity || 1);
      if (qty <= 0) throw new Error('Quantity must be positive.');
      let unitPrice = Number(item.unit_price || 0);
      let desc = item.description || 'Optical Item';
      let gstRate = Number(item.gst_rate ?? 12);

      if (item.product_id) {
        const prodRes = await client.query('SELECT * FROM products WHERE id = $1 AND store_id = $2', [
          item.product_id, req.currentUser.storeId,
        ]);
        if (!prodRes.rows.length) throw new Error(`Product ${item.product_id} not found.`);
        unitPrice = Number(prodRes.rows[0].selling_price);
        desc = prodRes.rows[0].name;

        const invRes = await client.query('SELECT * FROM inventory WHERE product_id = $1 FOR UPDATE', [item.product_id]);
        if (!invRes.rows.length || invRes.rows[0].quantity_on_hand < qty) {
          throw new Error(`Insufficient stock for ${desc}.`);
        }
        const prevQty = invRes.rows[0].quantity_on_hand;
        await client.query('UPDATE inventory SET quantity_on_hand = $1, updated_at = NOW() WHERE id = $2', [
          prevQty - qty, invRes.rows[0].id,
        ]);
      }

      const lineGross = Math.round(unitPrice * qty * 100) / 100;
      const lineTax = Math.round(lineGross * (gstRate / 100) * 100) / 100;
      subtotalTaxable += lineGross;
      totalTax += lineTax;
      computedItems.push({ ...item, desc, qty, unitPrice, gstRate, lineGross, lineTax, lineTotal: lineGross + lineTax });
    }

    const disc = Number(discount_total || 0);
    const grandTotal = Math.max(0, Math.round((subtotalTaxable + totalTax - disc) * 100) / 100);
    const paid = Math.min(grandTotal, Math.max(0, Number(amount_paid || 0)));
    const outstanding = Math.max(0, Math.round((grandTotal - paid) * 100) / 100);
    const payStatus = paid >= grandTotal ? 'PAID' : paid > 0 ? 'PARTIAL' : 'UNPAID';

    const invId = crypto.randomUUID();
    const invNum = `INV-${Date.now().toString().slice(-6)}`;
    const cgst = supply_type === 'INTRA_STATE' ? Math.round((totalTax / 2) * 100) / 100 : 0;
    const sgst = supply_type === 'INTRA_STATE' ? Math.round((totalTax - cgst) * 100) / 100 : 0;
    const igst = supply_type === 'INTER_STATE' ? totalTax : 0;

    const invRow = await client.query(
      `INSERT INTO invoices (
        id, store_id, invoice_number, invoice_date, customer_id, supply_type,
        subtotal_taxable, discount_total, additional_charges, cgst_total, sgst_total, igst_total,
        tax_total, grand_total, estimated_cost_total, amount_paid, outstanding_amount,
        payment_status, status, loyalty_points_redeemed, created_by, is_demo, created_at, updated_at
      ) VALUES ($1,$2,$3,NOW(),$4,$5,$6,$7,0,$8,$9,$10,$11,$12,0,$13,$14,$15,'ISSUED',0,$16,false,NOW(),NOW()) RETURNING *`,
      [
        invId, req.currentUser.storeId, invNum, customer_id, supply_type,
        subtotalTaxable, disc, cgst, sgst, igst, totalTax, grandTotal, paid, outstanding, payStatus, req.currentUser.user.id,
      ]
    );

    for (const ci of computedItems) {
      await client.query(
        `INSERT INTO invoice_items (
          id, invoice_id, product_id, description, quantity, unit_price, cost_price,
          discount_amount, taxable_value, gst_rate, cgst_amount, sgst_amount, igst_amount, line_total, created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,0,0,$7,$8,0,0,0,$9,NOW(),NOW())`,
        [crypto.randomUUID(), invId, ci.product_id || null, ci.desc, ci.qty, ci.unitPrice, ci.lineGross, ci.gstRate, ci.lineTotal]
      );
    }

    if (paid > 0) {
      await client.query(
        `INSERT INTO payments (
          id, store_id, receipt_number, customer_id, invoice_id, payment_method, payment_kind,
          amount, idempotency_key, paid_at, received_by, is_demo, created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,'ADVANCE',$7,$8,NOW(),$9,false,NOW(),NOW())`,
        [
          crypto.randomUUID(), req.currentUser.storeId, `RCPT-${Date.now().toString().slice(-6)}`,
          customer_id, invId, payment_method, paid, idempotency_key || null, req.currentUser.user.id,
        ]
      );
    }

    await client.query('COMMIT');
    return res.status(201).json(invRow.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    return res.status(400).json({ detail: err.message });
  } finally {
    client.release();
  }
});

export default router;

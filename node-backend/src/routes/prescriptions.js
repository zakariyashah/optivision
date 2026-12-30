import crypto from 'node:crypto';
import { Router } from 'express';
import { pool, query } from '../db.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

const router = Router();

function validateDiopter(val, label) {
  if (val === null || val === undefined || val === '') return;
  const num = Number(val);
  if (Number.isNaN(num) || Math.round(num * 100) % 25 !== 0) {
    throw new Error(`${label} must be in 0.25 diopter steps.`);
  }
}

router.get('/', requireAuth, requirePermission('prescriptions:view'), async (req, res) => {
  try {
    const result = await query(
      `SELECT p.*, c.full_name AS customer_name, pv.od_sph, pv.od_cyl, pv.od_axis, pv.od_add,
              pv.os_sph, pv.os_cyl, pv.os_axis, pv.os_add, pv.binocular_pd
       FROM prescriptions p
       JOIN customers c ON c.id = p.customer_id
       LEFT JOIN prescription_versions pv ON pv.id = p.latest_version_id
       WHERE p.store_id = $1 AND p.is_active = true
       ORDER BY p.prescription_date DESC LIMIT 200`,
      [req.currentUser.storeId]
    );
    return res.json({ items: result.rows, total: result.rows.length });
  } catch (err) {
    return res.status(500).json({ detail: err.message });
  }
});

router.post('/', requireAuth, requirePermission('prescriptions:manage'), async (req, res) => {
  const client = await pool.connect();
  try {
    const b = req.body || {};
    if (!b.customer_id || !b.prescribing_professional) {
      return res.status(400).json({ detail: 'customer_id and prescribing_professional are required.' });
    }
    validateDiopter(b.od_sph, 'OD SPH');
    validateDiopter(b.od_cyl, 'OD CYL');
    validateDiopter(b.os_sph, 'OS SPH');
    validateDiopter(b.os_cyl, 'OS CYL');
    if (b.od_cyl && Number(b.od_cyl) !== 0 && (b.od_axis === null || b.od_axis === undefined)) {
      return res.status(400).json({ detail: 'OD AXIS is required when OD CYL is non-zero.' });
    }
    if (b.os_cyl && Number(b.os_cyl) !== 0 && (b.os_axis === null || b.os_axis === undefined)) {
      return res.status(400).json({ detail: 'OS AXIS is required when OS CYL is non-zero.' });
    }

    await client.query('BEGIN');
    const rxId = crypto.randomUUID();
    const verId = crypto.randomUUID();
    const rxCode = `RX-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const today = new Date().toISOString().slice(0, 10);

    await client.query(
      `INSERT INTO prescriptions (
        id, store_id, customer_id, prescription_code, current_version, latest_version_id,
        prescribed_by_user_id, prescribing_professional, examination_date, prescription_date,
        is_active, is_demo, created_at, updated_at
      ) VALUES ($1,$2,$3,$4,1,$5,$6,$7,$8,$9,true,false,NOW(),NOW())`,
      [rxId, req.currentUser.storeId, b.customer_id, rxCode, verId, req.currentUser.user.id, b.prescribing_professional, b.examination_date || today, b.prescription_date || today]
    );

    const verRes = await client.query(
      `INSERT INTO prescription_versions (
        id, store_id, prescription_id, version_number, od_sph, od_cyl, od_axis, od_add,
        os_sph, os_cyl, os_axis, os_add, binocular_pd, examination_date, prescription_date,
        prescribing_professional, notes, entered_by_user_id, created_at, updated_at
      ) VALUES ($1,$2,$3,1,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,NOW(),NOW()) RETURNING *`,
      [
        verId, req.currentUser.storeId, rxId,
        b.od_sph ?? null, b.od_cyl ?? null, b.od_axis ?? null, b.od_add ?? null,
        b.os_sph ?? null, b.os_cyl ?? null, b.os_axis ?? null, b.os_add ?? null,
        b.binocular_pd ?? null, b.examination_date || today, b.prescription_date || today,
        b.prescribing_professional, b.notes || null, req.currentUser.user.id,
      ]
    );

    await client.query('COMMIT');
    return res.status(201).json({ id: rxId, prescription_code: rxCode, latest_version: verRes.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    return res.status(400).json({ detail: err.message });
  } finally {
    client.release();
  }
});

export default router;

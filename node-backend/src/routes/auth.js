import { Router } from 'express';
import { query } from '../db.js';
import { loadUserRolesAndPerms, requireAuth } from '../middleware/auth.js';
import { signToken, verifyPassword } from '../security.js';

const router = Router();

router.post('/login', async (req, res) => {
  try {
    const email = String(req.body?.email || '').toLowerCase().trim();
    const password = String(req.body?.password || '');
    if (!email || !password) {
      return res.status(400).json({ detail: 'Email and password are required.' });
    }

    const userRes = await query('SELECT * FROM users WHERE email = $1 LIMIT 1', [email]);
    const user = userRes.rows[0];
    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ detail: 'Invalid email or password.' });
    }
    if (!user.is_active) {
      return res.status(403).json({ detail: 'Your account has been deactivated.' });
    }

    const { roles, permissions } = await loadUserRolesAndPerms(user.id);
    await query('UPDATE users SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1', [user.id]);

    const access_token = signToken({
      sub: user.id,
      store_id: user.store_id,
      roles,
      permissions,
    });

    return res.json({
      access_token,
      token_type: 'bearer',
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
  } catch (err) {
    return res.status(500).json({ detail: err.message });
  }
});

router.post('/logout', requireAuth, (_req, res) => {
  return res.json({ message: 'Logged out successfully.' });
});

router.get('/me', requireAuth, (req, res) => {
  const { user, storeId, roles, permissions } = req.currentUser;
  return res.json({
    id: user.id,
    store_id: storeId,
    employee_code: user.employee_code,
    full_name: user.full_name,
    email: user.email,
    phone: user.phone,
    designation: user.designation,
    roles,
    permissions,
  });
});

export default router;

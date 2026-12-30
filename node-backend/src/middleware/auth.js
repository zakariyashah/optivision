import { query } from '../db.js';
import { verifyToken } from '../security.js';

export async function loadUserRolesAndPerms(userId) {
  const rolesRes = await query(
    `SELECT r.id, r.name FROM roles r
     JOIN user_roles ur ON ur.role_id = r.id
     WHERE ur.user_id = $1`,
    [userId]
  );
  const roles = rolesRes.rows.map((r) => r.name);
  const roleIds = rolesRes.rows.map((r) => r.id);
  if (!roleIds.length) return { roles, permissions: [] };

  const permRes = await query(
    `SELECT DISTINCT p.code FROM permissions p
     JOIN role_permissions rp ON rp.permission_id = p.id
     WHERE rp.role_id = ANY($1::varchar[])`,
    [roleIds]
  );
  return { roles, permissions: permRes.rows.map((p) => p.code) };
}

export async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : req.query.token;
    if (!token) return res.status(401).json({ detail: 'Authentication required.' });

    const payload = verifyToken(token);
    const userRes = await query('SELECT * FROM users WHERE id = $1 LIMIT 1', [payload.sub]);
    const user = userRes.rows[0];
    if (!user || !user.is_active) {
      return res.status(401).json({ detail: 'Account is inactive or missing.' });
    }

    const { roles, permissions } = await loadUserRolesAndPerms(user.id);
    req.currentUser = {
      user,
      storeId: req.headers['x-store-id'] || user.store_id,
      roles,
      permissions,
    };
    next();
  } catch {
    return res.status(401).json({ detail: 'Invalid or expired authentication credentials.' });
  }
}

export function requirePermission(code) {
  return (req, res, next) => {
    const cu = req.currentUser;
    if (!cu) return res.status(401).json({ detail: 'Authentication required.' });
    if (cu.roles.includes('OWNER') || cu.permissions.includes(code)) return next();
    return res.status(403).json({ detail: `Missing required permission: ${code}` });
  };
}

import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';

const ITERATIONS = 260000;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const dk = crypto.pbkdf2Sync(password, salt, ITERATIONS, 32, 'sha256').toString('hex');
  return `pbkdf2_sha256$${ITERATIONS}$${salt}$${dk}`;
}

export function verifyPassword(password, storedHash) {
  try {
    const [scheme, iterStr, salt, hexDigest] = String(storedHash).split('$');
    if (scheme !== 'pbkdf2_sha256') return false;
    const iters = Number.parseInt(iterStr, 10);
    const dk = crypto.pbkdf2Sync(password, salt, iters, 32, 'sha256').toString('hex');
    return crypto.timingSafeEqual(Buffer.from(dk, 'hex'), Buffer.from(hexDigest, 'hex'));
  } catch {
    return false;
  }
}

export function signToken(payload) {
  const secret = process.env.JWT_SECRET_KEY || 'dev-only-change-in-production-optivision-secret-key-32bytes';
  return jwt.sign(payload, secret, { algorithm: 'HS256', expiresIn: '8h' });
}

export function verifyToken(token) {
  const secret = process.env.JWT_SECRET_KEY || 'dev-only-change-in-production-optivision-secret-key-32bytes';
  return jwt.verify(token, secret, { algorithms: ['HS256'] });
}

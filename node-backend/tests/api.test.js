import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { hashPassword, verifyPassword } from '../src/security.js';

const app = createApp();

describe('OPTIVISION Node.js Backend', () => {
  it('verifies PBKDF2-SHA256 password hashing compatibility', () => {
    const h = hashPassword('ChangeMeNow!123');
    expect(h.startsWith('pbkdf2_sha256$260000$')).toBe(true);
    expect(verifyPassword('ChangeMeNow!123', h)).toBe(true);
    expect(verifyPassword('WrongPass', h)).toBe(false);
  });

  it('returns healthy status on /api/health', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('healthy');
    expect(res.body.service).toBe('optivision-node-api');
  });

  it('rejects unauthenticated requests on protected routes', async () => {
    for (const path of ['/api/customers', '/api/products', '/api/orders', '/api/settings']) {
      const res = await request(app).get(path);
      expect(res.status).toBe(401);
    }
  });

  it('authenticates owner against live Supabase Postgres and fetches live data', async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'owner@optivision.in', password: 'ChangeMeNow!123' });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.access_token).toBeTruthy();

    const token = loginRes.body.access_token;
    const dashRes = await request(app).get('/api/dashboard').set('Authorization', `Bearer ${token}`);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body).toHaveProperty('total_customers');

    const settingsRes = await request(app).get('/api/settings').set('Authorization', `Bearer ${token}`);
    expect(settingsRes.status).toBe(200);
    expect(settingsRes.body.store.name).toBe('Optivision Optical Studio');
  }, 15000);
});

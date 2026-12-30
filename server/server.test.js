import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp, normalizePhoneForWhatsApp } from './index.js';

async function withServer(app, fn) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    return await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('normalizePhoneForWhatsApp prefixes 10-digit Indian numbers with 91', () => {
  assert.equal(normalizePhoneForWhatsApp('98200 12345'), '919820012345');
  assert.equal(normalizePhoneForWhatsApp('+91-98200-12345'), '919820012345');
});

test('GET /api/health reports honest integration status', async () => {
  const app = createApp({ env: {} });
  await withServer(app, async (base) => {
    const res = await fetch(`${base}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.integrations.whatsappConfigured, false);
    assert.equal(body.integrations.emailConfigured, false);
    assert.equal(body.integrations.aiConfigured, false);
  });
});

test('POST /api/comms/whatsapp-push reports NOT_CONFIGURED honestly when credentials missing', async () => {
  const app = createApp({ env: {} });
  await withServer(app, async (base) => {
    const res = await fetch(`${base}/api/comms/whatsapp-push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        group: 'VIP',
        message: 'Hello {{customer_name}}, eye checkup offer!',
        recipients: [{ customer_id: 'c1', name: 'Aarav', phone: '9820011122' }],
      }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.configured, false);
    assert.equal(body.sent, 0);
    assert.equal(body.results[0].status, 'NOT_CONFIGURED');
  });
});

test('POST /api/comms/whatsapp-push dispatches via WhatsApp Cloud API when configured', async () => {
  const mockFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ messages: [{ id: 'wamid.test123' }] }),
  });
  const app = createApp({
    env: { WHATSAPP_ACCESS_TOKEN: 'tok', WHATSAPP_PHONE_NUMBER_ID: '12345' },
    fetchFn: mockFetch,
  });
  await withServer(app, async (base) => {
    const res = await fetch(`${base}/api/comms/whatsapp-push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        group: 'VIP',
        message: 'Hi {{customer_name}}, ready!',
        recipients: [{ customer_id: 'c1', name: 'Neha', phone: '9820011122' }],
      }),
    });
    const body = await res.json();
    assert.equal(body.configured, true);
    assert.equal(body.sent, 1);
    assert.equal(body.results[0].provider_message_id, 'wamid.test123');
  });
});

test('POST /api/comms/email-push dispatches batch emails via SMTP transport', async () => {
  const app = createApp({
    env: { SMTP_HOST: 'smtp.test', SMTP_USER: 'u', SMTP_PASS: 'p' },
    createTransport: () => ({
      sendMail: async (mail) => ({ messageId: `msg-${mail.to}` }),
    }),
  });
  await withServer(app, async (base) => {
    const res = await fetch(`${base}/api/comms/email-push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        group: 'Eye Checkup Due',
        subject: 'Annual Eye Checkup',
        message: 'Hello {{customer_name}}, time for a checkup.',
        recipients: [{ customer_id: 'c2', name: 'Riya', email: 'riya@example.com' }],
      }),
    });
    const body = await res.json();
    assert.equal(body.configured, true);
    assert.equal(body.sent, 1);
    assert.equal(body.results[0].status, 'SENT');
  });
});

test('POST /api/ai/draft returns template-ready response without AI key', async () => {
  const app = createApp({ env: {} });
  await withServer(app, async (base) => {
    const res = await fetch(`${base}/api/ai/draft`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Vikram',
        context: 'Progressive lens follow-up',
        prompt: 'Invite for adjustment check',
      }),
    });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.configured, false);
    assert.match(body.draft, /Vikram/);
  });
});

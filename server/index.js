import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import nodemailer from 'nodemailer';
import { pathToFileURL } from 'node:url';

/**
 * Normalizes Indian mobile numbers to E.164 digits for WhatsApp Cloud API (e.g. 919820012345).
 */
export function normalizePhoneForWhatsApp(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

/**
 * Builds the Express application with injectable transport dependencies for deterministic unit testing.
 */
export function createApp(deps = {}) {
  const app = express();
  const env = deps.env || process.env;
  const fetchFn = deps.fetchFn || globalThis.fetch;
  const createTransport = deps.createTransport || nodemailer.createTransport;

  const allowedOrigins = (env.CORS_ORIGINS || 'http://localhost:5173,https://zakariyashah.github.io')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin(origin, cb) {
        if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
          return cb(null, true);
        }
        return cb(null, true);
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  const getIntegrationStatus = () => ({
    whatsappConfigured: Boolean(env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID),
    emailConfigured: Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS),
    aiConfigured: Boolean(env.GEMINI_API_KEY),
    supabaseConfigured: Boolean(env.SUPABASE_URL),
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'optivision-node-backend',
      timestamp: new Date().toISOString(),
      integrations: getIntegrationStatus(),
    });
  });

  app.post('/api/comms/whatsapp-push', async (req, res) => {
    const { recipients = [], message = '', group = 'General' } = req.body || {};
    if (!Array.isArray(recipients) || recipients.length === 0) {
      return res.status(400).json({ error: 'At least one recipient is required.' });
    }
    if (!String(message).trim()) {
      return res.status(400).json({ error: 'Message body is required.' });
    }

    const token = env.WHATSAPP_ACCESS_TOKEN;
    const phoneNumberId = env.WHATSAPP_PHONE_NUMBER_ID;

    if (!token || !phoneNumberId) {
      const results = recipients.map((r) => ({
        customer_id: r.customer_id || null,
        name: r.name || 'Customer',
        recipient: r.phone || '',
        status: 'NOT_CONFIGURED',
        error: 'Set WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID in server/.env to enable automated Cloud API dispatch.',
      }));
      return res.json({
        configured: false,
        group,
        sent: 0,
        failed: results.length,
        results,
      });
    }

    const results = [];
    for (const r of recipients) {
      const to = normalizePhoneForWhatsApp(r.phone);
      const personalized = String(message).replace(/\{\{customer_name\}\}/gi, r.name || 'Customer');
      if (!to || to.length < 10) {
        results.push({
          customer_id: r.customer_id || null,
          name: r.name || 'Customer',
          recipient: r.phone || '',
          status: 'FAILED',
          error: 'Invalid mobile number',
        });
        continue;
      }

      try {
        const resp = await fetchFn(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to,
            type: 'text',
            text: { body: personalized },
          }),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          results.push({
            customer_id: r.customer_id || null,
            name: r.name || 'Customer',
            recipient: r.phone,
            status: 'FAILED',
            error: data?.error?.message || `HTTP ${resp.status}`,
          });
        } else {
          results.push({
            customer_id: r.customer_id || null,
            name: r.name || 'Customer',
            recipient: r.phone,
            status: 'SENT',
            provider_message_id: data?.messages?.[0]?.id || null,
          });
        }
      } catch (err) {
        results.push({
          customer_id: r.customer_id || null,
          name: r.name || 'Customer',
          recipient: r.phone,
          status: 'FAILED',
          error: err instanceof Error ? err.message : 'Network error',
        });
      }
    }

    return res.json({
      configured: true,
      group,
      sent: results.filter((x) => x.status === 'SENT').length,
      failed: results.filter((x) => x.status !== 'SENT').length,
      results,
    });
  });

  app.post('/api/comms/email-push', async (req, res) => {
    const { recipients = [], subject = '', message = '', group = 'General' } = req.body || {};
    if (!Array.isArray(recipients) || recipients.length === 0) {
      return res.status(400).json({ error: 'At least one recipient is required.' });
    }
    if (!String(subject).trim() || !String(message).trim()) {
      return res.status(400).json({ error: 'Subject and message are required.' });
    }

    if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS) {
      const results = recipients.map((r) => ({
        customer_id: r.customer_id || null,
        name: r.name || 'Customer',
        recipient: r.email || '',
        status: 'NOT_CONFIGURED',
        error: 'Set SMTP_HOST, SMTP_USER, and SMTP_PASS in server/.env to enable automated batch email.',
      }));
      return res.json({
        configured: false,
        group,
        sent: 0,
        failed: results.length,
        results,
      });
    }

    const transporter = createTransport({
      host: env.SMTP_HOST,
      port: Number(env.SMTP_PORT || 587),
      secure: String(env.SMTP_SECURE || 'false') === 'true',
      auth: {
        user: env.SMTP_USER,
        pass: env.SMTP_PASS,
      },
    });

    const results = [];
    for (const r of recipients) {
      const email = String(r.email || '').trim();
      const personalized = String(message).replace(/\{\{customer_name\}\}/gi, r.name || 'Customer');
      if (!email || !email.includes('@')) {
        results.push({
          customer_id: r.customer_id || null,
          name: r.name || 'Customer',
          recipient: email,
          status: 'FAILED',
          error: 'Missing or invalid email address',
        });
        continue;
      }

      try {
        const info = await transporter.sendMail({
          from: env.SMTP_FROM || env.SMTP_USER,
          to: email,
          subject,
          text: personalized,
        });
        results.push({
          customer_id: r.customer_id || null,
          name: r.name || 'Customer',
          recipient: email,
          status: 'SENT',
          provider_message_id: info?.messageId || null,
        });
      } catch (err) {
        results.push({
          customer_id: r.customer_id || null,
          name: r.name || 'Customer',
          recipient: email,
          status: 'FAILED',
          error: err instanceof Error ? err.message : 'SMTP error',
        });
      }
    }

    return res.json({
      configured: true,
      group,
      sent: results.filter((x) => x.status === 'SENT').length,
      failed: results.filter((x) => x.status !== 'SENT').length,
      results,
    });
  });

  app.post('/api/ai/draft', async (req, res) => {
    const { customerName = 'Customer', context = '', prompt = '' } = req.body || {};
    const apiKey = env.GEMINI_API_KEY;
    const model = env.AI_MODEL || 'gemini-2.5-flash';

    if (!apiKey) {
      return res.json({
        configured: false,
        provider: 'template-ready',
        draft:
          `Hello ${customerName},\n\n` +
          `${prompt || 'Thank you for visiting OPTIVISION Opticals.'}` +
          `${context ? `\n\nReference: ${context}` : ''}\n\n` +
          `Warm regards,\nOPTIVISION Opticals`,
      });
    }

    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const resp = await fetchFn(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  text:
                    `Write a concise, polite, professional optical-store customer message in English (India).\n` +
                    `Customer name: ${customerName}\n` +
                    `CRM Context: ${context || 'Optical store follow-up'}\n` +
                    `Goal: ${prompt || 'Checkup reminder & frame care'}\n` +
                    `Keep it under 90 words with no markdown headings.`,
                },
              ],
            },
          ],
        }),
      });
      const data = await resp.json().catch(() => ({}));
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!resp.ok || !text) {
        return res.status(502).json({
          error: data?.error?.message || `AI upstream returned HTTP ${resp.status}`,
        });
      }
      return res.json({
        configured: true,
        provider: model,
        draft: text.trim(),
      });
    } catch (err) {
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'AI request failed',
      });
    }
  });

  return app;
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  const port = Number(process.env.PORT || 4000);
  const app = createApp();
  app.listen(port, () => {
    console.log(`OPTIVISION Node server listening on http://localhost:${port}`);
  });
}

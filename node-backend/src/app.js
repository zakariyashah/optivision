import cors from 'cors';
import express from 'express';
import authRoutes from './routes/auth.js';
import customerRoutes from './routes/customers.js';
import dashboardRoutes from './routes/dashboard.js';
import orderRoutes from './routes/orders.js';
import prescriptionRoutes from './routes/prescriptions.js';
import productRoutes from './routes/products.js';

export function createApp() {
  const app = express();
  const corsRaw = process.env.BACKEND_CORS_ORIGINS || 'http://localhost:5173,http://localhost:3000,https://zakariyashah.github.io';
  const origins = corsRaw.split(',').map((s) => s.trim()).filter(Boolean);

  app.use((req, res, next) => {
    if (req.headers['access-control-request-private-network']) {
      res.setHeader('Access-Control-Allow-Private-Network', 'true');
    }
    next();
  });
  app.use(cors({ origin: origins, credentials: true }));
  app.use(express.json());

  const healthHandler = (_req, res) => {
    res.json({
      status: 'healthy',
      service: 'optivision-node-api',
      currency: process.env.DEFAULT_CURRENCY || 'INR',
      timezone: process.env.APP_TIMEZONE || 'Asia/Kolkata',
    });
  };

  app.get('/health', healthHandler);
  app.get('/api/health', healthHandler);

  app.use('/api/auth', authRoutes);
  app.use('/api/customers', customerRoutes);
  app.use('/api/prescriptions', prescriptionRoutes);
  app.use('/api', productRoutes);
  app.use('/api', orderRoutes);
  app.use('/api', dashboardRoutes);

  return app;
}

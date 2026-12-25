import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { config } from './config.js';
import { authenticate, requirePasswordChanged, requireCsrfHeader } from './middleware/auth.js';
import { errorHandler, notFound } from './lib/errors.js';
import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import roomRoutes from './routes/rooms.js';
import reservationRoutes from './routes/reservations.js';
import availabilityRoutes from './routes/availability.js';
import dashboardRoutes from './routes/dashboard.js';
import guestRoutes from './routes/guests.js';
import auditRoutes from './routes/audit.js';
import reportRoutes from './routes/reports.js';
import settingsRoutes from './routes/settings.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);

  app.use(helmet());
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || config.corsOrigins.includes(origin)),
      credentials: true,
      allowedHeaders: ['Content-Type', 'X-Requested-With'],
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use('/api', rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: 'draft-7', legacyHeaders: false }));
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api', requireCsrfHeader);
  app.use('/api/auth', authRoutes);

  // Everything below requires a signed-in user who has replaced any temporary password.
  const secured = express.Router();
  secured.use(authenticate, requirePasswordChanged);
  secured.use('/users', userRoutes);
  secured.use('/rooms', roomRoutes);
  secured.use('/reservations', reservationRoutes);
  secured.use('/availability', availabilityRoutes);
  secured.use('/dashboard', dashboardRoutes);
  secured.use('/guests', guestRoutes);
  secured.use('/audit-logs', auditRoutes);
  secured.use('/reports', reportRoutes);
  secured.use('/settings', settingsRoutes);
  app.use('/api', secured);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import authRoutes from './routes/auth';
import portfolioRoutes from './routes/portfolio';
import marketRoutes from './routes/market';
import adviceRoutes from './routes/advice';
import aiRoutes from './routes/ai';
import notificationsRoutes from './routes/notifications';
import settingsRoutes from './routes/settings';
import { requestLogger } from './middleware/requestLogger';
import { isNepseMarketHours } from './services/nepseDataService';
import { createLogger } from './utils/logger';

const log = createLogger('app');

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));
  app.use(requestLogger);

  app.get('/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'nepseai-server',
      nepseMarketHours: isNepseMarketHours(),
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/portfolio', portfolioRoutes);
  app.use('/api/market', marketRoutes);
  app.use('/api/advice', adviceRoutes);
  app.use('/api/ai', aiRoutes);
  app.use('/api/notifications', notificationsRoutes);
  app.use('/api/settings', settingsRoutes);

  app.use(
    (
      err: Error,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      log.error('Unhandled express error', {
        path: _req.originalUrl,
        method: _req.method,
        error: err,
      });
      res.status(500).json({ error: err.message || 'Internal server error' });
    },
  );

  return app;
}

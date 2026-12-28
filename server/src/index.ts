import { env } from './config/env';
import { createApp } from './app';
import { startAlertScheduler } from './services/alertWorker';
import { startPriceHistoryScheduler } from './services/priceHistoryService';
import { prisma } from './db/prisma';
import { createLogger } from './utils/logger';

const log = createLogger('server');

async function bootstrap() {
  const app = createApp();

  try {
    await prisma.$connect();
    log.info('Connected to PostgreSQL via Prisma');
  } catch (err) {
    log.warn('PostgreSQL connection failed on startup; check DATABASE_URL', {
      error: err as Error,
    });
  }

  startAlertScheduler();
  startPriceHistoryScheduler();

  app.listen(env.port, '0.0.0.0', () => {
    log.info(`NepseAI backend listening on http://0.0.0.0:${env.port}`, {
      nodeEnv: env.nodeEnv,
      enforceMarketHours: env.enforceMarketHours,
      alertPollIntervalMs: env.alertPollIntervalMs,
    });
  });
}

bootstrap();

import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth';
import { runPriceAlertCheck, sendExpoPushMessages } from '../services/alertWorker';
import { createLogger } from '../utils/logger';

const router = Router();
const log = createLogger('notifications-route');
router.use(requireAuth);

const registerDeviceSchema = z.object({
  expoPushToken: z.string().min(10),
  platform: z.string().max(30).optional(),
  deviceName: z.string().max(100).optional(),
});

router.post('/register-device', async (req: AuthenticatedRequest, res) => {
  const parsed = registerDeviceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const device = await prisma.pushDevice.upsert({
    where: {
      userId_expoPushToken: {
        userId: req.user!.userId,
        expoPushToken: parsed.data.expoPushToken,
      },
    },
    create: {
      userId: req.user!.userId,
      expoPushToken: parsed.data.expoPushToken,
      platform: parsed.data.platform || 'android',
      deviceName: parsed.data.deviceName || null,
      active: true,
    },
    update: {
      platform: parsed.data.platform || 'android',
      deviceName: parsed.data.deviceName || undefined,
      active: true,
    },
  });

  log.info('Registered Expo push device', {
    userId: req.user!.userId,
    platform: device.platform,
    deviceName: device.deviceName,
  });
  res.json({ device });
});

router.get('/alerts', async (req: AuthenticatedRequest, res) => {
  const alerts = await prisma.priceAlertLog.findMany({
    where: { userId: req.user!.userId },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  res.json({ alerts });
});

router.post('/alerts/mark-read', async (req: AuthenticatedRequest, res) => {
  await prisma.priceAlertLog.updateMany({
    where: { userId: req.user!.userId, read: false },
    data: { read: true },
  });
  res.json({ ok: true });
});

router.post('/check-now', async (req: AuthenticatedRequest, res) => {
  const result = await runPriceAlertCheck({
    ignoreMarketHours: true,
    userId: req.user!.userId,
  });
  log.info('Manual price alert check executed', { userId: req.user!.userId, ...result });
  res.json(result);
});

router.post('/test-push', async (req: AuthenticatedRequest, res) => {
  const devices = await prisma.pushDevice.findMany({
    where: { userId: req.user!.userId, active: true },
  });

  if (!devices.length) {
    res.status(400).json({ error: 'No active Expo push token registered for this account' });
    return;
  }

  const sent = await sendExpoPushMessages(
    devices.map((d) => ({
      to: d.expoPushToken,
      sound: 'default',
      channelId: 'price-alerts',
      priority: 'high',
      title: 'NepseAI Test Alert',
      body: 'Price target alerts are active for your NEPSE portfolio!',
      data: { test: true },
    })),
  );

  res.json({ devicesCount: devices.length, sent });
});

export default router;

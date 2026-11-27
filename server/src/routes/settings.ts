import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth';
import { env } from '../config/env';
import { createLogger } from '../utils/logger';

const router = Router();
const log = createLogger('settings-route');
router.use(requireAuth);

const updateSettingsSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  geminiApiKey: z.string().max(300).nullable().optional(),
  geminiModel: z.string().min(3).max(80).optional(),
  shortTermCgtRate: z.number().min(0).max(0.5).optional(),
  longTermCgtRate: z.number().min(0).max(0.5).optional(),
  isInstitutional: z.boolean().optional(),
  dpCharge: z.number().min(0).max(500).optional(),
  pin: z.string().min(4).max(12).nullable().optional(),
});

router.get('/', async (req: AuthenticatedRequest, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user!.userId } });
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  res.json({
    name: user.name,
    email: user.email,
    hasCustomGeminiKey: Boolean(user.geminiApiKey),
    hasServerFallbackGeminiKey: Boolean(env.defaultGeminiApiKey),
    maskedGeminiKey: user.geminiApiKey
      ? `${user.geminiApiKey.slice(0, 6)}...${user.geminiApiKey.slice(-4)}`
      : null,
    geminiModel: user.geminiModel,
    shortTermCgtRate: user.shortTermCgtRate,
    longTermCgtRate: user.longTermCgtRate,
    isInstitutional: user.isInstitutional,
    dpCharge: user.dpCharge,
    hasPin: Boolean(user.pinHash),
  });
});

router.put('/', async (req: AuthenticatedRequest, res) => {
  const parsed = updateSettingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const data: Record<string, unknown> = {};
  if (parsed.data.name !== undefined) data.name = parsed.data.name.trim();
  if (parsed.data.geminiApiKey !== undefined) {
    data.geminiApiKey =
      parsed.data.geminiApiKey && parsed.data.geminiApiKey.trim().length > 0
        ? parsed.data.geminiApiKey.trim()
        : null;
  }
  if (parsed.data.geminiModel !== undefined) data.geminiModel = parsed.data.geminiModel.trim();
  if (parsed.data.shortTermCgtRate !== undefined) {
    data.shortTermCgtRate = parsed.data.shortTermCgtRate;
  }
  if (parsed.data.longTermCgtRate !== undefined) {
    data.longTermCgtRate = parsed.data.longTermCgtRate;
  }
  if (parsed.data.isInstitutional !== undefined) {
    data.isInstitutional = parsed.data.isInstitutional;
  }
  if (parsed.data.dpCharge !== undefined) data.dpCharge = parsed.data.dpCharge;
  if (parsed.data.pin !== undefined) {
    data.pinHash = parsed.data.pin ? await bcrypt.hash(parsed.data.pin, 10) : null;
  }

  const updated = await prisma.user.update({
    where: { id: req.user!.userId },
    data,
  });

  log.info('User settings updated', {
    userId: updated.id,
    updatedFields: Object.keys(data),
    geminiModel: updated.geminiModel,
  });

  res.json({
    name: updated.name,
    email: updated.email,
    hasCustomGeminiKey: Boolean(updated.geminiApiKey),
    hasServerFallbackGeminiKey: Boolean(env.defaultGeminiApiKey),
    maskedGeminiKey: updated.geminiApiKey
      ? `${updated.geminiApiKey.slice(0, 6)}...${updated.geminiApiKey.slice(-4)}`
      : null,
    geminiModel: updated.geminiModel,
    shortTermCgtRate: updated.shortTermCgtRate,
    longTermCgtRate: updated.longTermCgtRate,
    isInstitutional: updated.isInstitutional,
    dpCharge: updated.dpCharge,
    hasPin: Boolean(updated.pinHash),
  });
});

export default router;

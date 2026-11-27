import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import { requireAuth, signAuthToken, type AuthenticatedRequest } from '../middleware/auth';
import { env } from '../config/env';
import { createLogger } from '../utils/logger';

const router = Router();
const log = createLogger('auth');

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(1).max(80),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const pinLoginSchema = z.object({
  email: z.string().email().optional(),
  pin: z.string().min(4).max(12),
});

function sanitizeUser(user: {
  id: string;
  email: string;
  name: string;
  geminiApiKey: string | null;
  geminiModel: string;
  shortTermCgtRate: number;
  longTermCgtRate: number;
  isInstitutional: boolean;
  dpCharge: number;
  pinHash: string | null;
}) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    hasGeminiApiKey: Boolean(user.geminiApiKey || env.defaultGeminiApiKey),
    hasCustomGeminiKey: Boolean(user.geminiApiKey),
    geminiModel: user.geminiModel,
    shortTermCgtRate: user.shortTermCgtRate,
    longTermCgtRate: user.longTermCgtRate,
    isInstitutional: user.isInstitutional,
    dpCharge: user.dpCharge,
    hasPin: Boolean(user.pinHash),
  };
}

router.post('/register', async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const email = parsed.data.email.toLowerCase().trim();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists' });
    return;
  }

  const passwordHash = await bcrypt.hash(parsed.data.password, 10);
  const user = await prisma.user.create({
    data: {
      email,
      name: parsed.data.name.trim(),
      passwordHash,
      geminiModel: env.defaultGeminiModel,
    },
  });

  const token = signAuthToken({ userId: user.id, email: user.email });
  log.info('User registered', { userId: user.id, email: user.email });
  res.status(201).json({ token, user: sanitizeUser(user) });
});

router.post('/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const email = parsed.data.email.toLowerCase().trim();
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    log.warn('Login failed: user not found', { email });
    res.status(401).json({ error: 'Invalid email or password' });
    return;
  }

  const valid = await bcrypt.compare(parsed.data.password, user.passwordHash);
  if (!valid) {
    log.warn('Login failed: invalid password', { userId: user.id, email });
    res.status(401).json({ error: 'Invalid email or password' });
    return;
  }

  const token = signAuthToken({ userId: user.id, email: user.email });
  log.info('User logged in', { userId: user.id, email });
  res.json({ token, user: sanitizeUser(user) });
});

router.post('/pin-login', async (req, res) => {
  const parsed = pinLoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const { email, pin } = parsed.data;
  if (email) {
    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase().trim() },
    });
    if (!user || !user.pinHash) {
      res.status(401).json({ error: 'PIN login not configured for this account' });
      return;
    }
    const ok = await bcrypt.compare(pin, user.pinHash);
    if (!ok) {
      res.status(401).json({ error: 'Invalid PIN' });
      return;
    }
    const token = signAuthToken({ userId: user.id, email: user.email });
    res.json({ token, user: sanitizeUser(user) });
    return;
  }

  // Personal single-owner server mode via PERSONAL_API_PIN in .env
  if (!env.personalApiPin || pin !== env.personalApiPin) {
    res.status(401).json({ error: 'Invalid personal PIN' });
    return;
  }

  const personalEmail = 'owner@nepseai.local';
  let owner = await prisma.user.findUnique({ where: { email: personalEmail } });
  if (!owner) {
    owner = await prisma.user.create({
      data: {
        email: personalEmail,
        name: 'Personal Portfolio',
        passwordHash: await bcrypt.hash(env.personalApiPin + env.jwtSecret, 10),
        geminiModel: env.defaultGeminiModel,
      },
    });
  }

  const token = signAuthToken({ userId: owner.id, email: owner.email });
  res.json({ token, user: sanitizeUser(owner) });
});

router.get('/me', requireAuth, async (req: AuthenticatedRequest, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.userId },
  });
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  res.json({ user: sanitizeUser(user) });
});

export default router;

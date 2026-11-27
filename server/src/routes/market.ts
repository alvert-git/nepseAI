import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import {
  getMarketOverview,
  getQuoteForSymbol,
  searchSecurities,
} from '../services/nepseDataService';
import { getCompanyIntel } from '../services/nepseNewsService';

const router = Router();
router.use(requireAuth);

router.get('/overview', async (req, res) => {
  const force = req.query.refresh === 'true';
  const overview = await getMarketOverview(force);
  res.json(overview);
});

router.get('/search', async (req, res) => {
  const q = String(req.query.q || '');
  const limit = Math.min(50, Math.max(1, Number(req.query.limit || 25)));
  const items = await searchSecurities(q, limit);
  res.json({ items });
});

router.get('/quote/:symbol', async (req, res) => {
  const symbol = String(req.params.symbol).toUpperCase();
  const force = req.query.refresh === 'true';
  const quote = await getQuoteForSymbol(symbol, force);
  if (!quote) {
    res.status(404).json({ error: `No NEPSE market quote found for ${symbol}` });
    return;
  }
  res.json({ quote });
});

router.get('/intel/:symbol', async (req, res) => {
  const symbol = String(req.params.symbol).toUpperCase();
  const force = req.query.refresh === 'true';
  const intel = await getCompanyIntel(symbol, force);
  res.json(intel);
});

export default router;

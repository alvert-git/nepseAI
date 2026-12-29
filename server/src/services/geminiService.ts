import { GoogleGenAI } from '@google/genai';
import { env } from '../config/env';
import type { MarketOverview, NepseQuote } from './nepseDataService';
import type { CompanyIntel } from './nepseNewsService';
import { createLogger } from '../utils/logger';

const log = createLogger('gemini');

export interface ShareAiRecommendation {
  action: 'SELL' | 'HOLD' | 'PARTIAL_SELL' | 'ACCUMULATE';
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  suggestedSellPriceMin: number | null;
  suggestedSellPriceMax: number | null;
  headline: string;
  reasoning: string[];
  taxOptimizationTip: string | null;
  risks: string[];
  newsImpactSummary: string;
  modelUsed: string;
  disclaimer: string;
}

export interface PortfolioAiStrategy {
  marketMood: string;
  summary: string;
  sellCandidates: Array<{
    symbol: string;
    action: string;
    suggestedPrice: string;
    reason: string;
  }>;
  buyIdeas: Array<{
    symbolOrSector: string;
    thesis: string;
    entryApproach: string;
  }>;
  taxAndRiskTips: string[];
  modelUsed: string;
  disclaimer: string;
}

const DISCLAIMER =
  'Educational AI insight based on your portfolio, NEPSE market snapshot, and public news—not SEBI/SEBON-registered financial advice.';

const FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.6-flash'];

/** Models Google has retired; saved user settings may still name them. */
const RETIRED_MODELS = /^gemini-(1|2)\./;
const RETRY_DELAYS_MS = [1500, 4000];

function errorStatus(err: unknown): number | null {
  if (/aborted|timed? ?out/i.test((err as Error)?.message || '')) return 504;
  const status = Number((err as { status?: unknown })?.status);
  if (status) return status;
  const match = /"code":\s*(\d{3})/.exec((err as Error)?.message || '');
  return match ? Number(match[1]) : null;
}

const isBusy = (status: number | null) => status === 500 || status === 503;
const isTemporary = (status: number | null) => isBusy(status) || status === 504;

/** Tries each model in turn; when a model is only busy, the whole list is retried after a pause. */
export async function runWithModelFallback<T>(
  preferredModel: string,
  call: (model: string) => Promise<T>,
  delaysMs: number[] = RETRY_DELAYS_MS,
  fallbackModels: string[] = FALLBACK_MODELS,
): Promise<{ data: T; modelUsed: string }> {
  let candidates = Array.from(new Set([preferredModel, ...fallbackModels])).filter(
    (model) => !RETIRED_MODELS.test(model),
  );
  const statuses: Array<number | null> = [];
  for (let round = 0; candidates.length > 0; round += 1) {
    const busy: string[] = [];
    for (const model of candidates) {
      try {
        const data = await call(model);
        log.info('Gemini response parsed successfully', { model });
        return { data, modelUsed: model };
      } catch (err) {
        const status = errorStatus(err);
        statuses.push(status);
        log.warn(`Gemini model ${model} failed`, { model, status, round, error: err as Error });
        // A model that timed out is not tried again, so the user is not kept waiting.
        if (isBusy(status)) busy.push(model);
      }
    }
    if (round >= delaysMs.length) break;
    candidates = busy;
    if (busy.length) await new Promise((resolve) => setTimeout(resolve, delaysMs[round]));
  }

  if (statuses.some(isTemporary)) {
    throw new Error('Gemini is very busy right now. Please try again in a few minutes.');
  }
  if (statuses.includes(429)) {
    throw new Error('Your Gemini usage limit has been reached. Please try again later.');
  }
  if (statuses.some((s) => s === 400 || s === 401 || s === 403)) {
    throw new Error('Gemini rejected the request. Check your Gemini API key in Settings.');
  }
  throw new Error('Gemini could not complete the analysis. Please try again.');
}

export async function generateJsonWithGemini<T>(params: {
  apiKey: string;
  preferredModel?: string;
  prompt: string;
  /** Throws when the answer has the wrong shape, so the next model is tried. */
  validate?: (value: unknown) => T;
  /** JSON Schema the answer must follow. */
  schema?: object;
  /** Longest wait for one model before the next is tried. */
  timeoutMs?: number;
  /** Try the preferred model once and nothing else. */
  singleTry?: boolean;
}): Promise<{ data: T; modelUsed: string }> {
  const ai = new GoogleGenAI({ apiKey: params.apiKey });
  return runWithModelFallback(params.preferredModel || env.defaultGeminiModel, async (model) => {
    const response = await ai.models.generateContent({
      model,
      contents: params.prompt,
      config: {
        responseMimeType: 'application/json',
        ...(params.schema ? { responseJsonSchema: params.schema } : {}),
        httpOptions: { timeout: params.timeoutMs ?? 25_000 },
      },
    });
    const cleaned = (response.text || '')
      .trim()
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    const parsed: unknown = JSON.parse(cleaned);
    return params.validate ? params.validate(parsed) : (parsed as T);
  }, params.singleTry ? [] : undefined, params.singleTry ? [] : undefined);
}

export async function analyzeShareWithGemini(params: {
  apiKey: string;
  preferredModel?: string;
  symbol: string;
  shareSnapshot: {
    companyName: string;
    sector: string | null;
    totalUnits: number;
    weightedAvgBuy: number;
    ltp: number;
    previousClose: number;
    dayChangePct: number;
    nearestTargetPrice: number;
    netProfitLoss: number;
    netProfitLossPct: number;
    todaysProfitLoss: number;
    lots: Array<{
      units: number;
      buyPrice: number;
      purchaseDate: string;
      targetSellPrice: number;
      valuation: {
        holdingDays: number;
        isLongTerm: boolean;
        cgtRate: number;
        breakEvenSellPrice: number;
        netProfitLoss: number;
      };
    }>;
  };
  quote: NepseQuote | null;
  intel: CompanyIntel;
}): Promise<ShareAiRecommendation> {
  const prompt = `You are a sharp Nepal Stock Exchange (NEPSE) equity portfolio assistant.
Analyze whether the investor should SELL, PARTIAL_SELL, HOLD, or ACCUMULATE their holding in ${params.symbol}, and suggest an optimal price range in NPR (Rs.).

Investor Position:
${JSON.stringify(params.shareSnapshot, null, 2)}

Live Quote:
${JSON.stringify(params.quote, null, 2)}

Recent News, Corporate Events (AGM/Dividends/Book Close) & Announcements:
${JSON.stringify(
  {
    news: params.intel.news.slice(0, 6),
    events: params.intel.events.slice(0, 6),
    announcements: params.intel.announcements.slice(0, 6),
    dividends: params.intel.dividends.slice(0, 5),
  },
  null,
  2,
)}

Important NEPSE rules to factor in:
- Broker commission (~0.24%-0.36%), SEBON 0.015%, DP Rs. 25, and CGT (long-term >365 days vs short-term <=365 days). If any lot is close to 365 days, mention how waiting reduces CGT!
- Consider whether LTP has already met/exceeded their targetSellPrice (${params.shareSnapshot.nearestTargetPrice}).
- Be concrete and honest if news/events are sparse.

Return STRICT JSON matching this exact schema:
{
  "action": "SELL" | "HOLD" | "PARTIAL_SELL" | "ACCUMULATE",
  "confidence": "HIGH" | "MEDIUM" | "LOW",
  "suggestedSellPriceMin": number,
  "suggestedSellPriceMax": number,
  "headline": "concise 1-sentence recommendation",
  "reasoning": ["bullet 1", "bullet 2", "bullet 3"],
  "taxOptimizationTip": "string or null",
  "risks": ["risk 1", "risk 2"],
  "newsImpactSummary": "1-2 sentences summarizing latest news/events/dividends impact"
}`;

  const { data, modelUsed } = await generateJsonWithGemini<
    Omit<ShareAiRecommendation, 'modelUsed' | 'disclaimer'>
  >({
    apiKey: params.apiKey,
    preferredModel: params.preferredModel,
    prompt,
  });

  return {
    ...data,
    modelUsed,
    disclaimer: DISCLAIMER,
  };
}

export async function analyzePortfolioWithGemini(params: {
  apiKey: string;
  preferredModel?: string;
  portfolioSummary: unknown;
  shares: unknown[];
  marketOverview: MarketOverview;
}): Promise<PortfolioAiStrategy> {
  const prompt = `You are a Nepal Stock Exchange (NEPSE) portfolio strategist helping an investor maximize net profit after NEPSE broker/SEBON/DP/CGT fees.

Portfolio Summary:
${JSON.stringify(params.portfolioSummary, null, 2)}

Current Holdings (summarized):
${JSON.stringify(params.shares, null, 2)}

Live NEPSE Market Overview & Top Movers:
${JSON.stringify(
  {
    isOpen: params.marketOverview.isOpen,
    nepseIndex: params.marketOverview.nepseIndex,
    indexChangePct: params.marketOverview.indexChangePct,
    advancers: params.marketOverview.advancers,
    decliners: params.marketOverview.decliners,
    topGainers: params.marketOverview.topGainers.slice(0, 6),
    topLosers: params.marketOverview.topLosers.slice(0, 6),
  },
  null,
  2,
)}

Provide actionable guidance on:
1) What to SELL or trim from current holdings (and at what target prices)
2) What to BUY / watch on NEPSE (specific symbols from today's market data or defensive/value sectors, explaining entry strategy like staggered buying)
3) Tax & risk tips (e.g. >365 day CGT reduction, diversification, profit protection).

Return STRICT JSON matching this exact schema:
{
  "marketMood": "Bullish | Cautiously Bullish | Neutral | Bearish | Volatile",
  "summary": "2-3 sentence executive summary of portfolio health and profit-maximization plan",
  "sellCandidates": [
    { "symbol": "SYMBOL", "action": "SELL / PARTIAL SELL / HOLD NEAR TARGET", "suggestedPrice": "Rs. X - Y", "reason": "short reason" }
  ],
  "buyIdeas": [
    { "symbolOrSector": "SYMBOL or Sector", "thesis": "why attractive now", "entryApproach": "how/when to accumulate" }
  ],
  "taxAndRiskTips": ["tip 1", "tip 2", "tip 3"]
}`;

  const { data, modelUsed } = await generateJsonWithGemini<
    Omit<PortfolioAiStrategy, 'modelUsed' | 'disclaimer'>
  >({
    apiKey: params.apiKey,
    preferredModel: params.preferredModel,
    prompt,
  });

  return {
    ...data,
    modelUsed,
    disclaimer: DISCLAIMER,
  };
}

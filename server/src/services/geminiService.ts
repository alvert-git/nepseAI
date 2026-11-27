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

const FALLBACK_MODELS = ['gemini-3.8-flash', 'gemini-2.5-flash', 'gemini-3.5-flash-lite'];

async function generateJsonWithGemini<T>(params: {
  apiKey: string;
  preferredModel?: string;
  prompt: string;
}): Promise<{ data: T; modelUsed: string }> {
  const ai = new GoogleGenAI({ apiKey: params.apiKey });
  const candidates = Array.from(
    new Set([params.preferredModel || env.defaultGeminiModel, ...FALLBACK_MODELS]),
  );

  let lastError: Error | null = null;
  for (const model of candidates) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: params.prompt,
        config: {
          responseMimeType: 'application/json',
          temperature: 0.3,
        },
      });
      const rawText = (response.text || '').trim();
      const cleaned = rawText
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/```$/i, '')
        .trim();
      const parsed = JSON.parse(cleaned) as T;
      log.info('Gemini response parsed successfully', { model });
      return { data: parsed, modelUsed: model };
    } catch (err) {
      lastError = err as Error;
      log.warn(`Gemini model ${model} failed`, { model, error: lastError });
    }
  }

  throw new Error(
    `Gemini AI request failed across models (${candidates.join(', ')}): ${lastError?.message || 'Unknown error'}`,
  );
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

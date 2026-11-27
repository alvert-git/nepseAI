import * as cheerio from 'cheerio';
import { prisma } from '../db/prisma';
import { env } from '../config/env';
import { createLogger } from '../utils/logger';

const log = createLogger('nepse-data');

export interface NepseQuote {
  symbol: string;
  companyName: string;
  sector: string | null;
  ltp: number;
  previousClose: number;
  openPrice: number | null;
  highPrice: number | null;
  lowPrice: number | null;
  volume: number | null;
  turnover: number | null;
  percentChange: number;
  week52High: number | null;
  week52Low: number | null;
  source: string;
  updatedAt: string;
}

export interface MarketOverview {
  isOpen: boolean;
  statusLabel: string;
  nepseIndex: number | null;
  indexChange: number | null;
  indexChangePct: number | null;
  totalTurnover: number | null;
  totalTradedShares: number | null;
  advancers: number;
  decliners: number;
  unchanged: number;
  topGainers: NepseQuote[];
  topLosers: NepseQuote[];
  source: string;
  fetchedAt: string;
  stale: boolean;
}

interface MemoryCacheEntry<T> {
  data: T;
  expiresAt: number;
}

const quoteMapCache: { data: Map<string, NepseQuote>; expiresAt: number } = {
  data: new Map(),
  expiresAt: 0,
};

let overviewCache: MemoryCacheEntry<MarketOverview> | null = null;

/**
 * Checks whether NEPSE is currently within regular trading hours:
 * Sunday (0) through Thursday (4), 11:00 to 15:00 Asia/Kathmandu (UTC+05:45).
 */
export function isNepseMarketHours(now: Date = new Date()): boolean {
  const nstOffsetMinutes = 5 * 60 + 45;
  const utcMinutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  const nstTotalMinutes = utcMinutes + nstOffsetMinutes;
  const dayShift = nstTotalMinutes >= 1440 ? 1 : 0;
  const nstDay = (now.getUTCDay() + dayShift) % 7; // 0=Sun ... 4=Thu, 5=Fri, 6=Sat
  const minuteOfDay = ((nstTotalMinutes % 1440) + 1440) % 1440;

  if (nstDay < 0 || nstDay > 4) return false;
  return minuteOfDay >= 11 * 60 && minuteOfDay <= 15 * 60;
}

function toNum(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const cleaned = String(val).replace(/,/g, '').replace(/%/g, '').trim();
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

async function fetchFromRumessNepse(): Promise<{
  quotes: NepseQuote[];
  isOpen?: boolean;
  indexValue?: number | null;
  indexChange?: number | null;
  indexChangePct?: number | null;
} | null> {
  try {
    // Dynamic import handles CJS/ESM interop cleanly
    const mod = (await import('@rumess/nepse-api')) as Record<string, any>;
    const NepseClass = mod.Nepse || mod.default?.Nepse || mod.default;
    if (!NepseClass) return null;

    const nepse = new NepseClass();
    if (typeof nepse.setTLSVerification === 'function') {
      nepse.setTLSVerification(env.nepseTlsVerify);
    }

    const [liveRaw, statusRaw, indexRaw] = await Promise.allSettled([
      typeof nepse.getLiveMarket === 'function'
        ? nepse.getLiveMarket()
        : typeof nepse.getTodayPrice === 'function'
          ? nepse.getTodayPrice()
          : Promise.resolve([]),
      typeof nepse.getMarketStatus === 'function' ? nepse.getMarketStatus() : Promise.resolve(null),
      typeof nepse.getNepseIndex === 'function' ? nepse.getNepseIndex() : Promise.resolve(null),
    ]);

    const rows =
      liveRaw.status === 'fulfilled' && Array.isArray(liveRaw.value)
        ? liveRaw.value
        : liveRaw.status === 'fulfilled' && Array.isArray(liveRaw.value?.content)
          ? liveRaw.value.content
          : [];

    if (!rows.length) return null;

    const nowIso = new Date().toISOString();
    const quotes: NepseQuote[] = [];
    for (const r of rows) {
      const symbol = String(r.symbol || r.securitySymbol || '').trim().toUpperCase();
      if (!symbol) continue;
      const ltp = toNum(r.lastTradedPrice ?? r.closePrice ?? r.ltp) ?? 0;
      const prevClose = toNum(r.previousClose ?? r.prevClose) ?? ltp;
      const pct =
        toNum(r.percentageChange ?? r.percentChange) ??
        (prevClose > 0 ? Number((((ltp - prevClose) / prevClose) * 100).toFixed(2)) : 0);

      quotes.push({
        symbol,
        companyName: String(r.securityName || r.companyName || symbol).trim(),
        sector: r.sectorName ? String(r.sectorName).trim() : null,
        ltp,
        previousClose: prevClose,
        openPrice: toNum(r.openPrice),
        highPrice: toNum(r.highPrice),
        lowPrice: toNum(r.lowPrice),
        volume: toNum(r.totalTradeQuantity ?? r.volume),
        turnover: toNum(r.totalTradeValue ?? r.turnover),
        percentChange: pct,
        week52High: toNum(r.fiftyTwoWeekHigh ?? r.high52Week),
        week52Low: toNum(r.fiftyTwoWeekLow ?? r.low52Week),
        source: 'nepse-official',
        updatedAt: nowIso,
      });
    }

    let isOpen: boolean | undefined;
    if (statusRaw.status === 'fulfilled' && statusRaw.value) {
      const s = statusRaw.value;
      if (typeof s.isOpen === 'string') isOpen = s.isOpen.toUpperCase() === 'OPEN';
      else if (typeof s.isOpen === 'boolean') isOpen = s.isOpen;
    }

    let indexValue: number | null = null;
    let indexChange: number | null = null;
    let indexChangePct: number | null = null;
    if (indexRaw.status === 'fulfilled' && indexRaw.value) {
      const idxList = Array.isArray(indexRaw.value) ? indexRaw.value : [indexRaw.value];
      const main =
        idxList.find((i: any) => String(i.index || i.name || '').toUpperCase().includes('NEPSE')) ||
        idxList[0];
      if (main) {
        indexValue = toNum(main.currentValue ?? main.close ?? main.indexValue);
        indexChange = toNum(main.change);
        indexChangePct = toNum(main.perChange ?? main.percentChange);
      }
    }

    return { quotes, isOpen, indexValue, indexChange, indexChangePct };
  } catch (err) {
    console.warn('[nepseDataService] @rumess/nepse-api fetch failed:', (err as Error).message);
    return null;
  }
}

async function fetchFromNepseApiHelper(): Promise<NepseQuote[] | null> {
  try {
    const mod = (await import('nepse-api-helper')) as Record<string, any>;
    const client = mod.nepseClient || mod.default?.nepseClient || mod.default;
    if (!client) return null;

    if (typeof client.initialize === 'function') {
      await client.initialize();
    }

    const raw =
      typeof client.getLiveMarket === 'function'
        ? await client.getLiveMarket()
        : typeof client.getTodayPrices === 'function'
          ? await client.getTodayPrices()
          : null;

    const rows = Array.isArray(raw) ? raw : Array.isArray(raw?.content) ? raw.content : [];
    if (!rows.length) return null;

    const nowIso = new Date().toISOString();
    return rows
      .map((r: any): NepseQuote | null => {
        const symbol = String(r.symbol || r.securitySymbol || '').trim().toUpperCase();
        if (!symbol) return null;
        const ltp = toNum(r.lastTradedPrice ?? r.closePrice ?? r.ltp) ?? 0;
        const previousClose = toNum(r.previousClose ?? r.prevClose) ?? ltp;
        const percentChange =
          toNum(r.percentageChange ?? r.percentChange) ??
          (previousClose > 0 ? Number((((ltp - previousClose) / previousClose) * 100).toFixed(2)) : 0);

        return {
          symbol,
          companyName: String(r.securityName || r.companyName || symbol).trim(),
          sector: r.sectorName ? String(r.sectorName).trim() : null,
          ltp,
          previousClose,
          openPrice: toNum(r.openPrice),
          highPrice: toNum(r.highPrice),
          lowPrice: toNum(r.lowPrice),
          volume: toNum(r.totalTradeQuantity ?? r.volume),
          turnover: toNum(r.totalTradeValue ?? r.turnover),
          percentChange,
          week52High: toNum(r.fiftyTwoWeekHigh),
          week52Low: toNum(r.fiftyTwoWeekLow),
          source: 'nepse-helper',
          updatedAt: nowIso,
        };
      })
      .filter((x: NepseQuote | null): x is NepseQuote => x !== null);
  } catch (err) {
    console.warn('[nepseDataService] nepse-api-helper failed:', (err as Error).message);
    return null;
  }
}

async function fetchFromMeroLaganiLive(): Promise<NepseQuote[] | null> {
  try {
    const res = await fetch('https://merolagani.com/LatestMarket.aspx', {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const $ = cheerio.load(html);

    const quotes: NepseQuote[] = [];
    const nowIso = new Date().toISOString();

    $('#ctl00_ContentPlaceHolder1_LiveTrading table tbody tr, table.table-hover tbody tr').each(
      (_i, row) => {
        const cols = $(row).find('td');
        if (cols.length < 7) return;
        const symbol = $(cols[0]).text().trim().toUpperCase();
        if (!symbol || symbol === 'SYMBOL') return;

        const companyTitle = $(cols[0]).find('a').attr('title') || symbol;
        const ltp = toNum($(cols[1]).text()) ?? 0;
        const pct = toNum($(cols[2]).text()) ?? 0;
        const high = toNum($(cols[3]).text());
        const low = toNum($(cols[4]).text());
        const open = toNum($(cols[5]).text());
        const qty = toNum($(cols[6]).text());
        const previousClose =
          pct !== 0 && ltp > 0 ? Number((ltp / (1 + pct / 100)).toFixed(2)) : ltp;

        if (ltp > 0) {
          quotes.push({
            symbol,
            companyName: companyTitle.trim(),
            sector: null,
            ltp,
            previousClose,
            openPrice: open,
            highPrice: high,
            lowPrice: low,
            volume: qty,
            turnover: null,
            percentChange: pct,
            week52High: null,
            week52Low: null,
            source: 'merolagani-live',
            updatedAt: nowIso,
          });
        }
      },
    );

    return quotes.length > 0 ? quotes : null;
  } catch (err) {
    console.warn('[nepseDataService] merolagani fallback failed:', (err as Error).message);
    return null;
  }
}

async function persistQuotesToDb(quotes: NepseQuote[]): Promise<void> {
  if (!quotes.length || !env.databaseUrl) return;
  try {
    await prisma.$transaction(
      quotes.map((q) =>
        prisma.marketQuoteCache.upsert({
          where: { symbol: q.symbol },
          create: {
            symbol: q.symbol,
            companyName: q.companyName,
            sector: q.sector,
            ltp: q.ltp,
            previousClose: q.previousClose,
            openPrice: q.openPrice,
            highPrice: q.highPrice,
            lowPrice: q.lowPrice,
            volume: q.volume,
            turnover: q.turnover,
            percentChange: q.percentChange,
            week52High: q.week52High,
            week52Low: q.week52Low,
            source: q.source,
          },
          update: {
            companyName: q.companyName,
            sector: q.sector ?? undefined,
            ltp: q.ltp,
            previousClose: q.previousClose,
            openPrice: q.openPrice,
            highPrice: q.highPrice,
            lowPrice: q.lowPrice,
            volume: q.volume,
            turnover: q.turnover,
            percentChange: q.percentChange,
            week52High: q.week52High ?? undefined,
            week52Low: q.week52Low ?? undefined,
            source: q.source,
          },
        }),
      ),
    );
  } catch (err) {
    console.warn('[nepseDataService] DB quote cache write failed:', (err as Error).message);
  }
}

async function loadQuotesFromDb(): Promise<NepseQuote[]> {
  if (!env.databaseUrl) return [];
  try {
    const rows = await prisma.marketQuoteCache.findMany({ orderBy: { symbol: 'asc' } });
    return rows.map((r) => ({
      symbol: r.symbol,
      companyName: r.companyName,
      sector: r.sector,
      ltp: r.ltp,
      previousClose: r.previousClose,
      openPrice: r.openPrice,
      highPrice: r.highPrice,
      lowPrice: r.lowPrice,
      volume: r.volume,
      turnover: r.turnover,
      percentChange: r.percentChange,
      week52High: r.week52High,
      week52Low: r.week52Low,
      source: `${r.source} (cached)`,
      updatedAt: r.updatedAt.toISOString(),
    }));
  } catch {
    return [];
  }
}

export async function refreshLiveQuotes(force = false): Promise<{
  quotes: Map<string, NepseQuote>;
  stale: boolean;
  source: string;
  isOpen?: boolean;
  indexValue?: number | null;
  indexChange?: number | null;
  indexChangePct?: number | null;
}> {
  const now = Date.now();
  const ttlMs = isNepseMarketHours() ? 45_000 : 180_000;

  if (!force && quoteMapCache.data.size > 0 && now < quoteMapCache.expiresAt) {
    const first = quoteMapCache.data.values().next().value;
    return {
      quotes: quoteMapCache.data,
      stale: false,
      source: first?.source || 'memory-cache',
    };
  }

  // Try primary NEPSE official wrapper, then helper, then MeroLagani live table
  log.debug('Refreshing live NEPSE quotes', { force });
  const rumess = await fetchFromRumessNepse();
  if (rumess && rumess.quotes.length > 0) {
    const map = new Map(rumess.quotes.map((q) => [q.symbol, q]));
    quoteMapCache.data = map;
    quoteMapCache.expiresAt = now + ttlMs;
    await persistQuotesToDb(rumess.quotes);
    log.info('Fetched live NEPSE quotes', {
      source: 'nepse-official',
      count: rumess.quotes.length,
      isOpen: rumess.isOpen,
    });
    return {
      quotes: map,
      stale: false,
      source: 'nepse-official',
      isOpen: rumess.isOpen,
      indexValue: rumess.indexValue,
      indexChange: rumess.indexChange,
      indexChangePct: rumess.indexChangePct,
    };
  }

  const helperQuotes = await fetchFromNepseApiHelper();
  if (helperQuotes && helperQuotes.length > 0) {
    const map = new Map(helperQuotes.map((q) => [q.symbol, q]));
    quoteMapCache.data = map;
    quoteMapCache.expiresAt = now + ttlMs;
    await persistQuotesToDb(helperQuotes);
    log.info('Fetched live NEPSE quotes', { source: 'nepse-helper', count: helperQuotes.length });
    return { quotes: map, stale: false, source: 'nepse-helper' };
  }

  const meroQuotes = await fetchFromMeroLaganiLive();
  if (meroQuotes && meroQuotes.length > 0) {
    const map = new Map(meroQuotes.map((q) => [q.symbol, q]));
    quoteMapCache.data = map;
    quoteMapCache.expiresAt = now + ttlMs;
    await persistQuotesToDb(meroQuotes);
    log.info('Fetched live NEPSE quotes', { source: 'merolagani-live', count: meroQuotes.length });
    return { quotes: map, stale: false, source: 'merolagani-live' };
  }

  // Fallback to last persisted DB snapshot
  const dbQuotes = await loadQuotesFromDb();
  if (dbQuotes.length > 0) {
    const map = new Map(dbQuotes.map((q) => [q.symbol, q]));
    quoteMapCache.data = map;
    quoteMapCache.expiresAt = now + 30_000;
    return { quotes: map, stale: true, source: 'db-cache' };
  }

  return { quotes: quoteMapCache.data, stale: true, source: 'unavailable' };
}

export async function getQuoteForSymbol(symbol: string, force = false): Promise<NepseQuote | null> {
  const upper = symbol.trim().toUpperCase();
  const { quotes } = await refreshLiveQuotes(force);
  return quotes.get(upper) ?? null;
}

export async function searchSecurities(query: string, limit = 25): Promise<NepseQuote[]> {
  const { quotes } = await refreshLiveQuotes(false);
  const q = query.trim().toUpperCase();
  const all = Array.from(quotes.values());
  if (!q) return all.slice(0, limit);

  return all
    .filter(
      (item) =>
        item.symbol.includes(q) || item.companyName.toUpperCase().includes(q),
    )
    .sort((a, b) => {
      const aStarts = a.symbol.startsWith(q) ? 0 : 1;
      const bStarts = b.symbol.startsWith(q) ? 0 : 1;
      return aStarts - bStarts || a.symbol.localeCompare(b.symbol);
    })
    .slice(0, limit);
}

export async function getMarketOverview(force = false): Promise<MarketOverview> {
  const now = Date.now();
  if (!force && overviewCache && now < overviewCache.expiresAt) {
    return overviewCache.data;
  }

  const res = await refreshLiveQuotes(force);
  const all = Array.from(res.quotes.values());

  let advancers = 0;
  let decliners = 0;
  let unchanged = 0;
  let totalTurnover = 0;
  let totalTradedShares = 0;

  for (const q of all) {
    if (q.percentChange > 0) advancers += 1;
    else if (q.percentChange < 0) decliners += 1;
    else unchanged += 1;
    if (q.turnover) totalTurnover += q.turnover;
    if (q.volume) totalTradedShares += q.volume;
  }

  const sorted = [...all].sort((a, b) => b.percentChange - a.percentChange);
  const topGainers = sorted.slice(0, 8);
  const topLosers = [...sorted].reverse().slice(0, 8);
  const isOpen = res.isOpen ?? isNepseMarketHours();

  const overview: MarketOverview = {
    isOpen,
    statusLabel: isOpen ? 'Market Open (NEPSE)' : 'Market Closed',
    nepseIndex: res.indexValue ?? null,
    indexChange: res.indexChange ?? null,
    indexChangePct: res.indexChangePct ?? null,
    totalTurnover: totalTurnover > 0 ? Math.round(totalTurnover) : null,
    totalTradedShares: totalTradedShares > 0 ? Math.round(totalTradedShares) : null,
    advancers,
    decliners,
    unchanged,
    topGainers,
    topLosers,
    source: res.source,
    fetchedAt: new Date().toISOString(),
    stale: res.stale,
  };

  overviewCache = {
    data: overview,
    expiresAt: now + (isOpen ? 45_000 : 180_000),
  };

  return overview;
}

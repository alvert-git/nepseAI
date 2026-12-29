import * as cheerio from 'cheerio';
import { prisma } from '../db/prisma';
import { env } from '../config/env';
import { createLogger } from '../utils/logger';

const log = createLogger('nepse-news');

export type NewsCategory = 'NEWS' | 'EVENT' | 'ANNOUNCEMENT' | 'DIVIDEND';

export interface CompanyNewsItem {
  id: string;
  symbol: string;
  category: NewsCategory;
  title: string;
  summary: string;
  publishedAt: string | null;
  source: string;
  url: string;
}

export interface CompanyFundamentals {
  sector: string | null;
  eps: number | null;
  epsPeriod: string | null;
  peRatio: number | null;
  bookValue: number | null;
  pbv: number | null;
}

export interface CompanyIntel {
  symbol: string;
  news: CompanyNewsItem[];
  events: CompanyNewsItem[];
  announcements: CompanyNewsItem[];
  dividends: Array<{
    fiscalYear: string;
    bonusSharePct: string | null;
    cashDividendPct: string | null;
    totalDividendPct: string | null;
    bookCloseDate: string | null;
  }>;
  fundamentals: CompanyFundamentals | null;
  fetchedAt: string;
  sources: string[];
}

const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/json',
};

function makeId(prefix: string, title: string, date: string | null): string {
  const slug = `${prefix}-${title}-${date || ''}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 64);
  return slug;
}

function classifyCategory(text: string): NewsCategory {
  const lower = text.toLowerCase();
  if (
    lower.includes('dividend') ||
    lower.includes('bonus') ||
    lower.includes('book close') ||
    lower.includes('bookclose') ||
    lower.includes('agm') ||
    lower.includes('sgm') ||
    lower.includes('right share') ||
    lower.includes('auction')
  ) {
    return 'EVENT';
  }
  if (
    lower.includes('notice') ||
    lower.includes('announcement') ||
    lower.includes('quarterly') ||
    lower.includes('financial report') ||
    lower.includes('board meeting') ||
    lower.includes('allotment')
  ) {
    return 'ANNOUNCEMENT';
  }
  return 'NEWS';
}

const SHARESANSAR = 'https://www.sharesansar.com';

/** One row of ShareSansar's news, event or announcement list. Titles arrive as an HTML link. */
export function parseListRow(
  symbol: string,
  row: { title?: string; published_date?: string | null },
  fallback: NewsCategory,
): CompanyNewsItem | null {
  const anchor = cheerio.load(row.title || '')('a').first();
  const title = anchor.text().replace(/\s+/g, ' ').trim();
  const url = anchor.attr('href') || '';
  if (!title || !url.startsWith(`${SHARESANSAR}/`)) return null;
  const publishedAt = row.published_date || null;
  return {
    id: makeId(`ss-${symbol}`, title, publishedAt),
    symbol,
    category: fallback === 'NEWS' ? classifyCategory(title) : fallback,
    title,
    summary: title,
    publishedAt,
    source: 'ShareSansar',
    url,
  };
}

const toPct = (value: string | null | undefined) => (value ? `${Number(value) || 0}%` : null);

/** The company page loads its lists separately, using the company number and page token it contains. */
async function fetchShareSansarCompany(symbol: string): Promise<Partial<CompanyIntel>> {
  try {
    const page = await fetch(`${SHARESANSAR}/company/${encodeURIComponent(symbol.toLowerCase())}`, {
      headers: HEADERS,
      signal: AbortSignal.timeout(12000),
    });
    if (!page.ok) return {};
    const html = await page.text();
    const token = /name="_token" content="([^"]+)"/.exec(html)?.[1];
    const company = /id="companyid"[^>]*>\s*(\d+)/.exec(html)?.[1];
    if (!token || !company) return {};
    const cookie = page.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');

    const list = async (path: string, length: number): Promise<any[] | null> => {
      try {
        const res = await fetch(`${SHARESANSAR}/${path}`, {
          method: 'POST',
          headers: { ...HEADERS, 'X-CSRF-Token': token, 'X-Requested-With': 'XMLHttpRequest', Cookie: cookie },
          body: new URLSearchParams({ draw: '1', start: '0', length: String(length), company }),
          signal: AbortSignal.timeout(12000),
        });
        if (!res.ok) return null;
        const json = (await res.json()) as { data?: any[] };
        return Array.isArray(json.data) ? json.data : null;
      } catch {
        return null;
      }
    };

    const [news, events, announcements, dividends] = await Promise.all([
      list('company-news', 10),
      list('company-events', 10),
      list('company-announcements', 10),
      list('company-dividend', 8),
    ]);
    if (!news && !events && !announcements) return {};
    const items = (rows: any[] | null, category: NewsCategory) =>
      (rows || [])
        .map((row) => parseListRow(symbol, row, category))
        .filter((item): item is CompanyNewsItem => item !== null);
    const newsItems = items(news, 'NEWS');

    return {
      news: newsItems.filter((i) => i.category === 'NEWS'),
      events: [...items(events, 'EVENT'), ...newsItems.filter((i) => i.category === 'EVENT')],
      announcements: [
        ...items(announcements, 'ANNOUNCEMENT'),
        ...newsItems.filter((i) => i.category === 'ANNOUNCEMENT'),
      ],
      dividends: (dividends || []).map((d) => ({
        fiscalYear: d.year || '-',
        bonusSharePct: toPct(d.bonus_share),
        cashDividendPct: toPct(d.cash_dividend),
        totalDividendPct: toPct(d.total_dividend),
        bookCloseDate: d.bookclose_date || null,
      })),
      sources: ['ShareSansar'],
    };
  } catch (err) {
    log.warn('ShareSansar fetch failed', { symbol, error: err as Error });
    return {};
  }
}

export function parseFundamentals(html: string): CompanyFundamentals | null {
  const $ = cheerio.load(html);
  const cells = new Map<string, string>();
  $('#accordion tr').each((_i, row) => {
    const label = $(row).find('th').first().text().replace(/\s+/g, ' ').trim();
    const value = $(row).find('td').first().text().replace(/\s+/g, ' ').trim();
    if (label && value && !cells.has(label)) cells.set(label, value);
  });
  const num = (label: string) => {
    const match = /^-?[\d,]+(\.\d+)?/.exec(cells.get(label) || '');
    return match ? Number(match[0].replace(/,/g, '')) : null;
  };
  const result = {
    sector: cells.get('Sector') || null,
    eps: num('EPS'),
    epsPeriod: /\((.+?)\)/.exec(cells.get('EPS') || '')?.[1] ?? null,
    peRatio: num('P/E Ratio'),
    bookValue: num('Book Value'),
    pbv: num('PBV'),
  };
  return result.eps === null && result.bookValue === null ? null : result;
}

async function fetchFundamentals(symbol: string): Promise<CompanyFundamentals | null> {
  try {
    const res = await fetch(
      `https://merolagani.com/CompanyDetail.aspx?symbol=${encodeURIComponent(symbol)}`,
      { headers: HEADERS, signal: AbortSignal.timeout(12000) },
    );
    return res.ok ? parseFundamentals(await res.text()) : null;
  } catch (err) {
    log.warn('MeroLagani company figures failed', { symbol, error: err as Error });
    return null;
  }
}

/** Main text of a ShareSansar article; empty when the page only holds a scanned notice. */
export async function fetchArticleText(url: string, maxLength = 2500): Promise<string> {
  if (!url.startsWith(`${SHARESANSAR}/`)) return '';
  try {
    const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(12000) });
    if (!res.ok) return '';
    const $ = cheerio.load(await res.text());
    $('script, style').remove();
    return $('#newsdetail-content').first().text().replace(/\s+/g, ' ').trim().slice(0, maxLength);
  } catch {
    return '';
  }
}

function dedupeItems(items: CompanyNewsItem[], limit = 15): CompanyNewsItem[] {
  const seen = new Set<string>();
  const out: CompanyNewsItem[] = [];
  for (const item of items) {
    const key = item.title.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '').slice(0, 80);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}

export async function getCompanyIntel(symbol: string, force = false): Promise<CompanyIntel> {
  const upper = symbol.trim().toUpperCase();
  const cacheKey = `intel2:${upper}`;
  let cachedIntel: CompanyIntel | null = null;

  if (env.databaseUrl) {
    try {
      const cached = await prisma.marketMetaCache.findUnique({ where: { key: cacheKey } });
      if (cached) cachedIntel = cached.payload as unknown as CompanyIntel;
      if (cachedIntel && !force && Date.now() - Date.parse(cachedIntel.fetchedAt) < 15 * 60 * 1000) {
        return cachedIntel;
      }
    } catch {
      // Ignore cache read error
    }
  }

  const [ss, fundamentals] = await Promise.all([
    fetchShareSansarCompany(upper),
    fetchFundamentals(upper),
  ]);
  // When the news site cannot be reached, older news is better than claiming there is none.
  if (!ss.sources && cachedIntel) return cachedIntel;

  const intel: CompanyIntel = {
    symbol: upper,
    news: dedupeItems(ss.news || []),
    events: dedupeItems(ss.events || []),
    announcements: dedupeItems(ss.announcements || []),
    dividends: ss.dividends?.length ? ss.dividends : (cachedIntel?.dividends ?? []),
    fundamentals: fundamentals ?? cachedIntel?.fundamentals ?? null,
    fetchedAt: new Date().toISOString(),
    sources: [...(ss.sources || []), ...(fundamentals ? ['MeroLagani'] : [])],
  };

  if (env.databaseUrl && ss.sources) {
    try {
      await prisma.marketMetaCache.upsert({
        where: { key: cacheKey },
        create: { key: cacheKey, payload: intel as unknown as object },
        update: { payload: intel as unknown as object },
      });
    } catch {
      // Ignore cache write error
    }
  }

  log.info('Fetched company intel', {
    symbol: upper,
    news: intel.news.length,
    events: intel.events.length,
    announcements: intel.announcements.length,
    dividends: intel.dividends.length,
    sources: intel.sources,
  });
  return intel;
}

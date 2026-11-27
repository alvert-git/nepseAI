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

async function fetchShareSansarCompany(symbol: string): Promise<Partial<CompanyIntel>> {
  const upper = symbol.toUpperCase();
  const url = `https://www.sharesansar.com/company/${encodeURIComponent(upper)}`;
  const news: CompanyNewsItem[] = [];
  const events: CompanyNewsItem[] = [];
  const announcements: CompanyNewsItem[] = [];
  const dividends: CompanyIntel['dividends'] = [];

  try {
    const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(12000) });
    if (!res.ok) return {};
    const html = await res.text();
    const $ = cheerio.load(html);

    // ShareSansar company news & announcements links
    $('a[href*="/newsdetail/"], a[href*="/announcement/"], .news-list li, table tbody tr').each(
      (_i, el) => {
        const $el = $(el);
        const anchor = $el.is('a') ? $el : $el.find('a').first();
        const href = anchor.attr('href');
        const rawTitle = anchor.text().replace(/\s+/g, ' ').trim();
        if (!href || rawTitle.length < 10) return;

        const fullUrl = href.startsWith('http')
          ? href
          : `https://www.sharesansar.com${href.startsWith('/') ? '' : '/'}${href}`;

        const parentText = $el.text().replace(/\s+/g, ' ').trim();
        const dateMatch = parentText.match(/\b(20\d{2}-\d{2}-\d{2}|[A-Z][a-z]{2}\s+\d{1,2},\s+20\d{2})\b/);
        const publishedAt = dateMatch ? dateMatch[1] : null;
        const category = href.includes('announcement')
          ? 'ANNOUNCEMENT'
          : classifyCategory(rawTitle);

        const item: CompanyNewsItem = {
          id: makeId(`ss-${upper}`, rawTitle, publishedAt),
          symbol: upper,
          category,
          title: rawTitle,
          summary: rawTitle,
          publishedAt,
          source: 'ShareSansar',
          url: fullUrl,
        };

        if (category === 'EVENT') events.push(item);
        else if (category === 'ANNOUNCEMENT') announcements.push(item);
        else news.push(item);
      },
    );

    // Parse dividend history table if present
    $('table').each((_ti, table) => {
      const headerText = $(table).find('thead, tr').first().text().toLowerCase();
      if (!headerText.includes('bonus') || !headerText.includes('cash')) return;

      $(table)
        .find('tbody tr')
        .slice(0, 8)
        .each((_ri, row) => {
          const cols = $(row)
            .find('td')
            .map((_ci, td) => $(td).text().replace(/\s+/g, ' ').trim())
            .get();
          if (cols.length >= 4) {
            dividends.push({
              fiscalYear: cols[0] || '-',
              bonusSharePct: cols[1] || null,
              cashDividendPct: cols[2] || null,
              totalDividendPct: cols[3] || null,
              bookCloseDate: cols[4] || null,
            });
          }
        });
    });

    return { news, events, announcements, dividends, sources: ['ShareSansar'] };
  } catch (err) {
    console.warn(`[nepseNewsService] ShareSansar fetch failed for ${upper}:`, (err as Error).message);
    return {};
  }
}

async function fetchMeroLaganiCompany(symbol: string): Promise<Partial<CompanyIntel>> {
  const upper = symbol.toUpperCase();
  const url = `https://merolagani.com/CompanyDetail.aspx?symbol=${encodeURIComponent(upper)}`;
  const news: CompanyNewsItem[] = [];
  const events: CompanyNewsItem[] = [];
  const announcements: CompanyNewsItem[] = [];

  try {
    const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(12000) });
    if (!res.ok) return {};
    const html = await res.text();
    const $ = cheerio.load(html);

    $('a[href*="NewsDetail.aspx"], a[href*="AnnouncementDetail.aspx"], .media-body').each(
      (_i, el) => {
        const $el = $(el);
        const anchor = $el.is('a') ? $el : $el.find('a').first();
        const href = anchor.attr('href');
        const title = anchor.text().replace(/\s+/g, ' ').trim();
        if (!href || title.length < 10) return;

        const fullUrl = href.startsWith('http')
          ? href
          : `https://merolagani.com/${href.replace(/^\//, '')}`;

        const blockText = $el.parent().text().replace(/\s+/g, ' ').trim();
        const dateMatch = blockText.match(/\b(20\d{2}[/-]\d{2}[/-]\d{2}|[A-Z][a-z]{2}\s+\d{1,2},\s+20\d{2})\b/);
        const publishedAt = dateMatch ? dateMatch[1] : null;
        const category = href.toLowerCase().includes('announcement')
          ? 'ANNOUNCEMENT'
          : classifyCategory(title);

        const item: CompanyNewsItem = {
          id: makeId(`ml-${upper}`, title, publishedAt),
          symbol: upper,
          category,
          title,
          summary: title,
          publishedAt,
          source: 'MeroLagani',
          url: fullUrl,
        };

        if (category === 'EVENT') events.push(item);
        else if (category === 'ANNOUNCEMENT') announcements.push(item);
        else news.push(item);
      },
    );

    return { news, events, announcements, sources: ['MeroLagani'] };
  } catch (err) {
    console.warn(`[nepseNewsService] MeroLagani fetch failed for ${upper}:`, (err as Error).message);
    return {};
  }
}

function dedupeItems(items: CompanyNewsItem[], limit = 15): CompanyNewsItem[] {
  const seen = new Set<string>();
  const out: CompanyNewsItem[] = [];
  for (const item of items) {
    const key = item.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 48);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}

export async function getCompanyIntel(symbol: string, force = false): Promise<CompanyIntel> {
  const upper = symbol.trim().toUpperCase();
  const cacheKey = `intel:${upper}`;

  if (!force && env.databaseUrl) {
    try {
      const cached = await prisma.marketMetaCache.findUnique({ where: { key: cacheKey } });
      if (cached && Date.now() - cached.updatedAt.getTime() < 15 * 60 * 1000) {
        return cached.payload as unknown as CompanyIntel;
      }
    } catch {
      // Ignore cache read error
    }
  }

  const [ss, ml] = await Promise.all([
    fetchShareSansarCompany(upper),
    fetchMeroLaganiCompany(upper),
  ]);

  const intel: CompanyIntel = {
    symbol: upper,
    news: dedupeItems([...(ss.news || []), ...(ml.news || [])]),
    events: dedupeItems([...(ss.events || []), ...(ml.events || [])]),
    announcements: dedupeItems([...(ss.announcements || []), ...(ml.announcements || [])]),
    dividends: ss.dividends || [],
    fetchedAt: new Date().toISOString(),
    sources: [...new Set([...(ss.sources || []), ...(ml.sources || [])])],
  };

  if (env.databaseUrl) {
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

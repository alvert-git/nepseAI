import assert from 'node:assert/strict';
import test from 'node:test';
import { parseFundamentals, parseListRow, type CompanyIntel } from '../src/services/nepseNewsService';
import { parseReading, readNewsWithin, recentItems } from '../src/services/newsReader';

test('news rows give a clean title, date and link', () => {
  const row = { title: "<a href='https://www.sharesansar.com/newsdetail/x-1'>Nabil &amp; others  earn more</a>", published_date: '2026-12-18' };
  const item = parseListRow('NABIL', row, 'NEWS')!;
  assert.deepEqual([item.title, item.publishedAt, item.category], ['Nabil & others earn more', '2026-12-18', 'NEWS']);
  assert.equal(parseListRow('NABIL', { title: "<a href='https://evil.example/x'>Some title</a>" }, 'NEWS'), null);
});

test('company figures are read, including losses and thousands', () => {
  const row = (l: string, v: string) => `<tr><th>${l}</th><td>${v}</td></tr>`;
  const html = `<table id="accordion">${row('Sector', 'Hydro')}${row('EPS', '-3.20 (FY:083-084, Q:1)')}${row('Book Value', '1,033.90')}</table>`;
  assert.deepEqual(parseFundamentals(html), {
    sector: 'Hydro', eps: -3.2, epsPeriod: 'FY:083-084, Q:1', peRatio: null, bookValue: 1033.9, pbv: null,
  });
  assert.equal(parseFundamentals('<p>down</p>'), null);
});

test('only the recent months of news is used, newest first', () => {
  const make = (publishedAt: string | null) =>
    parseListRow('X', { title: `<a href='https://www.sharesansar.com/n/${publishedAt}'>Title here</a>`, published_date: publishedAt }, 'NEWS')!;
  const intel = { news: [make('2026-04-01'), make('2026-12-01'), make(null)], events: [make('2026-12-20')], announcements: [] } as unknown as CompanyIntel;
  assert.deepEqual(recentItems(intel, new Date('2026-12-28')).map((i) => i.publishedAt), ['2026-12-20', '2026-12-01']);
});

test('no wait is reported when the news source is down or has nothing recent', async () => {
  const intel = { symbol: 'X', sources: [], news: [], events: [], announcements: [] } as unknown as CompanyIntel;
  const params = { intel, companyName: 'X', apiKey: '' };
  assert.deepEqual(await readNewsWithin(1000, params), { reading: null, pending: false });
  const quiet = await readNewsWithin(1000, { ...params, intel: { ...intel, sources: ['ShareSansar'] } });
  assert.equal(quiet.reading?.mood, 'NEUTRAL');
});

test('a news answer wrapped in a list is accepted, and a wrong shape is not', () => {
  const answer = { mood: 'GOOD', seriousBadNews: false, summary: 'Fine.', items: [] };
  assert.deepEqual(parseReading([answer]), answer);
  assert.deepEqual(parseReading(answer), answer);
  assert.throws(() => parseReading([answer, answer]));
  assert.throws(() => parseReading({ ...answer, mood: 'great' }));
});

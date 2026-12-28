/**
 * Replays the signal rules over saved price history and prints how they performed.
 * Usage: npx tsx src/scripts/backtestSignals.ts [history.json]   (default: DailyPrice table)
 */
import fs from 'node:fs';
import { runSignalBacktest, type BacktestSample } from '../services/signalBacktest';
import type { Candle } from '../services/signalEngine';

async function loadSeries(file?: string): Promise<Map<string, Candle[]>> {
  if (file) return new Map(Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, Candle[]>));
  const { loadAllEquityCandles } = await import('../services/priceHistoryService');
  return loadAllEquityCandles();
}

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const pct = (n: number) => `${(n * 100).toFixed(2)}%`;

function table(samples: BacktestSample[]) {
  return ['STRONG_BUY', 'BUY', 'HOLD', 'SELL', 'STRONG_SELL'].map((action) => {
    const s = samples.filter((x) => x.action === action);
    return {
      action,
      signals: s.length,
      shares: new Set(s.map((x) => x.symbol)).size,
      avgReturn: pct(avg(s.map((x) => x.forwardReturn))),
      vsMarket: pct(avg(s.map((x) => x.excessReturn))),
      roseAfter: pct(avg(s.map((x) => (x.forwardReturn > 0 ? 1 : 0)))),
      beatMarket: pct(avg(s.map((x) => (x.excessReturn > 0 ? 1 : 0)))),
    };
  });
}

async function main() {
  const series = await loadSeries(process.argv[2]);
  console.log(`${series.size} shares`);
  for (const hold of [10, 20, 40]) {
    const all = runSignalBacktest(series, hold);
    console.log(`\nHold ${hold} trading days: all signal days`);
    console.table(table(all));
    if (hold !== 20) continue;
    console.log('Only days when the signal changed (when an alert would be sent)');
    console.table(table(all.filter((s) => s.isNew)));
    const months = [...new Set(all.map((s) => s.date.slice(0, 7)))].sort();
    console.table(
      months.map((m) => {
        const inMonth = all.filter((s) => s.date.startsWith(m));
        const ex = (a: string) => {
          const s = inMonth.filter((x) => x.action === a);
          return s.length ? `${pct(avg(s.map((x) => x.excessReturn)))} (${s.length})` : '-';
        };
        return { month: m, market: pct(avg(inMonth.map((s) => s.forwardReturn))), strongBuyVsMarket: ex('STRONG_BUY'), strongSellVsMarket: ex('STRONG_SELL') };
      }),
    );
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });

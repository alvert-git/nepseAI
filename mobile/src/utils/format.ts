export function formatRs(amount: number | null | undefined, showSign = false): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return 'Rs. --';
  const abs = Math.abs(amount);
  const formatted = abs.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (amount < 0) return `-Rs. ${formatted}`;
  if (showSign && amount > 0) return `+Rs. ${formatted}`;
  return `Rs. ${formatted}`;
}

export function formatPct(pct: number | null | undefined, showSign = true): string {
  if (pct === null || pct === undefined || Number.isNaN(pct)) return '--%';
  const fixed = Math.abs(pct).toFixed(2);
  if (pct < 0) return `-${fixed}%`;
  if (showSign && pct > 0) return `+${fixed}%`;
  return `${fixed}%`;
}

/** Today's date in Nepal as YYYY-MM-DD (UTC+5:45). */
export function todayInNepal(): string {
  return new Date(Date.now() + 345 * 60_000).toISOString().slice(0, 10);
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return 'Recent';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

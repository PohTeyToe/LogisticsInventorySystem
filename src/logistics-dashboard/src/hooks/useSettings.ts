/** Read user preferences from localStorage (set by Settings page). */

export function getPageSize(fallback = 20): number {
  const val = localStorage.getItem('logistics-page-size');
  const n = Number(val);
  return n > 0 ? n : fallback;
}

/** How often the Dashboard reads again, in seconds. 0 is never. */
export function getRefreshInterval(): number {
  const stored = localStorage.getItem('logistics-refresh-interval');
  return stored === 'off' ? 0 : Number(stored) || 30;
}

/** All prices are in US dollars. */
export function formatCurrency(n: number, decimals = 0): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(n);
}

/** Short format for counter animations (no decimals). */
export function formatCurrencyCounter(n: number): string {
  return formatCurrency(Math.round(n), 0);
}

/** For a chart axis: $500, $1.5k, $12k. */
export function formatCurrencyAxis(n: number): string {
  return n < 1000 ? `$${n}` : `$${Number((n / 1000).toFixed(1))}k`;
}

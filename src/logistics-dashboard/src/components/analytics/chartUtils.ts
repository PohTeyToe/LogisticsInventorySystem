// Shared chart utilities for analytics components

import { formatCurrency } from '../../hooks/useSettings';

/** Class A holds most of the value, so it is the darkest cardboard. */
export const ABC_COLORS: Record<string, string> = { A: 'var(--chart-first)', B: 'var(--chart-second)', C: 'var(--chart-third)' };

export const TICK = { fill: 'var(--text-secondary)', fontSize: 13, fontFamily: 'Archivo' };
export const TOOLTIP = {
  contentStyle: { background: 'var(--bg-card)', border: '2px solid var(--border-subtle)', borderRadius: 4, fontSize: 14, color: 'var(--text-primary)' },
  labelStyle: { color: 'var(--text-primary)', fontWeight: 700 },
  itemStyle: { color: 'var(--text-primary)' },
};

export const fmtCurrency = (n: number) => formatCurrency(n, 0);

// Shared chart utilities for analytics components

import { formatCurrency } from '../../hooks/useSettings';

// Chart palette — values match CSS variables --chart-color-1 through --chart-color-8 in theme.css
export const CHART_COLORS = ['#cf9f66', '#3a78bd', '#2f7d57', '#cf4630', '#7d888d', '#33353a', '#c96f3f', '#a9b09a'];

// ABC class colors: dark to light cardboard, because the classes have an order
export const ABC_COLORS: Record<string, string> = { A: '#a97a45', B: '#cf9f66', C: '#e2cdb0' };

export const getVar = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export const fmtCurrency = (n: number) => formatCurrency(n, 0);

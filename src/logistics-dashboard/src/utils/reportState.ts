import { useState, type RefCallback } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';

export interface ReportState {
  /** Why there are no figures. Undefined when there are, including real zeros. */
  gap?: 'Loading' | 'Not loaded' | 'Unavailable';
  /** Whether the figures are from before a refresh that failed or paused. */
  outdated: boolean;
}

/** What a page may say about a stock report. Zeros in place of a report that is not there would look like real results. */
export function useReportState(query: UseQueryResult<unknown>): ReportState {
  // The time of the figures whose refresh paused. A resumed read looks like any other refresh, but these stay old until
  // it brings new ones.
  const [pausedAt, setPausedAt] = useState<number>();
  if (query.data !== undefined && query.isPaused && pausedAt !== query.dataUpdatedAt) setPausedAt(query.dataUpdatedAt);

  if (query.data !== undefined) {
    // A refresh that failed on an earlier visit counts too: the figures are still the ones from before it.
    return { outdated: query.isError || query.isPaused || (pausedAt !== undefined && pausedAt === query.dataUpdatedAt) };
  }
  // Without figures, only a failure since the page was opened counts. It stays "Unavailable" while it is read again.
  if (query.isFetchedAfterMount) return { gap: 'Unavailable', outdated: false };
  return { gap: query.isFetching ? 'Loading' : 'Not loaded', outdated: false };
}

/** Whether the page has to say something about the report. */
export const isAffected = ({ gap, outdated }: ReportState) => outdated || (gap !== undefined && gap !== 'Loading');

/**
 * The props of a summary card. Without a report the counter is left out, because it would write a zero into the card.
 * Old figures are marked in the label, because the Dashboard can cut off the bottom of a card.
 */
export function reportFigure(label: string, { gap, outdated }: ReportState, counter: { value: string; ref: RefCallback<HTMLElement> }) {
  if (gap) return { label, value: '—', note: gap };
  return { label: outdated ? `${label} (old)` : label, value: counter.value, valueRef: counter.ref };
}

export function reportTitle(title: string, { outdated }: ReportState) {
  return outdated ? `${title} (may be out of date)` : title;
}

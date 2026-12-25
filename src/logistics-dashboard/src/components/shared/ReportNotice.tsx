import { useState, type CSSProperties } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { isAffected, type ReportState } from '../../utils/reportState';
import Button from './Button';
import styles from '../../pages/CrudPage.module.css';

interface ReportNoticeProps {
  /** The reports of the page, each with what it holds, for example "inventory valuation". */
  reports: { name: string; query: UseQueryResult<unknown>; state: ReportState }[];
}

const TRYING = 'Trying again.';

const forScreenReaders: CSSProperties = {
  position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap',
};

/**
 * Says which reports are missing or may be out of date, and reads only those again on request.
 * Screen readers announce the notice when its text changes. An automatic refresh that fails again changes nothing here.
 */
export default function ReportNotice({ reports }: ReportNoticeProps) {
  // What came of the user's own attempts, and that the reports are back.
  const [status, setStatus] = useState('');
  const [wasAffected, setWasAffected] = useState(false);

  const states = reports.map((report) => ({ ...report, ...report.state }));
  const affected = states.filter(isAffected);
  const names = (list: typeof states) => list.map(({ name }) => name).join(', ');
  const waiting = affected.filter(({ gap }) => gap === 'Not loaded');
  const failed = affected.filter(({ gap }) => gap === 'Unavailable');
  const outdated = affected.filter((report) => report.outdated);
  // A retry can pause offline or while the tab is hidden.
  const retryable = affected.filter(({ query }) => !query.isPaused);

  if (!wasAffected && affected.length > 0) {
    setWasAffected(true);
    setStatus('');
  } else if (wasAffected && states.every(({ gap, outdated: old }) => !gap && !old)) {
    setWasAffected(false);
    setStatus('Stock reports loaded.');
  }

  const trying = status === TRYING;
  const tryAgain = async () => {
    setStatus(TRYING);
    // Joins an automatic refresh that is already running.
    const results = await Promise.all(retryable.map(({ query }) => query.refetch({ cancelRefetch: false })));
    const next = results.some(({ isError }) => isError) ? 'Not all reports could be loaded.' : '';
    setStatus((now) => (now === TRYING ? next : now));
  };

  return (
    <>
      <p role="status" style={forScreenReaders}>{status}</p>
      {affected.length > 0 && (
        <div className={styles.notice}>
          <div role="alert">
            {affected.some(({ query }) => query.isPaused) && <p>Report updates are paused. They will resume automatically.</p>}
            {waiting.length > 0 && <p>Not loaded yet: {names(waiting)}.</p>}
            {failed.length > 0 && <p>Could not load: {names(failed)}. These figures are unavailable, not zero.</p>}
            {outdated.map(({ name, query }) => (
              <p key={name}>
                Not refreshed: {name}. The figures shown are from {new Date(query.dataUpdatedAt).toLocaleString()} and may be out of date.
              </p>
            ))}
          </div>
          {retryable.length > 0 && (
            // Not disabled meanwhile, because that can take the keyboard focus away.
            <Button aria-disabled={trying} onClick={() => { if (!trying) void tryAgain(); }}>
              {trying ? 'Trying again...' : 'Try again'}
            </Button>
          )}
        </div>
      )}
    </>
  );
}

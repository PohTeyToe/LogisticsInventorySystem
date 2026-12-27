import { useCallback, useEffect, useState } from 'react';
import EmptySpot from './EmptySpot';
import styles from './ErrorBoundary.module.css';

/** Loading the app again without a connection would leave the browser's own error page, so it first asks whether there is one. */
async function connected() {
  try {
    return navigator.onLine && (await fetch(window.location.href, { method: 'HEAD', cache: 'no-store' })).status < 500;
  } catch {
    return false;
  }
}

/** In place of a page that did not arrive. It comes by itself when the connection is back. */
export default function NotLoaded() {
  const [state, setState] = useState<'missing' | 'trying' | 'still'>('missing');
  const retry = useCallback(async () => {
    setState('trying');
    if (await connected()) window.location.reload();
    else setState('still');
  }, []);
  useEffect(() => {
    const back = () => void retry();
    window.addEventListener('online', back);
    return () => window.removeEventListener('online', back);
  }, [retry]);
  return (
    <div className={styles.container}>
      <div className={styles.icon}><EmptySpot /></div>
      <h2 className={styles.title}>This page did not load</h2>
      <p className={styles.message} role="status">{state === 'still' ? 'There is still no connection. The page opens by itself when it is back.' : 'The connection was lost on the way. Try again, or wait until it is back.'}</p>
      <button className={styles.retryButton} aria-busy={state === 'trying'} onClick={() => void retry()}>{state === 'trying' ? 'Trying' : 'Try again'}</button>
    </div>
  );
}

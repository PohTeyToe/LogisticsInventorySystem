import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { isAxiosError } from 'axios';
import client from '../../api/client';
import { useAuth } from '../../hooks/useAuth';
import { DEMO, TOO_MANY_VISITS } from '../../lib/demo';
import styles from './DemoGate.module.css';

const RETRY_MS = 3_000;
/** Render holds a request while the API starts. After this long, a new request is a better bet. */
const REQUEST_MS = 30_000;
const GIVE_UP_MS = 180_000;
/** An API that is awake answers sooner, so most visitors never see the note about waking up. */
const SLOW_MS = 2_000;

/** On the public demo, holds the app back until the API is awake and a visitor without an account has a guest sign-in. */
export default function DemoGate({ children }: { children: ReactNode }) {
  return DEMO ? <Gate>{children}</Gate> : <>{children}</>;
}

function Gate({ children }: { children: ReactNode }) {
  const { isAuthenticated, startGuest } = useAuth();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [tooMany, setTooMany] = useState(false);

  // Only what the visitor arrived with counts. Someone who signs out later goes to the sign-in page.
  const [arrivedSignedIn] = useState(isAuthenticated);
  const [asGuest] = useState(!isAuthenticated && !['/login', '/register'].includes(pathname));

  const prepare = useCallback(async () => {
    // A read behind the sign-in also finds out whether the stored one still works. A restarted API knows none of them,
    // and the client then renews it or starts over. If it could do neither yet, the next try gives it another chance.
    await client.get(arrivedSignedIn ? '/api/category' : '/api/health', { timeout: REQUEST_MS });
    if (asGuest) await startGuest();
  }, [arrivedSignedIn, asGuest, startGuest]);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = Date.now();
    const tryOnce = () => {
      prepare().then(
        () => { if (!cancelled) setOpen(true); },
        (error: unknown) => {
          if (cancelled) return;
          const status = isAxiosError(error) ? error.response?.status : undefined;
          setTooMany(status === 429);
          if (status === 429 || Date.now() - started > GIVE_UP_MS) setAttempt((n) => -Math.abs(n) - 1);
          else timer = setTimeout(tryOnce, RETRY_MS);
        },
      );
    };
    if (attempt >= 0) tryOnce();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [attempt, prepare]);

  if (open) return <>{children}</>;
  return attempt < 0
    ? <Failed tooMany={tooMany} onRetry={() => setAttempt((n) => Math.abs(n))} />
    : <Waking key={attempt} />;
}

function Waking() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  const slow = seconds * 1000 >= SLOW_MS;

  return (
    <Screen>
      <div className={styles.track} aria-hidden="true"><div className={styles.runner} /></div>
      <div role="status">
        <h1 className={styles.title}>{slow ? 'Waking up the demo server' : 'Opening the dashboard'}</h1>
        {slow && (
          <p className={styles.text}>
            It sleeps when nobody is using it. This usually takes under a minute, and the dashboard then opens by itself.
          </p>
        )}
      </div>
      {slow && <p className={styles.seconds}>{seconds} s</p>}
    </Screen>
  );
}

function Failed({ tooMany, onRetry }: { tooMany: boolean; onRetry: () => void }) {
  return (
    <Screen>
      <div role="alert">
        <h1 className={styles.title}>{tooMany ? 'The visit limit is reached' : 'The demo server is not answering'}</h1>
        <p className={styles.text}>
          {tooMany ? TOO_MANY_VISITS : 'It may be busy or restarting. Please try again in a few minutes.'}
        </p>
      </div>
      <button type="button" className={styles.retry} onClick={onRetry}>Try again</button>
    </Screen>
  );
}

function Screen({ children }: { children: ReactNode }) {
  return (
    <main className={styles.page}>
      <div className={styles.brand}>
        <div className={styles.brandIcon}>LP</div>
        <div>Logistics<span>Pulse</span></div>
      </div>
      {children}
    </main>
  );
}

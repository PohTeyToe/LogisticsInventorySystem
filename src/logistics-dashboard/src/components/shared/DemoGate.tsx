import { useCallback, useRef, useEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { isAxiosError } from 'axios';
import client from '../../api/client';
import { useAuth } from '../../hooks/useAuth';
import { DEMO, SESSION, NEEDS_SERVER, SAMPLE, TOO_MANY_VISITS, startInBrowser } from '../../lib/demo';
import { DockClock } from '../dock/clock';
import { Preview } from '../dock/LoadingDock';
import { beginCopy } from '../dock/journal';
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
  const { isAuthenticated, startGuest, user } = useAuth();
  const { pathname } = useLocation();
  const [clock] = useState(() => ({ elapsed: 0, paused: false, rest: 0 }));
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [tooMany, setTooMany] = useState(false);

  // Only what the visitor arrived with counts. Someone who signs out later goes to the sign-in page.
  const [arrivedSignedIn] = useState(isAuthenticated);
  const [asGuest] = useState(!isAuthenticated && !['/login', '/register'].includes(pathname));

  const ready = useRef(false);
  const held = useRef(false);
  const finish = useCallback(() => {
    if (held.current || !ready.current) return;
    if (asGuest) {
      const current = JSON.parse(localStorage.getItem(SESSION.user) ?? 'null');
      if (current?.guest) beginCopy(current);
    }
    setOpen(true);
  }, [asGuest]);
  // Someone with an account would lose the sign-in, and has data of their own there.
  const mayStart = !SAMPLE && (asGuest || user?.guest === true);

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
        () => {
          if (!cancelled) {
            ready.current = true;
            finish();
          }
        },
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
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [attempt, prepare, finish]);

  if (open) return <DockClock.Provider value={clock}>{children}</DockClock.Provider>;
  const preview = pathname === '/' && (asGuest || user?.guest);
  return (
    <>
      {preview && (
        <DockClock.Provider value={clock}>
          <Preview
            user={asGuest ? null : user}
            menu={() => document.getElementById('connection')?.scrollIntoView()}
            hold={(active) => {
              held.current = active;
              if (!active) queueMicrotask(finish);
            }}
          />
        </DockClock.Provider>
      )}
      <main id="connection" className={styles.page}>
        {attempt < 0 ? (
          <Failed tooMany={tooMany} mayStart={mayStart} onRetry={() => setAttempt((n) => Math.abs(n))} />
        ) : (
          <Waking key={attempt} mayStart={mayStart} />
        )}
      </main>
    </>
  );
}

function Waking({ mayStart }: { mayStart: boolean }) {
  const [passed, setPassed] = useState(0);
  useEffect(() => {
    const slow = setTimeout(() => setPassed(SLOW_MS), SLOW_MS);
    const offer = setTimeout(() => setPassed(5000), 5000);
    return () => {
      clearTimeout(slow);
      clearTimeout(offer);
    };
  }, []);
  return (
    <>
      <div role="status">
        <h1 className={styles.title}>{passed ? 'Waking up the demo server' : 'Opening the dashboard'}</h1>
        {passed > 0 && <p className={styles.text}>Changes on the dock will be sent when your copy opens.</p>}
      </div>
      {mayStart && passed >= 5000 && <StartHere />}
    </>
  );
}

function StartHere() {
  return (
    <div className={styles.start}>
      <button type="button" className={styles.retry} onClick={startInBrowser}>
        Start now in this browser
      </button>
      <p>With a saved copy of the same sample data, which stays in this browser. {NEEDS_SERVER}</p>
    </div>
  );
}

function Failed({ tooMany, mayStart, onRetry }: { tooMany: boolean; mayStart: boolean; onRetry: () => void }) {
  return (
    <>
      <div role="alert">
        <h1 className={styles.title}>{tooMany ? 'The visit limit is reached' : 'The demo server is not answering'}</h1>
        <p className={styles.text}>
          {tooMany ? TOO_MANY_VISITS : 'It may be busy or restarting. Please try again in a few minutes.'}
        </p>
      </div>
      <button type="button" className={`${styles.retry} ${styles.again}`} onClick={onRetry}>
        Try again
      </button>
      {mayStart && <StartHere />}
    </>
  );
}

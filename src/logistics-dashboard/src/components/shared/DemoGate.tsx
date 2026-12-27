import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { isAxiosError } from 'axios';
import client from '../../api/client';
import { useAuth } from '../../hooks/useAuth';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { DEMO, NEEDS_SERVER, SAMPLE, TOO_MANY_VISITS, startInBrowser } from '../../lib/demo';
import Piece from '../floor/Piece';
import Scene from '../floor/Scene';
import { arrange, type SceneItem } from '../floor/plan';
import firstStock from '../floor/firstStock.json';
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
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [tooMany, setTooMany] = useState(false);

  // Only what the visitor arrived with counts. Someone who signs out later goes to the sign-in page.
  const [arrivedSignedIn] = useState(isAuthenticated);
  const [asGuest] = useState(!isAuthenticated && !['/login', '/register'].includes(pathname));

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
    ? <Failed tooMany={tooMany} mayStart={mayStart} onRetry={() => setAttempt((n) => Math.abs(n))} />
    : <Waking key={attempt} mayStart={mayStart} />;
}

/** One product a second and a half, so that the floor is full after about as long as the server usually needs. */
const PRODUCT_MS = 1_500;
/** By now it is clear that the server was asleep, so there is something to do meanwhile. */
const OFFER_MS = 5_000;
const STOCK: SceneItem[] = firstStock.map((item) => ({ ...item, incoming: 0, warehouse: item.warehouseName, category: '' }));
// Not in the order of the floor, so that it fills all over.
const ARRIVALS = [...firstStock].sort((a, b) => ((a.id * 7) % 32) - ((b.id * 7) % 32) || a.id - b.id);

/** The wait for the server: every new copy starts with the same stock, so it can already be brought in. */
function Waking({ mayStart }: { mayStart: boolean }) {
  const [passed, setPassed] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => setPassed(Date.now() - started), 250);
    return () => clearInterval(timer);
  }, []);
  const slow = passed >= SLOW_MS;
  const seconds = Math.floor(passed / 1000);
  const here = slow ? Math.min(ARRIVALS.length, 1 + Math.floor((passed - SLOW_MS) / PRODUCT_MS)) : 0;
  const latest = ARRIVALS[here - 1];

  const stacked = useMediaQuery('(max-width: 1100px)');
  const narrow = useMediaQuery('(max-width: 719px)');
  const arrived = useMemo(() => new Set(ARRIVALS.slice(0, here).map((item) => item.id)), [here]);
  const groups = useMemo(() => arrange(STOCK, 'warehouse', narrow), [narrow]);

  return (
    <Screen scene={<Scene items={STOCK} groups={groups} present={arrived} selectedId={latest?.id} narrow={narrow} headroom={narrow ? 350 : stacked ? 300 : 230} />}>
      <div role="status">
        <h1 className={styles.title}>{slow ? 'Waking up the demo server' : 'Opening the dashboard'}</h1>
        {slow && (
          <p className={styles.text}>
            It sleeps when nobody is using it. This usually takes under a minute, and the dashboard then opens by itself.
          </p>
        )}
      </div>
      {slow && <p className={styles.seconds}><b>{seconds} s</b> {here < ARRIVALS.length ? `${here} of ${ARRIVALS.length} products brought in` : 'Everything is in place. The server needs a little longer.'}</p>}
      {mayStart && passed >= OFFER_MS && <StartHere />}
      {latest && !stacked && (
        <div className={styles.arrival} aria-hidden="true">
          <Piece key={latest.sku} sku={latest.sku} width={104} className={styles.piece} />
          <p><b>{latest.name}</b>{latest.description}</p>
        </div>
      )}
    </Screen>
  );
}

function StartHere() {
  return (
    <div className={styles.start}>
      <button type="button" className={styles.retry} onClick={startInBrowser}>Start now in this browser</button>
      <p>With a saved copy of the same sample data, which stays in this browser. {NEEDS_SERVER}</p>
    </div>
  );
}

function Failed({ tooMany, mayStart, onRetry }: { tooMany: boolean; mayStart: boolean; onRetry: () => void }) {
  return (
    <Screen>
      <div role="alert">
        <h1 className={styles.title}>{tooMany ? 'The visit limit is reached' : 'The demo server is not answering'}</h1>
        <p className={styles.text}>
          {tooMany ? TOO_MANY_VISITS : 'It may be busy or restarting. Please try again in a few minutes.'}
        </p>
      </div>
      <button type="button" className={`${styles.retry} ${styles.again}`} onClick={onRetry}>Try again</button>
      {mayStart && <StartHere />}
    </Screen>
  );
}

function Screen({ scene, children }: { scene?: ReactNode; children: ReactNode }) {
  return (
    <main className={styles.page}>
      <p className={styles.strip}>Sample data. No account needed.</p>
      <div className={styles.brand}>LogisticsPulse</div>
      <div className={styles.floor}>
        {scene ?? <Scene items={[]} groups={[]} />}
        <div className={styles.words}>{children}</div>
      </div>
    </main>
  );
}

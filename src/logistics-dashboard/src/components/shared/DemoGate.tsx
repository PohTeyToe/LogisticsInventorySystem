import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { isAxiosError } from 'axios';
import client from '../../api/client';
import { useAuth } from '../../hooks/useAuth';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { DEMO, NEEDS_SERVER, SAMPLE, TOO_MANY_VISITS, startInBrowser } from '../../lib/demo';
import Scene from '../floor/Scene';
import { wasPlayed } from '../floor/past';
import { BEGINS, TITLE, lowestFirst, type SceneItem } from '../floor/plan';
import { isLow, wantsStillness } from '../floor/stack';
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

/** By now it is clear that the server was asleep, so there is something to do meanwhile. */
const OFFER_MS = 5_000;
const STOCK: SceneItem[] = firstStock.map((item) => ({ ...item, incoming: 0, ordered: 0, warehouse: item.warehouseName, category: '' }));

/** The wait for the server. Every new copy starts with the same stock, so the floor can already stand there. */
function Waking({ mayStart }: { mayStart: boolean }) {
  const [passed, setPassed] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => setPassed(Date.now() - started), 250);
    return () => clearInterval(timer);
  }, []);
  const slow = passed >= SLOW_MS;
  const stacked = useMediaQuery('(max-width: 1100px)');
  const narrow = useMediaQuery('(max-width: 719px)');
  const groups = useMemo(() => lowestFirst(STOCK).map((group) => ({ ...group, plain: true })), []); // In the order of today.
  const named = useMemo(() => new Set(STOCK.filter(isLow).map((i) => i.id)), []);
  const [stock] = useState(() => (wasPlayed() || wantsStillness() ? STOCK : STOCK.map((i) => ({ ...i, quantity: BEGINS[i.sku] ?? i.quantity }))));

  return (
    <Screen scene={<Scene items={stock} groups={groups} named={named} narrow={narrow} belt title={stacked ? undefined : TITLE} />}>
      <div role="status">
        <h1 className={styles.title}>{slow ? 'Waking up the demo server' : 'Opening the dashboard'}</h1>
        {slow && <p className={styles.text}>This usually takes under a minute. The dashboard then opens by itself.</p>}
      </div>
      {mayStart && passed >= OFFER_MS && <StartHere />}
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
        <div className={styles.scene}>{scene ?? <Scene items={[]} groups={[]} />}</div>
        <div className={styles.words}>{children}</div>
      </div>
    </main>
  );
}

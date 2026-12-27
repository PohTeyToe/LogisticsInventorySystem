import { useState, useEffect, useCallback, type ReactNode } from 'react';
import { Sun, Moon, Monitor, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import Header from '../components/layout/Header';
import Card from '../components/shared/Card';
import Piece from '../components/floor/Piece';
import { useAuth } from '../hooks/useAuth';
import { getPageSize, getRefreshInterval } from '../hooks/useSettings';
import useTheme from '../hooks/useTheme';
import { SAMPLE, workspaceName } from '../lib/demo';
import styles from './Settings.module.css';

/** Which product and how many of it. */
const PREVIEW: [sku: string, pieces: number][] = [['PPE-HLM-040', 4], ['STL-NUT-011', 5], ['CBL-ETH-003', 6], ['LBL-SHP-024', 3], ['CPR-WRE-002', 1]];

function Choice<T extends string | number>({ legend, value, options, onChange }: {
  legend: string; value: T; options: { value: T; label: string; icon?: ReactNode }[]; onChange: (value: T) => void;
}) {
  return (
    <fieldset className={styles.choice}>
      <legend>{legend}</legend>
      <div>
        {options.map((option) => (
          <button key={option.value} type="button" aria-pressed={value === option.value} onClick={() => onChange(option.value)}>{option.icon}{option.label}</button>
        ))}
      </div>
    </fieldset>
  );
}

export default function Settings() {
  const { user } = useAuth();
  const { theme, preference, setTheme } = useTheme();

  const [refreshInterval, setRefreshInterval] = useState(getRefreshInterval);
  const [pageSize, setPageSize] = useState(() => getPageSize());
  const [apiStatus, setApiStatus] = useState<'checking' | 'online' | 'offline'>(SAMPLE ? 'offline' : 'checking');

  const apiUrl = SAMPLE ? 'None. The data is in this browser.' : import.meta.env.DEV ? window.location.origin : import.meta.env.VITE_API_URL || 'http://localhost:7001';

  // Check API connectivity
  const checkApi = useCallback(async () => {
    if (SAMPLE) { setApiStatus('offline'); return; }
    setApiStatus('checking');
    try {
      const baseUrl = import.meta.env.DEV ? '' : (import.meta.env.VITE_API_URL || 'http://localhost:7001');
      const res = await fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(5000) });
      setApiStatus(res.ok ? 'online' : 'offline');
    } catch {
      setApiStatus('offline');
    }
  }, []);

  useEffect(() => {
    if (SAMPLE) return;
    let cancelled = false;
    const baseUrl = import.meta.env.DEV ? '' : (import.meta.env.VITE_API_URL || 'http://localhost:7001');
    fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(5000) })
      .then((res) => { if (!cancelled) setApiStatus(res.ok ? 'online' : 'offline'); })
      .catch(() => { if (!cancelled) setApiStatus('offline'); });
    return () => { cancelled = true; };
  }, []);

  return (
    <>
      <Header title="Settings" subtitle="Preferences & configuration" />
      <main className={styles.content}>
        <Card title="Appearance">
          <Choice legend="Theme" value={preference} onChange={setTheme} options={[
            { value: 'light', label: 'Light', icon: <Sun size={17} aria-hidden="true" /> },
            { value: 'dark', label: 'Dark', icon: <Moon size={17} aria-hidden="true" /> },
            { value: 'system', label: 'System', icon: <Monitor size={17} aria-hidden="true" /> },
          ]} />
          <div className={styles.preview} aria-hidden="true">
            {PREVIEW.map(([sku, pieces]) => <div key={sku}>{Array.from({ length: pieces }, (_, i) => <Piece key={i} sku={sku} width={52} />)}</div>)}
          </div>
          <p className={styles.note}>Current: {theme.charAt(0).toUpperCase() + theme.slice(1)}</p>
        </Card>

        <Card title="Data & Display">
          <Choice
            legend="Dashboard refresh" value={refreshInterval}
            options={[15, 30, 60, 0].map((seconds) => ({ value: seconds, label: seconds ? `${seconds}s` : 'Off' }))}
            onChange={(seconds) => {
              setRefreshInterval(seconds);
              localStorage.setItem('logistics-refresh-interval', seconds ? String(seconds) : 'off');
            }}
          />
          <Choice
            legend="Items per page" value={pageSize}
            options={[10, 20, 50, 100].map((rows) => ({ value: rows, label: String(rows) }))}
            onChange={(rows) => {
              setPageSize(rows);
              localStorage.setItem('logistics-page-size', String(rows));
            }}
          />
        </Card>

        <Card title="API Configuration">
          <dl className={styles.facts}>
            <div><dt>API URL</dt><dd>{apiUrl}</dd></div>
            <div><dt>Workspace</dt><dd>{workspaceName(user)}</dd></div>
            <div>
              <dt>Connectivity</dt>
              <dd className={styles.status} role="status">
                {SAMPLE ? 'Not in use. This page answers from saved sample data.'
                  : apiStatus === 'checking' ? 'Checking...'
                    : apiStatus === 'online' ? <><Wifi size={17} aria-hidden="true" /> Connected</>
                      : <><WifiOff size={17} aria-hidden="true" /> Unreachable</>}
                {!SAMPLE && <button type="button" onClick={checkApi} title="Retry" aria-label="Check the connection again"><RefreshCw size={16} aria-hidden="true" /></button>}
              </dd>
            </div>
          </dl>
        </Card>

        <Card title="About">
          <p className={styles.about}>LogisticsPulse</p>
          <dl className={styles.facts}>
            <div><dt>Version</dt><dd>1.0.0</dd></div>
            <div><dt>Frontend</dt><dd>React 19 + TypeScript + Vite</dd></div>
            <div><dt>Backend</dt><dd>ASP.NET Core 8 + Entity Framework</dd></div>
          </dl>
        </Card>
      </main>
    </>
  );
}

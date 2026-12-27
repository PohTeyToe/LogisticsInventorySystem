import { useState, useEffect, useCallback } from 'react';
import { Sun, Moon, Monitor, RefreshCw, Wifi, WifiOff, Info } from 'lucide-react';
import { SAMPLE } from '../lib/demo';
import Header from '../components/layout/Header';
import Card from '../components/shared/Card';
import StatusBadge from '../components/shared/StatusBadge';
import { useAuth } from '../hooks/useAuth';
import { getPageSize, getRefreshInterval } from '../hooks/useSettings';
import useTheme from '../hooks/useTheme';
import { workspaceName } from '../lib/demo';
import styles from './Settings.module.css';

export default function Settings() {
  const { user } = useAuth();
  const { theme, preference, setTheme } = useTheme();

  const [refreshInterval, setRefreshInterval] = useState(getRefreshInterval);
  const [pageSize, setPageSize] = useState(() => getPageSize());
  const [apiStatus, setApiStatus] = useState<'checking' | 'online' | 'offline'>(SAMPLE ? 'offline' : 'checking');

  const apiUrl = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? '(dev proxy)' : 'http://localhost:7001');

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
      <div className={styles.content}>
        <div className={styles.grid}>

          {/* Appearance */}
          <Card title="Appearance">
            <div className={styles.section}>
              <label className={styles.label}>Theme</label>
              <div className={styles.segmented}>
                {([
                  { value: 'dark', icon: <Moon size={14} />, label: 'Dark' },
                  { value: 'light', icon: <Sun size={14} />, label: 'Light' },
                  { value: 'system', icon: <Monitor size={14} />, label: 'System' },
                ] as const).map((opt) => (
                  <button
                    key={opt.value}
                    className={`${styles.segBtn} ${preference === opt.value ? styles.segActive : ''}`}
                    onClick={() => setTheme(opt.value)}
                  >
                    {opt.icon}
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className={styles.preview}>
                <div className={styles.previewCard} data-preview={theme}>
                  <div className={styles.previewHeader}>
                    <div className={styles.previewDot} style={{ background: 'var(--status-danger)' }} />
                    <div className={styles.previewDot} style={{ background: 'var(--amber)' }} />
                    <div className={styles.previewDot} style={{ background: 'var(--status-success)' }} />
                  </div>
                  <div className={styles.previewBody}>
                    <div className={styles.previewSidebar}>
                      <div className={styles.previewLine} style={{ width: '80%' }} />
                      <div className={styles.previewLine} style={{ width: '60%', opacity: 0.5 }} />
                      <div className={styles.previewLine} style={{ width: '70%', opacity: 0.5 }} />
                    </div>
                    <div className={styles.previewMain}>
                      <div className={styles.previewLine} style={{ width: '40%', height: 6 }} />
                      <div className={styles.previewKpis}>
                        <div className={styles.previewKpi} />
                        <div className={styles.previewKpi} />
                        <div className={styles.previewKpi} />
                      </div>
                    </div>
                  </div>
                </div>
                <span className={styles.previewLabel}>
                  Current: {theme.charAt(0).toUpperCase() + theme.slice(1)}
                </span>
              </div>
            </div>
          </Card>

          {/* Data & Display */}
          <Card title="Data & Display">
            <div className={styles.section}>
              <label className={styles.label}>Dashboard refresh</label>
              <div className={styles.segmented}>
                {[15, 30, 60, 0].map((seconds) => (
                  <button
                    key={seconds}
                    className={`${styles.segBtn} ${refreshInterval === seconds ? styles.segActive : ''}`}
                    onClick={() => {
                      setRefreshInterval(seconds);
                      localStorage.setItem('logistics-refresh-interval', seconds ? String(seconds) : 'off');
                    }}
                  >
                    {seconds ? `${seconds}s` : 'Off'}
                  </button>
                ))}
              </div>

              <label className={styles.label}>Items per page</label>
              <div className={styles.segmented}>
                {[10, 20, 50, 100].map((rows) => (
                  <button
                    key={rows}
                    className={`${styles.segBtn} ${pageSize === rows ? styles.segActive : ''}`}
                    onClick={() => {
                      setPageSize(rows);
                      localStorage.setItem('logistics-page-size', String(rows));
                    }}
                  >
                    {rows}
                  </button>
                ))}
              </div>
            </div>
          </Card>

          {/* API Configuration */}
          <Card title="API Configuration">
            <div className={styles.section}>
              <div className={styles.configRow}>
                <span className={styles.configLabel}>API URL</span>
                <code className={styles.configValue}>{apiUrl}</code>
              </div>
              <div className={styles.configRow}>
                <span className={styles.configLabel}>Workspace</span>
                <span className={styles.configValue}>{workspaceName(user)}</span>
              </div>
              <div className={styles.configRow}>
                <span className={styles.configLabel}>Connectivity</span>
                <div className={styles.statusWrap}>
                  {apiStatus === 'checking' && (
                    <span className={styles.statusChecking}>
                      <RefreshCw size={12} className={styles.spin} />
                      Checking...
                    </span>
                  )}
                  {apiStatus === 'online' && (
                    <StatusBadge variant="success">
                      <Wifi size={11} style={{ marginRight: 4, verticalAlign: -1 }} />
                      Connected
                    </StatusBadge>
                  )}
                  {apiStatus === 'offline' && (
                    <StatusBadge variant="danger">
                      <WifiOff size={11} style={{ marginRight: 4, verticalAlign: -1 }} />
                      Unreachable
                    </StatusBadge>
                  )}
                  <button className={styles.retryBtn} onClick={checkApi} title="Retry">
                    <RefreshCw size={12} />
                  </button>
                </div>
              </div>
            </div>
          </Card>

          {/* About */}
          <Card title="About">
            <div className={styles.section}>
              <div className={styles.aboutGrid}>
                <Info size={32} className={styles.aboutIcon} />
                <div>
                  <h3 className={styles.aboutTitle}>Logistics Inventory System</h3>
                  <div className={styles.aboutMeta}>
                    <div className={styles.configRow}>
                      <span className={styles.configLabel}>Version</span>
                      <code className={styles.configValue}>1.0.0</code>
                    </div>
                    <div className={styles.configRow}>
                      <span className={styles.configLabel}>Frontend</span>
                      <span className={styles.configValue}>React 19 + TypeScript + Vite</span>
                    </div>
                    <div className={styles.configRow}>
                      <span className={styles.configLabel}>Backend</span>
                      <span className={styles.configValue}>ASP.NET Core 8 + Entity Framework</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </Card>

        </div>
      </div>
    </>
  );
}

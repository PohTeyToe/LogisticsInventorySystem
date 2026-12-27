import { useNavigate, useOutletContext } from 'react-router-dom';
import { Settings, Search, Menu } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ConnectionStatus } from '../../hooks/useSignalR';
import styles from './Header.module.css';

/** What Layout offers to every page. Pages don't have to pass it on. */
export interface LayoutOffer {
  onSearchClick?: () => void;
  onMenuClick?: () => void;
  connection?: ConnectionStatus;
  notificationSlot?: ReactNode;
}

interface HeaderProps {
  title: string;
  subtitle?: string;
  /** The page has its own large heading, so this one is only for screen readers. */
  quiet?: boolean;
}

const CONNECTION_LABEL: Record<ConnectionStatus, string> = {
  connected: 'Live',
  connecting: 'Connecting',
  reconnecting: 'Reconnecting',
  disconnected: 'Offline',
  local: 'In this browser',
};

const isMac = typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(
  (navigator as { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform
);

export default function Header({ title, subtitle, quiet = false }: HeaderProps) {
  const navigate = useNavigate();
  // Null outside Layout.
  const layout = useOutletContext<LayoutOffer | null>();
  const openMenu = layout?.onMenuClick;
  const connection = layout?.connection;

  return (
    <header className={`${styles.header} ${quiet ? styles.quiet : ''}`}>
      <div className={styles.left}>
        {openMenu && (
          <button
            type="button"
            className={`${styles.btn} ${styles.menuBtn}`}
            title="Open menu"
            aria-label="Open menu"
            aria-haspopup="dialog"
            onClick={(e) => {
              // Safari doesn't focus a clicked button, and the menu gives focus back to whatever had it.
              e.currentTarget.focus();
              openMenu();
            }}
          >
            <Menu size={18} />
          </button>
        )}
        <div className={styles.titles}>
          {quiet && <span className={styles.brand} aria-hidden="true">LogisticsPulse</span>}
          <h1 className={styles.title}>{title}</h1>
          {subtitle && !quiet && <span className={styles.subtitle}>{subtitle}</span>}
        </div>
      </div>
      <div className={styles.right}>
        {connection && (
          <div className={`${styles.connection} ${styles[connection]}`} title={connection === 'local' ? 'Saved sample data, without the live server' : 'Live updates'}>
            {connection !== 'local' && <div className={styles.connectionDot} />}
            {CONNECTION_LABEL[connection]}
          </div>
        )}
        {subtitle && quiet && <span className={styles.subtitle}>{subtitle}</span>}
        {layout?.onSearchClick && (
          <button className={styles.searchWrap} onClick={layout.onSearchClick} type="button" aria-label="Search">
            <Search size={14} className={styles.searchIcon} />
            <span className={styles.searchPlaceholder}>Search pages and items</span>
            <kbd className={styles.kbd}>{isMac ? '\u2318K' : 'Ctrl+K'}</kbd>
          </button>
        )}
        {layout?.notificationSlot}
        <button className={`${styles.btn} ${styles.settingsBtn}`} title="Settings" onClick={() => navigate('/settings')}>
          <Settings size={16} />
        </button>
      </div>
    </header>
  );
}

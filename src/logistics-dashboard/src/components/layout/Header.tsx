import { useNavigate, useOutletContext } from 'react-router-dom';
import { Settings, Search, Menu } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ConnectionStatus } from '../../hooks/useSignalR';
import styles from './Header.module.css';

interface HeaderProps {
  title: string;
  /** Shows whether live updates are arriving. */
  connection?: ConnectionStatus;
  subtitle?: string;
  onSearchClick?: () => void;
  onMenuClick?: () => void;
  notificationSlot?: ReactNode;
}

const CONNECTION_LABEL: Record<ConnectionStatus, string> = {
  connected: 'Live',
  connecting: 'Connecting',
  reconnecting: 'Reconnecting',
  disconnected: 'Offline',
};

const isMac = typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(
  (navigator as { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform
);

export default function Header({ title, connection, subtitle, onSearchClick, onMenuClick, notificationSlot }: HeaderProps) {
  const navigate = useNavigate();
  // Layout offers its menu to every page, so pages don't have to pass it on. Null outside Layout.
  const layout = useOutletContext<{ onMenuClick?: () => void } | null>();
  const openMenu = onMenuClick ?? layout?.onMenuClick;

  return (
    <header className={styles.header}>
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
          <h1 className={styles.title}>{title}</h1>
          {connection && (
            <div className={`${styles.connection} ${styles[connection]}`} title="Live updates">
              <div className={styles.connectionDot} />
              {CONNECTION_LABEL[connection]}
            </div>
          )}
          {subtitle && (
            <span className={styles.subtitle}>{subtitle}</span>
          )}
        </div>
      </div>
      <div className={styles.right}>
        {onSearchClick ? (
          <button className={styles.searchWrap} onClick={onSearchClick} type="button">
            <Search size={14} className={styles.searchIcon} />
            <span className={styles.searchPlaceholder}>Search items, SKUs, orders...</span>
            <kbd className={styles.kbd}>{isMac ? '\u2318K' : 'Ctrl+K'}</kbd>
          </button>
        ) : (
          <div className={styles.searchWrap}>
            <Search size={14} className={styles.searchIcon} />
            <input
              type="text"
              className={styles.search}
              placeholder="Search items, SKUs, orders..."
            />
          </div>
        )}
        {notificationSlot}
        <button className={styles.btn} title="Settings" onClick={() => navigate('/settings')}>
          <Settings size={16} />
        </button>
      </div>
    </header>
  );
}

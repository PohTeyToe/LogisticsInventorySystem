import { useState, useEffect, useCallback } from 'react';
import PendingChanges from '../dock/PendingChanges';
import { bookKey } from '../dock/journal';
import { Outlet, useLocation } from 'react-router-dom';
import Sidebar from './Sidebar';
import { useCommandPalette } from '../../hooks/useCommandPalette';
import CommandPalette from '../shared/CommandPalette';
import KeyboardShortcuts from '../shared/KeyboardShortcuts';
import { useAuth } from '../../hooks/useAuth';
import { useDashboardLowStock, useDashboardMovements, useDashboardOrders } from '../../hooks/queries/useDashboardQueries';
import { NEW_COPY_KEY } from '../../lib/demo';
import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import { useNotifications } from '../../hooks/useNotifications';
import { useSignalRContext } from '../../hooks/useSignalRContext';
import type { LowStockAlert, PurchaseOrder, StockMovement } from '../../types';
import type { LayoutOffer } from './Header';
import Notes from './Notes';
import NotificationCenter from '../shared/NotificationCenter';
import styles from './Layout.module.css';

const NO_ALERTS: LowStockAlert[] = [];
const NO_ORDERS: PurchaseOrder[] = [];
const NO_MOVEMENTS: StockMovement[] = [];

export default function Layout() {
  const { user } = useAuth();
  const { isOpen, open, close } = useCommandPalette();
  const { data: lowStock = NO_ALERTS } = useDashboardLowStock();
  const { data: orders = NO_ORDERS } = useDashboardOrders();
  const { data: movements = NO_MOVEMENTS } = useDashboardMovements();
  const { status } = useSignalRContext();
  const { pathname } = useLocation();
  useLiveRefresh(pathname !== '/');
  const { notifications, markRead, markAllRead, dismissNotification } = useNotifications({ lowStock, orders, movements });
  const [replacesCopy] = useState(() => sessionStorage.getItem(NEW_COPY_KEY) !== null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const toggleShortcuts = useCallback(() => setShortcutsOpen((v) => !v), []);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      // Only trigger on '?' when not typing in an input
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.target as HTMLElement).isContentEditable) return;
      if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        toggleShortcuts();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleShortcuts]);

  // Said once. Loading the page again shows the usual line.
  useEffect(() => sessionStorage.removeItem(NEW_COPY_KEY), []);

  const offer: LayoutOffer = {
    navigation: pathname === '/' && !mobileNavOpen ? <Sidebar /> : null,
    onSearchClick: open,
    onMenuClick: () => setMobileNavOpen(true),
    connection: status,
    notificationSlot: <NotificationCenter notifications={notifications} onMarkRead={markRead} onMarkAllRead={markAllRead} onDismiss={dismissNotification} />,
  };

  return (
    <div className={`${styles.layout} ${user?.guest ? styles.withNote : ''}`}>
      <PendingChanges scope={bookKey(user)} />
      <a href="#main-content" className={styles.skipNav}>Skip to content</a>
      {user?.guest && pathname !== '/' && <Notes replacesCopy={replacesCopy} />}
      <Sidebar drawerOnly={pathname === '/'}
        mobileOpen={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
      />
      <div className={styles.mainArea} id="main-content" tabIndex={-1}>
        <Outlet context={offer} />
        {user?.guest && pathname === '/' && <Notes replacesCopy={replacesCopy} />}
        <CommandPalette open={isOpen} onClose={close} />
        <KeyboardShortcuts open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      </div>
    </div>
  );
}

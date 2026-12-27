import { useCallback, useEffect, useRef } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, BarChart3, Package, Tags, Warehouse as WarehouseIcon,
  Users, ClipboardList, ArrowUpDown, Upload, TrendingUp, Settings, History, LogIn, LogOut, X
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { useSignalRContext } from '../../hooks/useSignalRContext';
import { workspaceName } from '../../lib/demo';
import styles from './Sidebar.module.css';

const navGroups = [
  {
    title: 'Overview',
    items: [
      { to: '/', icon: LayoutDashboard, label: 'Dashboard' },
      { to: '/reports', icon: BarChart3, label: 'Reports' },
      { to: '/analytics', icon: TrendingUp, label: 'Analytics' },
    ],
  },
  {
    title: 'Inventory',
    items: [
      { to: '/inventory', icon: Package, label: 'Items' },
      { to: '/categories', icon: Tags, label: 'Categories' },
      { to: '/warehouses', icon: WarehouseIcon, label: 'Warehouses' },
    ],
  },
  {
    title: 'Procurement',
    items: [
      { to: '/suppliers', icon: Users, label: 'Suppliers' },
      { to: '/purchase-orders', icon: ClipboardList, label: 'Purchase Orders' },
      { to: '/stock-movements', icon: ArrowUpDown, label: 'Stock Movements' },
    ],
  },
  {
    title: 'Tools',
    items: [
      { to: '/import', icon: Upload, label: 'CSV Import' },
      { to: '/audit-log', icon: History, label: 'Audit Log' },
      { to: '/settings', icon: Settings, label: 'Settings' },
    ],
  },
];

/** What the bar at the top shows on a wide screen, in this order. The rest is under "More". */
const IN_BAR = ['/', '/inventory', '/stock-movements', '/purchase-orders', '/suppliers', '/warehouses'];
const allItems = navGroups.flatMap((group) => group.items);

interface SidebarProps {
  lowStockCount?: number;
  mobileOpen?: boolean;
  onClose?: () => void;
}

export default function Sidebar({ lowStockCount, mobileOpen, onClose }: SidebarProps) {
  const { user, logout } = useAuth();
  const { status } = useSignalRContext();
  const navigate = useNavigate();
  const { key: locationKey } = useLocation();
  const moreRef = useRef<HTMLDetailsElement>(null);
  const drawerRef = useRef<HTMLDialogElement>(null);
  const badgeCount = lowStockCount && lowStockCount > 0 ? lowStockCount : undefined;

  // For closes where the menu button is going away and can't take focus back: a new page or a wide screen.
  const leaveDrawer = useCallback(() => {
    if (!drawerRef.current?.open) return;
    drawerRef.current.close();
    document.getElementById('main-content')?.focus();
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    if (!drawerRef.current?.open) drawerRef.current?.showModal();
    // Same breakpoint as the stylesheets. The drawer only opens below it, so any change means it was crossed.
    const narrow = window.matchMedia('(max-width: 1024px)');
    narrow.addEventListener('change', leaveDrawer);
    return () => narrow.removeEventListener('change', leaveDrawer);
  }, [mobileOpen, leaveDrawer]);

  // Covers navigation that didn't come from a drawer link, such as the browser's back button.
  useEffect(leaveDrawer, [locationKey, leaveDrawer]);

  useEffect(() => { if (moreRef.current) moreRef.current.open = false; }, [locationKey]);
  useEffect(() => {
    const close = (e: Event) => {
      const more = moreRef.current;
      if (!more?.open || (e instanceof KeyboardEvent ? e.key !== 'Escape' : more.contains(e.target as Node))) return;
      more.open = false;
      if (e instanceof KeyboardEvent) more.querySelector('summary')?.focus();
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close); };
  }, []);

  function handleLogout() {
    logout();
    navigate('/login');
  }

  const navLink = (item: (typeof allItems)[number]) => {
    const itemBadge = item.to === '/inventory' ? badgeCount : undefined;
    return (
      <NavLink key={item.to} to={item.to} end={item.to === '/'} className={({ isActive }) => `${styles.navItem} ${isActive ? styles.active : ''}`} onClick={leaveDrawer}>
        <item.icon size={18} className={styles.navIcon} />
        {item.label}
        {itemBadge !== undefined && <span className={styles.navBadge} aria-label={`${itemBadge} low stock items`}>{itemBadge}</span>}
      </NavLink>
    );
  };
  const live = status === 'local' ? 'Saved in this browser' : status === 'connected' ? 'Live updates on' : status === 'disconnected' ? 'Live updates off' : 'Connecting...';

  const bar = (
    <aside className={styles.bar} aria-label="Main navigation">
      <NavLink to="/" className={styles.brandText}>LogisticsPulse</NavLink>
      <nav className={styles.barNav} aria-label="Site navigation">
        {IN_BAR.map((to) => navLink(allItems.find((item) => item.to === to)!))}
        <details className={styles.more} ref={moreRef}>
          <summary>More</summary>
          <div className={styles.moreList}>
            {allItems.filter((item) => !IN_BAR.includes(item.to)).map(navLink)}
            <div className={styles.moreFoot}>
              <p>{workspaceName(user)}. {live}.</p>
              {user && !user.guest && <p>{user.fullName || user.email}</p>}
              {user && <button type="button" onClick={() => (user.guest ? navigate('/login') : handleLogout())}>{user.guest ? 'Sign in' : 'Sign out'}</button>}
            </div>
          </div>
        </details>
      </nav>
    </aside>
  );

  const sidebarContent = (
    <aside className={styles.sidebar} aria-label="Main navigation">
      <div className={styles.brand}>
        <div className={styles.brandText}>LogisticsPulse</div>
        {mobileOpen && (
          <button type="button" className={styles.closeBtn} aria-label="Close menu" onClick={() => drawerRef.current?.close()}>
            <X size={18} />
          </button>
        )}
      </div>

      <div className={styles.workspace}>
        <div className={styles.workspaceLabel}>Workspace</div>
        <div className={styles.workspaceName}>{workspaceName(user)}</div>
      </div>

      <nav className={styles.nav} aria-label="Site navigation">
        {navGroups.map((group) => (
          <div key={group.title} className={styles.navGroup}>
            <div className={styles.navGroupTitle}>{group.title}</div>
            {group.items.map(navLink)}
          </div>
        ))}
      </nav>

      <div className={styles.footer}>
        {user && (
          <div className={styles.userSection}>
            <div className={styles.userAvatar}>
              {(user.fullName || user.email).charAt(0).toUpperCase()}
            </div>
            <div className={styles.userInfo}>
              <div className={styles.userName}>{user.fullName || user.email}</div>
              <div className={styles.userEmail}>{user.guest ? 'No account needed' : user.email}</div>
            </div>
            {user.guest ? (
              <button className={styles.logoutBtn} onClick={() => navigate('/login')} title="Sign in" aria-label="Sign in">
                <LogIn size={14} />
              </button>
            ) : (
              <button className={styles.logoutBtn} onClick={handleLogout} title="Sign out">
                <LogOut size={14} />
              </button>
            )}
          </div>
        )}
        <div className={styles.systemStatus}>
          <div className={`${styles.statusDot} ${status === 'connected' ? styles.connected : styles.disconnected}`} />
          {live}
        </div>
      </div>
    </aside>
  );

  if (mobileOpen) {
    return (
      <dialog
        ref={drawerRef}
        className={styles.drawer}
        aria-label="Menu"
        onClose={onClose}
        onClick={(e) => {
          // The sidebar fills the dialog, so only the backdrop is the dialog itself.
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        {sidebarContent}
      </dialog>
    );
  }

  return bar;
}

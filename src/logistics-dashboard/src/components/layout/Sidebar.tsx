import { useCallback, useEffect, useRef } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, BarChart3, Package, Tags, Warehouse as WarehouseIcon,
  Users, ClipboardList, ArrowUpDown, Upload, ChevronDown, TrendingUp, Settings, History, LogIn, LogOut, X
} from 'lucide-react';
import { getTenantId } from '../../api/client';
import { useAuth } from '../../hooks/useAuth';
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

interface SidebarProps {
  lowStockCount?: number;
  apiLatency?: number;
  apiConnected?: boolean;
  mobileOpen?: boolean;
  onClose?: () => void;
}

export default function Sidebar({ lowStockCount, apiLatency, apiConnected = true, mobileOpen, onClose }: SidebarProps) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { key: locationKey } = useLocation();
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

  function handleLogout() {
    logout();
    navigate('/login');
  }

  const sidebarContent = (
    <aside className={styles.sidebar} aria-label="Main navigation">
      <div className={styles.brand}>
        <div className={styles.brandIcon}>LP</div>
        <div className={styles.brandText}>
          Logistics<span>Pulse</span>
        </div>
        {mobileOpen && (
          <button type="button" className={styles.closeBtn} aria-label="Close menu" onClick={() => drawerRef.current?.close()}>
            <X size={18} />
          </button>
        )}
      </div>

      <div className={styles.tenantSwitcher}>
        <div className={styles.tenantLabel}>Organization</div>
        <div className={styles.tenantName}>
          {user?.guest ? 'Your demo copy' : `Tenant ${getTenantId()}`}
          <ChevronDown size={14} />
        </div>
      </div>

      <nav className={styles.nav} aria-label="Site navigation">
        {navGroups.map((group) => (
          <div key={group.title} className={styles.navGroup}>
            <div className={styles.navGroupTitle}>{group.title}</div>
            {group.items.map((item) => {
              const itemBadge = item.to === '/inventory' ? badgeCount : undefined;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  className={({ isActive }) =>
                    `${styles.navItem} ${isActive ? styles.active : ''}`
                  }
                  onClick={leaveDrawer}
                >
                  <item.icon size={18} className={styles.navIcon} />
                  {item.label}
                  {itemBadge !== undefined && itemBadge > 0 && (
                    <span className={styles.navBadge} aria-label={`${itemBadge} low stock items`}>{itemBadge}</span>
                  )}
                </NavLink>
              );
            })}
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
          <div className={`${styles.statusDot} ${apiConnected ? styles.connected : styles.disconnected}`} />
          {apiConnected ? `API Connected` : 'Disconnected'}
          {apiLatency !== undefined && ` · ${apiLatency}ms`}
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

  return sidebarContent;
}

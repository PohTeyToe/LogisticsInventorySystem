import { useState, useEffect, useCallback } from 'react';
import { Outlet } from 'react-router-dom';
import Sidebar from './Sidebar';
import { useCommandPalette } from '../../hooks/useCommandPalette';
import CommandPalette from '../shared/CommandPalette';
import KeyboardShortcuts from '../shared/KeyboardShortcuts';
import { useAuth } from '../../hooks/useAuth';
import { useDashboardLowStock } from '../../hooks/queries/useDashboardQueries';
import { NEW_COPY_KEY, startOver } from '../../lib/demo';
import styles from './Layout.module.css';

export default function Layout() {
  const { user } = useAuth();
  const { isOpen, open, close } = useCommandPalette();
  const { data: lowStock = [] } = useDashboardLowStock();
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

  return (
    <div className={`${styles.layout} ${user?.guest ? styles.withNote : ''}`}>
      <a href="#main-content" className={styles.skipNav}>Skip to content</a>
      {user?.guest && (
        <p className={styles.guestNote}>
          <span>
            {replacesCopy
              ? <><strong>Your earlier demo copy has ended.</strong> This is a new one, without your changes.</>
              : <><strong>Try anything.</strong> This is your own copy of the sample data.</>}
          </span>
          <button type="button" onClick={() => void startOver()}>Start over</button>
        </p>
      )}
      <Sidebar
        lowStockCount={lowStock.length}
        mobileOpen={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
      />
      <div className={styles.mainArea} id="main-content" tabIndex={-1}>
        <Outlet context={{ onSearchClick: open, onMenuClick: () => setMobileNavOpen(true) }} />
        <CommandPalette open={isOpen} onClose={close} />
        <KeyboardShortcuts open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      </div>
    </div>
  );
}

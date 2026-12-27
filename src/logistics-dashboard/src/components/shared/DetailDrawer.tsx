import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import styles from './DetailDrawer.module.css';

interface DetailDrawerProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  title: string;
  width?: number;
}

export default function DetailDrawer({ open, onClose, children, title, width = 480 }: DetailDrawerProps) {
  const id = useId();
  const drawer = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });

  // Takes the focus, keeps it while open, and gives it back.
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement;
    drawer.current?.focus({ preventScroll: true });
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { close.current(); return; }
      if (e.key !== 'Tab' || document.querySelector('dialog[open]')) return;
      const stops = [...(drawer.current?.querySelectorAll<HTMLElement>('a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]') ?? [])];
      const at = stops.indexOf(document.activeElement as HTMLElement);
      if (stops.length && (at < 0 || (e.shiftKey ? at === 0 : at === stops.length - 1))) {
        e.preventDefault();
        stops[e.shiftKey ? stops.length - 1 : 0].focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = '';
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, [open]);

  // On the body, or a page with layers of its own could cover it.
  return createPortal(
    <div className={`${styles.wrapper} ${open ? styles.open : ''}`}>
      <div className={styles.overlay} onClick={onClose} />
      <aside ref={drawer} className={styles.drawer} style={{ width }} role="dialog" aria-modal="true" aria-labelledby={id} aria-hidden={!open} tabIndex={-1}>
        <div className={styles.header}>
          <h2 id={id} className={styles.title}>{title}</h2>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Close drawer">
            <X size={20} />
          </button>
        </div>
        <div className={styles.content}>{children}</div>
      </aside>
    </div>,
    document.body,
  );
}

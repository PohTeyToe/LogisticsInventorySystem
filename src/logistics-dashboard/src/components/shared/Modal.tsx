import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import styles from './Modal.module.css';

interface ModalProps {
  title: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}

export default function Modal({ title, open, onClose, children, footer }: ModalProps) {
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);

  // Gives the focus back to what opened the dialog. The browser does that only for one that is closed,
  // and this one is taken away.
  const opener = useRef<Element | null>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    if (!dialog.open) {
      opener.current = document.activeElement;
      dialog.showModal();
    }
    return () => {
      // After this drawing, because the button that opened it can be off while the form is saving.
      setTimeout(() => {
        const before = opener.current;
        const lost = !document.activeElement || document.activeElement === document.body;
        if (lost && before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
      });
    };
  }, [open]);

  if (!open) return null;

  return (
    <dialog ref={dialogRef} className={styles.dialog} aria-labelledby={id} onClose={onClose}>
      <div className={styles.modal}>
        <div className={styles.header}>
          <h2 id={id} className={styles.title}>{title}</h2>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>
        <div className={styles.body}>{children}</div>
        {footer && <div className={styles.footer}>{footer}</div>}
      </div>
    </dialog>
  );
}

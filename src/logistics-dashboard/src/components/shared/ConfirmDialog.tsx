import { useEffect, useId, useRef } from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import styles from './ConfirmDialog.module.css';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  confirmDisabled?: boolean;
  cancelLabel?: string;
  variant?: 'danger' | 'warning';
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Delete',
  confirmDisabled = false,
  cancelLabel = 'Cancel',
  variant = 'danger',
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const id = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);

  // Afterwards the focus goes back to where it was, unless that is gone or something else inside the page has taken it.
  // Pressing beside the buttons leaves the focus on the area around the page, which counts as nothing.
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement;
    return () => {
      const now = document.activeElement;
      if (before instanceof HTMLElement && now !== before && now?.contains(before)) before.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      cancelRef.current?.focus();
    }
  }, [open, confirmDisabled]);

  useEffect(() => {
    if (!open) return;

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onCancel();
      } else if (e.key === 'Tab' && !document.querySelector('dialog[open]')) { // A native dialog on top keeps the focus itself.
        // The page behind can still take the focus. Go round the buttons that work instead, wherever the focus is now.
        const buttons = [cancelRef.current, confirmRef.current].filter((button) => button && !button.disabled);
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
        e.preventDefault();
        buttons[(at + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  const Icon = variant === 'danger' ? Trash2 : AlertTriangle;
  const iconStyle = variant === 'danger' ? styles.iconDanger : styles.iconWarning;
  const confirmStyle = variant === 'danger' ? styles.confirmBtnDanger : styles.confirmBtnWarning;

  return (
    <div
      className={styles.overlay}
      ref={overlayRef}
      onClick={(e) => {
        if (e.target === overlayRef.current) onCancel();
      }}
    >
      <div
        className={styles.card}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`${id}title`}
        aria-describedby={`${id}message`}
      >
        <div className={`${styles.iconCircle} ${iconStyle}`}>
          <Icon size={24} />
        </div>
        <div id={`${id}title`} className={styles.title}>{title}</div>
        <div id={`${id}message`} className={styles.message}>{message}</div>
        <div className={styles.actions}>
          <button ref={cancelRef} className={styles.cancelBtn} onClick={onCancel}>
            {cancelLabel}
          </button>
          <button ref={confirmRef} className={confirmStyle} onClick={onConfirm} disabled={confirmDisabled}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

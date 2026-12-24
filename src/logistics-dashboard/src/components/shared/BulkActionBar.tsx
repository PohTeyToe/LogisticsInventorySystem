import { Trash2, X } from 'lucide-react';
import styles from './BulkActionBar.module.css';

interface BulkActionBarProps {
  count: number;
  /** How many of them are not shown on the page. */
  hidden: number;
  /** The selected rows are being deleted. */
  busy?: boolean;
  /** Any delete is running, so the next one has to wait. */
  disabled: boolean;
  onDelete: () => void;
  onClear: () => void;
}

export default function BulkActionBar({ count, hidden, busy = false, disabled, onDelete, onClear }: BulkActionBarProps) {
  if (count === 0 && !busy) return null;

  return (
    <div className={styles.bar}>
      <span className={styles.count}>{count} item{count !== 1 ? 's' : ''} selected{hidden > 0 && `, ${hidden} not shown on this page`}</span>
      <div className={styles.actions}>
        <button className={styles.deleteBtn} onClick={onDelete} disabled={disabled}>
          <Trash2 size={14} />
          {busy ? 'Deleting…' : 'Delete Selected'}
        </button>
        <button className={styles.clearBtn} onClick={onClear} disabled={busy}>
          <X size={14} />
          Deselect All
        </button>
      </div>
    </div>
  );
}

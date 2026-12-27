import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Download, ChevronDown, FileText, FileSpreadsheet } from 'lucide-react';
import styles from './ExportDropdown.module.css';

interface ExportDropdownProps {
  onExportCsv: () => void;
  onExportPdf: () => void;
  disabled?: boolean;
}

export default function ExportDropdown({ onExportCsv, onExportPdf, disabled }: ExportDropdownProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    ref.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const handleClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [open]);

  const handleKeyDown = (e: KeyboardEvent) => {
    if (!open) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    } else if (e.key === 'Tab') {
      setOpen(false);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const entries = [...ref.current!.querySelectorAll<HTMLElement>('[role="menuitem"]')];
      const at = entries.indexOf(document.activeElement as HTMLElement);
      entries[(at + (e.key === 'ArrowDown' ? 1 : -1) + entries.length) % entries.length]?.focus();
    }
  };

  const choose = (action: () => void) => {
    setOpen(false);
    trigger.current?.focus();
    action();
  };

  return (
    <div className={styles.wrap} ref={ref} onKeyDown={handleKeyDown}>
      <button ref={trigger} type="button" className={styles.trigger} disabled={disabled} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Download size={16} aria-hidden="true" />
        Export
        <ChevronDown size={14} aria-hidden="true" className={open ? styles.chevronOpen : ''} />
      </button>
      {open && (
        <div className={styles.menu} role="menu">
          <button type="button" role="menuitem" className={styles.menuItem} onClick={() => choose(onExportCsv)}>
            <FileSpreadsheet size={16} aria-hidden="true" />
            Export CSV
          </button>
          <button type="button" role="menuitem" className={styles.menuItem} onClick={() => choose(onExportPdf)}>
            <FileText size={16} aria-hidden="true" />
            Export PDF
          </button>
        </div>
      )}
    </div>
  );
}

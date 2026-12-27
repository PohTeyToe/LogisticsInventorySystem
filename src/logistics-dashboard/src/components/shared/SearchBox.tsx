import { Search } from 'lucide-react';
import styles from './SearchBox.module.css';

export default function SearchBox({ placeholder, value, onChange }: { placeholder: string; value: string; onChange: (value: string) => void }) {
  return (
    <div className={styles.box}>
      <Search size={18} aria-hidden="true" />
      <input type="search" placeholder={placeholder} aria-label={placeholder.replace(/\.+$/, '')} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

import type { SortState } from '../../hooks/useTableSort';
import styles from '../../pages/CrudPage.module.css';

/** The heading of a column that sorts the table. */
export default function SortHead<K extends string>({ by, state, onToggle, children, className }: {
  by: K; state: SortState<K>; onToggle: (key: K) => void; children: string; className?: string;
}) {
  const on = state.key === by && state.direction;
  return (
    <th className={className} aria-sort={on ? (state.direction === 'asc' ? 'ascending' : 'descending') : undefined}>
      <button type="button" className={styles.sort} onClick={() => onToggle(by)}>
        {children}{on && <span aria-hidden="true">{state.direction === 'asc' ? ' ↑' : ' ↓'}</span>}
      </button>
    </th>
  );
}

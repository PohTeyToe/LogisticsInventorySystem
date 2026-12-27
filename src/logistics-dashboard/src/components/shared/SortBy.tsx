import type { SortState } from '../../hooks/useTableSort';
import styles from './SortBy.module.css';

interface SortByProps<K extends string> {
  state: SortState<K>;
  options: { key: K; label: string; up: string; down: string }[];
  onChange: (state: SortState<K>) => void;
  /** What the order of the API is. */
  first?: string;
}

/** For lists without a row of column headings. */
export default function SortBy<K extends string>({ state, options, onChange, first = 'Sort: latest first' }: SortByProps<K>) {
  return (
    <select
      className={styles.sort}
      aria-label="Sort"
      value={state.key && state.direction ? `${state.key} ${state.direction}` : ''}
      onChange={(e) => {
        const [key, direction] = e.target.value.split(' ') as [K, 'asc' | 'desc'];
        onChange(key ? { key, direction } : { key: null, direction: null });
      }}
    >
      <option value="">{first}</option>
      {options.flatMap(({ key, label, up, down }) => [
        <option key={`${key} asc`} value={`${key} asc`}>{label}: {up}</option>,
        <option key={`${key} desc`} value={`${key} desc`}>{label}: {down}</option>,
      ])}
    </select>
  );
}

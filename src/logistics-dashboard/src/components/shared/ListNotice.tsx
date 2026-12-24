import { useQueryClient, type QueryKey, type UseQueryResult } from '@tanstack/react-query';
import Button from './Button';
import styles from '../../pages/CrudPage.module.css';

interface ListNoticeProps {
  /** What the list holds, for example "stock movements". */
  name: string;
  query: UseQueryResult<unknown>;
  queryKey: QueryKey;
}

/** Says that a list is missing or may be out of date, and reads it again on request. Never repeats a write. */
export default function ListNotice({ name, query, queryKey }: ListNoticeProps) {
  const queryClient = useQueryClient();
  if (!query.isError && !query.isPaused) return null;

  const retry = async () => {
    // A read that another page left waiting for the connection would absorb the new one.
    if (query.isPaused) await queryClient.cancelQueries({ queryKey, exact: true });
    void query.refetch();
  };

  return (
    <div className={styles.notice}>
      {/* The key makes screen readers announce every failed attempt, not only the first. */}
      <p key={query.errorUpdateCount} role="alert">
        {query.data === undefined
          ? `Could not load ${name}. `
          : `Could not refresh ${name}. This list may be out of date. `}
        Do not repeat an entry until the list has loaded.
      </p>
      <Button disabled={query.isFetching} onClick={() => void retry()}>Try again</Button>
    </div>
  );
}

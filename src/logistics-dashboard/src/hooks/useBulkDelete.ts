import { useEffect, useState } from 'react';
import { matchMutation, onlineManager, useMutation, useMutationState, useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { describeWriteError } from '../utils/writeError';
import type { BulkSelectReturn } from './useBulkSelect';

interface Row {
  id: number;
  name: string;
}

interface Batch {
  rows: Row[];
  /** False for one row deleted on its own. */
  selected: boolean;
}

interface BulkDeleteOptions {
  /** Follows a count, e.g. "item(s)". */
  noun: string;
  /** The cached lists that hold the names of the selected rows. */
  listKey: QueryKey;
  remove: (id: number) => Promise<void>;
  /** Refreshes the views that show these rows. Runs once per batch, not once per row. */
  refresh: (queryClient: QueryClient) => void;
  addToast: (message: string, type: 'success' | 'danger') => void;
  /** The rows on the page now. The user is told how many selected rows are not among them. */
  shownIds?: number[];
}

interface Outcome extends Row {
  result: 'deleted' | 'gone' | 'refused' | 'unknown';
  reason?: string;
}

/** Never rejects, so that one failure does not hide the other results. */
async function attempt(remove: BulkDeleteOptions['remove'], row: Row): Promise<Outcome> {
  try {
    await remove(row.id);
    return { ...row, result: 'deleted' };
  } catch (err) {
    if (isAxiosError(err) && err.response?.status === 404) return { ...row, result: 'gone' };
    console.error(err);
    const reason = describeWriteError(err, 'The server refused the request.', '');
    return reason ? { ...row, result: 'refused', reason } : { ...row, result: 'unknown' };
  }
}

/**
 * Deletes the selected rows, or one row on its own, after a confirmation. One batch at a time.
 * `bar`, `dialog` and `rowDialog` are props, `problem` is for the page to show.
 */
export function useBulkDelete(bulk: BulkSelectReturn, { noun, listKey, remove, refresh, addToast, shownIds = [] }: BulkDeleteOptions) {
  const queryClient = useQueryClient();
  // One state for both dialogs, so that only one can be open.
  const [asking, setAsking] = useState<Row | 'selection' | null>(null);
  const row = asking === 'selection' ? null : asking;
  const [problem, setProblem] = useState('');

  // The key also finds a batch that was started before the page was left and opened again.
  const batch = { mutationKey: ['bulkDelete', noun] };
  const pending = useMutationState({
    filters: { ...batch, status: 'pending' },
    select: (mutation) => (mutation.state.variables as Batch).selected,
  });
  const running = pending.length > 0;
  const { mutate } = useMutation({
    ...batch,
    networkMode: 'always', // The default can hold a delete back and send it after reconnecting.
    mutationFn: ({ rows }: Batch) => Promise.all(rows.map((row) => attempt(remove, row))),
    onSettled: () => { refresh(queryClient); },
  });

  const report = (outcomes: Outcome[]) => {
    const having = (result: Outcome['result']) => outcomes.filter((o) => o.result === result);
    const names = (rows: Row[]) => rows.map((row) => row.name).join(', ');
    const subject = (rows: Row[], unit = '') => (outcomes.length === 1 ? `"${rows[0].name}"` : `${rows.length}${unit}`);
    const deleted = having('deleted');
    const gone = having('gone');
    const unknown = having('unknown');
    const refused = having('refused');

    setAsking(null);
    // Refused rows stay selected. Unknown ones must be checked and chosen again.
    bulk.deselect([...deleted, ...gone, ...unknown].map((o) => o.id));

    const done = [
      deleted.length > 0 && `${subject(deleted, ` ${noun}`)} deleted successfully`,
      gone.length > 0 && `${subject(gone)} already gone`,
    ].filter(Boolean).join(', ');
    if (unknown.length === 0 && refused.length === 0) {
      addToast(done, 'success');
      return;
    }
    const reasons = [...new Set(refused.map((o) => o.reason))].join(' / ');
    // Stays on the page: a message that disappears could lead to a blind retry.
    setProblem([
      done && `${done}.`,
      unknown.length > 0 && `${unknown.length} not confirmed and may already be deleted: ${names(unknown)}. Check the list before deleting again.`,
      refused.length > 0 && `${refused.length} not deleted: ${names(refused)}. ${reasons}`,
    ].filter(Boolean).join(' '));
    addToast(`${outcomes.length === 1 ? `"${outcomes[0].name}" needs` : 'Some deletes need'} checking. See above the list.`, 'danger');
  };

  // Listens to the cache, so that a page opened again during a batch still gets its result.
  useEffect(() => queryClient.getMutationCache().subscribe((event) => {
    if (event.type === 'updated' && event.action.type === 'success' && matchMutation(batch, event.mutation)) {
      report(event.action.data);
    }
  }));

  const start = (rows: Row[], selected: boolean) => {
    // Read from the cache, because `running` changes only after the next render.
    if (rows.length === 0 || queryClient.isMutating(batch) > 0) return;
    if (!onlineManager.isOnline()) {
      setAsking(null);
      // Not in `problem`, which may still name unconfirmed rows from the batch before.
      addToast('You are offline. Nothing was sent.', 'danger');
      return;
    }
    setProblem('');
    mutate({ rows, selected });
  };

  const startSelected = () => {
    // Look the names up now: the rows may be gone from the list when the result arrives.
    const cached = queryClient.getQueriesData<Row[] | { items: Row[] }>({ queryKey: listKey })
      .flatMap(([, list]) => (Array.isArray(list) ? list : list?.items ?? []));
    start([...bulk.selectedIds].map((id) => ({ id, name: cached.find((r) => r.id === id)?.name ?? `ID ${id}` })), true);
  };

  const hidden = [...bulk.selectedIds].filter((id) => !shownIds.includes(id)).length;

  const dialogProps = (question: string, confirmLabel: string) => ({
    message: running
      ? 'Deleting. Closing this message does not stop it.'
      : `Are you sure you want to delete ${question} This action cannot be undone.`,
    confirmLabel: running ? 'Deleting…' : confirmLabel,
    confirmDisabled: running,
    cancelLabel: running ? 'Close' : 'Cancel',
    onCancel: () => setAsking(null),
  });

  return {
    running,
    problem,
    dismissProblem: () => setProblem(''),
    /** Asks before deleting this row on its own, whatever is selected. */
    askRow: (rowToDelete: Row) => setAsking(rowToDelete),
    bar: {
      count: bulk.count,
      hidden,
      busy: pending.includes(true),
      disabled: running,
      onDelete: () => setAsking('selection'),
      onClear: bulk.clearSelection,
    },
    dialog: {
      open: asking === 'selection',
      onConfirm: startSelected,
      ...dialogProps(`${bulk.count} selected ${noun}?${hidden > 0 ? ` ${hidden} not shown on this page.` : ''}`, 'Delete All'),
    },
    rowDialog: {
      open: row !== null,
      onConfirm: () => { if (row) start([row], false); },
      ...dialogProps(`"${row?.name}"?`, 'Delete'),
    },
  };
}

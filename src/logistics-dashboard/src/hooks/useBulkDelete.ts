import { useEffect, useState } from 'react';
import { matchMutation, onlineManager, useIsMutating, useMutation, useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { describeWriteError } from '../utils/writeError';
import type { BulkSelectReturn } from './useBulkSelect';

interface Row {
  id: number;
  name: string;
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

/** Deletes the selected rows after a confirmation. `bar` and `dialog` are props, `problem` is for the page to show. */
export function useBulkDelete(bulk: BulkSelectReturn, { noun, listKey, remove, refresh, addToast }: BulkDeleteOptions) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState('');

  // The key also finds a batch that was started before the page was left and opened again.
  const batch = { mutationKey: ['bulkDelete', noun] };
  const running = useIsMutating(batch) > 0;
  const { mutate } = useMutation({
    ...batch,
    networkMode: 'always', // The default can hold a delete back and send it after reconnecting.
    mutationFn: (rows: Row[]) => Promise.all(rows.map((row) => attempt(remove, row))),
    onSettled: () => { refresh(queryClient); },
  });

  const report = (outcomes: Outcome[]) => {
    const having = (result: Outcome['result']) => outcomes.filter((o) => o.result === result);
    const names = (rows: Row[]) => rows.map((row) => row.name).join(', ');
    const deleted = having('deleted');
    const gone = having('gone');
    const unknown = having('unknown');
    const refused = having('refused');

    setOpen(false);
    // Refused rows stay selected. Unknown ones must be checked and chosen again.
    bulk.deselect([...deleted, ...gone, ...unknown].map((o) => o.id));

    const done = [
      deleted.length > 0 && `${deleted.length} ${noun} deleted successfully`,
      gone.length > 0 && `${gone.length} already gone`,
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
    addToast('Some deletes need checking. See above the list.', 'danger');
  };

  // Listens to the cache, so that a page opened again during a batch still gets its result.
  useEffect(() => queryClient.getMutationCache().subscribe((event) => {
    if (event.type === 'updated' && event.action.type === 'success' && matchMutation(batch, event.mutation)) {
      report(event.action.data);
    }
  }));

  const confirm = () => {
    // Read from the cache, because `running` changes only after the next render.
    if (bulk.count === 0 || queryClient.isMutating(batch) > 0) return;
    if (!onlineManager.isOnline()) {
      setOpen(false);
      // Not in `problem`, which may still name unconfirmed rows from the batch before.
      addToast('You are offline. Nothing was sent.', 'danger');
      return;
    }
    setProblem('');
    // Look the names up now: the rows may be gone from the list when the result arrives.
    const cached = queryClient.getQueriesData<Row[] | { items: Row[] }>({ queryKey: listKey })
      .flatMap(([, list]) => (Array.isArray(list) ? list : list?.items ?? []));
    mutate([...bulk.selectedIds].map((id) => ({ id, name: cached.find((row) => row.id === id)?.name ?? `ID ${id}` })));
  };

  return {
    running,
    problem,
    dismissProblem: () => setProblem(''),
    bar: {
      count: bulk.count,
      busy: running,
      onDelete: () => setOpen(true),
      onClear: bulk.clearSelection,
    },
    dialog: {
      open,
      message: running
        ? 'Deleting. Closing this message does not stop it.'
        : `Are you sure you want to delete ${bulk.count} selected ${noun}? This action cannot be undone.`,
      confirmLabel: running ? 'Deleting…' : 'Delete All',
      confirmDisabled: running,
      cancelLabel: running ? 'Close' : 'Cancel',
      onConfirm: confirm,
      onCancel: () => setOpen(false),
    },
  };
}

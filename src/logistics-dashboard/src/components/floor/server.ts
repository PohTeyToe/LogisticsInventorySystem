import { isAxiosError } from 'axios';
import { getPurchaseOrder } from '../../api/purchaseOrders';
import type { PurchaseOrderStatus } from '../../types';
import { describeWriteError, isUnconfirmed } from '../../utils/writeError';
import { NEXT_STATUS, UNCONFIRMED } from './orders';

/**
 * What the floor does with an order that it knows by its number. When a step fails, the server is asked how the order is now,
 * and only then is there a sentence about it. Nothing here goes by what the page believed.
 */
type Move = (step: { id: number; status: PurchaseOrderStatus }) => Promise<unknown>;

/** How the order is at this moment. Nothing when there is no answer. */
const ask = (id: number): Promise<PurchaseOrderStatus | 'Deleted' | undefined> => getPurchaseOrder(id).then(({ status }) => status, (e) => (isAxiosError(e) && e.response?.status === 404 ? 'Deleted' : undefined));

/** What went wrong, or nothing when the order is cancelled. */
export async function cancelOrder(id: number, move: Move): Promise<string> {
  try {
    await move({ id, status: 'Cancelled' });
    return '';
  } catch (e) {
    const now = await ask(id);
    if (now === 'Cancelled' || now === 'Deleted') return '';
    if (!now) return UNCONFIRMED;
    if (now === 'Delivered') return 'The order is already delivered, so it was not cancelled.';
    return isUnconfirmed(e) ? 'The server did not answer, and the order is not cancelled.' : describeWriteError(e, 'The order was not cancelled.', '');
  }
}

/** Takes an order through all the steps that are left, from where the server says it is, and says how far it came. */
export async function bringOrder(id: number, move: Move, onLast: () => void): Promise<{ status?: PurchaseOrderStatus | 'Deleted'; problem?: string; /** This page has seen its last step itself. */ seen?: boolean }> {
  let seen = false;
  let status = await ask(id);
  for (;;) {
    if (!status) return { problem: UNCONFIRMED };
    if (status === 'Deleted' || status === 'Cancelled') return { status, problem: `The order was ${status.toLowerCase()} somewhere else, so nothing comes.` };
    const next: PurchaseOrderStatus | undefined = NEXT_STATUS[status];
    if (!next) return { status, seen };
    if (next === 'Delivered') onLast();
    try {
      await move({ id, status: next });
      status = next;
      seen = true;
    } catch (e) {
      const now = await ask(id); // It may have gone through all the same, or somebody else has done it.
      if (now === status) return { status, problem: `The order is ${status === 'Pending' ? 'still pending' : `${status.toLowerCase()} so far`}. ${describeWriteError(e, 'The server refused the next step.', 'The next step did not go through.')}` };
      status = now;
      seen = false;
    }
  }
}

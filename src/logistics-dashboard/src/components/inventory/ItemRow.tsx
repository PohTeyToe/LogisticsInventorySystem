import { memo, useEffect, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { Edit3, Eye, Trash2 } from 'lucide-react';
import { getInventoryItem } from '../../api/inventory';
import { useUpdateInventoryItem } from '../../hooks/queries/useInventoryQueries';
import { formatCurrency } from '../../hooks/useSettings';
import { wholeNumber, wholeProblem } from '../../utils/numbers';
import { describeWriteError } from '../../utils/writeError';
import type { InventoryItem } from '../../types';
import Button from '../shared/Button';
import StatusBadge from '../shared/StatusBadge';
import Gauge from '../floor/Gauge';
import Piece from '../floor/Piece';
import { isLow } from '../floor/stack';
import styles from './ItemRow.module.css';

interface ItemRowProps {
  item: InventoryItem;
  incoming: number;
  selected: boolean;
  /** The full form is saving. */
  saving: boolean;
  deleting: boolean;
  onToggle: () => void;
  onOpen: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onSaved: (message: string) => void;
}

const n = (value: number) => value.toLocaleString();

/** One product. A click on its count changes it in place, and the bar shows at once where the new count leaves it. */
export default memo(function ItemRow({ item, incoming, selected, saving, deleting, onToggle, onOpen, onEdit, onDelete, onSaved }: ItemRowProps) {
  const [count, setCount] = useState<{ text: string; from: number }>();
  const [problem, setProblem] = useState('');
  const update = useUpdateInventoryItem();
  const busy = useRef(false); // The page shows only a moment later that a save is on its way.
  const input = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const counting = count !== undefined;

  useEffect(() => { if (counting) input.current?.select(); }, [counting]);

  const typed = count ? wholeNumber(count.text) : NaN;
  const wrong = counting ? wholeProblem(typed) : '';
  const valid = !wrong;
  const quantity = counting && valid ? typed : item.quantity;
  const spare = quantity - item.reorderLevel;
  const low = isLow({ quantity, reorderLevel: item.reorderLevel });

  const close = () => {
    setCount(undefined);
    setProblem('');
    requestAnimationFrame(() => opener.current?.focus());
  };
  const step = (by: number) => setCount((c) => c && { ...c, text: String(Math.max(0, (valid ? typed : c.from) + by)) });

  const save = async () => {
    if (!count || !valid || busy.current) return;
    if (typed === count.from) { close(); return; }
    setProblem('');
    busy.current = true;
    try {
      await update.mutateAsync({ id: item.id, item: { quantity: typed, expectedQuantity: count.from } });
      onSaved(`${item.name}: ${n(count.from)} changed to ${n(typed)}`);
      close();
    } catch (error) {
      if (isAxiosError(error) && error.response?.status === 409) {
        const current = await getInventoryItem(item.id).catch(() => null);
        if (current) setCount((c) => c && { ...c, from: current.quantity });
        setProblem(current ? `Not saved. The stock moved from ${n(count.from)} to ${n(current.quantity)} meanwhile. Check your count, then save again.` : 'Not saved: the stock moved meanwhile. Try again.');
      } else {
        setProblem(describeWriteError(error, 'Not saved. Check the count.', 'No answer from the server. Check the count before you save again.'));
      }
    } finally {
      busy.current = false;
    }
  };

  const stay = { onClick: (e: React.MouseEvent) => e.stopPropagation() };

  return (
    <tr className={`${styles.row} ${selected ? styles.picked : ''} ${counting ? styles.counting : ''}`} onClick={counting ? undefined : onOpen}>
      <td className={styles.check} {...stay}>
        <input type="checkbox" checked={selected} onChange={onToggle} aria-label={`Select ${item.name}`} />
      </td>
      <td className={styles.picture}><Piece sku={item.sku} width={50} /></td>
      <td className={styles.name}>
        <b>{item.name}</b>
        <span>{item.sku}<i>, {item.warehouseName}</i></span>
      </td>
      <td className={styles.place}>
        <span>{item.warehouseName}</span>
        <span>{item.categoryName}</span>
      </td>
      <td className={styles.level}>
        <Gauge sku={item.sku} quantity={quantity} reorderLevel={item.reorderLevel} incoming={incoming} />
        <span className={styles.under}>
          {counting && valid
            ? spare > 0 ? `${n(spare)} above the reorder level` : spare === 0 ? 'At the reorder level' : `${n(-spare)} below the reorder level`
            : `Reorder at ${n(item.reorderLevel)}`}
          {incoming > 0 && `, ${n(incoming)} on order`}
        </span>
      </td>
      <td className={styles.quantity} {...stay}>
        {counting ? (
          <form
            className={styles.stepper}
            onSubmit={(e) => { e.preventDefault(); void save(); }}
            onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }}
          >
            <button type="button" onClick={() => step(-1)} aria-label="One less">−</button>
            <input ref={input} inputMode="numeric" value={count.text} aria-label={`Quantity of ${item.name}`} aria-invalid={!valid} onChange={(e) => setCount({ ...count, text: e.target.value })} />
            <button type="button" onClick={() => step(1)} aria-label="One more">+</button>
          </form>
        ) : (
          <button
            type="button"
            ref={opener}
            className={`${styles.count} ${low ? styles.low : ''}`}
            onClick={() => setCount({ text: String(item.quantity), from: item.quantity })}
            aria-label={`Change quantity of ${item.name}, now ${n(item.quantity)}`}
          >
            {n(item.quantity)}
          </button>
        )}
      </td>
      {counting ? (
        <td className={styles.confirm} colSpan={4} {...stay}>
          <Button variant="primary" onClick={() => void save()} disabled={!valid || update.isPending}>{update.isPending ? 'Saving' : 'Save'}</Button>
          <Button onClick={close}>Cancel</Button>
          {(problem || wrong) && <p role="alert">{wrong || problem}</p>}
        </td>
      ) : (
        <>
          <td className={styles.money}>{formatCurrency(item.unitPrice, 2)}</td>
          <td className={`${styles.money} ${styles.value}`}>{formatCurrency(item.quantity * item.unitPrice, 2)}</td>
          <td className={styles.status}>{low ? <StatusBadge variant="danger">Low Stock</StatusBadge> : <StatusBadge variant="success">In Stock</StatusBadge>}</td>
          <td className={styles.actions} {...stay}>
            <button type="button" onClick={onOpen} title="View"><Eye size={16} /></button>
            <button type="button" onClick={onEdit} disabled={saving} title="Edit"><Edit3 size={16} /></button>
            <button type="button" onClick={onDelete} disabled={deleting} title="Delete"><Trash2 size={16} /></button>
          </td>
        </>
      )}
    </tr>
  );
});

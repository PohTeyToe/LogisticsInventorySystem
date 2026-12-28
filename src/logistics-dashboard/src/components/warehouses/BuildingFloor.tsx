import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDashboardOrders } from '../../hooks/queries/useDashboardQueries';
import { useAllInventoryItems } from '../../hooks/queries/useInventoryQueries';
import { useTransferStock } from '../../hooks/queries/useStockMovementQueries';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useKeepFocus } from '../../hooks/useKeepFocus';
import { fullness, unitsByWarehouse } from '../../utils/fullness';
import { describeWriteError } from '../../utils/writeError';
import type { InventoryItem, Warehouse } from '../../types';
import Button from '../shared/Button';
import EmptySpot from '../shared/EmptySpot';
import Piece from '../floor/Piece';
import RestList from '../floor/RestList';
import WarehouseStacks from './WarehouseStacks';
import { unitsOnOrder } from '../floor/orders';
import { byCategory, lowestFirst, standsOnFloor, toSceneItem } from '../floor/plan';
import { useCarry } from './useCarry';
import styles from './BuildingFloor.module.css';

const LABEL = { width: 668, height: 118 };
/** The heading, and under it what was moved last. */
const TITLE = { share: 0.42, height: 168 };
const n = (value: number) => value.toLocaleString();

/** Where the focus goes when the button that had it is gone. */
const NEXT = ['[data-back]', '[data-rest]'];

interface Moved { item: InventoryItem; from: Warehouse; to: Warehouse }

/** The stock of one building. A stack goes to another one as a whole, because a SKU has one place. */
export default function BuildingFloor({ warehouse, warehouses }: { warehouse: Warehouse; warehouses: Warehouse[] }) {
  const query = useAllInventoryItems();
  const { data: orders } = useDashboardOrders();
  const transfer = useTransferStock();
  const narrow = useMediaQuery('(max-width: 719px)');
  const stacked = useMediaQuery('(max-width: 1100px)');
  const finger = useMediaQuery('(pointer: coarse)');
  const [picked, setPicked] = useState<number>();
  const [target, setTarget] = useState<number>();
  const [moved, setMoved] = useState<Moved>();
  const [problem, setProblem] = useState('');
  const [listOpen, setListOpen] = useState(false);

  const stock = useMemo(() => query.data?.rows ?? [], [query.data]);
  const onOrder = useMemo(() => unitsOnOrder(orders ?? []), [orders]);
  const all = useMemo(() => stock.filter((i) => i.warehouseName === warehouse.name).map((i) => toSceneItem(i, onOrder)), [stock, onOrder, warehouse.name]);
  const needed = standsOnFloor(all);
  if (picked) needed.add(picked);
  const shown = all.filter((i) => needed.has(i.id));
  const rest = all.length - shown.length;
  const members = shown.map((i) => i.id).join();
  // The places stay as they were given out while counts change.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const groups = useMemo(() => (narrow ? lowestFirst : byCategory)(shown).map((group) => ({ ...group, plain: narrow })), [members, narrow]);
  const block = useMemo(() => (rest ? { count: rest, onOpen: () => setListOpen(true) } : undefined), [rest]);

  const chosen = stock.find((i) => i.id === picked && i.warehouseName === warehouse.name) ?? stock.find((i) => i.id === shown[0]?.id);
  const others = warehouses.filter((w) => w.id !== warehouse.id);
  const to = others.find((w) => w.id === target) ?? others[0];

  const held = useMemo(() => unitsByWarehouse(stock), [stock]);
  const full = (w: Warehouse, added = 0) => fullness(w, query.data && (held.get(w.name) ?? 0) + added);

  const busy = useRef(false); // The page shows only a moment later that a move is on its way.
  const area = useRef<HTMLElement>(null);
  useKeepFocus(area, NEXT);
  // The Move button is for the next product now, and a second press must not send that away too.
  useEffect(() => { if (moved && document.activeElement?.matches('[data-move]')) area.current?.querySelector<HTMLElement>('[data-back]')?.focus({ preventScroll: true }); }, [moved]);
  const move = async (item: InventoryItem | undefined, from: Warehouse, destination: Warehouse | undefined) => {
    if (!item || !destination || from.id === destination.id || busy.current) return;
    setProblem('');
    if (item.quantity === 0) { setMoved(undefined); setProblem(`${item.name} has nothing left to move.`); return; }
    busy.current = true;
    try {
      await transfer.mutateAsync({ sourceWarehouseId: from.id, destinationWarehouseId: destination.id, inventoryItemId: item.id, quantity: item.quantity });
      setMoved({ item, from, to: destination });
      return true;
    } catch (error) {
      setMoved(undefined);
      setProblem(describeWriteError(error, 'Not moved. Check the stock and try again.', 'No answer from the server. Check where the stock is before you move it again.'));
    } finally {
      busy.current = false;
    }
  };
  const { carried, onLift } = useCarry((id, bay) => void move(stock.find((i) => i.id === id), warehouse, warehouses.find((w) => w.id === bay)));
  const inHand = carried && stock.find((i) => i.id === carried.id);

  return (
    <section ref={area} className={styles.building} aria-labelledby="building-title">
      <div className={styles.head}>
        <h2 id="building-title" tabIndex={-1} data-rest>Inside {warehouse.name}</h2>
        <p>
          {query.isPending ? 'Bringing in the stock.' : query.isLoadingError ? 'The stock could not be loaded.' : `${all.length} ${all.length === 1 ? 'product' : 'products'}. `}
          {all.length > 0 && others.length > 0 && (finger
            ? <> Tap a stack, then drag it by its name to another building.</>
            : <> Drag a stack to move it to another building.</>)}
        </p>
        <div role="status" className={styles.said}>
          {moved && (
            <>
              <p><b>{n(moved.item.quantity)} {moved.item.name}</b> moved to {moved.to.name}.</p>
              <Button data-back aria-busy={transfer.isPending} onClick={() => void move(moved.item, moved.to, moved.from)}>Move it back</Button>
            </>
          )}
        </div>
        {problem && <p role="alert" className={styles.problem}>{problem}</p>}
      </div>
      <div className={styles.scene}>
        <WarehouseStacks items={shown} groups={groups} rest={block} narrow={narrow} selectedId={chosen?.id} onSelect={setPicked} onLift={others.length ? onLift : undefined} headroom={stacked ? 40 : 140} label={stacked ? undefined : LABEL} title={stacked ? undefined : TITLE} />
        {query.data && all.length === 0 && (
          <div className={styles.none}><EmptySpot /><p>This building is empty.{others.length > 0 && ' Open another one and move a stack here.'}</p></div>
        )}
      </div>
      {chosen && (
        <form className={styles.label} aria-label="Move the chosen product" onSubmit={(e) => { e.preventDefault(); void move(chosen, warehouse, to); }}>
          <div className={styles.what}>
            <Piece sku={chosen.sku} width={60} />
            <div><h3>{chosen.name}</h3><p>{chosen.sku}, {chosen.categoryName}</p></div>
          </div>
          <dl>
            <div className={chosen.quantity <= chosen.reorderLevel ? styles.low : ''}><dt>In stock</dt><dd>{n(chosen.quantity)}</dd></div>
            <div><dt>Reorder at</dt><dd>{n(chosen.reorderLevel)}</dd></div>
          </dl>
          {to && (
            <div className={styles.move}>
              <label>
                <span>Move all {n(chosen.quantity)} to</span>
                <select value={to.id} onChange={(e) => setTarget(Number(e.target.value))}>
                  {others.map((w) => <option key={w.id} value={w.id}>{w.name}, {full(w).label.toLowerCase()}</option>)}
                </select>
              </label>
              <button type="submit" data-move aria-busy={transfer.isPending} aria-disabled={chosen.quantity === 0}>{transfer.isPending ? 'Moving' : 'Move'}</button>
            </div>
          )}
        </form>
      )}
      <RestList open={listOpen} items={all.filter((i) => !needed.has(i.id))} onClose={() => setListOpen(false)} onPick={(id) => { setPicked(id); setListOpen(false); }} />
      {carried && inHand && createPortal(
        <>
          <div className={styles.bays}>
            {others.map((w) => (
              <div key={w.id} data-bay={w.id} className={carried.over === w.id ? styles.over : ''}>
                <b>{w.name}</b>
                <span>{full(w).label}{carried.over === w.id && ` → ${full(w, inHand.quantity).label}`}</span>
                {carried.over === w.id && <i><Piece sku={inHand.sku} width={44} />+{n(inHand.quantity)}</i>}
              </div>
            ))}
          </div>
          <div className={`${styles.hand} ${carried.over ? styles.down : ''}`} style={{ transform: `translate(${carried.x}px, ${carried.y}px)` }}>
            {[0, 1, 2].map((i) => <Piece key={i} sku={inHand.sku} width={52} />)}
            <b>{n(inHand.quantity)}</b>
          </div>
        </>, document.body)}
    </section>
  );
}

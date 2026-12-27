import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useDashboardOrders, useDashboardWarehouses } from '../../hooks/queries/useDashboardQueries';
import { getRefreshInterval } from '../../hooks/useSettings';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useReportState } from '../../utils/reportState';
import type { InventoryItem } from '../../types';
import ItemLabel from './ItemLabel';
import Scene from './Scene';
import { unitsOnOrder } from './orders';
import { isLow, levels } from './stack';
import { useFloorStock } from './useFloorStock';
import styles from './Floor.module.css';

type Arrangement = 'warehouseName' | 'categoryName';

const inWords = (n: number) => ['None', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'][n] ?? String(n);

/** The first screen: the whole stock on one floor, with the yellow up to the reorder level. */
export default function Floor({ onChange }: { onChange?: () => void }) {
  const { query, items, change, error } = useFloorStock(getRefreshInterval() * 1000);
  const { data: orders } = useDashboardOrders();
  const { data: warehouses } = useDashboardWarehouses();
  const stacked = useMediaQuery('(max-width: 1100px)');
  const { gap, outdated } = useReportState(query);
  const [arrangement, setArrangement] = useState<Arrangement>('warehouseName');
  const [picked, setPicked] = useState<number>();
  const [pulled, setPulled] = useState<{ id: number; quantity: number }>();

  const onOrder = useMemo(() => unitsOnOrder(orders ?? []), [orders]);
  // Starts at the stack that is closest to the yellow without being in it.
  const suggested = items?.filter((i) => !isLow(i) && !onOrder.has(i.sku)).sort((a, b) => levels(a.quantity, a.reorderLevel) - levels(b.quantity, b.reorderLevel))[0];
  const [start, setStart] = useState<number>();
  if (start === undefined && items && orders) setStart((suggested ?? items[0])?.id ?? 0);
  const chosen = items?.find((i) => i.id === (picked ?? start));

  const shown = useMemo(() => items?.map((i) => ({
    id: i.id, sku: i.sku, name: i.name, reorderLevel: i.reorderLevel, incoming: onOrder.get(i.sku) ?? 0,
    quantity: pulled?.id === i.id ? pulled.quantity : i.quantity,
    group: i[arrangement] || 'Not assigned',
  })) ?? [], [items, onOrder, pulled, arrangement]);

  const groups = useMemo(() => {
    const names = [...new Set([...(arrangement === 'warehouseName' ? warehouses ?? [] : []).map((w) => w.name), ...shown.map((i) => i.group)])];
    const size = (name: string) => shown.filter((i) => i.group === name).length;
    // Warehouses by size. Categories so that the lowest stand on the left, under the heading, and what is mostly on order on the right.
    const tallest = (name: string, orders: number) => Math.max(...shown.filter((i) => i.group === name).map((i) => levels(i.quantity + i.incoming * orders, i.reorderLevel)));
    const present = names.filter(size).sort((a, b) => (arrangement === 'warehouseName' ? size(b) - size(a) : tallest(a, 1) - tallest(b, 1)));
    if (arrangement === 'categoryName') {
      const right = present.splice(Math.floor(present.length / 2));
      present.push(...right.sort((a, b) => tallest(b, 0) - tallest(a, 0)));
    }
    return present.map((name) => {
      const warehouse = arrangement === 'warehouseName' ? warehouses?.find((w) => w.name === name) : undefined;
      return { name, note: warehouse && `${Math.round(warehouse.utilizationPercentage || 0)}% full` };
    });
  }, [arrangement, shown, warehouses]);

  const low = shown.filter(isLow);
  const covered = low.filter((i) => i.incoming).length;

  const save = (item: InventoryItem, by: number) => { onChange?.(); void change(item, by); };
  // Letting go of a stack saves the difference as one movement.
  const release = (id: number) => {
    const item = items?.find((i) => i.id === id);
    if (item && pulled?.id === id) save(item, pulled.quantity - item.quantity);
    setPulled(undefined);
  };


  return (
    <section className={styles.floor} aria-labelledby="floor-title">
      <div className={styles.head}>
        <h2 id="floor-title">Keep every stack out of the yellow.</h2>
        {items && items.length > 0 && (
          <p role="status">
            <b>{low.length === 0 ? 'No stack' : low.length === 1 ? '1 stack' : `${low.length} stacks`} of {shown.length}</b>
            {low.length === 1 ? ' needs' : ' need'} reordering now.{covered > 0 && ` ${inWords(covered)} ${covered === 1 ? 'has' : 'have'} an order on the way.`}
            {outdated && ' These counts may be out of date.'}
          </p>
        )}
        {items?.length === 0 && <p>There is nothing on the floor yet. <Link to="/inventory">Add the first product</Link></p>}
        {gap && <p role="status">{gap === 'Loading' ? 'Bringing in the stock.' : gap === 'Unavailable' ? 'The stock could not be loaded.' : 'The stock comes in when the connection is back.'} {gap === 'Unavailable' && <button type="button" className={styles.retry} onClick={() => void query.refetch()}>Try again</button>}</p>}
        {items && items.length > 0 && (
          <div className={styles.sort} role="group" aria-label="Arrange the stacks">
            {([['warehouseName', 'By warehouse'], ['categoryName', 'By category']] as const).map(([key, label]) => (
              <button key={key} type="button" aria-pressed={arrangement === key} onClick={() => setArrangement(key)}>{label}</button>
            ))}
            <span className={styles.key}><i /> On order</span>
          </div>
        )}
      </div>
      <div className={styles.scene}>
        <Scene items={shown} groups={groups} selectedId={chosen?.id} draggingId={pulled?.id} onSelect={setPicked} onPull={(id, quantity) => setPulled({ id, quantity })} onRelease={release} headroom={stacked ? 30 : 168} />
      </div>
      {chosen && items && (
        <div className={styles.label}>
          <ItemLabel
            item={pulled?.id === chosen.id ? { ...chosen, quantity: pulled.quantity } : chosen}
            items={items}
            orders={orders ?? []}
            error={error?.id === chosen.id ? error.message : undefined}
            onChange={(by) => save(chosen, Math.max(by, -chosen.quantity))}
          />
        </div>
      )}
    </section>
  );
}

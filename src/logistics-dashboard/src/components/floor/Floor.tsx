import { useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import { useDashboardOrders, useDashboardWarehouses } from '../../hooks/queries/useDashboardQueries';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { getRefreshInterval } from '../../hooks/useSettings';
import type { InventoryItem } from '../../types';
import { useReportState } from '../../utils/reportState';
import ItemLabel from './ItemLabel';
import RestList from './RestList';
import Scene from './Scene';
import { unitsOnOrder } from './orders';
import { MOST_STACKS, arrange, standsOnFloor, type Arrangement, type SceneItem } from './plan';
import { isLow, levels } from './stack';
import { useFloorStock } from './useFloorStock';
import styles from './Floor.module.css';

const ARRANGEMENTS: [Arrangement, string][] = [['lowest', 'Lowest first'], ['warehouse', 'By warehouse'], ['category', 'By category']];
const EVERYTHING = { search: '', warehouse: '', category: '' };
/** What the label on the right takes at most, with an order printed under it. */
const LABEL = { width: 372, height: 336 };

const inWords = (n: number) => ['None', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'][n] ?? String(n);

export const toSceneItem = (item: InventoryItem, onOrder: Map<string, number>): SceneItem => ({
  id: item.id, sku: item.sku, name: item.name, quantity: item.quantity, reorderLevel: item.reorderLevel,
  incoming: onOrder.get(item.sku) ?? 0, warehouse: item.warehouseName ?? '', category: item.categoryName ?? '',
});

/** The first screen: the stock on one floor, with the yellow up to the reorder level. */
export default function Floor({ onChange }: { onChange?: () => void }) {
  const { query, items, change, error } = useFloorStock(getRefreshInterval() * 1000);
  const { data: orders } = useDashboardOrders();
  const { data: warehouses } = useDashboardWarehouses();
  const { gap, outdated } = useReportState(query);
  const narrow = useMediaQuery('(max-width: 719px)');
  const stacked = useMediaQuery('(max-width: 1100px)');

  const [chosenOrder, setChosenOrder] = useState<Arrangement>();
  const arrangement = chosenOrder ?? (narrow ? 'lowest' : 'warehouse');
  const [filters, setFilters] = useState(EVERYTHING);
  const [picked, setPicked] = useState<number>();
  const [pulled, setPulled] = useState<{ id: number; quantity: number }>();
  const [counted, setCounted] = useState<{ id: number; quantity: number }>();
  const [listOpen, setListOpen] = useState(false);

  const onOrder = useMemo(() => unitsOnOrder(orders ?? []), [orders]);
  const all = useMemo(() => items?.map((i) => toSceneItem(pulled?.id === i.id ? { ...i, quantity: pulled.quantity } : i, onOrder)) ?? [], [items, onOrder, pulled]);

  // Starts at the stack that is closest to the yellow without being in it.
  const [start, setStart] = useState<number>();
  if (start === undefined && items && orders) {
    const closest = all.filter((i) => !isLow(i) && !i.incoming).sort((a, b) => levels(a.quantity, a.reorderLevel) - levels(b.quantity, b.reorderLevel))[0];
    setStart((closest ?? all[0])?.id ?? 0);
  }
  const chosenId = picked ?? start;

  const crowded = all.length > MOST_STACKS;
  const term = filters.search.trim().toLowerCase();
  const matching = useMemo(() => all.filter((i) => (!term || `${i.name}\n${i.sku}`.toLowerCase().includes(term))
    && (!filters.warehouse || i.warehouse === filters.warehouse) && (!filters.category || i.category === filters.category)), [all, term, filters]);

  // A stack that was put on the floor stays there, whatever its count does, until the filters change.
  const filterKey = `${term}|${filters.warehouse}|${filters.category}`;
  const [kept, setKept] = useState({ key: filterKey, ids: new Set<number>() });
  const needed = standsOnFloor(matching);
  if (chosenId && matching.some((i) => i.id === chosenId)) needed.add(chosenId);
  if (kept.key !== filterKey) setKept({ key: filterKey, ids: needed });
  else if ([...needed].some((id) => !kept.ids.has(id))) setKept({ key: filterKey, ids: new Set([...kept.ids, ...needed]) });
  const shown = matching.filter((i) => kept.ids.has(i.id));
  const rest = matching.filter((i) => !kept.ids.has(i.id));

  // The places are for the stock that was there when they were given out. A stack must not run away while it is pulled.
  const members = shown.map((i) => i.id).join();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const places = useMemo(() => arrange(shown, arrangement, narrow), [members, arrangement, narrow]);
  const groups = useMemo(() => places.map((group) => {
    const warehouse = arrangement === 'warehouse' ? warehouses?.find((w) => w.name === group.name) : undefined;
    return { ...group, note: warehouse && `${Math.round(warehouse.utilizationPercentage || 0)}% full` };
  }), [places, arrangement, warehouses]);

  const chosen = items?.find((i) => i.id === chosenId);
  const low = all.filter(isLow);
  const covered = low.filter((i) => i.incoming).length;

  const save = (item: InventoryItem, by: number) => { onChange?.(); void change(item, by); };
  // Letting go of a stack saves the difference as one movement.
  const release = (id: number) => {
    const item = items?.find((i) => i.id === id);
    if (item && pulled?.id === id) save(item, pulled.quantity - item.quantity);
    setPulled(undefined);
  };
  const pick = (id: number) => { setPicked(id); setCounted(undefined); };
  const count = useCallback((id: number, quantity: number) => setCounted({ id, quantity }), []);
  const restCount = rest.length;
  const block = useMemo(() => (restCount ? { count: restCount, onOpen: () => setListOpen(true) } : undefined), [restCount]);

  const quantity = pulled?.id === chosenId ? pulled?.quantity : undefined;
  return (
    <section className={styles.floor} aria-labelledby="floor-title">
      <div className={styles.head}>
        <h2 id="floor-title">Keep every stack out of the yellow.</h2>
        {all.length > 0 && (
          <p role="status">
            <b>{low.length === 0 ? 'No stack' : low.length === 1 ? '1 stack' : `${low.length} stacks`} of {all.length.toLocaleString()}</b>
            {low.length === 1 ? ' needs' : ' need'} reordering now.{covered > 0 && ` ${inWords(covered)} ${covered === 1 ? 'has' : 'have'} an order on the way.`}
            {outdated && ' These counts may be out of date.'}
          </p>
        )}
        {items?.length === 0 && <p>There is nothing on the floor yet. <Link to="/inventory">Add the first product</Link></p>}
        {gap && (
          <p role="status">
            {gap === 'Loading' ? 'Bringing in the stock.' : gap === 'Unavailable' ? 'The stock could not be loaded.' : 'The stock comes in when the connection is back.'}{' '}
            {gap === 'Unavailable' && <button type="button" className={styles.retry} onClick={() => void query.refetch()}>Try again</button>}
          </p>
        )}
        {all.length > 0 && (
          <div className={styles.sort} role="group" aria-label="Arrange the stacks">
            {ARRANGEMENTS.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={arrangement === key} onClick={() => setChosenOrder(key)}>{label}</button>
            ))}
            <span className={styles.key}><i /> On order</span>
          </div>
        )}
        {crowded && (
          <div className={styles.filters}>
            <label className={styles.search}>
              <Search size={16} aria-hidden="true" />
              <input value={filters.search} placeholder="Name or SKU" aria-label="Find a product on the floor" onChange={(e) => setFilters({ ...filters, search: e.target.value })} />
            </label>
            {(['warehouse', 'category'] as const).map((key) => (
              <select key={key} aria-label={key === 'warehouse' ? 'Warehouse on the floor' : 'Category on the floor'} value={filters[key]} onChange={(e) => setFilters({ ...filters, [key]: e.target.value })}>
                <option value="">{key === 'warehouse' ? 'All warehouses' : 'All categories'}</option>
                {[...new Set(all.map((i) => i[key]))].filter(Boolean).sort().map((name) => <option key={name}>{name}</option>)}
              </select>
            ))}
          </div>
        )}
        {all.length > 0 && matching.length === 0 && <p>Nothing here has that name. <button type="button" className={styles.retry} onClick={() => setFilters(EVERYTHING)}>Show all products</button></p>}
      </div>
      <div className={styles.scene}>
        <Scene
          items={shown} groups={groups} rest={block} narrow={narrow}
          selectedId={chosen?.id} draggingId={pulled?.id}
          onSelect={pick} onPull={(id, units) => setPulled({ id, quantity: units })} onRelease={release} onCount={count}
          headroom={stacked ? 30 : crowded ? 214 : 168} label={stacked ? undefined : LABEL}
        />
      </div>
      {chosen && items && (
        <div className={styles.label}>
          <ItemLabel
            item={quantity === undefined ? chosen : { ...chosen, quantity }}
            counted={counted?.id === chosen.id ? counted.quantity : undefined}
            items={items}
            orders={orders ?? []}
            error={error?.id === chosen.id ? error.message : undefined}
            onChange={(by) => save(chosen, Math.max(by, -chosen.quantity))}
          />
        </div>
      )}
      <RestList open={listOpen} items={rest} onClose={() => setListOpen(false)} onPick={(id) => { pick(id); setListOpen(false); }} />
    </section>
  );
}

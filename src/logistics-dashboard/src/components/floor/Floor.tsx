import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import { useDashboardOrders } from '../../hooks/queries/useDashboardQueries';
import { useCreatePurchaseOrder, useUpdatePurchaseOrderStatus } from '../../hooks/queries/usePurchaseOrderQueries';
import { suppliersQuery } from '../../hooks/queries/useSupplierQueries';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { getRefreshInterval } from '../../hooks/useSettings';
import type { InventoryItem, PurchaseOrder } from '../../types';
import { useReportState } from '../../utils/reportState';
import { wholeProblem } from '../../utils/numbers';
import { describeWriteError } from '../../utils/writeError';
import RestList from './RestList';
import Scene from './Scene';
import StackCard from './StackCard';
import { UNCONFIRMED, likelySupplier, unitsOf, unitsOnOrder } from './orders';
import { MOST_STACKS, arrange, standsOnFloor, toSceneItem, type Arrangement } from './plan';
import { isLow, levels } from './stack';
import { useChanges, type Change } from './useChanges';
import { useFloorStock } from './useFloorStock';
import styles from './Floor.module.css';

const ARRANGEMENTS: [Arrangement, string][] = [['lowest', 'Stock level'], ['warehouse', 'Warehouse'], ['category', 'Category']];
const EVERYTHING = { search: '', warehouse: '', category: '' };
/** What the card on the right takes at most, and the heading on the left with and without the filters. */
const CARD = { width: 344, height: 236 };
const TITLE = { share: 0.44, height: 262 };
const CROWDED_TITLE = { share: 0.44, height: 306 };
const HINT = 'Every stack is a product. Pull down to use some, up to order.';

const inWords = (n: number) => ['None', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'][n] ?? String(n);

/** The first screen: the stock on one floor, with the yellow up to the reorder level. */
export default function Floor() {
  const { query, items, countNow, change } = useFloorStock(getRefreshInterval() * 1000);
  const { changes, failures, add, undo, update, forget, fail, seen } = useChanges();
  const { data: orders } = useDashboardOrders();
  const { gap, outdated } = useReportState(query);
  const narrow = useMediaQuery('(max-width: 719px)');
  const stacked = useMediaQuery('(max-width: 1100px)');

  const [chosenOrder, setChosenOrder] = useState<Arrangement>();
  const arrangement = chosenOrder ?? (narrow ? 'lowest' : 'warehouse');
  const [filters, setFilters] = useState(EVERYTHING);
  // Back from another page, the stack that was last changed is still in the hand, so to say, with its Undo.
  const [picked, setPicked] = useState(changes[0]?.itemId);
  const [holding, setHolding] = useState(false); // A hand is on a stack.
  const queryClient = useQueryClient();
  const { mutateAsync: createOrder } = useCreatePurchaseOrder();
  const { mutateAsync: moveOrder } = useUpdatePurchaseOrderStatus();
  const placing = useRef(new Set<number>()); // Products whose order the server has not confirmed.
  const [chosenSupplier, setChosenSupplier] = useState<Record<number, number>>({});
  const [asking, setAsking] = useState<{ id: number; units: number }>(); // Pulled up, and nobody knows who delivers it.
  const back = useRef(new Set<number>()); // Stacks that get back what was only just taken off.
  const card = useRef<HTMLDivElement>(null);
  const [arrived, setArrived] = useState<{ id: number; units: number }>();
  const [counted, setCounted] = useState<{ id: number; quantity?: number }>();
  const [listOpen, setListOpen] = useState(false);

  const onOrder = useMemo(() => unitsOnOrder(orders ?? []), [orders]);
  const all = useMemo(() => items?.map((i) => toSceneItem(i, onOrder)) ?? [], [items, onOrder]);

  // Starts at the stack that is closest to the yellow without being in it. The orders say which ones are taken care of,
  // but a slow list of orders does not hold the product back.
  const [start, setStart] = useState<number>();
  const [waited, setWaited] = useState(false);
  const loaded = items !== undefined;
  useEffect(() => {
    if (!loaded) return;
    const timer = setTimeout(() => setWaited(true), 1_200);
    return () => clearTimeout(timer);
  }, [loaded]);
  if (items?.length && (orders || waited) && !items.some((i) => i.id === start)) {
    const closest = all.filter((i) => !isLow(i) && !i.incoming).sort((a, b) => levels(a.quantity, a.reorderLevel) - levels(b.quantity, b.reorderLevel))[0];
    setStart((closest ?? all[0]).id);
  }
  // Nobody has chosen that one yet. It shows where to begin.
  const chosenId = items?.some((i) => i.id === picked) ? picked : undefined;
  const shownId = chosenId ?? start;

  const crowded = all.length > MOST_STACKS;
  const term = filters.search.trim().toLowerCase();
  const matching = useMemo(() => all.filter((i) => (!term || `${i.name}\n${i.sku}`.toLowerCase().includes(term))
    && (!filters.warehouse || i.warehouse === filters.warehouse) && (!filters.category || i.category === filters.category)), [all, term, filters]);

  // A stack that was put on the floor stays there, whatever its count does, until the filters change.
  const filterKey = `${term}|${filters.warehouse}|${filters.category}`;
  const [kept, setKept] = useState({ key: filterKey, ids: new Set<number>() });
  const needed = standsOnFloor(matching);
  if (shownId && matching.some((i) => i.id === shownId)) needed.add(shownId);
  if (kept.key !== filterKey) setKept({ key: filterKey, ids: needed });
  else if ([...needed].some((id) => !kept.ids.has(id))) setKept({ key: filterKey, ids: new Set([...kept.ids, ...needed]) });
  const shown = useMemo(() => matching.filter((i) => kept.ids.has(i.id)), [matching, kept]);
  const rest = matching.filter((i) => !kept.ids.has(i.id));

  // The places are for the stock that was there when they were given out. A stack must not run away while it is pulled, but
  // where the yellow has a place of its own, one that has gone in or come out follows a moment later.
  const members = shown.map((i) => i.id).join();
  const inYellow = arrangement === 'lowest' ? shown.filter(isLow).map((i) => i.id).join() : '';
  const [sorted, setSorted] = useState(inYellow);
  useEffect(() => {
    if (holding || sorted === inYellow) return;
    const timer = setTimeout(() => setSorted(inYellow), 1_300);
    return () => clearTimeout(timer);
  }, [holding, sorted, inYellow]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const places = useMemo(() => arrange(shown, arrangement, narrow), [members, arrangement, narrow, sorted]);
  const groups = useMemo(() => places.map((group) => ({ ...group, plain: arrangement === 'lowest' })), [places, arrangement]);

  const chosen = items?.find((i) => i.id === chosenId);
  const low = all.filter(isLow);
  const covered = low.filter((i) => i.incoming).length;

  const save = (item: InventoryItem, by: number, reason?: string) => change(item, by, reason).then((problem) => problem && `${item.name}: ${problem}`);
  const order = (item: InventoryItem, units: number) => {
    if (wholeProblem(units, 1) || placing.current.has(item.id)) return;
    placing.current.add(item.id);
    const send = async () => {
      const suppliers = await queryClient.ensureQueryData(suppliersQuery).catch(() => []);
      const supplier = chosenSupplier[item.id] || likelySupplier(item, orders ?? [], items ?? [], suppliers)?.id;
      if (!supplier) return undefined;
      return createOrder({ supplierId: supplier, items: [{ inventoryItemId: item.id, quantity: units, unitPrice: item.unitPrice }] });
    };
    const sent = send();
    const failed = (e: unknown, words: string) => `${units.toLocaleString()} ${item.name}: ${describeWriteError(e, words, UNCONFIRMED)}`;
    const key = add({
      itemId: item.id, doing: `Ordering ${units.toLocaleString()}.`, done: `Ordered ${units.toLocaleString()}.`, undoing: 'Cancelling the order.',
      saved: sent.then(() => '', (e) => failed(e, 'Not ordered.')),
      back: () => sent.then((made) => made && moveOrder({ id: made.id, status: 'Cancelled' })).then(() => '', (e) => failed(e, 'The order was not cancelled.')),
    });
    void sent.then((made) => {
      setAsking(made ? undefined : { id: item.id, units });
      if (made) update(key, { orderId: made.id });
      else forget((c) => c.key === key);
    }, () => {}).finally(() => placing.current.delete(item.id));
  };
  // Letting go of a stack saves what was pulled off as one movement, and orders what was pulled up over it.
  const release = (id: number, by: number) => {
    const item = items?.find((i) => i.id === id);
    if (!item || !by) return;
    if (by > 0) { order(item, by); return; }
    const units = Math.max(by, -countNow(id));
    if (!units) return;
    const what = (-units).toLocaleString();
    add({
      itemId: id, doing: `Taking ${what}.`, done: `Took ${what}.`, undoing: `Putting ${what} back.`,
      saved: save(item, units), back: () => save(item, -units, 'Undone: taken from the stack'),
    });
  };
  const takeBack = (change: Change) => void undo(change.key, ({ itemId, orderId }) => {
    if (orderId === undefined) back.current.add(itemId);
    const stack = document.querySelector<HTMLElement>(`[data-stack="${itemId}"]`);
    const now = document.activeElement;
    if (!now || now === document.body || now.matches('[data-undo]')) (stack?.querySelector<HTMLElement>('[role="slider"]') ?? stack?.querySelector('button'))?.focus({ preventScroll: true });
  });
  const stepped = (order: PurchaseOrder, item: InventoryItem, delivered: boolean) => {
    forget((c) => c.itemId === item.id); // Whoever goes on has accepted what was done before.
    if (delivered) setArrived({ id: item.id, units: unitsOf(order, item.sku) });
  };
  useEffect(() => {
    if (!arrived) return;
    const timer = setTimeout(() => setArrived(undefined), 6_000);
    return () => clearTimeout(timer);
  }, [arrived]);
  // The units that the stacks show, piece by piece. The card says the same number at every moment.
  const shownUnits = useRef(new Map<number, number>());
  const pick = (id: number) => { setPicked(id); setCounted({ id, quantity: shownUnits.current.get(id) }); setAsking((now) => (now?.id === id ? now : undefined)); };
  const hold = (id: number, held: boolean) => {
    if (held && picked !== id) pick(id);
    setHolding(held);
  };
  // The floor is drawn again only for a change on it, not for every unit of a pull.
  const latest = useRef({ pick, hold, release });
  useEffect(() => { latest.current = { pick, hold, release }; });
  const onSelect = useCallback((id: number) => latest.current.pick(id), []);
  const onHold = useCallback((id: number, held: boolean) => latest.current.hold(id, held), []);
  const onRelease = useCallback((id: number, by: number) => latest.current.release(id, by), []);
  const comesBack = useCallback((id: number) => back.current.delete(id), []);
  const cardFor = useRef<number>(undefined);
  useLayoutEffect(() => { cardFor.current = chosen?.id; }, [chosen?.id]);
  const count = useCallback((id: number, quantity: number | undefined) => {
    if (quantity === undefined) shownUnits.current.delete(id); else shownUnits.current.set(id, quantity);
    if (id === cardFor.current) setCounted({ id, quantity });
  }, []);
  const failure = failures[0];
  const restCount = rest.length;
  const block = useMemo(() => (restCount ? { count: restCount, onOpen: () => setListOpen(true) } : undefined), [restCount]);

  return (
    <section className={styles.floor} aria-labelledby="floor-title">
      <div className={styles.head}>
        <h2 id="floor-title">Keep every stack out of the yellow.</h2>
        {all.length > 0 && (
          <p role="status" className={styles.spoken}>
            <b>{low.length === 0 ? 'No stack' : low.length === 1 ? '1 stack' : `${low.length} stacks`} of {all.length.toLocaleString()}</b>
            {low.length === 1 ? ' needs' : ' need'} reordering now.{covered > 0 && ` ${inWords(covered)} ${covered === 1 ? 'has' : 'have'} an order on the way.`}
          </p>
        )}
        {outdated && all.length > 0 && <p>These counts may be out of date.</p>}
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
        {all.length > 0 && !stacked && <p className={styles.hint}>{HINT}</p>}
      </div>
      <div className={styles.scene}>
        <Scene
          items={shown} groups={groups} rest={block} narrow={narrow}
          selectedId={shownId} cue={chosenId === undefined} card={card}
          onSelect={onSelect} onHold={onHold} onRelease={onRelease} onCount={count} comesBack={comesBack}
          headroom={stacked ? 96 : 150} label={stacked ? undefined : CARD} title={stacked ? undefined : crowded ? CROWDED_TITLE : TITLE}
        />
      </div>
      <div ref={card} className={styles.card}>
        {chosen && items ? (
          <StackCard
            key={chosen.id}
            item={chosen}
            units={(counted?.id === chosen.id ? counted.quantity : undefined) ?? chosen.quantity}
            held={holding}
            items={items}
            orders={orders ?? []}
            change={changes.find((c) => c.itemId === chosen.id)}
            failure={failure}
            arrived={arrived?.id === chosen.id ? arrived.units : undefined}
            supplier={chosenSupplier[chosen.id]}
            asking={asking?.id === chosen.id ? asking.units : undefined}
            onSupplier={(id) => setChosenSupplier((all) => ({ ...all, [chosen.id]: id }))}
            onOrder={(units) => order(chosen, units)}
            onUndo={takeBack}
            onSeen={({ key }) => seen(key)}
            onStep={(order, delivered) => stepped(order, chosen, delivered)}
            onFail={fail}
          />
        ) : stacked && all.length > 0 && <p className={styles.hint}>{HINT}</p>}
      </div>
      <RestList open={listOpen} items={rest} onClose={() => setListOpen(false)} onPick={(id) => { pick(id); setListOpen(false); }} />
    </section>
  );
}

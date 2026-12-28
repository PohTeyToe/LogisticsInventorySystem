import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import { useDashboardOrders } from '../../hooks/queries/useDashboardQueries';
import { refreshOrders, useCreatePurchaseOrder, useUpdatePurchaseOrderStatus } from '../../hooks/queries/usePurchaseOrderQueries';
import { suppliersQuery } from '../../hooks/queries/useSupplierQueries';
import { invalidateStock } from '../../hooks/queries/stockWrites';
import { getInventoryItem } from '../../api/inventory';
import { getPurchaseOrder } from '../../api/purchaseOrders';
import { getItemMovementHistory } from '../../api/stockMovements';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { getRefreshInterval } from '../../hooks/useSettings';
import type { InventoryItem, PurchaseOrder } from '../../types';
import { useReportState } from '../../utils/reportState';
import { wholeProblem } from '../../utils/numbers';
import { describeWriteError, isUnconfirmed } from '../../utils/writeError';
import RestList from './RestList';
import Scene from './Scene';
import StackCard from './StackCard';
import { NEXT_STATUS, UNCONFIRMED, isOpen, likelySupplier, openOrdersFor, unitsOf, unitsOnOrder } from './orders';
import { MOST_STACKS, lowestFirst, standsOnFloor, toSceneItem } from './plan';
import { isLow } from './stack';
import { useChanges, type Change } from './useChanges';
import { useFloorStock } from './useFloorStock';
import styles from './Floor.module.css';

const EVERYTHING = { search: '', warehouse: '', category: '' };
/** What the heading on the left takes, with and without the filters. */
const TITLE = { share: 0.44, height: 212 };
const CROWDED_TITLE = { share: 0.44, height: 262 };

const inWords = (n: number) => ['None', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'][n] ?? String(n);

/** The first screen: the stock on one floor, with the yellow up to the reorder level. */
export default function Floor() {
  const { query, items, countNow, change, comesBack } = useFloorStock(getRefreshInterval() * 1000);
  const { changes: made, failures, receiving, add, undo, update, forget, fail, seen, isOwn, own, receive } = useChanges();
  const { data: orders } = useDashboardOrders();
  const { gap, outdated } = useReportState(query);
  const narrow = useMediaQuery('(max-width: 719px)');
  const stacked = useMediaQuery('(max-width: 1100px)');

  const [filters, setFilters] = useState(EVERYTHING);
  // Back from another page, the stack that was last changed is still in the hand, so to say, with its Undo.
  const [picked, setPicked] = useState(made[0]?.itemId);
  const [byHand, setByHand] = useState(false); // It was chosen by pulling it, and not to look at its card.
  const [pulling, setPulling] = useState(0); // Which way a hand pulls: down (-1), up (1), or no hand at all.
  const queryClient = useQueryClient();
  const { mutateAsync: createOrder } = useCreatePurchaseOrder();
  const { mutateAsync: moveOrder } = useUpdatePurchaseOrderStatus();
  const placing = useRef(new Set<number>()); // Products whose order the server has not confirmed.
  const [chosenSupplier, setChosenSupplier] = useState<Record<number, number>>({});
  const [asking, setAsking] = useState<{ id: number; units: number }>(); // Pulled up, and nobody knows who delivers it.
  const card = useRef<HTMLDivElement>(null);
  const [arrived, setArrived] = useState<{ id: number; units: number }>();
  const [counted, setCounted] = useState<{ id: number; quantity?: number }>();
  const [listOpen, setListOpen] = useState(false);

  // An order that is finished or gone, here or in another window, is not something that can still be undone.
  const changes = useMemo(() => made.filter((c) => c.orderId === undefined || c.state !== 'saved' || !orders || orders.some((o) => o.id === c.orderId && isOpen(o))), [made, orders]);

  // Nobody has chosen a stack at first.
  const chosen = items?.find((i) => i.id === picked);
  const chosenId = chosen?.id;
  const lastChange = changes.find((c) => c.itemId === chosenId);
  // The first one is what the card is about, with its words, its Undo and its button: the order just placed, or another one
  // from here, or the one that is closest to arriving.
  const open = useMemo(() => {
    const rank = (o: PurchaseOrder) => (o.id === lastChange?.orderId ? 0 : isOwn(o) ? 1 : 2);
    return openOrdersFor(orders ?? [], chosen?.sku ?? '').sort((a, b) => rank(a) - rank(b));
  }, [orders, chosen?.sku, lastChange?.orderId, isOwn]);
  // A hand that uses some of a stack is not asking for its orders.
  const aboutOrder = byHand && (pulling || (lastChange && !lastChange.ordering)) ? undefined : open[0]?.id;

  const onOrder = useMemo(() => unitsOnOrder(orders ?? []), [orders]);
  // What was ordered here stands on its stack from the moment it is let go. So does everything in the order on the card.
  const ordered = useMemo(() => {
    const units = unitsOnOrder((orders ?? []).filter((o) => isOwn(o) || o.id === aboutOrder));
    for (const { itemId, ordering, orderId } of changes) {
      const sku = ordering && orderId === undefined && items?.find((i) => i.id === itemId)?.sku;
      if (sku) units.set(sku, (units.get(sku) ?? 0) + ordering);
    }
    return units;
  }, [orders, isOwn, aboutOrder, changes, items]);
  const all = useMemo(() => items?.map((i) => toSceneItem(i, onOrder, ordered.get(i.sku) ?? 0)) ?? [], [items, onOrder, ordered]);
  // Nobody can pull a stack while something about it is on its way to the server.
  const locked = useMemo(() => {
    const skus = new Set((orders ?? []).filter((o) => receiving.includes(o.id)).flatMap((o) => o.items.map((line) => line.itemSku)));
    return new Set([...made.filter((c) => c.state !== 'saved').map((c) => c.itemId), ...(items ?? []).filter((i) => skus.has(i.sku)).map((i) => i.id)]);
  }, [made, orders, receiving, items]);

  // Starts at the scarcest stack that nobody has ordered yet. The orders say which ones those are, but a slow list of
  // orders does not hold the product back.
  const [start, setStart] = useState<number>();
  const [waited, setWaited] = useState(false);
  const loaded = items !== undefined;
  useEffect(() => {
    if (!loaded) return;
    const timer = setTimeout(() => setWaited(true), 1_200);
    return () => clearTimeout(timer);
  }, [loaded]);
  if (items?.length && (orders || waited) && !items.some((i) => i.id === start)) {
    const order = lowestFirst(all).flatMap((group) => group.ids);
    setStart(order.find((id) => !all.find((i) => i.id === id)!.incoming) ?? order[0]);
  }
  // It only shows where to begin.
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

  // The places are for the stock that was there when they were given out. A stack does not walk away from the hand that has
  // just refilled it. The next visit sorts them again.
  const members = shown.map((i) => i.id).join();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const groups = useMemo(() => lowestFirst(shown).map((group) => ({ ...group, plain: true })), [members]);
  const low = all.filter(isLow);
  const covered = low.filter((i) => i.incoming).length;

  /** After an answer that never came, the server says how it is. The same thing again could happen twice. */
  const cancel = async (item: InventoryItem, sent: Promise<PurchaseOrder | undefined>) => {
    const order = await sent;
    if (!order) return { problem: '' };
    try {
      await moveOrder({ id: order.id, status: 'Cancelled' });
      return { problem: '' };
    } catch (e) {
      if (!isUnconfirmed(e)) return { problem: `${item.name}: ${describeWriteError(e, 'The order was not cancelled.', '')}` };
      try {
        const { status } = await getPurchaseOrder(order.id);
        refreshOrders(queryClient);
        return { lost: true, problem: status === 'Cancelled' ? '' : `${item.name}: The server did not answer, and the order is not cancelled.` };
      } catch {
        return { lost: true, problem: `${item.name}: ${UNCONFIRMED}` };
      }
    }
  };
  const putBack = async (item: InventoryItem, units: number, movement: number | undefined) => {
    const reason = `Undone: movement ${movement}`; // By its number, so that this one can be told from any other.
    const { problem, lost } = await change(item, units, reason);
    if (!lost) return { problem: problem && `${item.name}: ${problem}` };
    try {
      const [movements, now] = await Promise.all([getItemMovementHistory(item.id), getInventoryItem(item.id)]);
      invalidateStock(queryClient);
      const back = movements.some((m) => m.reason === reason);
      return { lost, problem: back ? '' : `${item.name}: The server did not answer, and nothing was put back. ${now.quantity.toLocaleString()} in stock.` };
    } catch {
      return { lost, problem: `${item.name}: No answer from the server. Check the stock movements before you put anything back.` };
    }
  };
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
      itemId: item.id, ordering: units, doing: `Ordering ${units.toLocaleString()}.`, done: `Ordered ${units.toLocaleString()}.`, undoing: 'Cancelling the order.',
      saved: sent.then(() => '', (e) => failed(e, 'Not ordered.')),
      back: () => cancel(item, sent),
    });
    void sent.then((made) => {
      setAsking(made ? undefined : { id: item.id, units });
      if (made) { own(made); update(key, { orderId: made.id }); }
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
    const taking = change(item, units, 'Taken from the stack');
    add({
      itemId: id, doing: `Taking ${what}.`, done: `Took ${what}.`, undoing: `Putting ${what} back.`,
      saved: taking.then(({ problem }) => problem && `${item.name}: ${problem}`), back: () => taking.then(({ id: movement }) => putBack(item, -units, movement)),
    });
  };
  const takeBack = (change: Change) => void undo(change.key, ({ itemId }) => {
    const stack = document.querySelector<HTMLElement>(`[data-stack="${itemId}"]`);
    const now = document.activeElement;
    if (!now || now === document.body || now.matches('[data-undo]')) (stack?.querySelector<HTMLElement>('[role="slider"]') ?? stack?.querySelector('button'))?.focus({ preventScroll: true });
  });
  /** All steps that an order still has to go. When one of them fails, the next press goes on from there. */
  const bring = (order: PurchaseOrder, item: InventoryItem) => receive(order.id, async () => {
    let { status } = order;
    try {
      // What this window knows can be old, and after a failure nobody knows how far it came. So the server says it first.
      const known = await getPurchaseOrder(order.id).catch((e) => { if (isUnconfirmed(e)) throw e; return undefined; });
      if (!known || !isOpen(known)) { // Received, cancelled or deleted somewhere else. The card shows how it is now.
        refreshOrders(queryClient);
        invalidateStock(queryClient);
        forget((c) => c.orderId === order.id);
        return;
      }
      status = known.status;
      for (let next = NEXT_STATUS[status]; next; next = NEXT_STATUS[status]) {
        if (next === 'Delivered') order.items.forEach((line) => items?.forEach((i) => { if (i.sku === line.itemSku) comesBack(i.id); })); // This does not come back, it is new.
        await moveOrder({ id: order.id, status: next });
        status = next;
      }
    } catch (e) {
      fail(`${item.name}: The order is ${status === 'Pending' ? 'still pending' : `${status.toLowerCase()} so far`}. ${describeWriteError(e, 'The server refused the next step.', 'No answer from the server.')}`, order.id);
      return;
    }
    forget((c) => c.itemId === item.id); // Whoever goes on has accepted what was done before.
    setArrived({ id: item.id, units: unitsOf(order, item.sku) });
  });
  useEffect(() => {
    if (!arrived) return;
    const timer = setTimeout(() => setArrived(undefined), 6_000);
    return () => clearTimeout(timer);
  }, [arrived]);
  // The units that the stacks show, piece by piece. The card says the same number at every moment.
  const shownUnits = useRef(new Map<number, number>());
  const pick = (id: number) => { setPicked(id); setCounted({ id, quantity: shownUnits.current.get(id) }); setAsking((now) => (now?.id === id ? now : undefined)); };
  const hold = (id: number, way: number) => {
    if (way && picked !== id) { pick(id); setByHand(true); }
    setPulling(way);
  };
  // The floor is drawn again only for a change on it, not for every unit of a pull.
  const latest = useRef({ pick, hold, release });
  useEffect(() => { latest.current = { pick, hold, release }; });
  const onSelect = useCallback((id: number) => { latest.current.pick(id); setByHand(false); }, []);
  const onHold = useCallback((id: number, way: number) => latest.current.hold(id, way), []);
  const onRelease = useCallback((id: number, by: number) => latest.current.release(id, by), []);
  const cardFor = useRef<number>(undefined);
  useLayoutEffect(() => { cardFor.current = chosen?.id; }, [chosen?.id]);
  const count = useCallback((id: number, quantity: number | undefined) => {
    if (quantity === undefined) shownUnits.current.delete(id); else shownUnits.current.set(id, quantity);
    if (id === cardFor.current) setCounted({ id, quantity });
  }, []);
  const failure = failures[0];
  const restCount = rest.length;
  const block = useMemo(() => (restCount ? { count: restCount, onOpen: () => setListOpen(true) } : undefined), [restCount]);

  const hint = low.length ? 'Pull a low stack up to order more.' : 'Pull a stack up to order more, down to use some.';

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
        {all.length > 0 && !stacked && <p className={styles.hint}>{hint}</p>}
      </div>
      <div className={styles.scene}>
        <Scene
          items={shown} groups={groups} rest={block} narrow={narrow}
          locked={locked} selectedId={shownId} cue={chosenId === undefined} cardRef={card}
          onSelect={onSelect} onHold={onHold} onRelease={onRelease} onCount={count} comesBack={comesBack}
          title={stacked ? undefined : crowded ? CROWDED_TITLE : TITLE}
        />
      </div>
      <div ref={card} className={styles.card}>
        {chosen && items ? (
          <StackCard
            key={chosen.id}
            item={chosen}
            units={(counted?.id === chosen.id ? counted.quantity : undefined) ?? chosen.quantity}
            pulling={pulling}
            items={items}
            orders={orders ?? []}
            open={open}
            receiving={!!open[0] && receiving.includes(open[0].id)}
            change={lastChange}
            failure={failure}
            arrived={arrived?.id === chosen.id ? arrived.units : undefined}
            supplier={chosenSupplier[chosen.id]}
            asking={asking?.id === chosen.id ? asking.units : undefined}
            onSupplier={(id) => setChosenSupplier((all) => ({ ...all, [chosen.id]: id }))}
            onOrder={(units) => order(chosen, units)}
            onUndo={takeBack}
            onSeen={({ key }) => seen(key)}
            onReceive={(order) => void bring(order, chosen)}
          />
        ) : stacked && all.length > 0 && <p className={styles.hint}>{hint}</p>}
      </div>
      <RestList open={listOpen} items={rest} onClose={() => setListOpen(false)} onPick={(id) => { pick(id); setListOpen(false); }} />
    </section>
  );
}

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ChevronRight, Search } from 'lucide-react';
import { useDashboardMovements, useDashboardOrders } from '../../hooks/queries/useDashboardQueries';
import { purchaseOrderKeys, refreshOrders, useCreatePurchaseOrder, useUpdatePurchaseOrderStatus } from '../../hooks/queries/usePurchaseOrderQueries';
import { suppliersQuery } from '../../hooks/queries/useSupplierQueries';
import { invalidateStock } from '../../hooks/queries/stockWrites';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { getRefreshInterval } from '../../hooks/useSettings';
import type { InventoryItem, PurchaseOrder } from '../../types';
import { useReportState } from '../../utils/reportState';
import { wholeProblem } from '../../utils/numbers';
import RestList from './RestList';
import Scene, { type Stage } from './Scene';
import StackCard from './StackCard';
import { isOpen, likelySupplier, openOrdersFor, unitsOf, unitsOnOrder } from './orders';
import { MOST_STACKS, TITLE, lowestFirst, standsOnFloor, toSceneItem, type SceneItem } from './plan';
import { bringOrder, cancelOrder, newest, placeOrder } from './server';
import { isLow } from './stack';
import { useChanges, type Change } from './useChanges';
import { useFloorStock } from './useFloorStock';
import { usePast } from './usePast';
import styles from './Floor.module.css';

const EVERYTHING = { search: '', warehouse: '', category: '' };
/** What the heading on the left takes with the filters. */
const CROWDED_TITLE = { share: 0.44, height: 312 };

const HINT = 'Pull up to order, down to use some.';
const PULLED_KEY = 'logistics-pulled';
/** The names of so many low stacks find room under them. */
const NAMED = 6;

const NONE: SceneItem[] = [];

const inWords = (n: number) => ['None', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'][n] ?? String(n);

/** The first screen: the stock on one floor, with the yellow up to the reorder level. */
export default function Floor() {
  const { query, items, countNow, change, comesBack } = useFloorStock(getRefreshInterval() * 1000);
  const { changes: made, failures, receiving, arrived, add, undo, update, forget, seen, isOwn, own, receive, settle } = useChanges();
  const { data: orders } = useDashboardOrders();
  const { data: movements } = useDashboardMovements();
  const { gap, outdated } = useReportState(query);
  const narrow = useMediaQuery('(max-width: 719px)');
  const stacked = useMediaQuery('(max-width: 1100px)');

  const [filters, setFilters] = useState(EVERYTHING);
  // Back from another page, the stack that was last changed is still in the hand, so to say, with its Undo.
  const [picked, setPicked] = useState<number | undefined>(made[0]?.itemId);
  const [byHand, setByHand] = useState(false); // It was chosen by pulling it, and not to look at its card.
  const [pulling, setPulling] = useState<{ way: number; keyed?: boolean }>({ way: 0 }); // Which way a hand pulls: down (-1), up (1), or no hand at all.
  const queryClient = useQueryClient();
  const { mutateAsync: createOrder } = useCreatePurchaseOrder();
  const { mutateAsync: moveOrder } = useUpdatePurchaseOrderStatus();
  const placing = useRef(new Set<number>()); // Products whose order the server has not confirmed.
  const [chosenSupplier, setChosenSupplier] = useState<Record<number, number>>({});
  const [asking, setAsking] = useState<{ id: number; units: number }>(); // Pulled up, and nobody knows who delivers it.
  const card = useRef<HTMLDivElement>(null);
  const [counted, setCounted] = useState<{ id: number; quantity?: number }>();
  const [listOpen, setListOpen] = useState(false);
  const [inAir, setInAir] = useState<ReadonlyMap<number, number>>(new Map());
  const [beyond, setBeyond] = useState(0);
  const [knows, setKnows] = useState(() => { try { return !!sessionStorage.getItem(PULLED_KEY); } catch { return false; } }); // How to pull.

  // An order that is finished or gone, here or in another window, is not something that can still be undone.
  const changes = useMemo(() => made.filter((c) => c.orderId === undefined || c.state !== 'saved' || !orders || orders.some((o) => o.id === c.orderId && isOpen(o))), [made, orders]);

  // Nobody has chosen a stack at first.
  const chosen = items?.find((i) => i.id === picked);
  const chosenId = chosen?.id;
  // The card is about one order, and its words, its Undo and its button are all for that one: the one that is just being
  // received, or the one that was just placed. After a delivery there is none until that has been read.
  const moving = chosen && orders?.find((o) => receiving.includes(o.id) && o.items.some((line) => line.itemSku === chosen.sku));
  const newestChange = changes.find((c) => c.itemId === chosenId);
  const lastChange = moving && newestChange?.orderId !== moving.id ? undefined : newestChange;
  const landed = !moving && !lastChange && arrived && arrived.itemId === chosenId ? arrived.units : undefined;
  // The orders from here come first, and then the one that is closest to arriving.
  const open = useMemo(() => {
    return openOrdersFor(orders ?? [], chosen?.sku ?? '').sort((a, b) => Number(isOwn(b)) - Number(isOwn(a)));
  }, [orders, chosen?.sku, isOwn]);
  const about = moving ?? (landed ? undefined : lastChange?.ordering ? open.find((o) => o.id === lastChange.orderId) : open[0]);
  // A hand that uses some of a stack is not asking for its orders.
  const aboutOrder = byHand && (pulling.way || (lastChange && !lastChange.ordering)) ? undefined : about?.id;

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
  // How it got here, once. The floor waits a moment for the records, so that nobody sees today jump back.
  const room = useRef<HTMLElement>(null);
  const stage = useRef<Stage>(null);
  const past = usePast(stage, room, all, movements, all.length > 0 && picked === undefined, waited && !movements);
  const early = past.first && picked === undefined && !movements && !waited;
  // What the crane is still bringing down is not there yet.
  const low = all.filter((i) => isLow({ ...i, quantity: inAir.get(i.id) ?? i.quantity }));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- With the places, and for as long as those.
  const named = useMemo(() => new Set(lowestFirst(shown.filter(isLow)).flatMap((group) => group.ids).slice(0, NAMED)), [members]);
  const covered = low.filter((i) => i.incoming).length;

  const cancel = async (item: InventoryItem, sent: Promise<PurchaseOrder | undefined>) => {
    const order = await sent;
    const problem = order ? await cancelOrder(order.id, moveOrder) : '';
    if (problem) refreshOrders(queryClient);
    return { problem: problem && `${item.name}: ${problem}`, lost: true }; // The card goes on with the order, if it is still there.
  };
  const putBack = async (item: InventoryItem, units: number, movement: number | undefined) => {
    const { problem, lost } = await change(item, units, `Undone: movement ${movement}`); // By its number, so that this one can be told from any other.
    return { lost, problem: problem && `${item.name}: ${problem}` };
  };
  const order = (item: InventoryItem, units: number, pulled = false) => {
    if (wholeProblem(units, 1) || placing.current.has(item.id)) return;
    placing.current.add(item.id);
    const after = newest(queryClient, purchaseOrderKeys.lists());
    const send = async () => {
      const suppliers = await queryClient.ensureQueryData(suppliersQuery).catch(() => []);
      const supplier = chosenSupplier[item.id] || likelySupplier(item, orders ?? [], items ?? [], suppliers)?.id;
      if (!supplier) return undefined;
      return placeOrder(() => createOrder({ supplierId: supplier, items: [{ inventoryItemId: item.id, quantity: units, unitPrice: item.unitPrice }] }), after, item.sku, units);
    };
    const sent = send();
    const key = add({
      itemId: item.id, ordering: units, pulled, doing: `Ordering ${units.toLocaleString()}.`, done: `Ordered ${units.toLocaleString()}.`, undoing: 'Cancelling the order.',
      saved: sent.then(() => '', (e: Error) => `${units.toLocaleString()} ${item.name}: ${e.message}`),
      back: () => cancel(item, sent),
    });
    void sent.then((made) => {
      setAsking(made ? undefined : { id: item.id, units });
      if (made) { own(made); update(key, { orderId: made.id }); }
      else forget((c) => c.key === key);
    }, () => {}).finally(() => placing.current.delete(item.id));
  };
  // Letting go of a stack saves what was pulled off as one movement, and orders what was pulled up over it. It counts only for
  // the stock that the hand had in it: whoever pulled at another number has seen something else.
  const release = (id: number, by: number, stock: number) => {
    const item = items?.find((i) => i.id === id);
    if (!item || !by || locked.has(id) || countNow(id) !== stock || stock + by < 0) return false;
    setKnows(true);
    try { sessionStorage.setItem(PULLED_KEY, 'yes'); } catch { /* Then it is said again after a reload. */ }
    if (by > 0) { order(item, by, true); return true; }
    const what = (-by).toLocaleString();
    const taking = change(item, by, 'Taken from the stack');
    add({
      itemId: id, doing: `Taking ${what}.`, done: `Took ${what}.`, undoing: `Putting ${what} back.`,
      saved: taking.then(({ problem }) => problem && `${item.name}: ${problem}`), back: () => taking.then(({ id: movement }) => putBack(item, -by, movement)),
    });
    return true;
  };
  const takeBack = (change: Change) => void undo(change.key, ({ itemId }) => {
    const stack = document.querySelector<HTMLElement>(`[data-stack="${itemId}"]`);
    const now = document.activeElement;
    if (!now || now === document.body || now.matches('[data-undo]')) (stack?.querySelector<HTMLElement>('[role="slider"]') ?? stack?.querySelector('button'))?.focus({ preventScroll: true });
  });
  /** All steps that this order still has to go. When one of them fails, the next press goes on from there. */
  const bring = (order: PurchaseOrder, item: InventoryItem) => receive(order.id, item.id, async () => {
    // This does not come back, it is new.
    const isNew = () => order.items.forEach((line) => items?.forEach((i) => { if (i.sku === line.itemSku) comesBack(i.id); }));
    const { status, problem, seen: ours } = await bringOrder(order.id, moveOrder, isNew);
    const delivered = status === 'Delivered';
    if (!ours) { refreshOrders(queryClient); if (delivered) invalidateStock(queryClient); }
    return { units: delivered ? unitsOf(order, item.sku) : undefined, problem: problem && `${item.name}: ${problem}`, open: !status || (!delivered && status !== 'Cancelled' && status !== 'Deleted') };
  });
  useEffect(() => {
    if (!arrived) return;
    const timer = setTimeout(settle, 6_000);
    return () => clearTimeout(timer);
  }, [arrived, settle]);
  // The units that the stacks show, piece by piece. The card says the same number at every moment.
  const shownUnits = useRef(new Map<number, number>());
  const pick = (id: number) => { setPicked(id); setCounted({ id, quantity: shownUnits.current.get(id) }); setAsking((now) => (now?.id === id ? now : undefined)); };
  const hold = (id: number, way: number, keyed: boolean) => {
    if (way && picked !== id) { pick(id); setByHand(true); }
    setPulling({ way, keyed });
  };
  // The floor is drawn again only for a change on it, not for every unit of a pull.
  const latest = useRef({ pick, hold, release });
  useLayoutEffect(() => { latest.current = { pick, hold, release }; });
  const onSelect = useCallback((id: number) => { latest.current.pick(id); setByHand(false); }, []);
  const onHold = useCallback((id: number, way: number, keyed: boolean) => latest.current.hold(id, way, keyed), []);
  const onRelease = useCallback((id: number, by: number, stock: number) => latest.current.release(id, by, stock), []);
  const cardFor = useRef<number>(undefined);
  useLayoutEffect(() => { cardFor.current = chosen?.id; }, [chosen?.id]);
  const count = useCallback((id: number, quantity: number | undefined) => {
    if (quantity === undefined) shownUnits.current.delete(id); else shownUnits.current.set(id, quantity);
    if (id === cardFor.current) setCounted({ id, quantity });
  }, []);
  const onAir = useCallback((id: number, quantity: number | undefined) => setInAir((now) => {
    if (now.get(id) === quantity) return now;
    const next = new Map(now);
    if (quantity === undefined) next.delete(id); else next.set(id, quantity);
    return next;
  }), []);
  const failure = failures[0];
  const restCount = rest.length;
  const block = useMemo(() => (restCount ? { count: restCount, onOpen: () => setListOpen(true) } : undefined), [restCount]);

  return (
    <section ref={room} className={styles.floor} aria-labelledby="floor-title">
      <div className={styles.head}>
        <h2 id="floor-title">
          {all.length === 0 ? 'Warehouse stock' : early || past.playing ? <>A warehouse. <br />How stock ran low.</> : `${low.length || 'None'} of ${all.length.toLocaleString()} products ${low.length === 1 ? 'is' : 'are'} running low.`}
        </h2>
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
        {all.length > 0 && !stacked && <p className={styles.what}>Every stack is a product.</p>}
        {past.known && (
          <p className={styles.past} data-past>
            <button type="button" onClick={past.playing ? past.stop : () => { setPicked(undefined); past.play(); }} disabled={locked.size > 0}>{past.playing ? 'Skip' : 'Play again'}</button>
          </p>
        )}
      </div>
      <div className={styles.scene}>
        <Scene
          items={early ? NONE : shown} groups={groups} stageRef={stage} playing={past.playing} told={past.told} invite={knows ? undefined : HINT} named={named} rest={block} narrow={narrow}
          locked={locked} selectedId={shownId} cue={chosenId === undefined} cardRef={card}
          onSelect={onSelect} onHold={onHold} onRelease={onRelease} onCount={count} onAir={onAir} onBeyond={setBeyond} comesBack={comesBack}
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
            order={about}
            open={open}
            receiving={!!moving}
            change={lastChange}
            failure={failure}
            arrived={landed}
            supplier={chosenSupplier[chosen.id]}
            asking={asking?.id === chosen.id ? asking.units : undefined}
            onSupplier={(id) => setChosenSupplier((all) => ({ ...all, [chosen.id]: id }))}
            onOrder={(units) => order(chosen, units)}
            onUndo={takeBack}
            onSeen={({ key }) => seen(key)}
            onReceive={(order) => void bring(order, chosen)}
          />
        ) : stacked && all.length > 0 && (
          <div className={styles.what}>
            <p>Every stack is a product.</p>
            {narrow && beyond > 0 && <button type="button" onClick={() => stage.current?.more()}>{beyond} more<ChevronRight size={22} strokeWidth={2.6} aria-hidden="true" /></button>}
          </div>
        )}
      </div>
      <RestList open={listOpen} items={rest} onClose={() => setListOpen(false)} onPick={(id) => { pick(id); setListOpen(false); }} />
    </section>
  );
}

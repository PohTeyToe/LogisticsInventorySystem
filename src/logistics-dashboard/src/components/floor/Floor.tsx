import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import { useDashboardOrders, useDashboardWarehouses } from '../../hooks/queries/useDashboardQueries';
import { useCreatePurchaseOrder, useUpdatePurchaseOrderStatus } from '../../hooks/queries/usePurchaseOrderQueries';
import { suppliersQuery } from '../../hooks/queries/useSupplierQueries';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { getRefreshInterval } from '../../hooks/useSettings';
import type { InventoryItem, PurchaseOrder } from '../../types';
import { useReportState } from '../../utils/reportState';
import { fullness, unitsByWarehouse } from '../../utils/fullness';
import { wholeProblem } from '../../utils/numbers';
import { describeWriteError } from '../../utils/writeError';
import ItemLabel from './ItemLabel';
import { UNCONFIRMED } from './OrderSlip';
import RestList from './RestList';
import Scene from './Scene';
import UndoBar from './UndoBar';
import { likelySupplier, unitsOf, unitsOnOrder } from './orders';
import { MOST_STACKS, arrange, standsOnFloor, toSceneItem, type Arrangement } from './plan';
import { isLow, levels, wantsStillness } from './stack';
import { useFloorStock } from './useFloorStock';
import styles from './Floor.module.css';

const ARRANGEMENTS: [Arrangement, string][] = [['lowest', 'Stock level'], ['warehouse', 'Warehouse'], ['category', 'Category']];
const EVERYTHING = { search: '', warehouse: '', category: '' };
/** What the label on the right takes at most, with an order printed under it. */
const LABEL = { width: 344, height: 338 };

/** What the heading on the left takes, with and without the filters. */
const TITLE = { share: 0.4, height: 236 };
const CROWDED_TITLE = { share: 0.4, height: 284 };

const inWords = (n: number) => ['None', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'][n] ?? String(n);

/** What a pull has done, and how it is taken back. `saved` and `back` resolve to what went wrong, or to nothing. */
interface Change { at: number; item: InventoryItem; text: string; taken: boolean; saved: Promise<string>; back: () => Promise<string>; waiting?: boolean }

/** The first screen: the stock on one floor, with the yellow up to the reorder level. */
export default function Floor({ onChange }: { onChange?: () => void }) {
  const { query, items, countNow, change, error } = useFloorStock(getRefreshInterval() * 1000);
  const { data: orders } = useDashboardOrders();
  const { data: warehouses } = useDashboardWarehouses();
  const { gap, outdated } = useReportState(query);
  const narrow = useMediaQuery('(max-width: 719px)');
  const stacked = useMediaQuery('(max-width: 1100px)');

  const [chosenOrder, setChosenOrder] = useState<Arrangement>();
  const arrangement = chosenOrder ?? (narrow ? 'lowest' : 'warehouse');
  const [filters, setFilters] = useState(EVERYTHING);
  const [picked, setPicked] = useState<number>();
  const [pulled, setPulled] = useState<{ id: number; by: number }>();
  const [undo, setUndo] = useState<Change>();
  const [failed, setFailed] = useState('');
  const asked = useRef<Promise<string>>(undefined); // The change that Undo waits for.
  const queryClient = useQueryClient();
  const { mutateAsync: createOrder } = useCreatePurchaseOrder();
  const { mutateAsync: moveOrder } = useUpdatePurchaseOrderStatus();
  const [placing, setPlacing] = useState<{ id: number; units: number }[]>([]); // Orders that the server has not confirmed.
  const [draft, setDraft] = useState<{ id: number; units: number }>();
  const scene = useRef<HTMLDivElement>(null);
  const [arrived, setArrived] = useState<{ id: number; units: number; order: PurchaseOrder }>();
  const [counted, setCounted] = useState<{ id: number; quantity: number }>();
  const [listOpen, setListOpen] = useState(false);

  const onOrder = useMemo(() => unitsOnOrder(orders ?? []), [orders]);
  const pulledTo = (item: InventoryItem) => (pulled?.id === item.id ? { ...item, quantity: Math.max(0, item.quantity + Math.min(pulled.by, 0)) } : item);
  const all = useMemo(() => items?.map((i) => {
    const row = toSceneItem(i, onOrder);
    const units = placing.reduce((sum, order) => sum + (order.id === i.id ? order.units : 0), 0);
    return units ? { ...row, incoming: row.incoming + units } : row;
  }) ?? [], [items, onOrder, placing]);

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
    if (pulled || sorted === inYellow) return;
    const timer = setTimeout(() => setSorted(inYellow), 1_300);
    return () => clearTimeout(timer);
  }, [pulled, sorted, inYellow]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const places = useMemo(() => arrange(shown, arrangement, narrow), [members, arrangement, narrow, sorted]);
  const held = useMemo(() => unitsByWarehouse(items ?? []), [items]);
  const groups = useMemo(() => places.map((group) => {
    const warehouse = arrangement === 'warehouse' ? warehouses?.find((w) => w.name === group.name) : undefined;
    const full = warehouse && fullness(warehouse, held.get(warehouse.name) ?? 0);
    return { ...group, plain: arrangement === 'lowest', note: full?.over ? undefined : full?.label, warning: full?.short, title: full?.line };
  }), [places, arrangement, warehouses, held]);

  const chosen = items?.find((i) => i.id === chosenId);
  const low = all.filter(isLow);
  const covered = low.filter((i) => i.incoming).length;

  const save = (item: InventoryItem, by: number, reason?: string) => { onChange?.(); return change(item, by, reason); };
  /** What a pull did can be taken back for a while. When the server refuses it, the stack goes back by itself. */
  const did = (done: Omit<Change, 'at'>) => {
    setFailed('');
    setUndo({ ...done, at: performance.now() });
    void done.saved.then((problem) => {
      if (!problem || asked.current === done.saved) return;
      setUndo((now) => (now?.saved === done.saved ? undefined : now));
      setFailed(problem);
    });
  };
  const order = (item: InventoryItem, units: number) => {
    const entry = { id: item.id, units };
    const ask = () => setDraft({ id: item.id, units }); // The slip asks for what is missing.
    if (wholeProblem(units, 1)) { ask(); return; }
    setPlacing((now) => [...now, entry]);
    const send = async () => {
      const suppliers = await queryClient.ensureQueryData(suppliersQuery).catch(() => []);
      const supplier = likelySupplier(item, orders ?? [], items ?? [], suppliers);
      if (!supplier) { ask(); return undefined; }
      return createOrder({ supplierId: supplier.id, items: [{ inventoryItemId: item.id, quantity: units, unitPrice: item.unitPrice }] });
    };
    const sent = send();
    void sent.then((made) => { if (!made) setUndo((now) => (now?.saved === saved ? undefined : now)); }, () => {}).finally(() => setPlacing((now) => now.filter((other) => other !== entry)));
    const saved = sent.then(() => '', (e) => describeWriteError(e, 'Not ordered.', UNCONFIRMED));
    did({
      item, taken: false, text: `Ordered ${units.toLocaleString()} ${item.name}.`, saved,
      back: () => sent.then((made) => made && moveOrder({ id: made.id, status: 'Cancelled' })).then(() => '', (e) => describeWriteError(e, 'The order was not cancelled.', UNCONFIRMED)),
    });
  };
  // Letting go of a stack saves what was pulled off as one movement, and orders what was pulled up over it.
  const release = (id: number, by: number) => {
    const item = items?.find((i) => i.id === id);
    setPulled(undefined);
    if (!item || !by) return;
    if (by > 0) { order(item, by); return; }
    const units = Math.max(by, -countNow(id));
    if (!units) return;
    did({
      item, taken: true, text: `Took ${(-units).toLocaleString()} off ${item.name}.`,
      saved: save(item, units), back: () => save(item, -units, 'Undone: taken from the stack'),
    });
  };
  // Only what was saved can be taken back. The other way round would bring in stock that never left.
  const takeBack = async () => {
    if (!undo || undo.waiting) return;
    const { item, saved, back } = undo;
    asked.current = saved;
    setUndo({ ...undo, waiting: true });
    const problem = await saved;
    if (problem) { setUndo((now) => (now?.saved === saved ? undefined : now)); setFailed(`Nothing to undo. ${problem}`); return; }
    const stack = document.querySelector<HTMLElement>(`[data-stack="${item.id}"]`);
    const now = document.activeElement;
    if (!now || now === document.body || now.matches('[data-undo]')) (stack?.querySelector<HTMLElement>('[role="slider"]') ?? stack?.querySelector('button'))?.focus({ preventScroll: true });
    const undone = back();
    setUndo((other) => (other?.saved === saved ? undefined : other));
    const wrong = await undone;
    if (wrong) setFailed(wrong);
  };
  const receive = (order: PurchaseOrder, item: InventoryItem) => {
    setUndo(undefined);
    setArrived({ id: item.id, units: unitsOf(order, item.sku), order });
    // Where the order is printed below the floor, the stack can be above the window while its pieces land.
    if (stacked) scene.current?.scrollIntoView?.({ block: 'nearest', behavior: wantsStillness() ? 'instant' : 'smooth' });
  };
  useEffect(() => {
    if (!arrived) return;
    const timer = setTimeout(() => setArrived(undefined), 6_000);
    return () => clearTimeout(timer);
  }, [arrived]);
  const pick = (id: number) => { setPicked(id); setCounted(undefined); setDraft(undefined); };
  const pull = (id: number, by: number) => {
    if (picked !== id) pick(id);
    setPulled({ id, by });
  };
  // The floor is drawn again only for a change on it, not for every unit of a pull.
  const latest = useRef({ pick, pull, release });
  useEffect(() => { latest.current = { pick, pull, release }; });
  const onSelect = useCallback((id: number) => latest.current.pick(id), []);
  const onPull = useCallback((id: number, by: number) => latest.current.pull(id, by), []);
  const onRelease = useCallback((id: number, by: number) => latest.current.release(id, by), []);
  const count = useCallback((id: number, quantity: number) => setCounted({ id, quantity }), []);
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
        {all.length > 0 && (
          <div className={styles.say} aria-live="polite">
            {undo ? <UndoBar key={undo.at} waiting={undo.waiting} text={undo.waiting ? 'Undone as soon as the server has answered.' : undo.text} onUndo={() => void takeBack()} onDone={() => setUndo(undefined)} />
              : failed ? <UndoBar key={failed} text={failed} onDone={() => setFailed('')} />
              : <p>Pull a stack down to use some, up to order more.</p>}
          </div>
        )}
      </div>
      <div ref={scene} className={styles.scene}>
        <Scene
          items={shown} groups={groups} rest={block} narrow={narrow}
          selectedId={shownId} cue={chosenId === undefined} keeps={undo?.taken} arrived={arrived}
          onSelect={onSelect} onPull={onPull} onRelease={onRelease} onCount={count}
          headroom={stacked ? 34 : 150} label={stacked ? undefined : LABEL} title={stacked ? undefined : crowded ? CROWDED_TITLE : TITLE}
        />
      </div>
      {chosen && items && (
        <div className={styles.label}>
          <ItemLabel
            item={pulledTo(chosen)}
            settled={chosen}
            counted={counted?.id === chosen.id && pulled?.id !== chosen.id ? counted.quantity : undefined}
            ordering={draft?.id === chosen.id ? draft.units : undefined}
            onOrdered={() => setDraft(undefined)}
            items={items}
            orders={orders ?? []}
            error={error?.id === chosen.id ? error.message : undefined}
            arrived={arrived?.id === chosen.id ? arrived.order : undefined}
            onChange={(by) => void save(chosen, Math.max(by, -countNow(chosen.id)))}
            onEmpty={() => void save(chosen, Math.min(0, chosen.reorderLevel - countNow(chosen.id)))}
            onDelivered={(order) => receive(order, chosen)}
          />
        </div>
      )}
      <RestList open={listOpen} items={rest} onClose={() => setListOpen(false)} onPick={(id) => { pick(id); setListOpen(false); }} />
    </section>
  );
}

import { useState } from 'react';
import DetailDrawer from '../shared/DetailDrawer';
import Gauge from './Gauge';
import Piece from './Piece';
import type { SceneItem } from './plan';
import { levels } from './stack';
import styles from './RestList.module.css';

const MOST_ROWS = 100;

/** The products that are not drawn on a crowded floor. Choosing one puts it there. */
export default function RestList({ open, items, onClose, onPick }: { open: boolean; items: SceneItem[]; onClose: () => void; onPick: (id: number) => void }) {
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();
  const found = items
    .filter((i) => !term || `${i.name}\n${i.sku}`.toLowerCase().includes(term))
    .sort((a, b) => levels(a.quantity, a.reorderLevel) - levels(b.quantity, b.reorderLevel));

  return (
    <DetailDrawer open={open} onClose={onClose} title={`${items.length.toLocaleString()} more products, well above the yellow`}>
      {open && (
        <div className={styles.list}>
          <input className={styles.search} value={search} placeholder="Name or SKU" aria-label="Find one of them" onChange={(e) => setSearch(e.target.value)} />
          <p>Choose one to put it on the floor.</p>
          <ul>
            {found.slice(0, MOST_ROWS).map((item) => (
              <li key={item.id}>
                <button type="button" onClick={() => onPick(item.id)}>
                  <Piece sku={item.sku} width={44} />
                  <span className={styles.name}><b>{item.name}</b>{item.sku}, {item.warehouse}</span>
                  <span className={styles.gauge}><Gauge sku={item.sku} quantity={item.quantity} reorderLevel={item.reorderLevel} /></span>
                  <span className={styles.count}>{item.quantity.toLocaleString()}</span>
                </button>
              </li>
            ))}
          </ul>
          {found.length === 0 && <p>No product has that name.</p>}
          {found.length > MOST_ROWS && <p>{(found.length - MOST_ROWS).toLocaleString()} more. Search to find them.</p>}
        </div>
      )}
    </DetailDrawer>
  );
}

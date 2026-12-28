import { memo } from 'react';
import { Link } from 'react-router-dom';
import type { Category, InventoryItem, Warehouse } from '../../types';
import { fullness, unitsByWarehouse } from '../../utils/fullness';
import Piece from '../floor/Piece';
import { isLow, levels } from '../floor/stack';
import styles from './StockPlan.module.css';

interface StockPlanProps {
  items: InventoryItem[];
  categories: Category[];
  warehouses: Warehouse[];
}

const MOST_PIECES = 6;
const units = (rows: InventoryItem[]) => rows.reduce((sum, i) => sum + i.quantity, 0);

/** What is where: a warehouse per column with how full it is, a category per row, and in between the goods themselves. */
export default memo(function StockPlan({ items, categories, warehouses }: StockPlanProps) {
  // The API sends these names with an item, but not the ids.
  const cells = new Map<string, InventoryItem[]>();
  for (const item of items) {
    const key = JSON.stringify([item.categoryName, item.warehouseName]);
    cells.set(key, [...(cells.get(key) ?? []), item]);
  }

  const held = unitsByWarehouse(items);

  return (
    <div className={styles.wrap}>
      <table className={styles.plan}>
        <thead>
          <tr>
            <td />
            {warehouses.map((w) => {
              const full = fullness(w, held.get(w.name) ?? 0);
              return (
                <th key={w.id} scope="col">
                  <Link to={`/warehouses?show=${w.id}`}>{w.name}</Link>
                  {w.isActive === false && <span>Inactive</span>}
                  <span className={`${styles.full} ${full.over ? styles.over : ''}`} role="progressbar" aria-valuenow={Math.min(full.percent, 100)} aria-valuemin={0} aria-valuemax={100} aria-valuetext={full.line} aria-label={`${w.name} utilization`}>
                    <i><i style={{ width: `${Math.min(full.percent, 100)}%` }} /></i><b>{full.label}</b>
                  </span>
                  {full.over && <span>{full.numbers}</span>}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {categories.map((category) => (
            <tr key={category.id}>
              <th scope="row">{category.name}</th>
              {warehouses.map((w) => {
                const here = (cells.get(JSON.stringify([category.name, w.name])) ?? []).sort((a, b) => levels(a.quantity, a.reorderLevel) - levels(b.quantity, b.reorderLevel));
                const low = here.filter(isLow);
                return (
                  <td key={w.id} data-warehouse={w.name} className={low.length ? styles.low : here.length ? '' : styles.none} title={here.map((i) => `${i.name}: ${i.quantity.toLocaleString()}, reorder at ${i.reorderLevel.toLocaleString()}`).join('\n') || undefined}>
                    {here.length > 0 && (
                      <>
                        <strong>{units(here).toLocaleString()}</strong>
                        <span className={styles.goods}>
                          {here.slice(0, MOST_PIECES).map((i) => <Piece key={i.id} sku={i.sku} width={27} />)}
                          {here.length > MOST_PIECES && <i>+{here.length - MOST_PIECES}</i>}
                        </span>
                        {low.length > 0 && <em>{low.length === 1 ? low[0].name : `${low.length} products`} in the yellow</em>}
                      </>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
});

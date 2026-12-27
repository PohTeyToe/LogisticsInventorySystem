import { useNavigate } from 'react-router-dom';
import { Eye, ShoppingCart } from 'lucide-react';
import type { LowStockAlert } from '../../types';
import Button from '../shared/Button';
import Piece from '../floor/Piece';
import { suggestedQuantity } from '../floor/orders';
import styles from './LowTickets.module.css';

const MOST = 5;
const units = new Intl.NumberFormat();

/** What to order next, the scarcest first. */
export default function LowTickets({ alerts }: { alerts: LowStockAlert[] }) {
  const navigate = useNavigate();
  return (
    <ul className={styles.tickets}>
      {alerts.slice(0, MOST).map((item) => (
        <li key={item.itemId}>
          <Piece sku={item.sku} width={76} className={styles.piece} />
          <div className={styles.what}>
            <b>{item.name}</b>
            <span>{item.sku}, {item.warehouseName}</span>
          </div>
          <p><strong>{units.format(item.currentQuantity)}</strong> left, reorder at {units.format(item.reorderLevel)}</p>
          <div className={styles.actions}>
            <Button variant="primary" onClick={() => navigate(`/purchase-orders?item=${item.itemId}&quantity=${suggestedQuantity({ quantity: item.currentQuantity, reorderLevel: item.reorderLevel })}`)}>
              <ShoppingCart size={15} aria-hidden="true" /> Create PO
            </Button>
            <Button onClick={() => navigate(`/inventory?search=${encodeURIComponent(item.sku)}`)}>
              <Eye size={15} aria-hidden="true" /> View
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

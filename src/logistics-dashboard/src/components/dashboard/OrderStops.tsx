import { useNavigate } from 'react-router-dom';
import type { PurchaseOrder, PurchaseOrderStatus } from '../../types';
import { formatCurrency } from '../../hooks/useSettings';
import { orderNumber } from '../../utils/orderNumber';
import Piece from '../floor/Piece';
import styles from './OrderStops.module.css';

const STOPS: PurchaseOrderStatus[] = ['Pending', 'Approved', 'Shipped', 'Delivered'];
const NEWEST = 3;

/** How many orders are at each stop on their way here, and the newest ones with the goods they bring. */
export default function OrderStops({ orders, gap }: { orders: PurchaseOrder[]; gap?: string }) {
  const navigate = useNavigate();
  return (
    <div className={styles.wrap}>
      <div className={styles.stops}>
        {STOPS.map((status) => (
          <button key={status} type="button" onClick={() => navigate(`/purchase-orders?status=${status}`)}>
            <b>{gap ? '–' : orders.filter((o) => o.status === status).length}</b>
            <span>{status}</span>
          </button>
        ))}
      </div>
      {orders.length === 0 ? <p className={styles.empty}>{gap ?? 'No purchase orders'}</p> : (
        <ul className={styles.newest}>
          {orders.slice(0, NEWEST).map((order) => (
            <li key={order.id}>
              <b>{orderNumber(order.id)}</b>
              <span className={styles.supplier}>{order.supplierName}</span>
              <span className={styles.goods}>{(order.items ?? []).slice(0, 5).map((line) => <Piece key={line.id} sku={line.itemSku} width={27} />)}</span>
              <span>{order.status}</span>
              <strong>{formatCurrency(order.totalAmount, 0)}</strong>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

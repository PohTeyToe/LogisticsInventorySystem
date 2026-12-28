import { useQuery } from '@tanstack/react-query';
import { getLowStockReport } from '../../api/reports';
import { getStockMovements } from '../../api/stockMovements';
import { getPurchaseOrders } from '../../api/purchaseOrders';
import { getRefreshInterval } from '../useSettings';
import { reportKeys } from './useReportQueries';
import { stockMovementKeys } from './useStockMovementQueries';
import { purchaseOrderKeys } from './usePurchaseOrderQueries';

const getPollInterval = () => getRefreshInterval() * 1000;

export function useDashboardLowStock() {
  const interval = getPollInterval();
  return useQuery({
    queryKey: reportKeys.lowStock(),
    queryFn: () => getLowStockReport(),
    refetchInterval: interval || false,
  });
}

/** The list shows the last few of them, and the floor plays them all. */
const RECENT = 50;

export function useDashboardMovements(limit = RECENT) {
  const interval = getPollInterval();
  return useQuery({
    queryKey: stockMovementKeys.list({ limit }),
    queryFn: () => getStockMovements({ limit }),
    placeholderData: (previous) => previous,
    refetchInterval: interval || false,
  });
}

export function useDashboardOrders() {
  const interval = getPollInterval();
  return useQuery({
    queryKey: purchaseOrderKeys.list(),
    // The Purchase Orders page shares this list and can join a read that starts here.
    queryFn: () => getPurchaseOrders(),
    refetchInterval: interval || false,
  });
}

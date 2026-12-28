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

export function useDashboardMovements() {
  const interval = getPollInterval();
  return useQuery({
    queryKey: stockMovementKeys.list({ limit: 6 }),
    queryFn: () => getStockMovements({ limit: 6 }),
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

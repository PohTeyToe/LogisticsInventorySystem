import { useQuery } from '@tanstack/react-query';
import { getValuationReport, getLowStockReport } from '../../api/reports';
import { getStockMovements } from '../../api/stockMovements';
import { getWarehouses } from '../../api/warehouses';
import { getPurchaseOrders } from '../../api/purchaseOrders';
import { getCategories } from '../../api/categories';
import { getRefreshInterval } from '../useSettings';
import { reportKeys } from './useReportQueries';
import { stockMovementKeys } from './useStockMovementQueries';
import { warehouseKeys } from './useWarehouseQueries';
import { purchaseOrderKeys } from './usePurchaseOrderQueries';
import { useAllInventoryItems } from './useInventoryQueries';
import { categoryKeys } from './useCategoryQueries';

const getPollInterval = () => getRefreshInterval() * 1000;

export function useDashboardValuation() {
  const interval = getPollInterval();
  return useQuery({
    queryKey: reportKeys.valuation(),
    queryFn: getValuationReport,
    refetchInterval: interval || false,
  });
}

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

export function useDashboardWarehouses() {
  const interval = getPollInterval();
  return useQuery({
    queryKey: warehouseKeys.list(),
    queryFn: getWarehouses,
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

export const useDashboardInventory = () => useAllInventoryItems(getPollInterval());

export function useDashboardCategories() {
  const interval = getPollInterval();
  return useQuery({
    queryKey: categoryKeys.list(),
    queryFn: getCategories,
    refetchInterval: interval || false,
  });
}

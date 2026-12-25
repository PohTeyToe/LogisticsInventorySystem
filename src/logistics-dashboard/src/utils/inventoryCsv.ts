import type { InventoryItem } from '../types';

/** What the CSV import reads. The export writes the same columns, so its file can be edited and imported again. */
export const CSV_COLUMNS = ['SKU', 'Name', 'Description', 'Category', 'Warehouse', 'Location', 'Quantity', 'UnitPrice'] as const;

export const toCsvRow = (item: InventoryItem): (string | number)[] => [
  item.sku, item.name, item.description ?? '', item.categoryName ?? '', item.warehouseName ?? '',
  item.location ?? '', item.quantity, item.unitPrice,
];

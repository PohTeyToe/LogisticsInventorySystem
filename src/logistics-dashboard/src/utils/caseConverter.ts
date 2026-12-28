/**
 * Converts a PascalCase or UPPER_CASE key to camelCase.
 * Handles all-caps acronyms: SKU -> sku, ItemSKU -> itemSku, ID -> id
 */
export function toCamelCase(key: string): string {
  // Handle fully uppercase keys: SKU -> sku, ID -> id
  if (/^[A-Z][A-Z0-9]*$/.test(key)) {
    return key.toLowerCase();
  }

  // Handle keys with trailing acronyms: ItemSKU -> itemSku, OrderID -> orderId
  // Replace sequences of uppercase letters followed by end-of-string or another uppercase+lowercase
  let result = key.replace(/([A-Z]+)([A-Z][a-z])/g, (_match, upper: string, rest: string) => {
    return upper.slice(0, -1).toLowerCase() + upper.slice(-1) + rest;
  });

  // Handle trailing acronyms: ItemSKU -> itemSku (the trailing all-caps part)
  result = result.replace(/([a-z0-9])([A-Z]{2,})$/g, (_match, before: string, upper: string) => {
    return before + upper[0] + upper.slice(1).toLowerCase();
  });

  // Lowercase the first character
  result = result.charAt(0).toLowerCase() + result.slice(1);

  return result;
}

/** The fields that hold a moment. The other dates, such as an expiry date, are calendar days without a zone. */
const MOMENTS = new Set(['timestamp', 'orderDate', 'createdAt', 'updatedAt']);

export const isMoment = (field: string) => MOMENTS.has(toCamelCase(field));

/** The API stores moments in UTC, but the database drops the mark. Without it, the browser would read them as local time. */
export function markUtc(value: unknown): unknown {
  return typeof value === 'string' && /T[\d:.]+$/.test(value) ? `${value}Z` : value;
}

/**
 * Recursively converts all object keys from PascalCase to camelCase, and marks moments as UTC.
 */
export function convertKeysToCamelCase(data: unknown): unknown {
  // A single stock refresh repeats the same field names on hundreds of rows.
  // Convert each name once, and only keep the map for the life of the response.
  const names = new Map<string, string>();
  function visit(row: unknown): unknown {
    if (Array.isArray(row)) return row.map(visit);
    if (row === null || typeof row !== 'object' || row instanceof Date) return row;
    const converted: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(row)) {
      let name = names.get(key);
      if (name === undefined) {
        name = toCamelCase(key);
        names.set(key, name);
      }
      converted[name] = MOMENTS.has(name) ? markUtc(value) : visit(value);
    }
    return converted;
  }
  return visit(data);
}

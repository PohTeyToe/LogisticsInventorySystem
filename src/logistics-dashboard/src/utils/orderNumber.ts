/** The one way that an order is named, everywhere. */
export const orderNumber = (id: number) => `PO-${String(id).padStart(4, '0')}`;

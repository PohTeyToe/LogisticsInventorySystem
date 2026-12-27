import { useState, useEffect, useRef } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import Modal from '../shared/Modal';
import Button from '../shared/Button';
import { NumberInput } from '../shared/NumberField';
import { getSuppliers } from '../../api/suppliers';
import { getInventory } from '../../api/inventory';
import { fetchAllPages } from '../../api/fetchAllPages';
import { useCreatePurchaseOrder } from '../../hooks/queries/usePurchaseOrderQueries';
import { amountProblem, wholeProblem } from '../../utils/numbers';
import { describeWriteError } from '../../utils/writeError';
import type { Supplier, InventoryItem } from '../../types';
import field from '../shared/FormField.module.css';
import styles from './CreatePurchaseOrderModal.module.css';

interface LineItem {
  inventoryItemId: number;
  quantity: number;
  unitPrice: number;
}

interface CreatePurchaseOrderModalProps {
  open: boolean;
  onClose: () => void;
  /** After every attempt: a failed one may still have created the order. */
  onSettled: () => void;
  addToast: (message: string, variant: 'success' | 'danger') => void;
  /** What the first line starts with. */
  itemId?: number;
  quantity?: number;
}

const emptyLine = (): LineItem => ({ inventoryItemId: 0, quantity: 1, unitPrice: 0 });

export default function CreatePurchaseOrderModal({
  open,
  onClose,
  onSettled,
  addToast,
  itemId,
  quantity = 1,
}: CreatePurchaseOrderModalProps) {
  const { mutateAsync: createPurchaseOrder } = useCreatePurchaseOrder();
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [supplierId, setSupplierId] = useState(0);
  const [lineItems, setLineItems] = useState<LineItem[]>([emptyLine()]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const formRef = useRef(0); // Changes when the form closes, so a late reply cannot touch the next one.

  useEffect(() => {
    if (!open) return;
    // Reset form when opening. The last options may be out of date, so offer none until the new ones arrive.
    setSuppliers([]);
    setInventoryItems([]);
    setSupplierId(0);
    setLineItems([emptyLine()]);
    setError('');
    setSubmitting(false);

    const thisForm = formRef.current;
    Promise.all([getSuppliers(), fetchAllPages(getInventory)]).then(
      ([s, { rows, complete }]) => {
        if (formRef.current !== thisForm) return;
        setSuppliers(s);
        setInventoryItems(rows);
        const item = rows.find((row) => row.id === itemId);
        if (item) setLineItems([{ inventoryItemId: item.id, quantity, unitPrice: item.unitPrice }]);
        if (!complete) setError('Some items may be missing from this list. Close the form and open it again to reload.');
      },
      () => { if (formRef.current === thisForm) setError('Failed to load form data'); },
    );
    return () => { formRef.current += 1; };
  }, [open, itemId, quantity]);

  const updateLine = (index: number, updates: Partial<LineItem>) => {
    setLineItems((prev) =>
      prev.map((item, i) => (i === index ? { ...item, ...updates } : item)),
    );
  };

  const removeLine = (index: number) => {
    setLineItems((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== index)));
  };

  const addLine = () => setLineItems((prev) => [...prev, emptyLine()]);

  const selectInventoryItem = (index: number, inventoryItemId: number) => {
    const match = inventoryItems.find((inv) => inv.id === inventoryItemId);
    updateLine(index, {
      inventoryItemId,
      unitPrice: match ? match.unitPrice : 0,
    });
  };

  const total = lineItems.reduce((sum, li) => sum + (li.quantity * li.unitPrice || 0), 0);

  const handleSubmit = async () => {
    setError('');
    if (supplierId <= 0) {
      setError('Please select a supplier.');
      return;
    }
    const validLines = lineItems.filter((li) => li.inventoryItemId > 0);
    if (validLines.length === 0) {
      setError('Please add at least one line item.');
      return;
    }
    for (const li of validLines) {
      if (wholeProblem(li.quantity, 1) || amountProblem(li.unitPrice, 0.01)) {
        setError('Every line needs a whole number of units and a price above zero.');
        return;
      }
    }

    const thisForm = formRef.current;
    setSubmitting(true);
    try {
      await createPurchaseOrder({
        supplierId,
        items: validLines,
      });
      addToast('Purchase order created successfully', 'success');
      if (formRef.current === thisForm) onClose();
      else setError('Earlier order: created. Do not enter it again.'); // The toast is hidden behind an open form.
    } catch (err) {
      const message = describeWriteError(
        err,
        'Order not created. Check the lines, then try again.',
        'Could not confirm the order. Check the order list before trying again.',
      );
      if (formRef.current === thisForm) {
        setError(message);
      } else {
        setError(`Earlier order: ${message}`);
        addToast(`Earlier order: ${message}`, 'danger');
      }
    } finally {
      if (formRef.current === thisForm) setSubmitting(false);
      onSettled();
    }
  };

  const fmtCurrency = (n: number) =>
    `$${n.toLocaleString(undefined, { minimumFractionDigits: 2 })}`;

  return (
    <Modal
      title="Create Purchase Order"
      open={open}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" size="md" onClick={handleSubmit} disabled={submitting}>
            {submitting ? 'Creating...' : 'Create Order'}
          </Button>
        </>
      }
    >
      {/* Supplier */}
      <div className={field.field}>
        <label className={field.label} htmlFor="order-supplier">Supplier</label>
        <select id="order-supplier"
          className={field.select}
          value={supplierId}
          onChange={(e) => setSupplierId(Number(e.target.value))}
        >
          <option value={0}>Select supplier...</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>

      {/* Line Items */}
      <div className={styles.formSection}>
        <span className={field.label}>Line Items</span>
        <div className={styles.lineItems}>
          {/* Column headers for first row */}
          {lineItems.length > 0 && (
            <div className={styles.lineItemRow}>
              <div className={styles.lineFieldLabel}>Item</div>
              <div className={styles.lineFieldLabel}>Qty</div>
              <div className={styles.lineFieldLabel}>Unit Price</div>
              <div />
            </div>
          )}
          {lineItems.map((li, idx) => (
            <div key={idx} className={styles.lineItemRow}>
              <select
                className={field.select}
                aria-label="Item"
                value={li.inventoryItemId}
                onChange={(e) => selectInventoryItem(idx, Number(e.target.value))}
              >
                <option value={0}>Select item...</option>
                {inventoryItems.map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.name} ({inv.sku})
                  </option>
                ))}
              </select>
              <div className={styles.number}><NumberInput label="Quantity" least={1} value={li.quantity} onChange={(quantity) => updateLine(idx, { quantity })} /></div>
              <div className={styles.number}><NumberInput label="Unit price" money least={li.inventoryItemId ? 0.01 : 0} value={li.unitPrice} onChange={(unitPrice) => updateLine(idx, { unitPrice })} /></div>
              <button
                className={styles.removeBtn}
                onClick={() => removeLine(idx)}
                title="Remove line"
                type="button"
                disabled={lineItems.length <= 1}
              >
                <Trash2 size={17} />
              </button>
            </div>
          ))}
          <button className={styles.addLineBtn} onClick={addLine} type="button">
            <Plus size={14} /> Add Line Item
          </button>
        </div>

        {/* Total */}
        <div className={styles.totalRow}>
          <span className={styles.totalLabel}>Estimated Total</span>
          <span className={styles.totalValue}>{fmtCurrency(total)}</span>
        </div>
      </div>

      {error && <p role="alert" className={field.errorText}>{error}</p>}
    </Modal>
  );
}

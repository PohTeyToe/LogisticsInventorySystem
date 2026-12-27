import { useState, useEffect, useRef } from 'react';
import Modal from '../shared/Modal';
import Button from '../shared/Button';
import FormField from '../shared/FormField';
import NumberField from '../shared/NumberField';
import { wholeProblem } from '../../utils/numbers';
import { useCreateStockMovement } from '../../hooks/queries/useStockMovementQueries';
import { getInventory } from '../../api/inventory';
import type { InventoryItem, StockMovementType } from '../../types';
import styles from '../shared/FormField.module.css';
import { useQueryClient } from '@tanstack/react-query';
import { fetchAllPages } from '../../api/fetchAllPages';
import { stockMovementKeys } from '../../hooks/queries/useStockMovementQueries';
import { useToast } from '../../hooks/useToastSimple';
import { describeWriteError } from '../../utils/writeError';
import ToastContainer from '../shared/ToastContainer';

interface CreateMovementModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}

const movementTypes: { value: StockMovementType; label: string }[] = [
  { value: 'IN', label: 'IN — Stock received' },
  { value: 'OUT', label: 'OUT — Stock dispatched' },
  { value: 'ADJUSTMENT', label: 'ADJUSTMENT — Set counted quantity' },
];

const initialForm = {
  type: 'IN' as StockMovementType,
  inventoryItemId: 0,
  quantity: 1,
  referenceNumber: '',
  notes: '',
};

export default function CreateMovementModal({ open, onClose, onCreated }: CreateMovementModalProps) {
  const queryClient = useQueryClient();
  const { toasts, addToast, dismiss } = useToast();
  const formRef = useRef(0); // Changes when the form closes, so a late reply cannot touch the next one.
  const [form, setForm] = useState(initialForm);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const { mutateAsync: createStockMovement } = useCreateStockMovement();
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      const thisForm = formRef.current;
      fetchAllPages(getInventory).then(
        ({ rows, complete }) => {
          if (formRef.current !== thisForm) return;
          setItems(rows);
          if (!complete) setError('Some items may be missing from this list. Close the form and open it again to reload.');
        },
        () => { if (formRef.current === thisForm) setError('Failed to load inventory items'); },
      );
      return () => { formRef.current += 1; };
    }
  }, [open]);

  useEffect(() => {
    if (open) {
      setForm(initialForm);
      setItems([]); // The last list may be out of date. Offer nothing until the new one arrives.
      setError('');
      setSubmitting(false);
    }
  }, [open]);

  const handleSubmit = async () => {
    if (form.inventoryItemId === 0) {
      setError('Please select an inventory item');
      return;
    }
    const problem = wholeProblem(form.quantity, 1);
    if (problem) {
      setError(`Not recorded. ${problem}`);
      return;
    }
    const thisForm = formRef.current;
    setSubmitting(true);
    setError('');
    try {
      const reason = [form.referenceNumber, form.notes].filter(Boolean).join(' — ');
      await createStockMovement({
        inventoryItemId: form.inventoryItemId,
        type: form.type,
        quantity: form.quantity,
        reason: reason || undefined,
      });
      onCreated();
      if (formRef.current === thisForm) onClose();
      else setError('Earlier movement: recorded. Do not enter it again.'); // The toast is hidden behind an open form.
    } catch (err: unknown) {
      const message = describeWriteError(
        err,
        'Not recorded. Check the item, quantity and notes, then try again.',
        'Could not confirm the movement. Check the movement history before trying again.',
      );
      if (formRef.current === thisForm) {
        setError(message);
      } else {
        setError(`Earlier movement: ${message}`);
        addToast(`Earlier movement: ${message}`, 'danger');
      }
      void queryClient.invalidateQueries({ queryKey: stockMovementKeys.all });
    } finally {
      if (formRef.current === thisForm) setSubmitting(false);
    }
  };

  return (
    <>
      <Modal
        title="Record Stock Movement"
        open={open}
        onClose={onClose}
        footer={
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" size="md" onClick={handleSubmit} disabled={submitting}>
              {submitting ? 'Recording...' : 'Record Movement'}
            </Button>
          </>
        }
      >
        {error && <div role="alert" className={`${styles.field} ${styles.errorText}`}>{error}</div>}

        <div className={styles.field}>
          <label className={styles.label} htmlFor="movement-type">Movement Type</label>
          <select id="movement-type"
            className={styles.select}
            value={form.type}
            onChange={(e) => setForm({ ...form, type: e.target.value as StockMovementType })}
          >
            {movementTypes.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="movement-item">Inventory Item</label>
          <select id="movement-item"
            className={styles.select}
            value={form.inventoryItemId}
            onChange={(e) => setForm({ ...form, inventoryItemId: Number(e.target.value) })}
          >
            <option value={0} disabled>Select an item...</option>
            {items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.sku} — {item.name} (Qty: {item.quantity})
              </option>
            ))}
          </select>
        </div>

        <NumberField label="Quantity" least={1} value={form.quantity} onChange={(quantity) => setForm({ ...form, quantity })} />

        <FormField
          label="Reference Number"
          value={form.referenceNumber}
          onChange={(e) => setForm({ ...form, referenceNumber: e.target.value })}
          placeholder="e.g. PO-0012, ADJ-003"
        />

        <div className={styles.field}>
          <label className={styles.label} htmlFor="movement-notes">Notes</label>
          <textarea id="movement-notes"
            className={styles.textarea}
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            placeholder="Optional notes about this movement"
            rows={3}
          />
        </div>
      </Modal>
      <ToastContainer toasts={toasts} dismiss={dismiss} />
    </>
  );
}

import { useId, useState } from 'react';
import { amount, amountProblem, wholeNumber, wholeProblem } from '../../utils/numbers';
import styles from './FormField.module.css';

interface NumberInputProps {
  /** Not a number while what is typed cannot be used. */
  value: number;
  onChange: (value: number) => void;
  /** An amount of money. Otherwise only whole numbers. */
  money?: boolean;
  least?: number;
  label?: string;
  id?: string;
}

/**
 * Keeps what was typed as it is and says what is wrong with it. A number field of the browser would turn "1,5" into
 * nothing without a word, and Number('') is 0.
 */
export function NumberInput({ value, onChange, money = false, least = 0, label, id }: NumberInputProps) {
  const own = useId();
  const read = money ? amount : wholeNumber;
  const [text, setText] = useState(String(value));
  if (!Object.is(read(text), value)) setText(Number.isNaN(value) ? '' : String(value)); // The form was filled in anew.
  const problem = (money ? amountProblem : wholeProblem)(value, least);
  return (
    <>
      <input
        id={id} aria-label={label} className={`${styles.input} ${problem ? styles.error : ''}`} inputMode={money ? 'decimal' : 'numeric'} autoComplete="off"
        value={text} aria-invalid={!!problem} aria-describedby={problem ? own : undefined}
        onChange={(e) => { setText(e.target.value); onChange(read(e.target.value)); }}
      />
      {problem && <span id={own} role="alert" className={styles.errorText}>{problem}</span>}
    </>
  );
}

export default function NumberField({ label, ...props }: NumberInputProps & { label: string }) {
  const id = useId();
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>{label}</label>
      <NumberInput id={id} {...props} />
    </div>
  );
}
